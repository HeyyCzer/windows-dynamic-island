//! Plugin backends: WebAssembly components (`backend.wasm`, SDK 1.2) the app
//! runs in Rust with wasmtime. See `docs/plugins/backend.md`.
//!
//! A backend only reaches the app through the functions of the
//! `island:plugin/backend` world (`wit/plugin.wit`, `host.rs`), each checked
//! against the plugin's grants. For these plugins the state shared with
//! panels, the views, the alarms and the wake/idle cycle live here; the
//! frontend host relays panels' calls (commands below) and draws the views it
//! gets as events. JavaScript backgrounds keep theirs in `host.ts`.

mod engine;
mod env;
mod host;
mod pipe;
mod view;
mod worker;

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};
use std::path::PathBuf;
use std::sync::mpsc::{Receiver, Sender, TryRecvError};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{Map, Value, json};
use tauri::{AppHandle, Manager, State};

pub use env::{AppEnv, Env};
use host::{Event, MAX_JSON_BYTES};
use worker::Inbound;

use super::manifest::Manifest;
use super::package::Messages;
use super::permissions::Permission;
use super::Plugins;
use crate::providers::now_ms;

/// The views of every backend plugin, by island module id (`plugin:<id>:<module>`).
pub const VIEWS_EVENT: &str = "plugins://backend-views";
/// A backend set its shared state: `{ plugin, value }`.
pub const STATE_EVENT: &str = "plugins://backend-state";
/// Backends that stopped for good, and why: `{ <plugin>: <reason> }`.
pub const PROBLEMS_EVENT: &str = "plugins://backend-problems";

const MIN_ALARM_S: u32 = 30;
const MAX_ALARM_S: u32 = 7 * 24 * 3600;
const MAX_ALARMS: usize = 50;
/// Traps within this window that suspend a backend.
const TRAP_WINDOW: Duration = Duration::from_secs(60);
const MAX_TRAPS: usize = 3;

/// Where a backend's component comes from.
pub enum Source {
    /// A component in memory.
    // Only the tests build one this way; the app always reads files.
    #[cfg_attr(not(test), allow(dead_code))]
    Bytes(Arc<[u8]>),
    /// A file of an installed plugin, checked against its hash at every
    /// start; `hash: None` in developer mode.
    File {
        dir: PathBuf,
        name: String,
        hash: Option<String>,
    },
}

/// A backend plugin, as the runtime needs it.
pub struct Spec {
    pub id: String,
    /// Changes when the plugin is updated or reloaded.
    pub key: String,
    pub manifest: Manifest,
    pub granted: Vec<Permission>,
    pub messages: Messages,
    pub source: Source,
}

struct AlarmEntry {
    due: u64,
    every: Option<u32>,
    task: tauri::async_runtime::JoinHandle<()>,
}

pub struct AlarmInfo {
    pub name: String,
    pub due: u64,
    pub every: Option<u32>,
}

struct WorkerRef {
    tx: Sender<Inbound>,
    generation: u64,
}

struct Slot {
    spec: Arc<Spec>,
    state: Option<Value>,
    views: BTreeMap<String, Value>,
    alarms: HashMap<String, AlarmEntry>,
    panels: BTreeSet<String>,
    worker: Option<WorkerRef>,
    traps: VecDeque<Instant>,
    /// Stopped for good (until the plugin is reloaded), and why.
    problem: Option<String>,
}

impl Slot {
    fn new(spec: Arc<Spec>) -> Self {
        Self {
            spec,
            state: None,
            views: BTreeMap::new(),
            alarms: HashMap::new(),
            panels: BTreeSet::new(),
            worker: None,
            traps: VecDeque::new(),
            problem: None,
        }
    }

    fn stop(&mut self) {
        if let Some(worker) = self.worker.take() {
            let _ = worker.tx.send(Inbound::Stop);
        }
        for alarm in self.alarms.values() {
            alarm.task.abort();
        }
        self.alarms.clear();
    }
}

pub struct Inner {
    env: Arc<dyn Env>,
    slots: Mutex<HashMap<String, Slot>>,
    /// Provider id → plugins whose instance subscribed to it.
    subscribers: Mutex<HashMap<String, HashSet<String>>>,
    generation: Mutex<u64>,
}

impl Inner {
    pub fn new(env: Arc<dyn Env>) -> Arc<Self> {
        Arc::new(Self {
            env,
            slots: Mutex::new(HashMap::new()),
            subscribers: Mutex::new(HashMap::new()),
            generation: Mutex::new(0),
        })
    }

    fn next_generation(&self) -> u64 {
        let mut g = self.generation.lock().unwrap();
        *g += 1;
        *g
    }

    /// The backend plugins that should run. New or changed ones start (an
    /// on-demand one runs once, to set its views and alarms), the others stop
    /// and leave nothing behind.
    pub fn set_plugins(self: &Arc<Self>, specs: Vec<Spec>) {
        let mut views_changed = false;
        let mut problems_changed = false;
        {
            let mut slots = self.slots.lock().unwrap();
            let next: HashMap<String, Spec> = specs.into_iter().map(|s| (s.id.clone(), s)).collect();
            let gone: Vec<String> = slots
                .iter()
                .filter(|(id, slot)| next.get(*id).is_none_or(|s| s.key != slot.spec.key))
                .map(|(id, _)| id.clone())
                .collect();
            for id in gone {
                if let Some(mut slot) = slots.remove(&id) {
                    slot.stop();
                    views_changed |= !slot.views.is_empty();
                    problems_changed |= slot.problem.is_some();
                }
                self.unsubscribe_all(&id);
            }
            for (id, spec) in next {
                if slots.contains_key(&id) {
                    continue;
                }
                let mut slot = Slot::new(Arc::new(spec));
                self.ensure_worker(&mut slot);
                slots.insert(id, slot);
            }
        }
        if views_changed {
            self.emit_views();
        }
        if problems_changed {
            self.emit_problems();
        }
    }

    fn ensure_worker(self: &Arc<Self>, slot: &mut Slot) -> bool {
        if slot.problem.is_some() {
            return false;
        }
        if slot.worker.is_none() {
            let generation = self.next_generation();
            let tx = worker::spawn(self.clone(), slot.spec.clone(), generation);
            slot.worker = Some(WorkerRef { tx, generation });
        }
        true
    }

    /// An event for a plugin's backend, starting an instance for it if none runs.
    pub fn deliver(self: &Arc<Self>, plugin: &str, event: Event) {
        let mut slots = self.slots.lock().unwrap();
        let Some(slot) = slots.get_mut(plugin) else {
            return;
        };
        if !self.ensure_worker(slot) {
            return;
        }
        let sent = slot
            .worker
            .as_ref()
            .is_some_and(|w| w.tx.send(Inbound::Event(event.clone())).is_ok());
        if !sent {
            // Its thread ended without saying so (a panic): start another.
            slot.worker = None;
            self.ensure_worker(slot);
            if let Some(w) = &slot.worker {
                let _ = w.tx.send(Inbound::Event(event));
            }
        }
    }

    #[cfg(test)]
    fn awake(&self, plugin: &str) -> bool {
        self.slots.lock().unwrap().get(plugin).is_some_and(|s| s.worker.is_some())
    }

    fn running(&self) -> Vec<String> {
        self.slots.lock().unwrap().keys().cloned().collect()
    }

    /// An idle on-demand instance asks to stop. Holds the lock `deliver`
    /// sends with, so nothing is lost: an event that slipped in is returned
    /// and the instance carries on.
    fn retire(&self, plugin: &str, generation: u64, rx: &Receiver<Inbound>) -> Option<Inbound> {
        let mut slots = self.slots.lock().unwrap();
        match rx.try_recv() {
            Ok(message) => return Some(message),
            Err(TryRecvError::Empty | TryRecvError::Disconnected) => {}
        }
        if let Some(slot) = slots.get_mut(plugin)
            && slot.worker.as_ref().is_some_and(|w| w.generation == generation)
        {
            slot.worker = None;
        }
        drop(slots);
        self.unsubscribe_all(plugin);
        None
    }

    /// An instance trapped and is gone. Too many traps in a row suspend the
    /// backend. Otherwise the events it hadn't handled go to a new instance
    /// (and a persistent backend gets one anyway).
    fn trapped(
        self: &Arc<Self>,
        plugin: &str,
        generation: u64,
        reason: String,
        mut leftovers: VecDeque<Event>,
        rx: &Receiver<Inbound>,
    ) {
        ::log::warn!(target: "plugin", "[{plugin}] backend stopped: {reason}");
        self.unsubscribe_all(plugin);
        let mut suspended = false;
        {
            let mut slots = self.slots.lock().unwrap();
            let Some(slot) = slots.get_mut(plugin) else {
                return;
            };
            if slot.worker.as_ref().is_none_or(|w| w.generation != generation) {
                return;
            }
            // Under the lock `deliver` sends with: nothing else arrives.
            while let Ok(message) = rx.try_recv() {
                match message {
                    Inbound::Event(e) => leftovers.push_back(e),
                    Inbound::Stop => return,
                }
            }
            slot.worker = None;
            let now = Instant::now();
            slot.traps.push_back(now);
            while slot.traps.front().is_some_and(|t| now - *t > TRAP_WINDOW) {
                slot.traps.pop_front();
            }
            if slot.traps.len() >= MAX_TRAPS {
                slot.problem = Some(reason);
                suspended = true;
            } else if (slot.spec.manifest.persistent || !leftovers.is_empty())
                && self.ensure_worker(slot)
                && let Some(worker) = &slot.worker
            {
                for event in leftovers {
                    let _ = worker.tx.send(Inbound::Event(event));
                }
            }
        }
        if suspended {
            self.emit_problems();
        }
    }

    /// An instance couldn't start at all: suspended until the plugin is reloaded.
    fn failed(&self, plugin: &str, generation: u64, reason: String) {
        ::log::warn!(target: "plugin", "[{plugin}] backend didn't start: {reason}");
        self.unsubscribe_all(plugin);
        {
            let mut slots = self.slots.lock().unwrap();
            let Some(slot) = slots.get_mut(plugin) else {
                return;
            };
            if slot.worker.as_ref().is_none_or(|w| w.generation != generation) {
                return;
            }
            slot.worker = None;
            slot.problem = Some(reason);
        }
        self.emit_problems();
    }

    /// Gives suspended backends another chance (the user pressed Reload).
    pub fn retry(self: &Arc<Self>) {
        let mut cleared = false;
        for slot in self.slots.lock().unwrap().values_mut() {
            if slot.problem.take().is_some() {
                slot.traps.clear();
                cleared = true;
                self.ensure_worker(slot);
            }
        }
        if cleared {
            self.emit_problems();
        }
    }

    pub fn problems(&self) -> Map<String, Value> {
        self.slots
            .lock()
            .unwrap()
            .iter()
            .filter_map(|(id, s)| Some((id.clone(), Value::String(s.problem.clone()?))))
            .collect()
    }

    fn emit_problems(&self) {
        self.env.emit(PROBLEMS_EVENT, Value::Object(self.problems()));
    }

    // ---- views ----------------------------------------------------------

    pub fn views(&self) -> Map<String, Value> {
        let slots = self.slots.lock().unwrap();
        let mut all = Map::new();
        for (id, slot) in slots.iter() {
            for (module, view) in &slot.views {
                all.insert(format!("plugin:{id}:{module}"), view.clone());
            }
        }
        all
    }

    fn emit_views(&self) {
        self.env.emit(VIEWS_EVENT, Value::Object(self.views()));
    }

    fn set_view(&self, plugin: &str, module: &str, view: Option<Value>) {
        {
            let mut slots = self.slots.lock().unwrap();
            let Some(slot) = slots.get_mut(plugin) else {
                return;
            };
            let changed = match view {
                Some(view) => slot.views.insert(module.to_string(), view.clone()) != Some(view),
                None => slot.views.remove(module).is_some(),
            };
            if !changed {
                return;
            }
        }
        self.emit_views();
    }

    // ---- state ----------------------------------------------------------

    pub fn state(&self, plugin: &str) -> Option<Value> {
        self.slots.lock().unwrap().get(plugin)?.state.clone()
    }

    fn set_state_from_backend(&self, plugin: &str, value: Value) {
        if let Some(slot) = self.slots.lock().unwrap().get_mut(plugin) {
            slot.state = Some(value.clone());
        } else {
            return;
        }
        self.env
            .emit(STATE_EVENT, json!({ "plugin": plugin, "value": value }));
    }

    /// A panel set the state: the backend hears about it.
    pub fn set_state_from_panel(self: &Arc<Self>, plugin: &str, value: Value) -> Result<(), String> {
        let text = value.to_string();
        if text.len() > MAX_JSON_BYTES {
            return Err("state is too big (256 KB)".into());
        }
        match self.slots.lock().unwrap().get_mut(plugin) {
            Some(slot) => slot.state = Some(value),
            None => return Err("not a running backend plugin".into()),
        }
        self.deliver(plugin, Event::StateChanged(text));
        Ok(())
    }

    // ---- panels ---------------------------------------------------------

    pub fn panel(self: &Arc<Self>, plugin: &str, module: &str, open: bool) {
        let changed = match self.slots.lock().unwrap().get_mut(plugin) {
            Some(slot) if open => slot.panels.insert(module.to_string()),
            Some(slot) => slot.panels.remove(module),
            None => false,
        };
        if changed {
            let event = if open {
                Event::PanelOpened(module.to_string())
            } else {
                Event::PanelClosed(module.to_string())
            };
            self.deliver(plugin, event);
        }
    }

    fn panels_open(&self, plugin: &str) -> Vec<String> {
        self.slots
            .lock()
            .unwrap()
            .get(plugin)
            .map(|s| s.panels.iter().cloned().collect())
            .unwrap_or_default()
    }

    pub fn message(self: &Arc<Self>, plugin: &str, module: &str, message: Value) -> Result<(), String> {
        let text = message.to_string();
        if text.len() > MAX_JSON_BYTES {
            return Err("message is too big (256 KB)".into());
        }
        self.deliver(plugin, Event::Message((module.to_string(), text)));
        Ok(())
    }

    // ---- alarms ---------------------------------------------------------

    fn alarm_create(
        self: &Arc<Self>,
        plugin: &str,
        name: &str,
        delay: Option<u32>,
        every: Option<u32>,
    ) -> Result<(), String> {
        let name: String = name.chars().take(64).collect();
        if name.is_empty() {
            return Err("an alarm needs a name".into());
        }
        let range = MIN_ALARM_S..=MAX_ALARM_S;
        if [delay, every].into_iter().flatten().any(|s| !range.contains(&s)) {
            return Err(format!("{MIN_ALARM_S} to {MAX_ALARM_S} seconds"));
        }
        let delay = delay.or(every).ok_or("an alarm needs 'delay' or 'every'")?;
        let mut slots = self.slots.lock().unwrap();
        let slot = slots.get_mut(plugin).ok_or("not a running backend plugin")?;
        if !slot.alarms.contains_key(&name) && slot.alarms.len() >= MAX_ALARMS {
            return Err(format!("at most {MAX_ALARMS} alarms"));
        }
        if let Some(old) = slot.alarms.remove(&name) {
            old.task.abort();
        }
        let entry = self.schedule(plugin, &name, delay, every);
        slot.alarms.insert(name, entry);
        Ok(())
    }

    fn schedule(self: &Arc<Self>, plugin: &str, name: &str, after: u32, every: Option<u32>) -> AlarmEntry {
        let inner = Arc::downgrade(self);
        let (plugin, alarm) = (plugin.to_string(), name.to_string());
        let task = tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_secs(after.into())).await;
            if let Some(inner) = inner.upgrade() {
                inner.fire(&plugin, &alarm);
            }
        });
        AlarmEntry {
            due: now_ms() + u64::from(after) * 1000,
            every,
            task,
        }
    }

    fn fire(self: &Arc<Self>, plugin: &str, name: &str) {
        {
            let mut slots = self.slots.lock().unwrap();
            let Some(slot) = slots.get_mut(plugin) else {
                return;
            };
            match slot.alarms.get(name).and_then(|a| a.every) {
                Some(every) => {
                    let entry = self.schedule(plugin, name, every, Some(every));
                    slot.alarms.insert(name.to_string(), entry);
                }
                None => {
                    slot.alarms.remove(name);
                }
            }
        }
        self.deliver(plugin, Event::Alarm(name.to_string()));
    }

    fn alarms(&self, plugin: &str) -> Vec<AlarmInfo> {
        let slots = self.slots.lock().unwrap();
        let Some(slot) = slots.get(plugin) else {
            return Vec::new();
        };
        let mut list: Vec<AlarmInfo> = slot
            .alarms
            .iter()
            .map(|(name, a)| AlarmInfo {
                name: name.clone(),
                due: a.due,
                every: a.every,
            })
            .collect();
        list.sort_by_key(|a| a.due);
        list
    }

    fn alarm_clear(&self, plugin: &str, name: &str) {
        if let Some(slot) = self.slots.lock().unwrap().get_mut(plugin)
            && let Some(alarm) = slot.alarms.remove(name)
        {
            alarm.task.abort();
        }
    }

    fn alarm_clear_all(&self, plugin: &str) {
        if let Some(slot) = self.slots.lock().unwrap().get_mut(plugin) {
            for alarm in slot.alarms.values() {
                alarm.task.abort();
            }
            slot.alarms.clear();
        }
    }

    // ---- providers ------------------------------------------------------

    fn subscribe(&self, plugin: &str, provider: &str) {
        self.subscribers
            .lock()
            .unwrap()
            .entry(provider.to_string())
            .or_default()
            .insert(plugin.to_string());
    }

    fn unsubscribe(&self, plugin: &str, provider: &str) {
        if let Some(set) = self.subscribers.lock().unwrap().get_mut(provider) {
            set.remove(plugin);
        }
    }

    fn unsubscribe_all(&self, plugin: &str) {
        for set in self.subscribers.lock().unwrap().values_mut() {
            set.remove(plugin);
        }
    }

    /// A provider published a new state: to the backends watching it.
    pub fn provider_published(self: &Arc<Self>, provider: &str, value: &Value) {
        let plugins: Vec<String> = match self.subscribers.lock().unwrap().get(provider) {
            Some(set) if !set.is_empty() => set.iter().cloned().collect(),
            _ => return,
        };
        for plugin in plugins {
            let event = Event::ProviderChanged((provider.to_string(), Some(value.to_string())));
            self.deliver(&plugin, event);
        }
    }

    pub fn shortcut(self: &Arc<Self>, plugin: &str, shortcut: &str) {
        self.deliver(plugin, Event::Shortcut(shortcut.to_string()));
    }

    /// A setting changed: `plugin.<id>.setting.<key>` reaches that backend.
    pub fn setting_changed(self: &Arc<Self>, key: &str) {
        let Some((plugin, _)) = key
            .strip_prefix("plugin.")
            .and_then(|rest| rest.split_once(".setting."))
        else {
            return;
        };
        let spec = match self.slots.lock().unwrap().get(plugin) {
            Some(slot) => slot.spec.clone(),
            None => return,
        };
        let all = host::settings_of(&spec, self.env.as_ref());
        self.deliver(plugin, Event::SettingsChanged(all.to_string()));
    }

    pub fn locale_changed(self: &Arc<Self>) {
        let locale = self.env.locale();
        for plugin in self.running() {
            self.deliver(&plugin, Event::LocaleChanged(locale.clone()));
        }
    }
}

// ---- the app's side ----------------------------------------------------

/// The runtime, as managed Tauri state.
pub struct Backends(pub Arc<Inner>);

impl Backends {
    pub fn new(app: &AppHandle) -> Self {
        Self(Inner::new(AppEnv::shared(app)))
    }
}

/// Starts, restarts or stops backends to match the installed plugins and
/// their on/off switches (startup, installs, reloads, the switch).
pub fn sync(app: &AppHandle) {
    let Some(backends) = app.try_state::<Backends>() else {
        return;
    };
    let plugins = app.state::<Plugins>();
    let specs = plugins
        .loaded_list()
        .into_iter()
        .filter(|p| p.ok() && !super::is_disabled(app, &p.id))
        .filter_map(|p| {
            let manifest = p.manifest.clone()?;
            let name = manifest.backend.clone()?;
            // Hashed at install, or at every reload in developer mode: a
            // rebuilt backend gets a new key, so it starts again.
            let file_hash = p.info.files.get(&name)?.clone();
            let hash = p.info.dev_path.is_none().then(|| file_hash.clone());
            Some(Spec {
                id: p.id.clone(),
                key: format!("{}@{}:{}:{file_hash}", p.id, manifest.version, p.info.installed_at),
                granted: plugins.granted(&p.id),
                messages: p.messages.clone(),
                source: Source::File {
                    dir: p.dir.clone(),
                    name,
                    hash,
                },
                manifest,
            })
        })
        .collect();
    backends.0.set_plugins(specs);
}

fn with<R>(app: &AppHandle, f: impl FnOnce(&Arc<Inner>) -> R) -> Option<R> {
    app.try_state::<Backends>().map(|b| f(&b.0))
}

/// After Reload: suspended backends start again.
pub fn retry(app: &AppHandle) {
    with(app, |b| b.retry());
}

pub fn shortcut(app: &AppHandle, plugin: &str, shortcut: &str) {
    with(app, |b| b.shortcut(plugin, shortcut));
}

/// From `settings::set`: a plugin's switch or one of its settings.
pub fn setting_changed(app: &AppHandle, key: &str) {
    if key.starts_with("plugin.") && key.ends_with(".enabled") {
        sync(app);
    } else {
        with(app, |b| b.setting_changed(key));
    }
}

pub fn locale_changed(app: &AppHandle) {
    with(app, |b| b.locale_changed());
}

pub fn provider_published(app: &AppHandle, provider: &str, value: &Value) {
    with(app, |b| b.provider_published(provider, value));
}

#[tauri::command]
pub fn plugin_backend_views(backends: State<Backends>) -> Map<String, Value> {
    backends.0.views()
}

#[tauri::command]
pub fn plugin_backend_problems(backends: State<Backends>) -> Map<String, Value> {
    backends.0.problems()
}

#[tauri::command]
pub fn plugin_backend_state(backends: State<Backends>, plugin: String) -> Value {
    backends.0.state(&plugin).unwrap_or(Value::Null)
}

/// A panel set the shared state.
#[tauri::command]
pub fn plugin_backend_set_state(
    backends: State<Backends>,
    plugin: String,
    value: Value,
) -> Result<(), String> {
    backends.0.set_state_from_panel(&plugin, value)
}

/// A panel sent the backend a message (`island.backend.send`).
#[tauri::command]
pub fn plugin_backend_send(
    backends: State<Backends>,
    plugin: String,
    module: String,
    message: Value,
) -> Result<(), String> {
    backends.0.message(&plugin, &module, message)
}

/// A plugin's panel opened or closed.
#[tauri::command]
pub fn plugin_backend_panel(backends: State<Backends>, plugin: String, module: String, open: bool) {
    backends.0.panel(&plugin, &module, open);
}

#[derive(Serialize)]
pub struct AlarmJson {
    name: String,
    due: u64,
    every: Option<u32>,
}

/// `island.alarms` from a panel of a backend plugin.
#[tauri::command]
pub fn plugin_backend_alarms(
    backends: State<Backends>,
    plugin: String,
    op: String,
    name: Option<String>,
    delay: Option<u32>,
    every: Option<u32>,
) -> Result<Vec<AlarmJson>, String> {
    let b = &backends.0;
    let name = name.unwrap_or_default();
    match op.as_str() {
        "create" => b.alarm_create(&plugin, &name, delay, every)?,
        "clear" => b.alarm_clear(&plugin, &name),
        "clearAll" => b.alarm_clear_all(&plugin),
        "list" => {}
        _ => return Err(format!("unknown alarm op '{op}'")),
    }
    Ok(b.alarms(&plugin)
        .into_iter()
        .map(|a| AlarmJson {
            name: a.name,
            due: a.due,
            every: a.every,
        })
        .collect())
}

#[cfg(test)]
mod tests;
