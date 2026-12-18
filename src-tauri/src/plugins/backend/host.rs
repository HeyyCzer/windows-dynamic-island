//! The `island:plugin/backend` world (`wit/plugin.wit`) on the host side:
//! every function a backend can import, each checked against the plugin's
//! granted permissions before it reaches the app.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Arc;
use std::sync::mpsc::Sender;
use std::time::{Duration, Instant};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use serde_json::{Map, Value, json};
use wasmtime::StoreLimits;
use wasmtime::component::{Resource, ResourceTable};
use wasmtime_wasi::p2::pipe::MemoryOutputPipe;
use wasmtime_wasi::{WasiCtx, WasiCtxView, WasiView};

use super::pipe::Pipe;
use super::worker::Inbound;
use super::{Inner, Spec, view};
use crate::plugins::manifest::{SettingDef, SettingType};
use crate::plugins::net::{self, FetchRequest};
use crate::plugins::permissions::{self, Permission};

wasmtime::component::bindgen!({
    path: "wit",
    world: "backend",
    require_store_data_send: true,
    with: {
        "island:plugin/pipe.connection": PipeConn,
    },
});

use self::island::plugin::island as island_api;
use self::island::plugin::types::Error;
use self::island::plugin::{
    alarms, apps, browser, clipboard, events, fs, http, log, media, panels, pipe, providers,
    settings, state, storage, timers, types, view as view_api,
};

/// Island events the frontend listens to.
pub const ISLAND_EVENT: &str = "plugins://backend-island";
pub const MESSAGE_EVENT: &str = "plugins://backend-message";

/// Same limit as `island.state` and panel messages.
pub const MAX_JSON_BYTES: usize = 256 * 1024;
const MAX_TIMERS: usize = 32;
const MAX_PIPES: usize = 4;
const MAX_FETCHES: usize = 8;
const MAX_LOG_CHARS: usize = 4000;
/// What a trap report keeps of the backend's stderr (a Rust panic's message).
const STDERR_BYTES: usize = 16 * 1024;

/// A pipe as the backend holds it.
pub struct PipeConn {
    id: u32,
}

pub struct Timer {
    pub due: Instant,
    pub every: Option<Duration>,
}

/// A backend instance's store data.
pub struct Ctx {
    pub spec: Arc<Spec>,
    pub inner: Arc<Inner>,
    /// Back to the worker, for outcomes that arrive later (HTTP, pipes).
    inbox: Sender<Inbound>,
    wasi: WasiCtx,
    table: ResourceTable,
    pub limits: StoreLimits,
    pub stderr: MemoryOutputPipe,
    pub timers: BTreeMap<u32, Timer>,
    next_timer: u32,
    pub subscriptions: HashSet<String>,
    pub pipes: HashMap<u32, Pipe>,
    next_pipe: u32,
    pub fetches: usize,
    next_fetch: u32,
}

impl Ctx {
    pub fn new(spec: Arc<Spec>, inner: Arc<Inner>, inbox: Sender<Inbound>, limits: StoreLimits) -> Self {
        let stderr = MemoryOutputPipe::new(STDERR_BYTES);
        // No folders, no environment, no network: wasi:filesystem and
        // wasi:sockets reach nothing even if a component imports them.
        let wasi = WasiCtx::builder()
            .stderr(stderr.clone())
            .allow_tcp(false)
            .allow_udp(false)
            .allow_ip_name_lookup(false)
            .build();
        Self {
            spec,
            inner,
            inbox,
            wasi,
            table: ResourceTable::new(),
            limits,
            stderr,
            timers: BTreeMap::new(),
            next_timer: 0,
            subscriptions: HashSet::new(),
            pipes: HashMap::new(),
            next_pipe: 0,
            fetches: 0,
            next_fetch: 0,
        }
    }

    fn plugin(&self) -> &str {
        &self.spec.id
    }

    /// Something will still happen without a new event: keeps an on-demand
    /// instance awake.
    pub fn pending(&self) -> bool {
        !self.timers.is_empty()
            || !self.subscriptions.is_empty()
            || !self.pipes.is_empty()
            || self.fetches > 0
    }

    fn need(&self, permission: &Permission) -> Result<(), Error> {
        if self.spec.granted.contains(permission) {
            Ok(())
        } else {
            Err(Error::Denied(format!(
                "permission '{}' wasn't granted",
                permission_text(permission)
            )))
        }
    }

    fn own_module(&self, module: &str) -> Result<(), Error> {
        if self.spec.manifest.modules.iter().any(|m| m.id == module) {
            Ok(())
        } else {
            Err(Error::Invalid(format!("'{module}' isn't a module of this plugin")))
        }
    }
}

impl WasiView for Ctx {
    fn ctx(&mut self) -> WasiCtxView<'_> {
        WasiCtxView {
            ctx: &mut self.wasi,
            table: &mut self.table,
        }
    }
}

/// A permission as written in `plugin.json`.
fn permission_text(p: &Permission) -> String {
    match p {
        Permission::Network(host) => format!("network:{host}"),
        Permission::ClipboardRead => "clipboard:read".into(),
        Permission::ClipboardWrite => "clipboard:write".into(),
        Permission::OpenUrl => "open-url".into(),
        Permission::FsRead(pattern) => format!("fs:read:{pattern}"),
        Permission::Provider(id) => format!("provider:{id}"),
        Permission::Launch(target) => format!("launch:{target}"),
        Permission::MediaControl => "media:control".into(),
        Permission::Pipe(name) => format!("pipe:{name}"),
    }
}

/// JSON text from the backend, within the size limit.
fn parse_json(text: &str, what: &str) -> Result<Value, Error> {
    if text.len() > MAX_JSON_BYTES {
        return Err(Error::Invalid(format!("{what} is too big (256 KB)")));
    }
    serde_json::from_str(text).map_err(|e| Error::Invalid(format!("{what}: {e}")))
}

fn failed(e: String) -> Error {
    Error::Failed(e)
}

impl types::Host for Ctx {}
impl events::Host for Ctx {}

impl log::Host for Ctx {
    fn write(&mut self, level: log::Level, message: String) {
        let message: String = message.chars().take(MAX_LOG_CHARS).collect();
        let level = match level {
            log::Level::Debug => ::log::Level::Debug,
            log::Level::Info => ::log::Level::Info,
            log::Level::Warn => ::log::Level::Warn,
            log::Level::Error => ::log::Level::Error,
        };
        ::log::log!(target: "plugin", level, "[{}] {message}", self.plugin());
    }
}

impl storage::Host for Ctx {
    fn get(&mut self, key: String) -> Option<String> {
        match self.inner.env.storage(self.plugin(), "get", Some(key), None) {
            Ok(Value::Null) | Err(_) => None,
            Ok(value) => Some(value.to_string()),
        }
    }

    fn set(&mut self, key: String, value: String) -> Result<(), Error> {
        let value = parse_json(&value, "value")?;
        self.inner
            .env
            .storage(self.plugin(), "set", Some(key), Some(value))
            .map(|_| ())
            .map_err(failed)
    }

    fn remove(&mut self, key: String) {
        let _ = self.inner.env.storage(self.plugin(), "remove", Some(key), None);
    }

    fn keys(&mut self) -> Vec<String> {
        match self.inner.env.storage(self.plugin(), "keys", None, None) {
            Ok(Value::Array(keys)) => keys
                .into_iter()
                .filter_map(|k| k.as_str().map(str::to_string))
                .collect(),
            _ => Vec::new(),
        }
    }

    fn clear(&mut self) {
        let _ = self.inner.env.storage(self.plugin(), "clear", None, None);
    }
}

impl state::Host for Ctx {
    fn get(&mut self) -> Option<String> {
        self.inner.state(self.plugin()).map(|v| v.to_string())
    }

    fn set(&mut self, value: String) -> Result<(), Error> {
        let value = parse_json(&value, "state")?;
        self.inner.set_state_from_backend(self.plugin(), value);
        Ok(())
    }
}

/// Where a plugin setting lives in the settings map (`pluginSettingKey`).
pub fn setting_key(plugin: &str, key: &str) -> String {
    format!("plugin.{plugin}.setting.{key}")
}

/// Every setting of the plugin, with defaults filled in.
pub fn settings_of(spec: &Spec, env: &dyn super::Env) -> Value {
    let all: Map<String, Value> = spec
        .manifest
        .settings
        .iter()
        .map(|def| {
            let value = env
                .setting(&setting_key(&spec.id, &def.key))
                .unwrap_or_else(|| def.default.clone());
            (def.key.clone(), value)
        })
        .collect();
    Value::Object(all)
}

/// The same checks as `checkSetting` in the frontend host.
pub fn check_setting(def: &SettingDef, value: &Value) -> Result<(), String> {
    let ok = match def.kind {
        SettingType::Boolean => value.is_boolean(),
        SettingType::Number => value.as_f64().is_some_and(|n| {
            n.is_finite()
                && def.min.is_none_or(|min| n >= min)
                && def.max.is_none_or(|max| n <= max)
        }),
        SettingType::String => value.as_str().is_some_and(|s| s.chars().count() <= 4000),
        SettingType::Select => def.options.iter().any(|o| Some(o.value.as_str()) == value.as_str()),
    };
    if ok {
        Ok(())
    } else {
        Err(format!("'{}' doesn't take {value}", def.key))
    }
}

impl settings::Host for Ctx {
    fn get(&mut self, key: String) -> Option<String> {
        let def = self.spec.manifest.settings.iter().find(|s| s.key == key)?;
        let value = self
            .inner
            .env
            .setting(&setting_key(self.plugin(), &key))
            .unwrap_or_else(|| def.default.clone());
        Some(value.to_string())
    }

    fn all(&mut self) -> String {
        settings_of(&self.spec, self.inner.env.as_ref()).to_string()
    }

    fn set(&mut self, key: String, value: String) -> Result<(), Error> {
        let def = self
            .spec
            .manifest
            .settings
            .iter()
            .find(|s| s.key == key)
            .ok_or_else(|| Error::Invalid(format!("unknown setting '{key}'")))?;
        let value = parse_json(&value, "value")?;
        check_setting(def, &value).map_err(Error::Invalid)?;
        self.inner
            .env
            .set_setting(&setting_key(self.plugin(), &key), value);
        Ok(())
    }
}

impl alarms::Host for Ctx {
    fn create(&mut self, name: String, delay: Option<u32>, every: Option<u32>) -> Result<(), Error> {
        self.inner
            .alarm_create(self.plugin(), &name, delay, every)
            .map_err(Error::Invalid)
    }

    fn all(&mut self) -> Vec<alarms::Alarm> {
        self.inner
            .alarms(self.plugin())
            .into_iter()
            .map(|a| alarms::Alarm {
                name: a.name,
                due: a.due,
                every: a.every,
            })
            .collect()
    }

    fn clear(&mut self, name: String) {
        self.inner.alarm_clear(self.plugin(), &name);
    }

    fn clear_all(&mut self) {
        self.inner.alarm_clear_all(self.plugin());
    }
}

impl Ctx {
    fn add_timer(&mut self, ms: u32, min: u32, every: bool) -> Result<u32, Error> {
        if !(min..=3_600_000).contains(&ms) {
            return Err(Error::Invalid(format!("{min} ms to 1 h")));
        }
        if self.timers.len() >= MAX_TIMERS {
            return Err(Error::Invalid(format!("at most {MAX_TIMERS} timers")));
        }
        self.next_timer += 1;
        let period = Duration::from_millis(ms.into());
        self.timers.insert(
            self.next_timer,
            Timer {
                due: Instant::now() + period,
                every: every.then_some(period),
            },
        );
        Ok(self.next_timer)
    }
}

impl timers::Host for Ctx {
    fn set_timeout(&mut self, ms: u32) -> Result<u32, Error> {
        self.add_timer(ms, 50, false)
    }

    fn set_interval(&mut self, ms: u32) -> Result<u32, Error> {
        self.add_timer(ms, 250, true)
    }

    fn clear(&mut self, id: u32) {
        self.timers.remove(&id);
    }
}

fn segment(s: view_api::Segment) -> view::Segment {
    view::Segment {
        text: s.text,
        icon: s.icon,
        color: s.color,
        bold: s.bold,
        mono: s.mono,
        dim: s.dim,
    }
}

impl view_api::Host for Ctx {
    fn set(&mut self, module: String, v: Option<view_api::ModuleView>) -> Result<(), Error> {
        self.own_module(&module)?;
        let json = v.map(|v| {
            view::to_json(view::View {
                active: v.active,
                priority: v.priority,
                compact: v.compact.map(|c| view::Compact {
                    left: c.left.into_iter().map(segment).collect(),
                    right: c.right.into_iter().map(segment).collect(),
                    width: c.width,
                }),
                ambient: v.ambient.map(segment),
                icon: v.icon,
                accent: v.accent,
                activity_key: v.activity_key,
                attention: v.attention,
                hidden: v.hidden,
            })
        });
        self.inner.set_view(self.plugin(), &module, json);
        Ok(())
    }
}

/// `key` in the plugin's best locale for `locale` (exact, same language,
/// English), with `{name}` filled from `args`.
pub fn translate(spec: &Spec, locale: &str, key: &str, args: Option<&Map<String, Value>>) -> String {
    let base = |c: &str| c.split('-').next().unwrap_or(c).to_ascii_lowercase();
    let codes: Vec<&String> = {
        let keys: Vec<&String> = spec.messages.keys().collect();
        let exact = keys.iter().find(|c| c.eq_ignore_ascii_case(locale)).copied();
        let same = keys.iter().find(|c| base(c) == base(locale)).copied();
        let en = keys.iter().find(|c| c.as_str() == "en").copied();
        let mut list: Vec<&String> = Vec::new();
        for code in [exact, same, en].into_iter().flatten() {
            if !list.contains(&code) {
                list.push(code);
            }
        }
        list
    };
    let text = codes
        .iter()
        .find_map(|c| spec.messages.get(*c).and_then(|m| m.get(key)))
        .cloned()
        .unwrap_or_else(|| key.to_string());
    let Some(args) = args else {
        return text;
    };
    // `{name}` → args.name; unknown names stay as written.
    let mut out = String::with_capacity(text.len());
    let mut rest = text.as_str();
    while let Some(start) = rest.find('{') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        match after.find('}') {
            Some(end)
                if !after[..end].is_empty()
                    && after[..end].chars().all(|c| c.is_alphanumeric() || c == '_') =>
            {
                let name = &after[..end];
                match args.get(name) {
                    Some(Value::String(s)) => out.push_str(s),
                    Some(other) => out.push_str(&other.to_string()),
                    None => out.push_str(&rest[start..start + end + 2]),
                }
                rest = &after[end + 1..];
            }
            _ => {
                out.push('{');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

impl island_api::Host for Ctx {
    fn expand(&mut self, module: Option<String>) -> Result<(), Error> {
        if let Some(module) = &module {
            self.own_module(module)?;
        }
        self.inner.env.emit(
            ISLAND_EVENT,
            json!({ "action": "expand", "plugin": self.plugin(), "module": module }),
        );
        Ok(())
    }

    fn collapse(&mut self) {
        self.inner.env.emit(
            ISLAND_EVENT,
            json!({ "action": "collapse", "plugin": self.plugin(), "module": null }),
        );
    }

    fn locale(&mut self) -> String {
        self.inner.env.locale()
    }

    fn t(&mut self, key: String, args: Option<String>) -> String {
        let args = args
            .and_then(|a| serde_json::from_str::<Value>(&a).ok())
            .and_then(|v| match v {
                Value::Object(map) => Some(map),
                _ => None,
            });
        translate(&self.spec, &self.inner.env.locale(), &key, args.as_ref())
    }
}

impl panels::Host for Ctx {
    fn send(&mut self, module: Option<String>, message: String) -> Result<(), Error> {
        if let Some(module) = &module {
            self.own_module(module)?;
        }
        let message = parse_json(&message, "message")?;
        self.inner.env.emit(
            MESSAGE_EVENT,
            json!({ "plugin": self.plugin(), "module": module, "message": message }),
        );
        Ok(())
    }

    fn open(&mut self) -> Vec<String> {
        self.inner.panels_open(self.plugin())
    }
}

fn method_name(m: http::Method) -> &'static str {
    match m {
        http::Method::Get => "GET",
        http::Method::Head => "HEAD",
        http::Method::Post => "POST",
        http::Method::Put => "PUT",
        http::Method::Patch => "PATCH",
        http::Method::Delete => "DELETE",
        http::Method::Options => "OPTIONS",
    }
}

impl http::Host for Ctx {
    fn fetch(&mut self, req: http::Request) -> Result<u32, Error> {
        // Checked here too, so a missing permission is `denied` right away.
        let url = url::Url::parse(&req.url).map_err(|e| Error::Invalid(e.to_string()))?;
        let host = url.host_str().unwrap_or_default().to_string();
        if !permissions::allows_host(&self.spec.granted, &host, url.port()) {
            return Err(Error::Denied(format!(
                "permission 'network:{host}' wasn't granted"
            )));
        }
        if self.fetches >= MAX_FETCHES {
            return Err(Error::Invalid(format!("at most {MAX_FETCHES} requests at once")));
        }
        self.fetches += 1;
        self.next_fetch += 1;
        let id = self.next_fetch;
        let request = FetchRequest {
            url: req.url,
            method: Some(method_name(req.method).into()),
            headers: req.headers.into_iter().collect(),
            body: req.body.map(|b| BASE64.encode(b)),
            body_base64: true,
        };
        let granted = self.spec.granted.clone();
        let inbox = self.inbox.clone();
        tauri::async_runtime::spawn_blocking(move || {
            let result = net::plugin_fetch(&granted, request)
                .and_then(|res| {
                    Ok(http::Response {
                        status: res.status,
                        url: res.url,
                        headers: res.headers.into_iter().collect(),
                        body: BASE64.decode(res.body).map_err(|e| e.to_string())?,
                    })
                })
                .map_err(Error::Failed);
            let _ = inbox.send(Inbound::Event(Event::HttpResponse((id, result))));
        });
        Ok(id)
    }
}

impl clipboard::Host for Ctx {
    fn read_text(&mut self) -> Result<Option<String>, Error> {
        self.need(&Permission::ClipboardRead)?;
        self.inner.env.clipboard_read().map_err(failed)
    }

    fn write_text(&mut self, text: String) -> Result<(), Error> {
        self.need(&Permission::ClipboardWrite)?;
        self.inner.env.clipboard_write(&text).map_err(failed)
    }
}

impl fs::Host for Ctx {
    fn read_text(&mut self, path: String) -> Result<String, Error> {
        // The pattern itself is matched by `read_file`, on the canonical path.
        if !self
            .spec
            .granted
            .iter()
            .any(|p| matches!(p, Permission::FsRead(_)))
        {
            return Err(Error::Denied("no 'fs:read:' permission was granted".into()));
        }
        self.inner.env.read_file(&self.spec.granted, &path).map_err(failed)
    }
}

impl browser::Host for Ctx {
    fn open_url(&mut self, url: String) -> Result<(), Error> {
        self.need(&Permission::OpenUrl)?;
        self.inner.env.open_url(&url).map_err(failed)
    }
}

impl apps::Host for Ctx {
    fn launch(&mut self, target: String, args: Vec<String>, quiet: bool) -> Result<bool, Error> {
        self.need(&Permission::Launch(target.clone()))?;
        self.inner.env.launch(&target, &args, quiet).map_err(failed)
    }

    fn is_running(&mut self, target: String) -> Result<bool, Error> {
        self.need(&Permission::Launch(target.clone()))?;
        self.inner.env.is_running(&target).map_err(failed)
    }
}

impl media::Host for Ctx {
    fn control(&mut self, action: media::Action, app: Option<String>) -> Result<bool, Error> {
        self.need(&Permission::MediaControl)?;
        let action = match action {
            media::Action::Play => "play",
            media::Action::Pause => "pause",
            media::Action::Toggle => "toggle",
            media::Action::Next => "next",
            media::Action::Previous => "previous",
        };
        self.inner
            .env
            .media_control(action, app.as_deref())
            .map_err(failed)
    }
}

impl providers::Host for Ctx {
    fn get(&mut self, id: String) -> Result<Option<String>, Error> {
        self.need(&Permission::Provider(id.clone()))?;
        Ok(self.inner.env.provider(&id).map(|v| v.to_string()))
    }

    fn subscribe(&mut self, id: String) -> Result<(), Error> {
        self.need(&Permission::Provider(id.clone()))?;
        self.inner.subscribe(self.plugin(), &id);
        self.subscriptions.insert(id);
        Ok(())
    }

    fn unsubscribe(&mut self, id: String) {
        self.inner.unsubscribe(self.plugin(), &id);
        self.subscriptions.remove(&id);
    }
}

impl pipe::Host for Ctx {
    fn connect(&mut self, name: String) -> Result<Resource<PipeConn>, Error> {
        if !permissions::allows_pipe(&self.spec.granted, &name) {
            return Err(Error::Denied(format!("opening the pipe '{name}' wasn't granted")));
        }
        if self.pipes.len() >= MAX_PIPES {
            return Err(Error::Invalid(format!("at most {MAX_PIPES} open pipes")));
        }
        self.next_pipe += 1;
        let id = self.next_pipe;
        let data = self.inbox.clone();
        let closed = self.inbox.clone();
        let pipe = super::pipe::connect(
            &name,
            move |bytes| {
                let _ = data.send(Inbound::Event(Event::PipeData((id, bytes))));
            },
            move |reason| {
                let _ = closed.send(Inbound::Event(Event::PipeClosed((id, reason))));
            },
        )
        .map_err(failed)?;
        self.pipes.insert(id, pipe);
        self.table
            .push(PipeConn { id })
            .map_err(|e| Error::Failed(e.to_string()))
    }
}

impl pipe::HostConnection for Ctx {
    fn id(&mut self, conn: Resource<PipeConn>) -> u32 {
        self.table.get(&conn).map_or(0, |c| c.id)
    }

    fn write(&mut self, conn: Resource<PipeConn>, data: Vec<u8>) -> Result<(), Error> {
        let id = self.table.get(&conn).map_err(|e| Error::Failed(e.to_string()))?.id;
        match self.pipes.get(&id) {
            Some(pipe) if pipe.write(data) => Ok(()),
            _ => Err(Error::Failed("the pipe is closed".into())),
        }
    }

    fn close(&mut self, conn: Resource<PipeConn>) {
        if let Ok(c) = self.table.get(&conn) {
            self.pipes.remove(&c.id);
        }
    }

    fn drop(&mut self, conn: Resource<PipeConn>) -> wasmtime::Result<()> {
        let c = self.table.delete(conn)?;
        self.pipes.remove(&c.id);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn interpolates_like_the_frontend() {
        let args: Map<String, Value> =
            serde_json::from_str(r#"{"minutes": 5, "name": "Ana"}"#).unwrap();
        let spec = super::super::tests::spec_with_messages(&[
            ("en", "left", "{minutes} min left, {name} {missing} {} {a b}"),
            ("pt-BR", "left", "faltam {minutes} min"),
        ]);
        assert_eq!(
            translate(&spec, "en", "left", Some(&args)),
            "5 min left, Ana {missing} {} {a b}"
        );
        assert_eq!(translate(&spec, "pt-BR", "left", Some(&args)), "faltam 5 min");
        assert_eq!(translate(&spec, "pt-PT", "left", None), "faltam {minutes} min");
        assert_eq!(translate(&spec, "fr", "left", None), "{minutes} min left, {name} {missing} {} {a b}");
        assert_eq!(translate(&spec, "fr", "nope", None), "nope");
    }

    #[test]
    fn checks_settings_like_the_frontend() {
        let def: SettingDef = serde_json::from_value(json!({
            "key": "work", "type": "number", "label": "l", "default": 25, "min": 1, "max": 120
        }))
        .unwrap();
        assert!(check_setting(&def, &json!(30)).is_ok());
        assert!(check_setting(&def, &json!(500)).is_err());
        assert!(check_setting(&def, &json!("30")).is_err());
        let select: SettingDef = serde_json::from_value(json!({
            "key": "mode", "type": "select", "label": "l", "default": "a",
            "options": [{ "value": "a", "label": "a" }]
        }))
        .unwrap();
        assert!(check_setting(&select, &json!("a")).is_ok());
        assert!(check_setting(&select, &json!("b")).is_err());
    }
}
