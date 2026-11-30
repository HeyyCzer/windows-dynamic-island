//! Chromium Native Messaging bridge. Only download metadata is accepted.
use std::io::{Read, Write};
use std::path::PathBuf;

use serde_json::{Value, json};

const HOST: &str = "com.island.download_tracker";
const ORIGIN: &str = "chrome-extension://labjbgcacloclbhlfkghjafhlcncpgdg/";

fn directory() -> Result<PathBuf, String> {
    let root = std::env::var_os("APPDATA").ok_or("Windows application data is unavailable")?;
    Ok(PathBuf::from(root)
        .join(env!("APP_IDENTIFIER"))
        .join("download-bridge"))
}

pub fn run_if_invoked() -> bool {
    if !std::env::args().skip(1).any(|arg| arg == ORIGIN) {
        return false;
    }
    let _ = receive(&mut std::io::stdin().lock(), &mut std::io::stdout().lock());
    true
}

fn receive(input: &mut impl Read, output: &mut impl Write) -> Result<(), String> {
    let mut length = [0; 4];
    input.read_exact(&mut length).map_err(|e| e.to_string())?;
    let length = u32::from_le_bytes(length) as usize;
    if length == 0 || length > 512 * 1024 {
        return Err("Invalid bridge message length".into());
    }
    let mut body = vec![0; length];
    input.read_exact(&mut body).map_err(|e| e.to_string())?;
    let message: Value = serde_json::from_slice(&body).map_err(|e| e.to_string())?;
    let profile = message["profile"]
        .as_str()
        .filter(|s| s.len() == 36 && s.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-'))
        .ok_or("Invalid browser profile")?;
    let rows = message["rows"]
        .as_array()
        .filter(|rows| rows.len() <= 160)
        .ok_or("Invalid download data")?;
    let source = match message["source"].as_str() {
        Some("Microsoft Edge") => "Microsoft Edge",
        Some("Vivaldi") => "Vivaldi",
        _ => "Google Chrome / Chromium",
    };
    let rows: Vec<_> = rows.iter().filter_map(|row| {
        let id = row["id"].as_u64()?;
        let path = row["path"].as_str().filter(|p| p.len() <= 32768).unwrap_or("");
        let status = row["status"].as_str()?;
        if !matches!(status, "downloading" | "paused" | "completed" | "failed" | "cancelled") { return None; }
        let name = std::path::Path::new(path).file_name().and_then(|name| name.to_str()).unwrap_or("Browser download");
        Some(json!({
            "id": format!("{profile}:{id}"), "name": name, "source": source, "status": status,
            "bytes": row["bytes"].as_u64().unwrap_or(0), "total": row["total"].as_u64(),
            "path": if path.is_empty() { None } else { Some(path) }, "startedAt": row["startedAt"].as_u64(),
            "completedAt": row["completedAt"].as_u64(), "speed": null,
            "sampledAt": crate::providers::now_ms(),
        }))
    }).collect();
    let dir = directory()?;
    if !dir.join("enabled").is_file() {
        return Err("Browser connection is disabled".into());
    }
    if std::fs::read_to_string(
        dir.parent()
            .ok_or("Invalid bridge directory")?
            .join("settings.json"),
    )
    .ok()
    .and_then(|s| serde_json::from_str::<Value>(&s).ok())
    .is_some_and(|settings| settings["module.downloads.enabled"].as_bool() == Some(false))
    {
        return Err("Download Tracker is disabled".into());
    }
    let snapshot =
        serde_json::to_vec(&json!({"source": source, "rows": rows})).map_err(|e| e.to_string())?;
    // Each native host process writes its own temporary file; readers see complete snapshots.
    let temporary = dir.join(format!("{profile}-{}.tmp", std::process::id()));
    std::fs::write(&temporary, snapshot).map_err(|e| e.to_string())?;
    if let Err(error) = std::fs::rename(&temporary, dir.join(format!("{profile}.downloads"))) {
        let _ = std::fs::remove_file(temporary);
        return Err(error.to_string());
    }
    let reply = br#"{"ok":true}"#;
    output
        .write_all(&(reply.len() as u32).to_le_bytes())
        .and_then(|()| output.write_all(reply))
        .map_err(|e| e.to_string())
}

fn recent_connections() -> Vec<Value> {
    let Ok(dir) = directory() else {
        return Vec::new();
    };
    if !dir.join("enabled").is_file() {
        return Vec::new();
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    entries
        .flatten()
        .take(48)
        .filter_map(|entry| {
            let path = entry.path();
            if path.extension()?.to_str()? != "downloads" {
                return None;
            }
            let metadata = entry.metadata().ok()?;
            if metadata.modified().ok()?.elapsed().ok()?.as_secs() > 150
                || metadata.len() > 512 * 1024
            {
                return None;
            }
            serde_json::from_slice::<Value>(&std::fs::read(path).ok()?).ok()
        })
        .collect()
}

pub(crate) fn snapshots() -> Vec<Value> {
    recent_connections()
        .into_iter()
        .filter_map(|mut connection| connection["rows"].take().as_array().cloned())
        .flatten()
        .collect()
}

#[cfg(windows)]
const BROWSERS: [(&str, &str, &str); 3] = [
    (
        "Chrome",
        r"Software\Google\Chrome\NativeMessagingHosts",
        "chrome.exe",
    ),
    (
        "Edge",
        r"Software\Microsoft\Edge\NativeMessagingHosts",
        "msedge.exe",
    ),
    (
        "Vivaldi",
        r"Software\Vivaldi\NativeMessagingHosts",
        "vivaldi.exe",
    ),
];

#[tauri::command]
pub fn download_connections() -> Result<Value, String> {
    let enabled = directory()?.join("enabled").is_file();
    #[cfg(windows)]
    let browsers: Vec<_> = BROWSERS
        .iter()
        .map(|(name, _, exe)| {
            use windows_registry::{CURRENT_USER, LOCAL_MACHINE};
            let key = format!(r"Software\Microsoft\Windows\CurrentVersion\App Paths\{exe}");
            let registry_exists = [CURRENT_USER, LOCAL_MACHINE]
                .iter()
                .any(|root| root.open(&key).is_ok());
            let relative = match *name {
                "Chrome" => "Google/Chrome/Application/chrome.exe",
                "Edge" => "Microsoft/Edge/Application/msedge.exe",
                _ => "Vivaldi/Application/vivaldi.exe",
            };
            let installed = registry_exists
                || ["LOCALAPPDATA", "ProgramFiles", "ProgramFiles(x86)"]
                    .iter()
                    .filter_map(std::env::var_os)
                    .any(|root| PathBuf::from(root).join(relative).is_file());
            json!({ "name": name, "installed": installed })
        })
        .collect();
    #[cfg(not(windows))]
    let browsers: Vec<Value> = vec![];
    let connected: Vec<_> = recent_connections()
        .into_iter()
        .filter_map(|row| row["source"].as_str().map(str::to_owned))
        .collect();
    Ok(json!({ "enabled": enabled, "browsers": browsers, "connected": connected }))
}

#[tauri::command]
pub fn configure_download_connection(enabled: bool) -> Result<String, String> {
    #[cfg(windows)]
    {
        use windows_registry::CURRENT_USER;
        let dir = directory()?;
        if enabled {
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let manifest = dir.join("host.json");
            let executable = std::env::current_exe().map_err(|e| e.to_string())?;
            let body = json!({"name": HOST, "description": "Island download tracking", "path": executable, "type": "stdio", "allowed_origins": [ORIGIN]});
            std::fs::write(&manifest, body.to_string()).map_err(|e| e.to_string())?;
            for (_, root, _) in BROWSERS {
                CURRENT_USER
                    .create(format!(r"{root}\{HOST}"))
                    .and_then(|key| key.set_string("", manifest.to_string_lossy()))
                    .map_err(|e| e.to_string())?;
            }
            let extension = dir.join("extension");
            std::fs::create_dir_all(&extension).map_err(|e| e.to_string())?;
            std::fs::write(
                extension.join("manifest.json"),
                include_str!("../../extensions/download-tracker/manifest.json"),
            )
            .map_err(|e| e.to_string())?;
            std::fs::write(
                extension.join("worker.js"),
                include_str!("../../extensions/download-tracker/worker.js"),
            )
            .map_err(|e| e.to_string())?;
            std::fs::write(dir.join("enabled"), "").map_err(|e| e.to_string())?;
            Ok(extension.to_string_lossy().into_owned())
        } else {
            if let Err(error) = std::fs::remove_file(dir.join("enabled"))
                && error.kind() != std::io::ErrorKind::NotFound
            {
                return Err(error.to_string());
            }
            for (_, root, _) in BROWSERS {
                let _ = CURRENT_USER.remove_tree(format!(r"{root}\{HOST}"));
            }
            if let Ok(entries) = std::fs::read_dir(dir) {
                for entry in entries.flatten() {
                    if entry
                        .path()
                        .extension()
                        .is_some_and(|ext| ext == "downloads")
                    {
                        let _ = std::fs::remove_file(entry.path());
                    }
                }
            }
            Ok(String::new())
        }
    }
    #[cfg(not(windows))]
    {
        let _ = enabled;
        Err("Browser connection requires Windows".into())
    }
}
