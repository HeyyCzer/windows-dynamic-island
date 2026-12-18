use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;

use tauri::image::Image;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};

use crate::i18n;
use crate::window::{ISLAND_LABEL, RECENTER_EVENT};

const TRAY_ID: &str = "main";
/// Swallowed by the black hole (tray click): the island stays hidden, even across restarts.
pub const HIDDEN_KEY: &str = "island.hidden";

/// Menu items kept around so their labels can follow the UI language.
struct TrayItems {
    menu: Menu<Wry>,
    /// Added once an update is downloaded, with its version.
    update: Mutex<Option<(MenuItem<Wry>, String)>>,
    toggle: MenuItem<Wry>,
    settings: MenuItem<Wry>,
    whats_new: MenuItem<Wry>,
    autostart: CheckMenuItem<Wry>,
    recenter: MenuItem<Wry>,
    quit: MenuItem<Wry>,
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let t = |key| i18n::t(app, key);
    let autostart_on = crate::autostart::is_enabled(app);
    let autostart = CheckMenuItem::with_id(
        app,
        "autostart",
        t("tray.autostart"),
        true,
        autostart_on,
        None::<&str>,
    )?;
    let toggle = MenuItem::with_id(
        app,
        "toggle",
        t(toggle_key(is_hidden(app))),
        true,
        None::<&str>,
    )?;
    let settings = MenuItem::with_id(app, "settings", t("tray.settings"), true, None::<&str>)?;
    let whats_new = MenuItem::with_id(app, "whats-new", t("tray.whatsNew"), true, None::<&str>)?;
    let recenter = MenuItem::with_id(app, "recenter", t("tray.recenter"), true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", t("tray.quit"), true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &toggle,
            &settings,
            &whats_new,
            &autostart,
            &recenter,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;
    app.manage(TrayItems {
        menu: menu.clone(),
        update: Mutex::default(),
        toggle: toggle.clone(),
        settings: settings.clone(),
        whats_new: whats_new.clone(),
        autostart: autostart.clone(),
        recenter: recenter.clone(),
        quit: quit.clone(),
    });

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Island for Windows")
        .menu(&menu)
        // Left click: the black hole swallows the island / gives it back.
        // Double click: settings. Right click: menu.
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| match event {
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } => left_click(tray.app_handle()),
            TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } => double_click(tray.app_handle()),
            _ => {}
        })
        .on_menu_event(move |app, event| match event.id().as_ref() {
            "toggle" => toggle_hidden(app),
            "autostart" => {
                let enabled = crate::autostart::is_enabled(app);
                let now = crate::autostart::set(app, !enabled).unwrap_or(enabled);
                let _ = autostart.set_checked(now);
            }
            "settings" => {
                let _ = crate::settings::open(app);
            }
            "whats-new" => crate::whats_new::open(app),
            "recenter" => {
                if let Some(win) = app.get_webview_window(ISLAND_LABEL) {
                    let _ = crate::display::place(&win);
                }
                let _ = app.emit(RECENTER_EVENT, ());
            }
            "update" => crate::updater::install(app),
            "quit" => app.exit(0),
            _ => {}
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    sync_hidden(app);
    Ok(())
}

/// Bumped by every left click and double click: a pending single click only
/// acts if nothing came after it.
static CLICKS: AtomicU64 = AtomicU64::new(0);
/// A double click ends with one more button-up, which isn't a click of its own.
static SKIP_UP: AtomicBool = AtomicBool::new(false);

/// A double click arrives as up, double click, up: the first click waits out
/// the double-click time, so a double click doesn't also hide and show the island.
fn left_click(app: &AppHandle) {
    if SKIP_UP.swap(false, Ordering::Relaxed) {
        return;
    }
    let click = CLICKS.fetch_add(1, Ordering::Relaxed) + 1;
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(double_click_time());
        if CLICKS.load(Ordering::Relaxed) == click {
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || toggle_hidden(&handle));
        }
    });
}

fn double_click(app: &AppHandle) {
    CLICKS.fetch_add(1, Ordering::Relaxed);
    SKIP_UP.store(true, Ordering::Relaxed);
    let _ = crate::settings::open(app);
}

/// The system's double-click time (the user can change it).
fn double_click_time() -> Duration {
    #[cfg(windows)]
    let ms = unsafe { windows::Win32::UI::Input::KeyboardAndMouse::GetDoubleClickTime() };
    #[cfg(not(windows))]
    let ms = 500;
    Duration::from_millis(u64::from(ms))
}

pub fn is_hidden(app: &AppHandle) -> bool {
    app.try_state::<crate::settings::Settings>()
        .and_then(|s| s.get(HIDDEN_KEY))
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
}

/// The frontend plays the black hole animation when the setting changes.
pub fn toggle_hidden(app: &AppHandle) {
    crate::settings::set(app, HIDDEN_KEY, serde_json::Value::Bool(!is_hidden(app)));
}

/// The app icon, greyed out and faded: shown in the tray while the island is hidden.
fn dimmed(icon: &Image<'_>) -> Image<'static> {
    let mut rgba = icon.rgba().to_vec();
    for px in rgba.as_chunks_mut::<4>().0 {
        let luma = (px[0] as u32 * 299 + px[1] as u32 * 587 + px[2] as u32 * 114) / 1000;
        px[..3].fill(luma as u8);
        px[3] = (px[3] as u32 * 45 / 100) as u8;
    }
    Image::new_owned(rgba, icon.width(), icon.height())
}

fn toggle_key(hidden: bool) -> &'static str {
    if hidden { "tray.show" } else { "tray.hide" }
}

/// Menu label, icon and tooltip follow the hidden state.
pub fn sync_hidden(app: &AppHandle) {
    let hidden = is_hidden(app);
    if let Some(items) = app.try_state::<TrayItems>() {
        let _ = items.toggle.set_text(i18n::t(app, toggle_key(hidden)));
    }
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };
    let icon = app
        .default_window_icon()
        .map(|icon| if hidden { dimmed(icon) } else { icon.clone() });
    let _ = tray.set_icon(icon);
    let tooltip = if hidden {
        i18n::t(app, "tray.hiddenTooltip")
    } else {
        "Island for Windows".to_string()
    };
    let _ = tray.set_tooltip(Some(tooltip));
}

/// Re-apply labels after the UI language changed.
pub fn relabel(app: &AppHandle) {
    let Some(items) = app.try_state::<TrayItems>() else {
        return;
    };
    let t = |key| i18n::t(app, key);
    let _ = items.toggle.set_text(t(toggle_key(is_hidden(app))));
    let _ = items.settings.set_text(t("tray.settings"));
    let _ = items.whats_new.set_text(t("tray.whatsNew"));
    let _ = items.autostart.set_text(t("tray.autostart"));
    let _ = items.recenter.set_text(t("tray.recenter"));
    let _ = items.quit.set_text(t("tray.quit"));
    if let Some((item, version)) = &*items.update.lock().unwrap() {
        let _ = item.set_text(update_label(app, version));
    }
}

/// Offer a downloaded update at the top of the menu.
pub fn show_update(app: &AppHandle, version: &str) {
    let Some(items) = app.try_state::<TrayItems>() else {
        return;
    };
    let mut update = items.update.lock().unwrap();
    if let Some((item, current)) = &mut *update {
        *current = version.to_string();
        let _ = item.set_text(update_label(app, version));
        return;
    }
    let Ok(item) = MenuItem::with_id(
        app,
        "update",
        update_label(app, version),
        true,
        None::<&str>,
    ) else {
        return;
    };
    let _ = items.menu.insert(&item, 0);
    if let Ok(separator) = PredefinedMenuItem::separator(app) {
        let _ = items.menu.insert(&separator, 1);
    }
    *update = Some((item, version.to_string()));
}

fn update_label(app: &AppHandle, version: &str) -> String {
    i18n::t(app, "tray.update").replace("{version}", version)
}

/// Register autostart the first time the installed app runs.
pub fn enable_autostart_on_first_run(app: &AppHandle) {
    if cfg!(debug_assertions) {
        return; // never register the dev binary
    }
    if crate::portable::is_portable() {
        return; // may run from a removable drive; left to the user
    }
    let Ok(dir) = app.path().app_config_dir() else {
        return;
    };
    let marker = dir.join(".autostart-initialized");
    if marker.exists() {
        return;
    }
    let _ = std::fs::create_dir_all(&dir);
    if crate::autostart::set(app, true).is_ok() {
        let _ = std::fs::write(marker, b"1");
    }
}
