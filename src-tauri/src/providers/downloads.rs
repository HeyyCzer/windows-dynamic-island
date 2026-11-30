//! Native download tracking. Sources report real byte counts and states.
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::Manager;

use super::{Provider, now_ms};
use crate::hub::Hub;

const ID: &str = "downloads";
const ENABLED: &str = "module.downloads.enabled";
const HISTORY: &str = "downloads.history";

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum Status {
    Pending,
    Downloading,
    Paused,
    Completed,
    Failed,
    Cancelled,
}

impl Status {
    fn active(self) -> bool {
        matches!(self, Self::Pending | Self::Downloading | Self::Paused)
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Download {
    id: String,
    name: String,
    source: String,
    status: Status,
    bytes: u64,
    total: Option<u64>,
    speed: Option<u64>,
    path: Option<String>,
    started_at: Option<u64>,
    completed_at: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    sampled_at: Option<u64>,
}

#[cfg(windows)]
trait DownloadSource {
    fn snapshot(&self) -> Result<Vec<Download>, String>;
    fn control(&self, id: &str, action: &str) -> Result<(), String>;
}

#[derive(Default)]
struct State {
    tasks: Vec<Download>,
    history: Vec<Download>,
    dismissed: HashSet<String>,
    activity_key: Option<String>,
    notice: Option<String>,
    source_error: Option<String>,
}

#[derive(Default)]
pub struct DownloadProvider {
    state: Mutex<State>,
    hub: std::sync::OnceLock<Arc<Hub>>,
}

fn setting(hub: &Hub, key: &str, default: bool) -> bool {
    hub.app()
        .state::<crate::settings::Settings>()
        .get(key)
        .and_then(|v| v.as_bool())
        .unwrap_or(default)
}

fn history_path(hub: &Hub) -> Option<PathBuf> {
    hub.app()
        .path()
        .app_config_dir()
        .ok()
        .map(|p| p.join("download-history.json"))
}

fn write_history(hub: &Hub, entries: &[Download]) -> Result<(), String> {
    let path = history_path(hub).ok_or("Download history directory unavailable")?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let bytes = serde_json::to_vec(entries).map_err(|e| e.to_string())?;
    std::fs::write(path, bytes).map_err(|e| e.to_string())
}

impl DownloadProvider {
    fn publish(hub: &Hub, state: &State) {
        hub.publish(ID, json!({
            "tasks": state.tasks, "history": state.history,
            "activityKey": state.activity_key, "notice": state.notice, "sourceError": state.source_error,
        }));
    }

    fn update(
        &self,
        hub: &Hub,
        source: Result<Vec<Download>, String>,
        elapsed: Duration,
        initialized: bool,
    ) {
        let mut state = self.state.lock().unwrap();
        let mut current = match source {
            Ok(tasks) => tasks,
            Err(error) => {
                state.source_error = Some(error);
                for task in &mut state.tasks {
                    task.speed = None;
                }
                Self::publish(hub, &state);
                return;
            }
        };
        state.source_error = None;
        let previous: HashMap<_, _> = state
            .tasks
            .iter()
            .map(|row| (row.id.clone(), row.clone()))
            .collect();
        let keep_history = setting(hub, HISTORY, false);
        let mut changed_history = false;
        let mut messages = Vec::new();
        state
            .dismissed
            .retain(|id| current.iter().any(|row| &row.id == id));
        for row in &mut current {
            let old = previous.get(&row.id);
            if let Some(old) = old
                && old.status == Status::Downloading
                && row.status == Status::Downloading
                && let Some(delta) = row.bytes.checked_sub(old.bytes)
            {
                let interval = match (row.sampled_at, old.sampled_at) {
                    (Some(current), Some(previous)) => u128::from(current.saturating_sub(previous)),
                    _ => elapsed.as_millis(),
                };
                row.speed = if interval == 0 {
                    old.speed
                } else {
                    Some((u128::from(delta) * 1000 / interval).min(u128::from(u64::MAX)) as u64)
                };
            }
            if !row.status.active()
                && keep_history
                && !state.dismissed.contains(&row.id)
                && !state
                    .history
                    .iter()
                    .any(|item| item.id == row.id && item.status == row.status)
            {
                state.history.retain(|item| item.id != row.id);
                state.history.insert(0, row.clone());
                changed_history = true;
            }
            if initialized && old.is_none_or(|old| old.status != row.status) {
                let event = match row.status {
                    Status::Downloading if old.is_none_or(|old| old.status == Status::Pending) => {
                        Some(("start", "Download started"))
                    }
                    Status::Completed if old.is_some_and(|old| old.status.active()) => {
                        Some(("complete", "Download completed"))
                    }
                    Status::Failed if old.is_some_and(|old| old.status.active()) => {
                        Some(("failed", "Download failed"))
                    }
                    _ => None,
                };
                if let Some((key, title)) = event
                    && setting(hub, &format!("downloads.notify.{key}"), key != "start")
                {
                    messages.push(format!("{title}: {}", row.name));
                }
            }
        }
        if !keep_history && !state.history.is_empty() {
            state.history.clear();
            changed_history = true;
        }
        if changed_history {
            state.history.truncate(150);
            if let Err(error) = write_history(hub, &state.history) {
                state.source_error = Some(error);
            }
        }
        current.sort_by(|a, b| a.started_at.cmp(&b.started_at).then(a.id.cmp(&b.id)));
        state.tasks = current;
        if !messages.is_empty() {
            let count = messages.len();
            let summary = if count == 1 {
                messages.remove(0)
            } else {
                format!("{count} download updates")
            };
            state.notice = Some(summary.clone());
            if setting(hub, "downloads.autoExpand", true) {
                state.activity_key = Some(now_ms().to_string());
            }
            if setting(hub, "downloads.compactAlerts", true)
                && let Some(activities) = super::activities::handle()
            {
                let mut alert = super::activities::Activity::alert(
                    "download-update",
                    ID,
                    Duration::from_secs(4),
                );
                alert.title = summary;
                alert.icon = Some("↓".into());
                alert.priority = 55;
                activities.upsert(alert);
            }
        }
        Self::publish(hub, &state);
    }
}

impl Provider for DownloadProvider {
    fn id(&self) -> &'static str {
        ID
    }

    fn start(self: Arc<Self>, hub: Arc<Hub>) {
        let _ = self.hub.set(hub.clone());
        if setting(&hub, HISTORY, false)
            && let Some(rows) = history_path(&hub).and_then(|p| std::fs::read(p).ok())
            && let Ok(saved) = serde_json::from_slice::<Vec<Download>>(&rows)
        {
            self.state.lock().unwrap().history = saved.into_iter().take(150).collect();
        }
        std::thread::spawn(move || {
            let mut last = std::time::Instant::now();
            let mut initialized = false;
            loop {
                let enabled = setting(&hub, ENABLED, true);
                if enabled {
                    let browser = crate::download_bridge::snapshots()
                        .into_iter()
                        .filter_map(|row| serde_json::from_value::<Download>(row).ok())
                        .collect::<Vec<_>>();
                    let result = if setting(&hub, "downloads.bits", true) {
                        bits::snapshot().or_else(|error| {
                            if browser.is_empty() {
                                Err(error)
                            } else {
                                Ok(Vec::new())
                            }
                        })
                    } else {
                        Ok(Vec::new())
                    };
                    let result = result.map(|mut entries| {
                        entries.extend(browser);
                        entries
                    });
                    let ready = result.is_ok();
                    self.update(&hub, result, last.elapsed(), initialized);
                    initialized = ready;
                } else {
                    let mut state = self.state.lock().unwrap();
                    state.tasks.clear();
                    state.activity_key = None;
                    state.notice = None;
                    state.source_error = None;
                    if !state.history.is_empty() && !setting(&hub, HISTORY, false) {
                        state.history.clear();
                        if let Err(error) = write_history(&hub, &[]) {
                            state.source_error = Some(error);
                        }
                    }
                    Self::publish(&hub, &state);
                    initialized = false;
                }
                last = std::time::Instant::now();
                std::thread::sleep(Duration::from_secs(if enabled { 2 } else { 4 }));
            }
        });
    }

    fn action(&self, action: &str, payload: Value) -> Result<Value, String> {
        let hub = self.hub.get().ok_or("Download Tracker is starting")?;
        let id = payload
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or_default();
        let mut state = self.state.lock().unwrap();
        match action {
            "clear" | "clear_all" => {
                if action == "clear" && id.is_empty() {
                    return Err("Missing download ID".into());
                }
                let remaining: Vec<_> = state
                    .history
                    .iter()
                    .filter(|row| action == "clear" && row.id != id)
                    .cloned()
                    .collect();
                write_history(hub, &remaining)?;
                let dismissed: Vec<_> = state
                    .history
                    .iter()
                    .filter(|row| action == "clear_all" || row.id == id)
                    .map(|row| row.id.clone())
                    .collect();
                state.dismissed.extend(dismissed);
                state.history = remaining;
                Self::publish(hub, &state);
            }
            "pause" | "resume" | "cancel" => {
                if !setting(hub, ENABLED, true)
                    || !setting(hub, "downloads.bits", true)
                    || !state.tasks.iter().any(|row| {
                        row.id == id && row.status.active() && row.source == "Windows BITS"
                    })
                {
                    return Err("Download is no longer available".into());
                }
                drop(state);
                bits::control(id, action)?;
            }
            "folder" => {
                let path = state
                    .tasks
                    .iter()
                    .chain(&state.history)
                    .find(|row| row.id == id && row.status == Status::Completed)
                    .and_then(|row| row.path.as_deref())
                    .filter(|path| Path::new(path).is_file())
                    .ok_or("Downloaded file is unavailable")?;
                crate::settings::open_in_folder(path.to_owned())?;
            }
            _ => return Err("Unsupported download action".into()),
        }
        Ok(Value::Null)
    }
}

#[cfg(windows)]
mod bits {
    use super::{Download, DownloadSource, Path, Status};
    use windows::Win32::Foundation::FILETIME;
    use windows::Win32::Networking::BackgroundIntelligentTransferService::*;
    use windows::Win32::System::Com::{
        CLSCTX_LOCAL_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree,
        CoUninitialize,
    };
    use windows::core::{PWSTR, Result};

    struct Bits(IBackgroundCopyManager);
    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            unsafe { CoUninitialize() };
        }
    }

    fn with_bits<T>(
        f: impl FnOnce(&Bits) -> std::result::Result<T, String>,
    ) -> std::result::Result<T, String> {
        unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }
            .ok()
            .map_err(|e| e.to_string())?;
        let _apartment = Apartment;
        let manager =
            unsafe { CoCreateInstance(&BackgroundCopyManager, None, CLSCTX_LOCAL_SERVER) }
                .map_err(|e| format!("BITS is unavailable: {e}"))?;
        f(&Bits(manager))
    }

    pub fn snapshot() -> std::result::Result<Vec<Download>, String> {
        with_bits(DownloadSource::snapshot)
    }
    pub fn control(id: &str, action: &str) -> std::result::Result<(), String> {
        with_bits(|source| source.control(id, action))
    }

    fn jobs(manager: &IBackgroundCopyManager) -> Result<Vec<IBackgroundCopyJob>> {
        // Flag 0 restricts enumeration to the current Windows account.
        let jobs = unsafe { manager.EnumJobs(0)? };
        let mut rows = Vec::new();
        for _ in 0..512 {
            let mut next = [None];
            let mut fetched = 0;
            unsafe {
                jobs.Next(&mut next, &mut fetched)?;
            }
            let Some(job) = next[0].take().filter(|_| fetched != 0) else {
                break;
            };
            if unsafe { job.GetType() }.ok() == Some(BG_JOB_TYPE_DOWNLOAD) {
                rows.push(job);
            }
        }
        Ok(rows)
    }

    impl DownloadSource for Bits {
        fn snapshot(&self) -> std::result::Result<Vec<Download>, String> {
            Ok(jobs(&self.0)
                .map_err(|e| e.to_string())?
                .iter()
                .filter_map(|job| read(job).ok())
                .collect())
        }

        fn control(&self, id: &str, action: &str) -> std::result::Result<(), String> {
            let job = jobs(&self.0)
                .map_err(|e| e.to_string())?
                .into_iter()
                .find(|job| unsafe { job.GetId() }.is_ok_and(|guid| format!("{guid:?}") == id))
                .ok_or("BITS job is no longer available")?;
            unsafe {
                match action {
                    "pause" => job.Suspend(),
                    "resume" => job.Resume(),
                    "cancel" => job.Cancel(),
                    _ => return Err("Unsupported BITS action".into()),
                }
            }
            .map_err(|e| e.to_string())
        }
    }

    fn take_string(raw: PWSTR) -> Option<String> {
        if raw.is_null() {
            return None;
        }
        unsafe {
            let value = raw.to_string().ok();
            CoTaskMemFree(Some(raw.0.cast()));
            value
        }
    }

    fn unix_ms(time: FILETIME) -> Option<u64> {
        let ticks = u64::from(time.dwHighDateTime) << 32 | u64::from(time.dwLowDateTime);
        (ticks / 10_000).checked_sub(11_644_473_600_000)
    }

    fn read(job: &IBackgroundCopyJob) -> Result<Download> {
        unsafe {
            let id = format!("{:?}", job.GetId()?);
            let status = match job.GetState()? {
                BG_JOB_STATE_TRANSFERRING => Status::Downloading,
                BG_JOB_STATE_SUSPENDED => Status::Paused,
                BG_JOB_STATE_TRANSFERRED | BG_JOB_STATE_ACKNOWLEDGED => Status::Completed,
                BG_JOB_STATE_ERROR => Status::Failed,
                BG_JOB_STATE_CANCELLED => Status::Cancelled,
                _ => Status::Pending,
            };
            let mut progress = BG_JOB_PROGRESS::default();
            job.GetProgress(&mut progress)?;
            let mut times = BG_JOB_TIMES::default();
            let _ = job.GetTimes(&mut times);
            let path = if progress.FilesTotal == 1 {
                job.EnumFiles().ok().and_then(|files| {
                    let mut slot = [None];
                    let mut fetched = 0;
                    files.Next(&mut slot, &mut fetched).ok()?;
                    let file = slot[0].take().filter(|_| fetched == 1)?;
                    take_string(file.GetLocalName().ok()?)
                })
            } else {
                None
            };
            let filename = path
                .as_deref()
                .and_then(|p| Path::new(p).file_name())
                .map(|p| p.to_string_lossy().into_owned());
            let name = filename
                .or_else(|| job.GetDisplayName().ok().and_then(take_string))
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "BITS download".into());
            Ok(Download {
                id,
                name,
                source: "Windows BITS".into(),
                status,
                bytes: progress.BytesTransferred,
                total: (progress.BytesTotal != u64::MAX).then_some(progress.BytesTotal),
                speed: None,
                path,
                started_at: unix_ms(times.CreationTime),
                completed_at: unix_ms(times.TransferCompletionTime),
                sampled_at: None,
            })
        }
    }
}

#[cfg(not(windows))]
mod bits {
    pub fn snapshot() -> Result<Vec<super::Download>, String> {
        Err("BITS requires Windows".into())
    }
    pub fn control(_: &str, _: &str) -> Result<(), String> {
        Err("BITS requires Windows".into())
    }
}
