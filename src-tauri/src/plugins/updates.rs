//! Plugin updates: shortly after startup and every few hours, every source a
//! plugin was installed from is asked for newer versions.
//!
//! With auto-update on (setting `plugins.autoUpdate`, the default), an update
//! that asks for nothing new is installed right away. One that needs the user
//! (new permissions, or a background that now keeps running) waits in a list,
//! as does every update when auto-update is off. The settings window shows
//! that list with a dot on the Plugins page; installing from there asks first.

use std::collections::BTreeMap;
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use super::source::{Listing, Text};
use super::{Plugins, manifest, net};

const FIRST_CHECK: Duration = Duration::from_secs(30);
const INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);

/// Setting: install updates that ask for nothing new without asking.
pub const AUTO_KEY: &str = "plugins.autoUpdate";
/// The waiting list changed: carries the new list.
pub const EVENT: &str = "plugins://updates";

/// An update waiting for the user.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Available {
    pub id: String,
    pub source: String,
    pub name: Text,
    pub version: String,
    /// Every permission the new version asks for (what the user approves).
    pub permissions: Vec<String>,
    /// Those not granted yet.
    pub new_permissions: Vec<String>,
    pub persistent: bool,
    /// It didn't keep a background running before.
    pub newly_persistent: bool,
}

impl Available {
    /// Needs the user's approval even with auto-update on.
    fn needs_approval(&self) -> bool {
        !self.new_permissions.is_empty() || self.newly_persistent
    }
}

#[derive(Default)]
pub struct Updates {
    list: Mutex<Vec<Available>>,
    /// One check at a time.
    checking: Mutex<()>,
}

fn auto_update(app: &AppHandle) -> bool {
    app.try_state::<crate::settings::Settings>()
        .and_then(|s| s.get(AUTO_KEY))
        != Some(serde_json::Value::Bool(false))
}

pub fn spawn(app: AppHandle) {
    app.manage(Updates::default());
    std::thread::spawn(move || {
        std::thread::sleep(FIRST_CHECK);
        loop {
            check(&app);
            std::thread::sleep(INTERVAL);
        }
    });
}

/// Checks now, off the caller's thread (auto-update just turned on).
pub fn check_soon(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || check(&app));
}

/// Asks every source for updates, installs what it may and lists the rest.
fn check(app: &AppHandle) {
    let Some(updates) = app.try_state::<Updates>() else {
        return;
    };
    let Ok(_checking) = updates.checking.try_lock() else {
        return; // another check is on it
    };
    let found = find(app);
    let auto = auto_update(app);
    let mut waiting = Vec::new();
    let mut installed_any = false;
    for update in found {
        if auto && !update.needs_approval() {
            match super::install(app, &update.source, &update.id, &update.permissions) {
                Ok(_) => {
                    log::info!("plugin {} updated to {}", update.id, update.version);
                    installed_any = true;
                    continue;
                }
                Err(e) => log::warn!("plugin {}: update failed: {e}", update.id),
            }
        }
        waiting.push(update);
    }
    set(app, waiting);
    if installed_any {
        super::changed(app);
    }
}

/// Newer versions of the installed plugins, from the sources they came from.
fn find(app: &AppHandle) -> Vec<Available> {
    let plugins = app.state::<Plugins>();
    let (sources, installed) = {
        let registry = plugins.registry.lock().unwrap();
        (registry.sources(), registry.installed.clone())
    };
    // Plugin ids by the source they were installed from (folders have none).
    let mut by_source: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
    for (id, info) in &installed {
        if let (Some(source), None) = (&info.source, &info.dev_path) {
            by_source.entry(source).or_default().push(id);
        }
    }
    let mut found = Vec::new();
    for (source_id, ids) in by_source {
        let Some(source) = sources.iter().find(|s| s.id == source_id) else {
            continue; // the user removed the source: no updates from it
        };
        let index = match net::fetch_index(source) {
            Ok(index) => index,
            Err(e) => {
                log::warn!("plugin updates: {e}");
                continue;
            }
        };
        for listing in index.plugins {
            if !ids.contains(&listing.id.as_str()) {
                continue;
            }
            let info = &installed[&listing.id];
            let was_persistent = plugins
                .get(&listing.id)
                .and_then(|p| p.manifest.as_ref().map(|m| m.persistent))
                .unwrap_or(false);
            if let Some(update) = compare(
                source_id,
                &listing,
                &info.version,
                &info.granted,
                was_persistent,
            ) {
                found.push(update);
            }
        }
    }
    found
}

/// The update a listing offers over the installed version, if any.
fn compare(
    source: &str,
    listing: &Listing,
    current: &str,
    granted: &[String],
    was_persistent: bool,
) -> Option<Available> {
    let usable = manifest::parse_sdk(&listing.sdk).is_some_and(manifest::sdk_compatible);
    if !usable || !manifest::is_newer(&listing.version, current) {
        return None;
    }
    Some(Available {
        id: listing.id.clone(),
        source: source.to_string(),
        name: listing.name.clone(),
        version: listing.version.clone(),
        permissions: listing.permissions.clone(),
        new_permissions: listing
            .permissions
            .iter()
            .filter(|p| !granted.contains(p))
            .cloned()
            .collect(),
        persistent: listing.persistent,
        newly_persistent: listing.persistent && !was_persistent,
    })
}

fn set(app: &AppHandle, list: Vec<Available>) {
    let updates = app.state::<Updates>();
    let mut current = updates.list.lock().unwrap();
    if *current != list {
        *current = list.clone();
        drop(current);
        let _ = app.emit(EVENT, list);
    }
}

/// A plugin was installed or removed: it no longer waits for an update.
pub fn forget(app: &AppHandle, id: &str) {
    let Some(updates) = app.try_state::<Updates>() else {
        return;
    };
    let list: Vec<Available> = updates
        .list
        .lock()
        .unwrap()
        .iter()
        .filter(|u| u.id != id)
        .cloned()
        .collect();
    set(app, list);
}

/// The updates waiting for the user.
#[tauri::command]
pub fn plugin_updates(updates: State<Updates>) -> Vec<Available> {
    updates.list.lock().unwrap().clone()
}

/// Checks now (the Plugins page's button) and returns what waits.
#[tauri::command]
pub async fn plugin_check_updates(app: AppHandle) -> Result<Vec<Available>, String> {
    let handle = app.clone();
    super::blocking(move || {
        check(&handle);
        Ok(())
    })
    .await?;
    Ok(app.state::<Updates>().list.lock().unwrap().clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn listing(version: &str, sdk: &str, permissions: &[&str], persistent: bool) -> Listing {
        serde_json::from_value(serde_json::json!({
            "id": "counter",
            "version": version,
            "sdk": sdk,
            "name": "Counter",
            "permissions": permissions,
            "persistent": persistent,
            "package": "https://x/counter.zip",
            "sha256": "0".repeat(64),
        }))
        .unwrap()
    }

    fn granted(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn only_newer_compatible_versions_are_updates() {
        let sdk = format!("{}.{}", manifest::SDK_VERSION.0, manifest::SDK_VERSION.1);
        assert!(
            compare(
                "s",
                &listing("1.0.0", &sdk, &[], false),
                "1.0.0",
                &[],
                false
            )
            .is_none()
        );
        assert!(
            compare(
                "s",
                &listing("0.9.0", &sdk, &[], false),
                "1.0.0",
                &[],
                false
            )
            .is_none()
        );
        assert!(
            compare(
                "s",
                &listing("2.0.0", "999.0", &[], false),
                "1.0.0",
                &[],
                false
            )
            .is_none()
        );
        assert!(
            compare(
                "s",
                &listing("1.0.1", &sdk, &[], false),
                "1.0.0",
                &[],
                false
            )
            .is_some()
        );
    }

    #[test]
    fn updates_asking_for_nothing_new_need_no_approval() {
        let sdk = format!("{}.0", manifest::SDK_VERSION.0);
        let same = listing("1.1.0", &sdk, &["clipboard:read"], true);
        let update = compare(
            "s",
            &same,
            "1.0.0",
            &granted(&["clipboard:read", "open-url"]),
            true,
        )
        .unwrap();
        assert!(update.new_permissions.is_empty());
        assert!(!update.needs_approval());
    }

    #[test]
    fn new_permissions_or_a_new_background_need_approval() {
        let sdk = format!("{}.0", manifest::SDK_VERSION.0);
        let more = listing("1.1.0", &sdk, &["clipboard:read", "open-url"], false);
        let update = compare("s", &more, "1.0.0", &granted(&["clipboard:read"]), false).unwrap();
        assert_eq!(update.new_permissions, vec!["open-url".to_string()]);
        assert!(update.needs_approval());

        let background = listing("1.1.0", &sdk, &[], true);
        let update = compare("s", &background, "1.0.0", &[], false).unwrap();
        assert!(update.newly_persistent);
        assert!(update.needs_approval());
    }
}
