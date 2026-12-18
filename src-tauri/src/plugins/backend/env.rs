//! Everything a backend reaches outside its sandbox, behind one trait, so the
//! runtime can be tested without a running app. Permission checks happen
//! before these are called (`host.rs`): an `Env` only does the work.

use std::path::PathBuf;
use std::sync::Arc;

use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager};

use crate::plugins::permissions::Permission;

pub trait Env: Send + Sync + 'static {
    /// To the island window (views, state, messages for panels…).
    fn emit(&self, event: &str, payload: Value);
    fn setting(&self, key: &str) -> Option<Value>;
    fn set_setting(&self, key: &str, value: Value);
    /// The app's active locale (`pt-BR`).
    fn locale(&self) -> String;
    fn provider(&self, id: &str) -> Option<Value>;
    /// One `island.storage` operation on the plugin's data file.
    fn storage(
        &self,
        plugin: &str,
        op: &str,
        key: Option<String>,
        value: Option<Value>,
    ) -> Result<Value, String>;
    fn read_file(&self, granted: &[Permission], path: &str) -> Result<String, String>;
    fn clipboard_read(&self) -> Result<Option<String>, String>;
    fn clipboard_write(&self, text: &str) -> Result<(), String>;
    fn open_url(&self, url: &str) -> Result<(), String>;
    /// `target` is a granted `launch:` target.
    fn launch(&self, target: &str, args: &[String], quiet: bool) -> Result<bool, String>;
    fn is_running(&self, target: &str) -> Result<bool, String>;
    fn media_control(&self, action: &str, app: Option<&str>) -> Result<bool, String>;
    /// Where compiled backends are kept between runs; `None` to not cache.
    fn cache_dir(&self) -> Option<PathBuf>;
}

/// The real thing.
pub struct AppEnv(pub AppHandle);

impl AppEnv {
    pub fn shared(app: &AppHandle) -> Arc<dyn Env> {
        Arc::new(Self(app.clone()))
    }
}

impl Env for AppEnv {
    fn emit(&self, event: &str, payload: Value) {
        let _ = self.0.emit(event, payload);
    }

    fn setting(&self, key: &str) -> Option<Value> {
        self.0.state::<crate::settings::Settings>().get(key)
    }

    fn set_setting(&self, key: &str, value: Value) {
        crate::settings::set(&self.0, key, value);
    }

    fn locale(&self) -> String {
        crate::i18n::current(&self.0).unwrap_or_else(|| "en".into())
    }

    fn provider(&self, id: &str) -> Option<Value> {
        self.0
            .try_state::<Arc<crate::hub::Hub>>()
            .and_then(|hub| hub.get(id))
    }

    fn storage(
        &self,
        plugin: &str,
        op: &str,
        key: Option<String>,
        value: Option<Value>,
    ) -> Result<Value, String> {
        let path = self.0.state::<crate::plugins::Plugins>().data_path(plugin);
        crate::plugins::api::storage(&path, op, key, value)
    }

    fn read_file(&self, granted: &[Permission], path: &str) -> Result<String, String> {
        crate::plugins::api::read_file(&self.0, granted, path)
    }

    fn clipboard_read(&self) -> Result<Option<String>, String> {
        crate::providers::clipboard::read_text()
    }

    fn clipboard_write(&self, text: &str) -> Result<(), String> {
        crate::providers::clipboard::write_text(&self.0, text).map(|_| ())
    }

    fn open_url(&self, url: &str) -> Result<(), String> {
        crate::settings::open_external(url.to_string())
    }

    fn launch(&self, target: &str, args: &[String], quiet: bool) -> Result<bool, String> {
        self.target(target)?.launch(args, quiet)
    }

    fn is_running(&self, target: &str) -> Result<bool, String> {
        self.target(target)?.is_running()
    }

    fn media_control(&self, action: &str, app: Option<&str>) -> Result<bool, String> {
        crate::plugins::api::media_control(action, app)
    }

    fn cache_dir(&self) -> Option<PathBuf> {
        Some(self.0.state::<crate::plugins::Plugins>().cache_dir())
    }
}

impl AppEnv {
    fn target(&self, target: &str) -> Result<crate::plugins::apps::Target, String> {
        crate::plugins::apps::Target::resolve(target, |name| {
            crate::plugins::api::path_var(&self.0, name)
        })
    }
}
