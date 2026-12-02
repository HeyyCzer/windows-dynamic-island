//! Disable the retired browser download bridge left by older app versions.

#[cfg(windows)]
const LEGACY_HOST: &str = "com.island.download_tracker";
#[cfg(windows)]
const LEGACY_ORIGIN: &str = "chrome-extension://labjbgcacloclbhlfkghjafhlcncpgdg/";

#[cfg(windows)]
const BROWSER_HOSTS: [&str; 3] = [
    r"Software\Google\Chrome\NativeMessagingHosts",
    r"Software\Microsoft\Edge\NativeMessagingHosts",
    r"Software\Vivaldi\NativeMessagingHosts",
];

/// Remove only the old app-owned browser host and extension payload. Keep the
/// user's saved download history and downloaded files untouched.
pub fn remove_legacy_tracker() {
    #[cfg(windows)]
    {
        use windows_registry::CURRENT_USER;
        for key in BROWSER_HOSTS {
            let _ = CURRENT_USER.remove_tree(format!(r"{key}\{LEGACY_HOST}"));
        }

        if let Some(app_data) = std::env::var_os("APPDATA") {
            let bridge = std::path::PathBuf::from(app_data)
                .join(env!("APP_IDENTIFIER"))
                .join("download-bridge");
            for path in [bridge.join("enabled"), bridge.join("host.json")] {
                if let Err(error) = std::fs::remove_file(path)
                    && error.kind() != std::io::ErrorKind::NotFound
                {
                    log::warn!("Could not disable retired download bridge file: {error}");
                }
            }
            if let Err(error) = std::fs::remove_dir_all(bridge.join("extension"))
                && error.kind() != std::io::ErrorKind::NotFound
            {
                log::warn!("Could not remove retired download extension files: {error}");
            }
        }
    }
}

/// A browser may already have cached the old Native Messaging registration.
/// Exit quietly instead of opening the app if it launches the updated exe.
pub fn ignore_legacy_host_invocation() -> bool {
    #[cfg(windows)]
    {
        return std::env::args().skip(1).any(|argument| argument == LEGACY_ORIGIN);
    }
    #[cfg(not(windows))]
    false
}
