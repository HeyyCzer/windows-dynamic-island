//! Bounded, local-only diagnostics for the transparent island windows.

use std::{
    collections::{HashMap, VecDeque},
    path::{Path, PathBuf},
    sync::{Arc, Mutex, atomic::{AtomicBool, Ordering}},
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

const HISTORY_LIMIT: usize = 180;
const LOG_LIMIT: usize = 600;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticLog {
    timestamp: String,
    level: String,
    category: String,
    message: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Sample {
    timestamp: i64,
    cpu_percent: Option<f32>,
    memory_bytes: Option<u64>,
    gdi_objects: Option<u32>,
    user_objects: Option<u32>,
    handle_count: Option<u32>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WindowInfo {
    label: String,
    handle: Option<String>,
    x: Option<i32>,
    y: Option<i32>,
    width: Option<u32>,
    height: Option<u32>,
    visible: bool,
    layered_style: Option<bool>,
    composition_enabled: Option<bool>,
    monitor: Option<String>,
    dpi_scale: Option<f64>,
    oversized: bool,
}

#[derive(Clone, Default)]
struct IslandUiState {
    mode: String,
    style: String,
    layout: String,
    max_tasks: usize,
    animation: String,
    active_tasks: usize,
    width_percent: Option<f64>,
    height_percent: Option<f64>,
    regions: Vec<IslandRegion>,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IslandRegion {
    label: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    visible: bool,
}

struct Inner {
    logs: VecDeque<DiagnosticLog>,
    history: VecDeque<Sample>,
    island: IslandUiState,
    rendering_errors: u64,
    warned_metrics: u8,
    cpu_previous: Option<(u64, u64)>,
    last_detailed_log: Option<Instant>,
    last_throttled_log: HashMap<String, Instant>,
}

pub struct Diagnostics {
    started: Instant,
    log_path: PathBuf,
    page_open: AtomicBool,
    inner: Mutex<Inner>,
}

impl Diagnostics {
    pub fn new(app: &AppHandle) -> Self {
        let log_path = app
            .path()
            .app_log_dir()
            .unwrap_or_else(|_| std::env::temp_dir().join("island-for-windows"))
            .join("diagnostics.jsonl");
        let logs = std::fs::read_to_string(&log_path)
            .map(|text| {
                text.lines()
                    .filter_map(|line| serde_json::from_str(line).ok())
                    .collect::<VecDeque<DiagnosticLog>>()
            })
            .unwrap_or_default();
        let logs = logs.into_iter().rev().take(LOG_LIMIT).collect::<Vec<_>>().into_iter().rev().collect();
        Self {
            started: Instant::now(),
            log_path,
            page_open: AtomicBool::new(false),
            inner: Mutex::new(Inner {
                logs,
                history: VecDeque::with_capacity(HISTORY_LIMIT),
                island: IslandUiState::default(),
                rendering_errors: 0,
                warned_metrics: 0,
                cpu_previous: None,
                last_detailed_log: None,
                last_throttled_log: HashMap::new(),
            }),
        }
    }

    fn write_logs(&self, logs: &VecDeque<DiagnosticLog>) {
        if let Some(parent) = self.log_path.parent()
            && std::fs::create_dir_all(parent).is_err()
        {
            return;
        }
        let contents = logs
            .iter()
            .filter_map(|entry| serde_json::to_string(entry).ok())
            .collect::<Vec<_>>()
            .join("\n");
        let temporary = self.log_path.with_extension("jsonl.tmp");
        if std::fs::write(&temporary, contents).is_ok() {
            let _ = replace_file(&temporary, &self.log_path);
        }
    }

    fn record(&self, level: &str, category: &str, message: &str) {
        let entry = DiagnosticLog {
            timestamp: chrono::Local::now().to_rfc3339(),
            level: level.to_string(),
            category: category.to_string(),
            message: scrub(message),
        };
        let mut inner = self.inner.lock().unwrap();
        if category == "rendering" && matches!(level, "error" | "warning") {
            inner.rendering_errors = inner.rendering_errors.saturating_add(1);
        }
        if inner.logs.len() == LOG_LIMIT {
            inner.logs.pop_front();
        }
        inner.logs.push_back(entry);
        self.write_logs(&inner.logs);
    }

    fn record_throttled(&self, key: &str, interval: Duration, level: &str, category: &str, message: &str) {
        let now = Instant::now();
        {
            let mut inner = self.inner.lock().unwrap();
            if inner.last_throttled_log.get(key).is_some_and(|last| now.duration_since(*last) < interval) {
                return;
            }
            inner.last_throttled_log.insert(key.to_string(), now);
        }
        self.record(level, category, message);
    }

    fn sample(&self, metrics: &ProcessMetrics) -> Option<f32> {
        let mut inner = self.inner.lock().unwrap();
        let cpu_percent = cpu_percent(&mut inner.cpu_previous, metrics.cpu_ticks);
        if inner.history.len() == HISTORY_LIMIT {
            inner.history.pop_front();
        }
        inner.history.push_back(Sample {
            timestamp: chrono::Local::now().timestamp_millis(),
            cpu_percent,
            memory_bytes: metrics.memory_bytes,
            gdi_objects: metrics.gdi_objects,
            user_objects: metrics.user_objects,
            handle_count: metrics.handle_count,
        });
        cpu_percent
    }
}

fn replace_file(temporary: &Path, destination: &Path) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows::{
            Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH},
            core::PCWSTR,
        };
        let source = temporary.as_os_str().encode_wide().chain(Some(0)).collect::<Vec<_>>();
        let destination = destination.as_os_str().encode_wide().chain(Some(0)).collect::<Vec<_>>();
        unsafe {
            MoveFileExW(
                PCWSTR::from_raw(source.as_ptr()),
                PCWSTR::from_raw(destination.as_ptr()),
                MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
            )
        }
        .is_ok()
    }
    #[cfg(not(windows))]
    {
        std::fs::rename(temporary, destination).is_ok()
    }
}

impl Drop for Diagnostics {
    fn drop(&mut self) {
        self.record("info", "application", "Application stopped.");
    }
}

fn scrub(message: &str) -> String {
    let message = message.chars().take(500).collect::<String>();
    let lower = message.to_ascii_lowercase();
    let mut ranges = Vec::new();
    for marker in [
        "access_token=", "accesstoken=", "refresh_token=", "refreshtoken=", "api_key=", "api-key=", "apikey=", "client_secret=",
        "clientsecret=", "password=", "secret=", "token=", "authorization:", "bearer ",
    ] {
        let mut start = 0;
        while let Some(offset) = lower[start..].find(marker) {
            let mut value_start = start + offset + marker.len();
            while let Some(character) = message[value_start..].chars().next()
                && character.is_whitespace()
            {
                value_start += character.len_utf8();
            }
            let quote = message[value_start..].chars().next().filter(|character| matches!(character, '"' | '\''));
            if let Some(quote) = quote {
                value_start += quote.len_utf8();
            }
            let value_end = message[value_start..]
                .find(|character| {
                    if let Some(quote) = quote {
                        character == quote
                    } else if marker == "authorization:" {
                        matches!(character, '\r' | '\n')
                    } else {
                        matches!(character, '&' | ' ' | '\r' | '\n' | '"' | '\'' | ',')
                    }
                })
                .map(|end| value_start + end)
                .unwrap_or(message.len());
            if value_end > value_start {
                ranges.push((value_start, value_end));
            }
            start = value_end.max(value_start + 1);
            if start >= message.len() {
                break;
            }
        }
    }
    ranges.sort_unstable_by_key(|range| range.0);
    let mut merged = Vec::<(usize, usize)>::new();
    for (start, end) in ranges {
        if let Some(last) = merged.last_mut()
            && start <= last.1
        {
            last.1 = last.1.max(end);
        } else {
            merged.push((start, end));
        }
    }
    let mut result = message;
    for (start, end) in merged.into_iter().rev() {
        result.replace_range(start..end, "[redacted]");
    }
    result
}

pub fn record(app: &AppHandle, level: &str, category: &str, message: &str) {
    if let Some(diagnostics) = app.try_state::<Diagnostics>() {
        diagnostics.record(level, category, message);
    }
}

pub fn record_throttled(app: &AppHandle, key: &str, interval: Duration, level: &str, category: &str, message: &str) {
    if let Some(diagnostics) = app.try_state::<Diagnostics>() {
        diagnostics.record_throttled(key, interval, level, category, message);
    }
}

pub fn start_sampler(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(30));
        let Some(diagnostics) = app.try_state::<Diagnostics>() else {
            break;
        };
        if !diagnostics.page_open.load(Ordering::Relaxed) {
            diagnostics.sample(&process_metrics());
        }
    });
}

#[tauri::command]
pub fn diagnostics_set_page_open(app: AppHandle, open: bool) {
    if let Some(diagnostics) = app.try_state::<Diagnostics>() {
        diagnostics.page_open.store(open, Ordering::Relaxed);
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments)] // Tauri maps these fields directly to the frontend invoke payload.
pub fn diagnostics_island_state(
    app: AppHandle,
    mode: String,
    style: String,
    layout: String,
    max_tasks: usize,
    animation: String,
    active_tasks: usize,
    width_percent: Option<f64>,
    height_percent: Option<f64>,
    regions: Vec<IslandRegion>,
) {
    let Some(diagnostics) = app.try_state::<Diagnostics>() else {
        return;
    };
    let mut inner = diagnostics.inner.lock().unwrap();
    let changed = inner.island.mode != mode || inner.island.animation != animation;
    let layout_changed = inner.island.style != style || inner.island.layout != layout || inner.island.max_tasks != max_tasks;
    let scale_changed = inner.island.width_percent != width_percent || inner.island.height_percent != height_percent;
    let tasks_changed = inner.island.active_tasks != active_tasks;
    inner.island = IslandUiState {
        mode,
        style,
        layout,
        max_tasks,
        animation,
        active_tasks,
        width_percent,
        height_percent,
        regions,
    };
    let state = inner.island.clone();
    drop(inner);
    if changed {
        diagnostics.record("info", "window", &format!("Island state changed: {} ({})", state.mode, state.animation));
    }
    if scale_changed {
        diagnostics.record(
            "info",
            "window",
            &format!("Island scale changed: width {:?}%, height {:?}%.", state.width_percent, state.height_percent),
        );
    }
    if tasks_changed {
        diagnostics.record("info", "layout", &format!("Active activity count changed to {}.", state.active_tasks));
    }
    if layout_changed {
        diagnostics.record(
            "info",
            "layout",
            &format!("Layout changed: {} appearance, {} arrangement, up to {} tasks.", state.style, state.layout, state.max_tasks),
        );
    }
}

#[tauri::command]
pub fn diagnostics_frontend_error(app: AppHandle, category: String, message: String) {
    let category = if category == "plugin" { "plugin" } else { "rendering" };
    record(&app, "error", category, &message);
}

#[tauri::command]
pub fn diagnostics_logs(diagnostics: State<'_, Diagnostics>) -> Vec<DiagnosticLog> {
    diagnostics.inner.lock().unwrap().logs.iter().cloned().collect()
}

#[tauri::command]
pub fn diagnostics_clear_logs(diagnostics: State<'_, Diagnostics>) {
    let mut inner = diagnostics.inner.lock().unwrap();
    inner.logs.clear();
    inner.rendering_errors = 0;
    diagnostics.write_logs(&inner.logs);
}

#[tauri::command]
pub fn diagnostics_snapshot(app: AppHandle, diagnostics: State<'_, Diagnostics>) -> serde_json::Value {
    let metrics = process_metrics();
    let cpu_percent = diagnostics.sample(&metrics);
    let active_activities = app
        .state::<Arc<crate::hub::Hub>>()
        .snapshot()
        .get("activities")
        .and_then(|value| value.get("items"))
        .and_then(serde_json::Value::as_array)
        .map_or(0, Vec::len);
    let active_windows = window_info(&app);
    let active_window_count = active_windows.iter().filter(|window| window.visible).count();
    let detailed = app
        .state::<crate::settings::Settings>()
        .get("diagnostics.detailedLogging")
        .and_then(|value| value.as_bool())
        .unwrap_or(false);
    let island_intelligence = crate::island_intelligence::diagnostic_status(
        &app.state::<crate::settings::Settings>(),
        &app.state::<crate::island_intelligence::Requests>(),
        &app.state::<crate::island_intelligence::EffectWindows>(),
    );

    let (cpu_percent, history, island, rendering_errors, should_log_detailed, warnings) = {
        let mut inner = diagnostics.inner.lock().unwrap();
        let should_log = detailed
            && inner.last_detailed_log.is_none_or(|last| last.elapsed() >= Duration::from_secs(10));
        if should_log {
            inner.last_detailed_log = Some(Instant::now());
        }
        let mut warnings = Vec::new();
        for (mask, abnormal, message) in [
            (1, metrics.gdi_objects.is_some_and(|count| count >= 8_000), "GDI object usage is approaching the Windows process limit."),
            (2, metrics.user_objects.is_some_and(|count| count >= 8_000), "USER object usage is approaching the Windows process limit."),
            (4, metrics.handle_count.is_some_and(|count| count >= 10_000), "Process handle count is unusually high."),
            (8, active_windows.iter().any(|window| window.oversized), "An Island for Windows window is outside its display bounds."),
            (16, metrics.memory_bytes.is_some_and(|bytes| bytes >= 1_500_000_000), "Process working set is above 1.5 GB."),
            (32, metrics.thread_count.is_some_and(|count| count >= 512), "Process thread count is unusually high."),
        ] {
            if abnormal && inner.warned_metrics & mask == 0 {
                inner.warned_metrics |= mask;
                warnings.push(message);
            } else if !abnormal {
                inner.warned_metrics &= !mask;
            }
        }
        (
            cpu_percent,
            inner.history.iter().cloned().collect::<Vec<_>>(),
            inner.island.clone(),
            inner.rendering_errors,
            should_log,
            warnings,
        )
    };

    for warning in warnings {
        diagnostics.record("warning", "resources", warning);
    }

    if should_log_detailed {
        diagnostics.record(
            "info",
            "performance",
            &format!(
                "cpu={:?}% memory={:?} gdi={:?} user={:?} handles={:?}",
                cpu_percent, metrics.memory_bytes, metrics.gdi_objects, metrics.user_objects, metrics.handle_count
            ),
        );
    }

    serde_json::json!({
        "uptimeSeconds": diagnostics.started.elapsed().as_secs(),
        "cpuPercent": cpu_percent,
        "memoryBytes": metrics.memory_bytes,
        "gpuPercent": null,
        "gpuMemoryBytes": null,
        "gdiObjects": metrics.gdi_objects,
        "userObjects": metrics.user_objects,
        "handleCount": metrics.handle_count,
        "threadCount": metrics.thread_count,
        "activeWindows": active_window_count,
        "activeActivities": active_activities,
        "renderingErrors": rendering_errors,
        "islandIntelligence": island_intelligence,
        "windows": active_windows,
        "island": {
            "mode": island.mode,
            "style": island.style,
            "layout": island.layout,
            "maxTasks": island.max_tasks,
            "animation": island.animation,
            "activeTasks": island.active_tasks,
            "widthPercent": island.width_percent,
            "heightPercent": island.height_percent,
            "regions": island.regions,
        },
        "history": history,
        "sampledAt": chrono::Local::now().to_rfc3339(),
    })
}

#[derive(Default)]
struct ProcessMetrics {
    memory_bytes: Option<u64>,
    gdi_objects: Option<u32>,
    user_objects: Option<u32>,
    handle_count: Option<u32>,
    thread_count: Option<u32>,
    cpu_ticks: Option<(u64, u64)>,
}

fn cpu_percent(previous: &mut Option<(u64, u64)>, current: Option<(u64, u64)>) -> Option<f32> {
    let current = current?;
    let value = (*previous).and_then(|last| {
        let process_delta = current.0.checked_sub(last.0)?;
        let system_delta = current.1.checked_sub(last.1)?;
        (system_delta > 0).then_some((process_delta as f32 * 100.0 / system_delta as f32).clamp(0.0, 100.0))
    });
    *previous = Some(current);
    value
}

#[cfg(windows)]
fn process_metrics() -> ProcessMetrics {
    use windows::Win32::{
        Foundation::{CloseHandle, FILETIME},
        System::{
            Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, TH32CS_SNAPTHREAD, THREADENTRY32, Thread32First, Thread32Next},
            ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS, PROCESS_MEMORY_COUNTERS_EX},
            Threading::{
                GetCurrentProcess, GetCurrentProcessId, GetGuiResources, GetProcessHandleCount, GetProcessTimes, GetSystemTimes,
                GR_GDIOBJECTS, GR_USEROBJECTS,
            },
        },
    };
    unsafe {
        let process = GetCurrentProcess();
        let mut memory = PROCESS_MEMORY_COUNTERS_EX {
            cb: std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32,
            ..Default::default()
        };
        let memory_bytes = GetProcessMemoryInfo(
            process,
            (&mut memory as *mut PROCESS_MEMORY_COUNTERS_EX).cast::<PROCESS_MEMORY_COUNTERS>(),
            memory.cb,
        )
        .ok()
        .map(|_| memory.WorkingSetSize as u64);

        let mut created = FILETIME::default();
        let mut exited = FILETIME::default();
        let mut kernel = FILETIME::default();
        let mut user = FILETIME::default();
        let process_ticks = GetProcessTimes(process, &mut created, &mut exited, &mut kernel, &mut user)
            .ok()
            .map(|_| (filetime(kernel), filetime(user)));
        let mut system_kernel = FILETIME::default();
        let mut system_user = FILETIME::default();
        let mut idle = FILETIME::default();
        let cpu_ticks = GetSystemTimes(Some(&mut idle), Some(&mut system_kernel), Some(&mut system_user))
            .ok()
            .and_then(|_| process_ticks.map(|(kernel, user)| (kernel + user, filetime(system_kernel) + filetime(system_user))));

        let mut handles = 0;
        let handle_count = GetProcessHandleCount(process, &mut handles).ok().map(|_| handles);
        let gdi_objects = Some(GetGuiResources(process, GR_GDIOBJECTS));
        let user_objects = Some(GetGuiResources(process, GR_USEROBJECTS));
        let process_id = GetCurrentProcessId();
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0).ok();
        let thread_count = snapshot.map(|snapshot| {
            let mut entry = THREADENTRY32 { dwSize: std::mem::size_of::<THREADENTRY32>() as u32, ..Default::default() };
            let mut count = 0u32;
            if Thread32First(snapshot, &mut entry).is_ok() {
                loop {
                    if entry.th32OwnerProcessID == process_id {
                        count = count.saturating_add(1);
                    }
                    if Thread32Next(snapshot, &mut entry).is_err() {
                        break;
                    }
                }
            }
            let _ = CloseHandle(snapshot);
            count
        });
        ProcessMetrics {
            memory_bytes,
            gdi_objects,
            user_objects,
            handle_count,
            thread_count,
            cpu_ticks,
        }
    }
}

#[cfg(not(windows))]
fn process_metrics() -> ProcessMetrics {
    ProcessMetrics::default()
}

#[cfg(windows)]
fn filetime(value: windows::Win32::Foundation::FILETIME) -> u64 {
    (u64::from(value.dwHighDateTime) << 32) | u64::from(value.dwLowDateTime)
}

fn window_info(app: &AppHandle) -> Vec<WindowInfo> {
    let labels = app
        .webview_windows()
        .values()
        .filter_map(|window| window.hwnd().ok().map(|hwnd| (hwnd.0 as isize, window.label().to_string())))
        .collect::<std::collections::HashMap<_, _>>();
    #[cfg(windows)]
    {
        native_windows(&labels)
    }
    #[cfg(not(windows))]
    {
        let _ = &labels;
        app.webview_windows()
            .values()
            .map(|window| WindowInfo {
                label: window.label().to_string(),
                handle: None,
                x: None,
                y: None,
                width: None,
                height: None,
                visible: window.is_visible().unwrap_or(false),
                layered_style: None,
                composition_enabled: None,
                monitor: None,
                dpi_scale: window.scale_factor().ok(),
                oversized: false,
            })
            .collect()
    }
}

#[cfg(windows)]
fn native_windows(labels: &std::collections::HashMap<isize, String>) -> Vec<WindowInfo> {
    use windows::Win32::{
        Foundation::{HWND, LPARAM, RECT},
        Graphics::{Dwm::DwmIsCompositionEnabled, Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST}},
        System::Threading::GetCurrentProcessId,
        UI::{HiDpi::GetDpiForWindow, WindowsAndMessaging::{EnumWindows, GWL_EXSTYLE, GetClassNameW, GetWindowLongPtrW, GetWindowRect, GetWindowThreadProcessId, IsWindowVisible, WS_EX_LAYERED}},
    };
    struct Scan {
        pid: u32,
        labels: std::collections::HashMap<isize, String>,
        entries: Vec<WindowInfo>,
    }
    unsafe extern "system" fn visit(hwnd: HWND, lparam: LPARAM) -> windows::core::BOOL {
        let scan = unsafe { &mut *(lparam.0 as *mut Scan) };
        let mut pid = 0;
        unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
        if pid != scan.pid {
            return true.into();
        }
        let mut rect = RECT::default();
        let bounds = unsafe { GetWindowRect(hwnd, &mut rect) }.ok().map(|_| rect);
        let mut class = [0u16; 128];
        let class_len = unsafe { GetClassNameW(hwnd, &mut class) }.max(0) as usize;
        let class_name = String::from_utf16_lossy(&class[..class_len]);
        let monitor = unsafe { MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST) };
        let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
        let monitor_id = unsafe { GetMonitorInfoW(monitor, &mut info).as_bool() }.then(|| {
            format!("{},{} {}x{}", info.rcMonitor.left, info.rcMonitor.top,
                info.rcMonitor.right - info.rcMonitor.left, info.rcMonitor.bottom - info.rcMonitor.top)
        });
        let outside_display = bounds.is_some_and(|bounds| {
            let width = info.rcMonitor.right - info.rcMonitor.left;
            let height = info.rcMonitor.bottom - info.rcMonitor.top;
            width > 0 && height > 0 && (
                bounds.right - bounds.left > width
                    || bounds.bottom - bounds.top > height
                    || bounds.left < info.rcMonitor.left - 2
                    || bounds.top < info.rcMonitor.top - 2
                    || bounds.right > info.rcMonitor.right + 2
                    || bounds.bottom > info.rcMonitor.bottom + 2
            )
        });
        let style = unsafe { GetWindowLongPtrW(hwnd, GWL_EXSTYLE) };
        let visible = unsafe { IsWindowVisible(hwnd).as_bool() };
        let label = scan.labels.get(&(hwnd.0 as isize)).cloned().unwrap_or_else(|| {
            if class_name == "IslandCompositionBackdrop" { "desktop-glass-backdrop".to_string() }
            else { format!("native-window:{class_name}") }
        });
        let island_surface = matches!(label.as_str(), "island" | "desktop-glass-backdrop");
        scan.entries.push(WindowInfo {
            label,
            handle: Some(format!("0x{:X}", hwnd.0 as usize)),
            x: bounds.map(|bounds| bounds.left),
            y: bounds.map(|bounds| bounds.top),
            width: bounds.map(|bounds| (bounds.right - bounds.left).max(0) as u32),
            height: bounds.map(|bounds| (bounds.bottom - bounds.top).max(0) as u32),
            visible,
            layered_style: Some(style & WS_EX_LAYERED.0 as isize != 0),
            composition_enabled: unsafe { DwmIsCompositionEnabled().ok().map(|enabled| enabled.as_bool()) },
            monitor: monitor_id,
            dpi_scale: Some(unsafe { GetDpiForWindow(hwnd) } as f64 / 96.0),
            oversized: island_surface && outside_display,
        });
        true.into()
    }

    let mut scan = Scan { pid: unsafe { GetCurrentProcessId() }, labels: labels.clone(), entries: Vec::new() };
    unsafe { let _ = EnumWindows(Some(visit), LPARAM(&raw mut scan as isize)); }
    scan.entries
}

#[cfg(test)]
mod tests {
    use super::{cpu_percent, scrub};

    #[test]
    fn cpu_usage_is_based_on_real_process_and_system_deltas() {
        let mut previous = Some((100, 1_000));
        assert_eq!(cpu_percent(&mut previous, Some((150, 1_500))), Some(10.0));
        assert_eq!(cpu_percent(&mut previous, Some((150, 1_500))), None);
    }

    #[test]
    fn cpu_usage_is_unavailable_without_a_system_sample() {
        let mut previous = None;
        assert_eq!(cpu_percent(&mut previous, None), None);
        assert_eq!(cpu_percent(&mut previous, Some((100, 500))), None);
    }

    #[test]
    fn diagnostic_log_redacts_common_credentials() {
        assert_eq!(scrub("request access_token=secret&mode=private"), "request access_token=[redacted]&mode=private");
        assert_eq!(scrub("Authorization: Bearer secret"), "Authorization: [redacted]");
        assert_eq!(scrub("url?token=secret&mode=private"), "url?token=[redacted]&mode=private");
        assert_eq!(scrub("password= \"secret value\""), "password= \"[redacted]\"");
    }
}


