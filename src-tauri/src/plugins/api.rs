//! What a plugin may ask the app to do, checked against its grants.
//!
//! Plugins can't call these themselves (their iframes have no IPC): the
//! island's host (`src/core/plugins/host.ts`) relays their requests, naming
//! the plugin by the frame the message came from. The permission check
//! happens here so a bug in the relay can't widen it.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde_json::{Map, Value};
use tauri::{AppHandle, Manager, State};

use super::net::{self, FetchRequest, FetchResponse};
use super::permissions::{self, Permission};
use super::{Plugins, blocking};

/// Storage a plugin may keep, serialized.
const MAX_STORAGE_BYTES: usize = 1024 * 1024;
const MAX_READ_BYTES: u64 = 5 * 1024 * 1024;

/// Serializes storage writes (read-modify-write of one file per plugin).
static STORAGE: Mutex<()> = Mutex::new(());

fn require(plugins: &Plugins, plugin: &str, permission: &Permission) -> Result<(), String> {
    if plugins.granted(plugin).contains(permission) {
        Ok(())
    } else {
        Err(format!(
            "{plugin}: permission {permission:?} wasn't granted"
        ))
    }
}

/// `island.net.fetch`.
#[tauri::command]
pub async fn plugin_fetch(
    plugins: State<'_, Plugins>,
    plugin: String,
    request: FetchRequest,
) -> Result<FetchResponse, String> {
    let granted = plugins.granted(&plugin);
    blocking(move || net::plugin_fetch(&granted, request)).await
}

/// `island.storage`: a small key/value store of the plugin's own.
#[tauri::command]
pub fn plugin_storage(
    plugins: State<Plugins>,
    plugin: String,
    op: String,
    key: Option<String>,
    value: Option<Value>,
) -> Result<Value, String> {
    if plugins.get(&plugin).is_none_or(|p| !p.ok()) {
        return Err("unknown plugin".into());
    }
    storage(&plugins.data_path(&plugin), &op, key, value)
}

/// One storage operation on the plugin's data file at `path`.
pub(super) fn storage(
    path: &Path,
    op: &str,
    key: Option<String>,
    value: Option<Value>,
) -> Result<Value, String> {
    let _lock = STORAGE.lock().unwrap();
    let mut data: Map<String, Value> = std::fs::read_to_string(path)
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default();
    let key = || key.clone().ok_or("missing key");
    match op {
        "get" => return Ok(data.get(&key()?).cloned().unwrap_or(Value::Null)),
        "keys" => return Ok(data.keys().cloned().collect()),
        "set" => {
            data.insert(key()?, value.unwrap_or(Value::Null));
        }
        "remove" => {
            data.remove(&key()?);
        }
        "clear" => data.clear(),
        _ => return Err(format!("unknown storage op '{op}'")),
    }
    let text = serde_json::to_string(&data).map_err(|e| e.to_string())?;
    if text.len() > MAX_STORAGE_BYTES {
        return Err("storage is full (1 MB)".into());
    }
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(path, text).map_err(|e| e.to_string())?;
    Ok(Value::Null)
}

/// Folders a `fs:read:` pattern or a `launch:` exe may start from.
pub(super) fn path_var(app: &AppHandle, name: &str) -> Option<PathBuf> {
    let path = app.path();
    match name {
        "$HOME" => path.home_dir().ok(),
        "$APPDATA" => path.config_dir().ok(),
        "$LOCALAPPDATA" => path.local_data_dir().ok(),
        "$DOCUMENTS" => path.document_dir().ok(),
        "$PROGRAMFILES" => std::env::var_os("ProgramFiles").map(PathBuf::from),
        _ => None,
    }
}

/// `island.fs.readText`: `path` is absolute or starts with a variable
/// (`$HOME/.config/foo.json`).
#[tauri::command]
pub async fn plugin_read_file(
    app: AppHandle,
    plugins: State<'_, Plugins>,
    plugin: String,
    path: String,
) -> Result<String, String> {
    let granted = plugins.granted(&plugin);
    blocking(move || read_file(&app, &granted, &path)).await
}

/// Reads a text file the grants allow (`path` absolute or starting with a variable).
pub(super) fn read_file(app: &AppHandle, granted: &[Permission], path: &str) -> Result<String, String> {
    let expanded = match permissions::PATH_VARS.iter().find(|v| path.starts_with(**v)) {
        Some(var) => {
            let base = path_var(app, var).ok_or("unknown folder")?;
            base.join(path[var.len()..].trim_start_matches(['/', '\\']))
        }
        None => PathBuf::from(path),
    };
    // Canonical: no `..`, links resolved, before comparing with the grant.
    let real = expanded
        .canonicalize()
        .map_err(|e| format!("{path}: {e}"))?;
    if !permissions::allows_path(granted, &real, |name| path_var(app, name)) {
        return Err(format!("permission to read {path} wasn't granted"));
    }
    let meta = std::fs::metadata(&real).map_err(|e| e.to_string())?;
    if !meta.is_file() || meta.len() > MAX_READ_BYTES {
        return Err(format!("{path}: not a file, or larger than 5 MB"));
    }
    std::fs::read_to_string(&real).map_err(|e| format!("{path}: {e}"))
}

/// `island.clipboard.readText` / `writeText`.
#[tauri::command]
pub async fn plugin_clipboard(
    app: AppHandle,
    plugins: State<'_, Plugins>,
    plugin: String,
    text: Option<String>,
) -> Result<Option<String>, String> {
    match text {
        Some(text) => {
            require(&plugins, &plugin, &Permission::ClipboardWrite)?;
            blocking(move || crate::providers::clipboard::write_text(&app, &text).map(|_| None))
                .await
        }
        None => {
            require(&plugins, &plugin, &Permission::ClipboardRead)?;
            blocking(crate::providers::clipboard::read_text).await
        }
    }
}

/// `island.openUrl`: https links in the default browser.
#[tauri::command]
pub fn plugin_open_url(plugins: State<Plugins>, plugin: String, url: String) -> Result<(), String> {
    require(&plugins, &plugin, &Permission::OpenUrl)?;
    crate::settings::open_external(url)
}

fn launch_target(
    app: &AppHandle,
    plugins: &Plugins,
    plugin: &str,
    target: &str,
) -> Result<super::apps::Target, String> {
    require(plugins, plugin, &Permission::Launch(target.to_string()))?;
    super::apps::Target::resolve(target, |name| path_var(app, name))
}

/// `island.apps.launch`: starts a granted `launch:` target. An exe that
/// already runs isn't started again. Whether it was started.
#[tauri::command]
pub async fn plugin_launch_app(
    app: AppHandle,
    plugins: State<'_, Plugins>,
    plugin: String,
    target: String,
    args: Option<Vec<String>>,
    quiet: Option<bool>,
) -> Result<bool, String> {
    let target = launch_target(&app, &plugins, &plugin, &target)?;
    blocking(move || target.launch(&args.unwrap_or_default(), quiet.unwrap_or(false))).await
}

/// `island.apps.isRunning`: same permission as launching it; exes only.
#[tauri::command]
pub async fn plugin_app_running(
    app: AppHandle,
    plugins: State<'_, Plugins>,
    plugin: String,
    target: String,
) -> Result<bool, String> {
    let target = launch_target(&app, &plugins, &plugin, &target)?;
    blocking(move || target.is_running()).await
}

/// `island.media.control`: play, pause, skip; with `app`, in the media
/// session whose app id contains it (case ignored). Whether a session took it.
#[tauri::command]
pub async fn plugin_media_control(
    plugins: State<'_, Plugins>,
    plugin: String,
    action: String,
    app: Option<String>,
) -> Result<bool, String> {
    require(&plugins, &plugin, &Permission::MediaControl)?;
    blocking(move || media_control(&action, app.as_deref())).await
}

/// Play, pause, skip; with `app`, in the session whose app id contains it.
pub(super) fn media_control(action: &str, app: Option<&str>) -> Result<bool, String> {
    let app = app.map(|a| a.trim().to_lowercase());
    if app.as_deref() == Some("") {
        return Err("app is empty".into());
    }
    let owns = app.map(|app| move |id: &str| id.to_lowercase().contains(&app));
    crate::providers::music::control_session(
        action,
        owns.as_ref().map(|f| f as &dyn Fn(&str) -> bool),
    )
}

/// Whether a plugin may read a built-in provider's state (checked by the host,
/// which already has it; here so both sides share one rule).
#[tauri::command]
pub fn plugin_can_read_provider(plugins: State<Plugins>, plugin: String, provider: String) -> bool {
    plugins
        .granted(&plugin)
        .contains(&Permission::Provider(provider))
}
