//! "What's new" window: the release notes of this version and the ones before.
//!
//! The notes (`docs/whats-new/*.md`) are bundled with the frontend, which
//! also decides when to show them on its own: the island window opens this one
//! once after an update (see `src/whats-new/auto.ts`). The tray menu and the
//! About page open it on demand.

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

pub const LABEL: &str = "whats-new";
const SIZE: (f64, f64) = (560.0, 680.0);

#[tauri::command]
pub fn open_whats_new(app: AppHandle) {
    open(&app);
}

pub fn open(app: &AppHandle) {
    if let Some(win) = app.get_webview_window(LABEL) {
        crate::settings::bring_to_front(&win);
        return;
    }
    // Same as the settings window: building a webview on the main thread
    // deadlocks on Windows, so build it from another one.
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(e) = create(&app) {
            log::warn!("what's new window: {e}");
        }
    });
}

fn create(app: &AppHandle) -> tauri::Result<()> {
    let win = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html".into()))
        .title(crate::i18n::t(app, "window.whatsNew"))
        .inner_size(SIZE.0, SIZE.1)
        .resizable(false)
        .center()
        // Custom titlebar lives in the webview (see `WhatsNewApp.tsx`).
        .decorations(false)
        .background_color(tauri::webview::Color(12, 12, 16, 255))
        .additional_browser_args(crate::memory::BROWSER_ARGS)
        .build()?;
    crate::memory::trim_when_minimized(&win);
    let target = win.clone();
    win.run_on_main_thread(move || crate::settings::bring_to_front(&target))
}
