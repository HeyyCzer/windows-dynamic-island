// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if dynamic_island_lib::download_cleanup::ignore_legacy_host_invocation() {
        return;
    }
    // Claude Code statusline bridge: short-lived CLI mode, no GUI.
    if std::env::args().any(|a| a == dynamic_island_lib::STATUSLINE_BRIDGE_FLAG) {
        dynamic_island_lib::run_statusline_bridge();
        return;
    }
    dynamic_island_lib::run()
}
