// Windows Dynamic Island
// Copyright (C) 2026 HeyyCzer <contato@rafaelpereira.me> and contributors
// Original by HeyyCzer - https://github.com/HeyyCzer
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses/>.
// Additional terms under GPLv3 section 7(b) apply: see the NOTICE file.

//! Island window placement and click-through handling.
//!
//! The window is a transparent overlay strip spanning the full width of a
//! monitor's top edge (which one: see `display.rs`), so the island can be dragged left/right inside
//! it. Everything outside the island shape must let clicks
//! pass through to the apps below, so the window ignores cursor events by
//! default and a background thread turns them back on only while the cursor
//! is inside one of the rects reported by the frontend.

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU64, Ordering};
use std::time::Duration;

use serde::Deserialize;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

pub const ISLAND_LABEL: &str = "island";
pub const HOVER_EVENT: &str = "island://hover";
pub const FULLSCREEN_EVENT: &str = "island://fullscreen";
/// The left button went down off the island (closes it in "click outside" mode).
pub const PRESS_OUTSIDE_EVENT: &str = "island://press-outside";
/// The app in front reaches under the island (a maximized browser's tabs…).
pub const COVERED_EVENT: &str = "island://covered";
/// Tray "Recenter": the frontend snaps the island back to the middle.
pub const RECENTER_EVENT: &str = "island://recenter";

/// Strip height in logical pixels: the tallest island (`MAX_HEIGHT` in the
/// frontend's `geometry.ts`) plus its shadow and spring overshoot. Outside the
/// hit rects the strip lets clicks through, so the spare room costs nothing.
pub const STRIP_HEIGHT: f64 = 640.0;

/// The last window in front that wasn't one of ours: what "ask about the
/// screen" captures, and where focus goes back to after typing in the island.
static LAST_FOREGROUND: AtomicIsize = AtomicIsize::new(0);

#[cfg(windows)]
pub fn last_foreground() -> Option<windows::Win32::Foundation::HWND> {
    let raw = LAST_FOREGROUND.load(Ordering::Relaxed);
    (raw != 0).then_some(windows::Win32::Foundation::HWND(raw as *mut _))
}

#[cfg(windows)]
fn track_foreground(app: &AppHandle) {
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    let fg = unsafe { GetForegroundWindow() };
    if fg.is_invalid() {
        return;
    }
    let ours = app
        .webview_windows()
        .values()
        .any(|w| w.hwnd().is_ok_and(|h| h.0 == fg.0));
    if !ours {
        LAST_FOREGROUND.store(fg.0 as isize, Ordering::Relaxed);
    }
}

#[cfg(not(windows))]
fn track_foreground(_: &AppHandle) {}

/// Lets the island take keyboard focus (typing a question).
#[tauri::command]
pub fn focus_island(app: AppHandle) -> Result<(), String> {
    let win = app
        .get_webview_window(ISLAND_LABEL)
        .ok_or("no island window")?;
    allow_activation();
    win.set_focus().map_err(|e| e.to_string())
}

/// Until when (`GetTickCount64`, ms) the island may become the active window.
static ACTIVATE_UNTIL: AtomicU64 = AtomicU64::new(0);
/// Long enough for the queued `set_focus` to run.
const ACTIVATE_GRACE_MS: u64 = 1000;

/// The island normally never takes the focus (see `make_overlay`); call this
/// right before activating it on purpose, to type in it.
pub fn allow_activation() {
    ACTIVATE_UNTIL.store(tick_ms() + ACTIVATE_GRACE_MS, Ordering::Relaxed);
}

#[cfg(windows)]
fn activation_allowed() -> bool {
    FILE_DRAG.load(Ordering::Relaxed) || tick_ms() < ACTIVATE_UNTIL.load(Ordering::Relaxed)
}

/// Files are being dragged in from another app. OLE refuses to drop on a
/// window that can't be activated, so meanwhile the island may be.
static FILE_DRAG: AtomicBool = AtomicBool::new(false);

#[cfg(windows)]
fn set_file_drag(win: &WebviewWindow, on: bool) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        GWL_EXSTYLE, GetWindowLongW, SetWindowLongW, WS_EX_NOACTIVATE,
    };

    FILE_DRAG.store(on, Ordering::Relaxed);
    if on {
        // WebView2 may have made new windows since the last drag: hook them too.
        let w = win.clone();
        let _ = win.run_on_main_thread(move || crate::file_drop::hook(w.app_handle(), &w));
    }
    let Ok(hwnd) = win.hwnd() else {
        return;
    };
    // The subclass puts `WS_EX_NOACTIVATE` back unless a drag is on.
    unsafe {
        let hwnd = HWND(hwnd.0);
        SetWindowLongW(
            hwnd,
            GWL_EXSTYLE,
            GetWindowLongW(hwnd, GWL_EXSTYLE) & !(WS_EX_NOACTIVATE.0 as i32),
        );
    }
}

#[cfg(not(windows))]
fn set_file_drag(_: &WebviewWindow, on: bool) {
    FILE_DRAG.store(on, Ordering::Relaxed);
}

#[cfg(windows)]
fn tick_ms() -> u64 {
    unsafe { windows::Win32::System::SystemInformation::GetTickCount64() }
}

#[cfg(not(windows))]
fn tick_ms() -> u64 {
    0
}

/// Gives the keyboard back to the app used before the island (Esc).
#[tauri::command]
pub fn restore_focus() {
    #[cfg(windows)]
    if let Some(hwnd) = last_foreground() {
        use windows::Win32::UI::WindowsAndMessaging::SetForegroundWindow;
        let _ = unsafe { SetForegroundWindow(hwnd) };
    }
}

/// Last answer of [`foreground_under_island`], for a frontend that just loaded.
static COVERED: AtomicBool = AtomicBool::new(false);

#[tauri::command]
pub fn is_island_covered() -> bool {
    COVERED.load(Ordering::Relaxed)
}

#[tauri::command]
pub fn is_fullscreen_active(app: AppHandle) -> bool {
    app.get_webview_window(ISLAND_LABEL)
        .map(|w| fullscreen_app_active(&w))
        .unwrap_or(false)
}

/// Rect in CSS pixels relative to the window's top-left corner.
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct HitRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Default)]
pub struct HitState(pub Mutex<Vec<HitRect>>);

#[tauri::command]
pub fn set_hit_rects(state: tauri::State<HitState>, rects: Vec<HitRect>) {
    *state.0.lock().unwrap() = rects;
}

/// While the island is being dragged the whole window takes the cursor, so
/// the drag survives the pointer leaving the island's shape.
#[derive(Default)]
pub struct DragState(pub AtomicBool);

#[tauri::command]
pub fn set_dragging(state: tauri::State<DragState>, dragging: bool) {
    state.0.store(dragging, Ordering::Relaxed);
}

/// Cursor over the island (as last reported by the hit-test thread).
static HOVERING: AtomicBool = AtomicBool::new(false);

/// The user is hovering or dragging the island: don't move it away.
pub fn is_interacting(app: &AppHandle) -> bool {
    HOVERING.load(Ordering::Relaxed) || app.state::<DragState>().0.load(Ordering::Relaxed)
}

pub fn spawn_hit_test(app: AppHandle) {
    std::thread::spawn(move || {
        let mut ignoring: Option<bool> = None;
        let mut hovering = false;
        let mut fullscreen = false;
        let mut hide_in_fullscreen = true;
        let mut was_interactive = true;
        let mut tick = 0u32;
        let mut last_fg = 0isize;
        let mut button_down = false;
        let mut pressed_inside = false;
        let mut file_drag = false;
        let mut under_taskbar = false;
        loop {
            std::thread::sleep(Duration::from_millis(25));
            let Some(win) = app.get_webview_window(ISLAND_LABEL) else {
                continue;
            };

            // Fullscreen check is cheaper to run a few times per second.
            let mut fullscreen_left = false;
            if tick.is_multiple_of(12) {
                hide_in_fullscreen = app
                    .state::<crate::settings::Settings>()
                    .get("island.hideInFullscreen")
                    .and_then(|value| value.as_bool())
                    .unwrap_or(true);
                let fs = fullscreen_app_active(&win);
                if fs != fullscreen {
                    fullscreen = fs;
                    fullscreen_left = !fs;
                    let _ = app.emit(FULLSCREEN_EVENT, fs);
                }
                // In the taskbar there's nothing to get out of the way of.
                let docked = crate::display::docked_to_taskbar();
                under_taskbar = docked && taskbar_above(&win);
                let covered = if docked {
                    Some(false)
                } else {
                    foreground_under_island(&app, &win)
                };
                if let Some(covered) = covered
                    && covered != COVERED.load(Ordering::Relaxed)
                {
                    COVERED.store(covered, Ordering::Relaxed);
                    let _ = app.emit(COVERED_EVENT, covered);
                }
            }
            tick = tick.wrapping_add(1);
            if tick.is_multiple_of(4) {
                track_foreground(&app);
            }

            let fg = foreground_window();
            let fg_changed = fg != last_fg;
            last_fg = fg;
            let island_interactive = !fullscreen || !hide_in_fullscreen;
            let interaction_changed = island_interactive != was_interactive;
            was_interactive = island_interactive;
            if island_interactive {
                ensure_topmost(
                    &win,
                    fg_changed || fullscreen_left || interaction_changed || under_taskbar,
                );
                under_taskbar = false;
            }

            let dragging = app.state::<DragState>().0.load(Ordering::Relaxed);
            let over_island = cursor_inside(&app, &win, 0.0);
            let inside = island_interactive && (dragging || over_island);

            // A drag that started in another app (files from Explorer…). The
            // island is a thin target and the drop target must be under the
            // cursor the moment OLE looks for it, so a wider zone around the
            // island takes the cursor while the button is held. The other app
            // keeps the mouse capture, so nothing is stolen if it isn't a file.
            let down = left_button_down();
            if down && !button_down {
                pressed_inside = over_island;
                if !over_island {
                    let _ = app.emit(PRESS_OUTSIDE_EVENT, ());
                }
            }
            button_down = down;
            let drop_zone = island_interactive
                && down
                && !pressed_inside
                && cursor_inside(&app, &win, DROP_MARGIN);
            let dragging_in = down && !pressed_inside && (file_drag || drop_zone);
            if dragging_in != file_drag {
                file_drag = dragging_in;
                set_file_drag(&win, file_drag);
            }

            match click_through(crate::file_drop::is_outgoing(), inside, drop_zone) {
                // Set it again from scratch once the drag is over.
                None => ignoring = None,
                Some(ignore) => {
                    if ignoring != Some(ignore) && win.set_ignore_cursor_events(ignore).is_ok() {
                        ignoring = Some(ignore);
                    }
                }
            }
            if inside != hovering {
                hovering = inside;
                HOVERING.store(inside, Ordering::Relaxed);
                let _ = app.emit(HOVER_EVENT, inside);
            }
        }
    });
}

/// Whether the island's window should let the cursor through. `None`: leave
/// it alone, the island is dragging files out and `file_drop::outgoing` made
/// it click-through for that drag. Turning it back would make the window
/// catch (and refuse) the drag again as soon as the call gets through.
fn click_through(outgoing: bool, inside: bool, drop_zone: bool) -> Option<bool> {
    (!outgoing).then_some(!inside && !drop_zone)
}

/// Height (CSS px) below the top of the strip where a window counts as under
/// the island: the resting island and a bit of room around it.
const COVER_ZONE_HEIGHT: f64 = 48.0;
/// Half the width (CSS px) of that zone, around the island's center. Fixed
/// rather than the island's own width, which shrinks once it tucks away: a
/// window ending between the two widths would make it flip back and forth.
const COVER_ZONE_HALF_WIDTH: f64 = 180.0;

/// Window-space rect (physical px) a window must reach into to count as
/// under the island, from the island's shell (the widest hit rect).
fn cover_zone(rects: &[HitRect], origin: (f64, f64), scale: f64) -> Option<(f64, f64, f64, f64)> {
    let shell = rects
        .iter()
        .max_by(|a, b| a.width.total_cmp(&b.width))?;
    let center = origin.0 + (shell.x + shell.width / 2.0) * scale;
    let half = COVER_ZONE_HALF_WIDTH * scale;
    Some((
        center - half,
        origin.1,
        center + half,
        origin.1 + COVER_ZONE_HEIGHT * scale,
    ))
}

fn overlaps(a: (f64, f64, f64, f64), b: (f64, f64, f64, f64)) -> bool {
    a.0 < b.2 && a.2 > b.0 && a.1 < b.3 && a.3 > b.1
}

/// Whether the app in front reaches under the resting island (a maximized
/// window's title bar or tabs, a window dragged to the top…). `None` when
/// there's no telling: one of our own windows is in front, or the island
/// isn't on screen (hidden, swallowed).
#[cfg(windows)]
fn foreground_under_island(app: &AppHandle, win: &WebviewWindow) -> Option<bool> {
    use windows::Win32::Foundation::RECT;
    use windows::Win32::Graphics::Dwm::{DWMWA_EXTENDED_FRAME_BOUNDS, DwmGetWindowAttribute};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetForegroundWindow, GetWindowRect, IsIconic,
    };

    let fg = unsafe { GetForegroundWindow() };
    if fg.is_invalid() {
        return Some(false);
    }
    let ours = app
        .webview_windows()
        .values()
        .any(|w| w.hwnd().is_ok_and(|h| h.0 == fg.0));
    if ours {
        return None;
    }
    let mut class = [0u16; 64];
    let len = unsafe { GetClassNameW(fg, &mut class) } as usize;
    let class = String::from_utf16_lossy(&class[..len]);
    if matches!(
        class.as_str(),
        "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
    ) || unsafe { IsIconic(fg) }.as_bool()
    {
        return Some(false);
    }

    let (Ok(origin), Ok(scale)) = (win.outer_position(), win.scale_factor()) else {
        return None;
    };
    let zone = {
        let rects = app.state::<HitState>();
        let rects = rects.0.lock().unwrap();
        cover_zone(&rects, (origin.x as f64, origin.y as f64), scale)?
    };

    // The visible frame: maximized windows overhang the screen by their
    // invisible resize borders, which would reach under the island anyway.
    let mut rect = RECT::default();
    let visible = unsafe {
        DwmGetWindowAttribute(
            fg,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            (&raw mut rect).cast(),
            size_of::<RECT>() as u32,
        )
    };
    if visible.is_err() && unsafe { GetWindowRect(fg, &mut rect) }.is_err() {
        return Some(false);
    }
    let rect = (
        rect.left as f64,
        rect.top as f64,
        rect.right as f64,
        rect.bottom as f64,
    );
    Some(overlaps(rect, zone))
}

#[cfg(not(windows))]
fn foreground_under_island(_: &AppHandle, _: &WebviewWindow) -> Option<bool> {
    Some(false)
}

/// Extra room (CSS px) around the island that accepts files dragged in.
const DROP_MARGIN: f64 = 48.0;

#[cfg(windows)]
fn left_button_down() -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
    unsafe { GetAsyncKeyState(VK_LBUTTON.0 as i32) as u16 & 0x8000 != 0 }
}

#[cfg(not(windows))]
fn left_button_down() -> bool {
    false
}

/// Cursor over one of the frontend's rects, grown by `margin` CSS px.
fn cursor_inside(app: &AppHandle, win: &WebviewWindow, margin: f64) -> bool {
    let Some((cx, cy)) = cursor_pos() else {
        return false;
    };
    let (Ok(origin), Ok(scale)) = (win.outer_position(), win.scale_factor()) else {
        return false;
    };
    let rects = app.state::<HitState>();
    let rects = rects.0.lock().unwrap();
    rects.iter().any(|r| {
        let left = origin.x as f64 + (r.x - margin) * scale;
        let top = origin.y as f64 + (r.y - margin).max(0.0) * scale;
        let right = origin.x as f64 + (r.x + r.width + margin) * scale;
        let bottom = origin.y as f64 + (r.y + r.height + margin) * scale;
        cx >= left && cx <= right && cy >= top && cy <= bottom
    })
}

#[cfg(windows)]
fn cursor_pos() -> Option<(f64, f64)> {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
    let mut p = POINT::default();
    unsafe { GetCursorPos(&mut p).ok()? };
    Some((p.x as f64, p.y as f64))
}

#[cfg(not(windows))]
fn cursor_pos() -> Option<(f64, f64)> {
    None
}

#[cfg(windows)]
fn foreground_window() -> isize {
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    unsafe { GetForegroundWindow().0 as isize }
}

#[cfg(not(windows))]
fn foreground_window() -> isize {
    0
}

/// `alwaysOnTop` is only applied once at creation, and Windows can drop the
/// island out of the topmost band afterwards (typically right after boot, when
/// autostart runs before the shell settles): it then sits under whatever app
/// gets focus until the user clicks it. Re-assert it whenever the TOPMOST bit
/// goes missing, and on `force` (foreground change) so another topmost window
/// that just got activated doesn't stay above it.
#[cfg(windows)]
fn ensure_topmost(win: &WebviewWindow, force: bool) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        GWL_EXSTYLE, GetWindowLongPtrW, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE,
        SWP_NOOWNERZORDER, SWP_NOSIZE, SetWindowPos, WS_EX_TOPMOST,
    };

    let Ok(hwnd) = win.hwnd() else {
        return;
    };
    let hwnd = HWND(hwnd.0);
    unsafe {
        let topmost = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) & WS_EX_TOPMOST.0 as isize != 0;
        if topmost && !force {
            return;
        }
        let _ = SetWindowPos(
            hwnd,
            Some(HWND_TOPMOST),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
        );
    }
    crate::glass::restack();
}

#[cfg(not(windows))]
fn ensure_topmost(_: &WebviewWindow, _: bool) {}

/// The taskbar is a topmost window too, and raises itself (clicks, hovering
/// its buttons, the Start menu…) without the foreground always changing: in
/// the taskbar the island would then sit under it until the next switch.
#[cfg(windows)]
fn taskbar_above(win: &WebviewWindow) -> bool {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{GW_HWNDPREV, GetClassNameW, GetWindow};

    let Ok(hwnd) = win.hwnd() else {
        return false;
    };
    // Only the topmost band is above the island: a handful of windows.
    let mut above = unsafe { GetWindow(HWND(hwnd.0), GW_HWNDPREV) };
    for _ in 0..64 {
        let Ok(h) = above else {
            return false;
        };
        if h.is_invalid() {
            return false;
        }
        let mut class = [0u16; 64];
        let len = unsafe { GetClassNameW(h, &mut class) } as usize;
        if matches!(
            String::from_utf16_lossy(&class[..len]).as_str(),
            "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
        ) {
            return true;
        }
        above = unsafe { GetWindow(h, GW_HWNDPREV) };
    }
    false
}

#[cfg(not(windows))]
fn taskbar_above(_: &WebviewWindow) -> bool {
    false
}

/// The island is an overlay, not an app window: it must never look or act
/// like one.
///
/// tao keeps `WS_CAPTION | WS_SYSMENU` on undecorated windows and rewrites
/// the styles on every flag change (each click-through toggle). Tools that
/// draw their own caption buttons on every captioned window (e.g. macOS-style
/// "traffic lights") then put them on the island's full-width strip, right over
/// the minimize/maximize/close buttons of maximized apps. A subclass filters
/// every style change instead: no caption or system menu, and a tool window
/// (also kept out of Alt+Tab). It also keeps Windows from painting a title bar
/// over the strip.
///
/// Nor does it ever become the active window by itself: each of those flag
/// changes ends in `ShowWindow(SW_SHOW)`, which activated the island whenever
/// the pointer crossed it, and so did clicking it. That took the keyboard
/// from the app in use (and made such tools treat the strip as the active
/// window). `WS_EX_NOACTIVATE` keeps clicks from activating it, and position
/// changes lose their activation; only `allow_activation` (typing a question)
/// lets it through. Must run on the window's thread.
#[cfg(windows)]
pub fn make_overlay(win: &WebviewWindow) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Shell::SetWindowSubclass;
    use windows::Win32::UI::WindowsAndMessaging::{
        GWL_EXSTYLE, GWL_STYLE, GetWindowLongW, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE,
        SWP_NOSIZE, SWP_NOZORDER, SetWindowLongW, SetWindowPos,
    };

    let Ok(hwnd) = win.hwnd() else {
        return;
    };
    let hwnd = HWND(hwnd.0);
    unsafe {
        if !SetWindowSubclass(hwnd, Some(overlay_proc), OVERLAY_SUBCLASS, 0).as_bool() {
            log::warn!("island: could not subclass the window");
            return;
        }
        // Rewrite the current styles through the filter.
        SetWindowLongW(hwnd, GWL_STYLE, GetWindowLongW(hwnd, GWL_STYLE));
        SetWindowLongW(hwnd, GWL_EXSTYLE, GetWindowLongW(hwnd, GWL_EXSTYLE));
        let _ = SetWindowPos(
            hwnd,
            None,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
        );
    }
}

#[cfg(not(windows))]
pub fn make_overlay(_: &WebviewWindow) {}

#[cfg(windows)]
const OVERLAY_SUBCLASS: usize = 0x15_1A_4D;

#[cfg(windows)]
unsafe extern "system" fn overlay_proc(
    hwnd: windows::Win32::Foundation::HWND,
    msg: u32,
    wparam: windows::Win32::Foundation::WPARAM,
    lparam: windows::Win32::Foundation::LPARAM,
    _id: usize,
    _data: usize,
) -> windows::Win32::Foundation::LRESULT {
    use windows::Win32::Foundation::{LPARAM, LRESULT};
    use windows::Win32::UI::Shell::DefSubclassProc;
    use windows::Win32::UI::WindowsAndMessaging::{
        GWL_EXSTYLE, GWL_STYLE, STYLESTRUCT, SWP_NOACTIVATE, WINDOWPOS, WM_NCACTIVATE, WM_NCPAINT,
        WM_STYLECHANGING, WM_WINDOWPOSCHANGING, WS_CAPTION, WS_EX_APPWINDOW, WS_EX_NOACTIVATE,
        WS_EX_TOOLWINDOW, WS_SYSMENU,
    };

    match msg {
        // There is no frame, but `DefWindowProc` still paints a classic title bar
        // ("Island for Windows" on a dark band) across the whole strip when the window
        // gets activated (dropping on the shelf, typing a question…).
        WM_NCPAINT => return LRESULT(0),
        // Still delivered (tao tracks focus with it); lParam -1 tells
        // `DefWindowProc` not to repaint the non-client area.
        WM_NCACTIVATE => return unsafe { DefSubclassProc(hwnd, msg, wparam, LPARAM(-1)) },
        WM_STYLECHANGING if lparam.0 != 0 => {
            let change = unsafe { &mut *(lparam.0 as *mut STYLESTRUCT) };
            let which = wparam.0 as i32;
            if which == GWL_STYLE.0 {
                change.styleNew &= !(WS_CAPTION.0 | WS_SYSMENU.0);
            } else if which == GWL_EXSTYLE.0 {
                change.styleNew = (change.styleNew | WS_EX_TOOLWINDOW.0) & !WS_EX_APPWINDOW.0;
                if !FILE_DRAG.load(Ordering::Relaxed) {
                    change.styleNew |= WS_EX_NOACTIVATE.0;
                }
            }
        }
        WM_WINDOWPOSCHANGING if lparam.0 != 0 && !activation_allowed() => {
            let pos = unsafe { &mut *(lparam.0 as *mut WINDOWPOS) };
            pos.flags |= SWP_NOACTIVATE;
        }
        _ => {}
    }
    unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) }
}

/// True when a fullscreen app (game, video, F11 browser, presentation) is in
/// front on the island's monitor.
///
/// Two signals:
/// - Windows' own "busy / D3D fullscreen / presentation" state (the one that
///   silences notifications);
/// - the foreground window's rect matching the monitor *exactly*. Maximized
///   windows overhang the screen by their resize borders (~8px) or stop at the
///   taskbar, so they never match — but browsers in fullscreen stay flagged as
///   "maximized", which is why `IsZoomed` can't be used to rule them out.
#[cfg(windows)]
fn fullscreen_app_active(island: &WebviewWindow) -> bool {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromWindow,
    };
    use windows::Win32::UI::Shell::{
        QUNS_BUSY, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN,
        SHQueryUserNotificationState,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetForegroundWindow, GetWindowRect,
    };

    unsafe {
        let fg = GetForegroundWindow();
        if fg.is_invalid() {
            return false;
        }
        let island_hwnd = island.hwnd().map(|h| h.0).unwrap_or(std::ptr::null_mut());
        if fg.0 == island_hwnd {
            return false;
        }

        // The desktop and shell windows span the whole screen too.
        let mut class = [0u16; 64];
        let len = GetClassNameW(fg, &mut class) as usize;
        let class = String::from_utf16_lossy(&class[..len]);
        if matches!(
            class.as_str(),
            "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
        ) {
            return false;
        }

        let fg_monitor = MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST);
        let island_monitor = MonitorFromWindow(HWND(island_hwnd), MONITOR_DEFAULTTONEAREST);
        if fg_monitor != island_monitor {
            return false;
        }

        if let Ok(state) = SHQueryUserNotificationState()
            && (state == QUNS_BUSY
                || state == QUNS_RUNNING_D3D_FULL_SCREEN
                || state == QUNS_PRESENTATION_MODE)
        {
            return true;
        }

        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if !GetMonitorInfoW(fg_monitor, &mut info).as_bool() {
            return false;
        }
        let mut rect = RECT::default();
        if GetWindowRect(fg, &mut rect).is_err() {
            return false;
        }
        let m = info.rcMonitor;
        rect.left == m.left && rect.top == m.top && rect.right == m.right && rect.bottom == m.bottom
    }
}

#[cfg(not(windows))]
fn fullscreen_app_active(_: &WebviewWindow) -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::{HitRect, click_through, cover_zone, overlaps};

    fn rect(x: f64, width: f64) -> HitRect {
        HitRect {
            x,
            y: 0.0,
            width,
            height: 40.0,
        }
    }

    #[test]
    fn cover_zone_follows_the_shell_not_its_bubbles() {
        // Shell 300 px wide at x 800, an ambient bubble to its left.
        let rects = [rect(800.0, 300.0), rect(740.0, 50.0)];
        let zone = cover_zone(&rects, (0.0, 0.0), 1.0).unwrap();
        assert_eq!(zone, (770.0, 0.0, 1130.0, 48.0));
        // Same zone once tucked into a narrow sliver at the same center.
        let tucked = cover_zone(&[rect(900.0, 100.0)], (0.0, 0.0), 1.0).unwrap();
        assert_eq!(tucked, zone);
    }

    #[test]
    fn cover_zone_scales_to_physical_px() {
        let zone = cover_zone(&[rect(100.0, 100.0)], (1920.0, 0.0), 1.5).unwrap();
        assert_eq!(zone, (1920.0 + 225.0 - 270.0, 0.0, 1920.0 + 225.0 + 270.0, 72.0));
    }

    #[test]
    fn no_island_no_zone() {
        assert_eq!(cover_zone(&[], (0.0, 0.0), 1.0), None);
    }

    #[test]
    fn maximized_window_is_under_the_island_but_one_lower_down_is_not() {
        let zone = (770.0, 0.0, 1130.0, 48.0);
        assert!(overlaps((0.0, 0.0, 1920.0, 1032.0), zone));
        assert!(!overlaps((0.0, 120.0, 1920.0, 1032.0), zone));
        // Snapped to the left half, ending before the island.
        assert!(!overlaps((0.0, 0.0, 760.0, 1032.0), zone));
    }

    #[test]
    fn takes_the_cursor_only_over_the_island_or_its_drop_zone() {
        assert_eq!(click_through(false, false, false), Some(true));
        assert_eq!(click_through(false, true, false), Some(false));
        assert_eq!(click_through(false, false, true), Some(false));
    }

    /// Regression: the island's own drag must not turn its window back into
    /// a target, wherever the cursor is.
    #[test]
    fn leaves_the_window_alone_during_its_own_drag() {
        for inside in [false, true] {
            for drop_zone in [false, true] {
                assert_eq!(click_through(true, inside, drop_zone), None);
            }
        }
    }
}
