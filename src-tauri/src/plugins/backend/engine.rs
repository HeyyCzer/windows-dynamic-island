//! The wasmtime engine shared by every backend, its time limit, and the
//! compiled-code cache.

use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::Path;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use wasmtime::component::Component;
use wasmtime::{Config, Engine};

use crate::plugins::package::sha256_hex;

/// How often the epoch advances: the time limit's resolution.
pub const TICK: Duration = Duration::from_millis(10);
/// Ticks a single call into a backend may run: 1 s.
pub const CALL_TICKS: u64 = 100;

/// The engine, created with the first backend. A thread advances its epoch
/// so a backend that runs past its deadline traps (it can't skip the check).
pub fn engine() -> &'static Engine {
    static ENGINE: OnceLock<Engine> = OnceLock::new();
    ENGINE.get_or_init(|| {
        let mut config = Config::new();
        config.epoch_interruption(true);
        let engine = Engine::new(&config).expect("wasmtime engine");
        let ticker = engine.clone();
        std::thread::Builder::new()
            .name("plugin-epoch".into())
            .spawn(move || {
                loop {
                    std::thread::sleep(TICK);
                    ticker.increment_epoch();
                }
            })
            .expect("epoch thread");
        engine
    })
}

/// Compiled components by the SHA-256 of their bytes.
fn compiled() -> &'static Mutex<HashMap<String, Component>> {
    static COMPILED: OnceLock<Mutex<HashMap<String, Component>>> = OnceLock::new();
    COMPILED.get_or_init(Default::default)
}

/// What makes compiled code reusable: wasmtime's version and settings.
fn engine_key(engine: &Engine) -> String {
    let mut hasher = DefaultHasher::new();
    engine.precompile_compatibility_hash().hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

/// The component in `bytes`, compiled once: from memory, then from the disk
/// cache, then by compiling it (off the main thread: callers are workers).
pub fn component(bytes: &[u8], cache_dir: Option<&Path>) -> Result<Component, String> {
    let sha = sha256_hex(bytes);
    if let Some(component) = compiled().lock().unwrap().get(&sha) {
        return Ok(component.clone());
    }
    let engine = engine();
    let cached = cache_dir.map(|dir| dir.join(format!("{sha}-{}.cwasm", engine_key(engine))));
    let from_cache = cached.as_deref().filter(|p| p.is_file()).and_then(|path| {
        // SAFETY: only files this app wrote into its own cache folder, named
        // by the source's hash and the engine's compatibility key, get here.
        unsafe { Component::deserialize_file(engine, path) }.ok()
    });
    let component = match from_cache {
        Some(component) => component,
        None => {
            let component = Component::new(engine, bytes).map_err(|e| format!("{e:#}"))?;
            if let Some(path) = &cached {
                store(path, &component);
            }
            component
        }
    };
    compiled().lock().unwrap().insert(sha, component.clone());
    Ok(component)
}

fn store(path: &Path, component: &Component) {
    let Ok(bytes) = component.serialize() else {
        return;
    };
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
        // Code compiled by another build of the engine can't be used anymore.
        let key = format!("-{}.cwasm", engine_key(engine()));
        for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if name.ends_with(".cwasm") && !name.ends_with(&key) {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
    let tmp = path.with_extension("tmp");
    if std::fs::write(&tmp, bytes).is_ok() {
        let _ = std::fs::rename(&tmp, path);
    }
}
