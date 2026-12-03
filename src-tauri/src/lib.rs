mod autostart;
mod blur;
mod capture_privacy;
mod display;
mod diagnostics;
pub mod download_cleanup;
mod file_drop;
mod hub;
mod i18n;
mod island_intelligence;
mod navopath;
mod uniscout;
mod sports;
mod pip;
mod portable;
mod plugins;
mod providers;
mod screen;
mod settings;
mod sound;
mod status_ring;
mod store;
mod tray;
mod updater;
mod vpn;
mod window;

use std::sync::Arc;

use tauri::{AppHandle, Emitter, Manager, WindowEvent};
use tauri_plugin_global_shortcut::ShortcutState;

use hub::Hub;
use providers::Providers;

pub use providers::claude::statusline::BRIDGE_FLAG as STATUSLINE_BRIDGE_FLAG;
pub use providers::claude::statusline::run_bridge as run_statusline_bridge;

pub fn run() {
    tauri::Builder::default()
        // Must be registered first. Relaunching opens settings at its home page.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            let _ = settings::open_home(app);
        }))
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    // See `providers/shortcuts.rs`.
                    if event.state() == ShortcutState::Pressed
                        && let Some(target) = providers::shortcuts::event_for(shortcut)
                    {
                        match target {
                            providers::shortcuts::ShortcutTarget::Module(id) => open_module(app, &id),
                            providers::shortcuts::ShortcutTarget::VisibilityToggle => tray::toggle_hidden(app),
                            providers::shortcuts::ShortcutTarget::MacCompactToggle => {
                                let _ = app.emit("island://toggle-mac-compact-visibility", ());
                            }
                        }
                    }
                })
                .build(),
        )
        .manage(status_ring::TaskbarRing::default())
        .manage(island_intelligence::Requests::default())
        .manage(island_intelligence::EffectWindows::default())
        .manage(window::HitState::default())
        .manage(window::DragState::default())
        .manage(i18n::Locale::default())
        .setup(|app| {
            let handle = app.handle().clone();
            download_cleanup::remove_legacy_tracker();
            app.manage(settings::Settings::load(&handle));
            app.manage(diagnostics::Diagnostics::new(&handle));
            diagnostics::record(&handle, "info", "application", "Application started.");
            diagnostics::start_sampler(handle.clone());
            blur::setup(&handle)?;

            let hub = Arc::new(Hub::new(handle.clone()));
            let providers = providers::registry();
            for provider in &providers {
                provider.clone().start(hub.clone());
            }
            app.manage(hub);
            app.manage(Providers(providers));

            if let Some(win) = app.get_webview_window(window::ISLAND_LABEL) {
                window::make_overlay(&win);
                let diagnostic_handle = handle.clone();
                win.on_window_event(move |event| match event {
                    WindowEvent::Moved(_) => diagnostics::record_throttled(
                        &diagnostic_handle,
                        "island-moved",
                        std::time::Duration::from_secs(3),
                        "info",
                        "window",
                        "Island window moved.",
                    ),
                    WindowEvent::Resized(_) => diagnostics::record_throttled(
                        &diagnostic_handle,
                        "island-resized",
                        std::time::Duration::from_secs(3),
                        "info",
                        "window",
                        "Island window size changed.",
                    ),
                    WindowEvent::ScaleFactorChanged { .. } => diagnostics::record_throttled(
                        &diagnostic_handle,
                        "island-dpi",
                        std::time::Duration::from_secs(3),
                        "info",
                        "display",
                        "Island DPI scale changed.",
                    ),
                    WindowEvent::Destroyed => diagnostics::record(&diagnostic_handle, "info", "window", "Island window destroyed."),
                    _ => {}
                });
                display::place(&win)?;
                win.set_ignore_cursor_events(true)?;
                win.show()?;
                file_drop::hook(&handle, &win);
            }
            window::spawn_hit_test(handle.clone());
            display::spawn_placement(handle.clone());
            status_ring::spawn(handle.clone());

            tray::setup(&handle)?;
            tray::enable_autostart_on_first_run(&handle);
            updater::spawn(handle.clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            providers::get_snapshot,
            status_ring::status_ring_read,
            status_ring::status_ring_read_all,
            status_ring::status_ring_set_taskbar,
            status_ring::status_ring_set_taskbar_all,
            status_ring::status_ring_taskbar,
            status_ring::status_ring_open_island,
            providers::provider_action,
            window::set_hit_rects,
            window::set_dragging,
            window::is_fullscreen_active,
            window::focus_island,
            window::restore_focus,
            display::list_monitors,
            display::island_taskbar_center,
            diagnostics::diagnostics_snapshot,
            diagnostics::diagnostics_logs,
            diagnostics::diagnostics_clear_logs,
            diagnostics::diagnostics_set_page_open,
            diagnostics::diagnostics_island_state,
            diagnostics::diagnostics_frontend_error,
            settings::get_settings,
            settings::set_setting,
            settings::open_settings,
            settings::get_autostart,
            settings::set_autostart,
            settings::open_repo,
            settings::open_external,
            settings::open_in_folder,
            settings::everything_query,
            blur::set_blur_rect,
            navopath::navopath_mcp_request,
            uniscout::uniscout_courses,
            sports::sports_data,
            vpn::vpn_request,
            capture_privacy::capture_privacy,
            plugins::plugin_catalog,
            plugins::plugin_download,
            plugins::plugin_import,
            plugins::plugin_load,
            plugins::plugin_remove,
            plugins::plugin_rollback,
            plugins::plugin_save_settings,
            plugins::plugin_resolve_settings,
            plugins::plugin_steam_friends,
            island_intelligence::island_intelligence_chat,
            island_intelligence::island_intelligence_cancel,
            island_intelligence::island_intelligence_models,
            island_intelligence::island_intelligence_test_connection,
            island_intelligence::island_intelligence_transcribe,
            island_intelligence::island_intelligence_speak,
            island_intelligence::island_intelligence_set_audio_capture,
            island_intelligence::island_intelligence_show_effect,
            island_intelligence::island_intelligence_stop_effect,
            updater::check_update,
            updater::install_update,
            i18n::set_locale,
            pip::open_pip,
            pip::close_pip,
            pip::is_pip_open,
            pip::pip_snap,
            pip::pip_resize,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

fn open_module(app: &AppHandle, id: &str) {
	if tray::is_hidden(app) {
		return;
	}
	if let Some(win) = app.get_webview_window(window::ISLAND_LABEL) {
		window::allow_activation();
		let _ = win.set_focus();
	}
	let _ = app.emit("island://toggle-module", id);
}

