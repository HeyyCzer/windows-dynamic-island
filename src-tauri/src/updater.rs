//! Self-update from GitHub releases.
//!
//! The release workflow publishes a signed `latest.json` next to the
//! installers of every release (public key in `tauri.conf.json`). Installed
//! builds check it shortly after startup and every few hours after; what a
//! found update does depends on the mode picked in the About page (setting
//! `updates.mode`):
//! - auto (default): installed right away, silently (`installMode: quiet`);
//!   the installer restarts the app when done;
//! - download: downloaded, then offered in the tray and the About page;
//! - notify: only offered there; downloaded once the user picks it;
//! - off: no checks of its own; the About page can still check.
//!
//! Two channels, picked in the About page (setting `updates.channel`):
//! - stable: the endpoint in `tauri.conf.json`, the `latest.json` of GitHub's
//!   "latest" release, which never is a pre-release;
//! - beta: the `latest.json` of the newest release, pre-releases included
//!   (`vX.Y.Z-beta.N` tags), looked up through the GitHub API. A beta build
//!   reaches the final `X.Y.Z` too, since it's newer than any `X.Y.Z-beta.N`.
//!
//! Without the setting, a beta build follows beta and any other build stable.
//! Going back to stable from a beta doesn't downgrade: the app stays on the
//! beta until a stable release is newer.

use std::sync::Mutex;
use std::time::Duration;

use semver::Version;
use serde_json::Value;
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

const FIRST_CHECK: Duration = Duration::from_secs(5);
const INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);

/// Setting holding the channel: `"stable"` or `"beta"`.
const CHANNEL_KEY: &str = "updates.channel";
/// Setting holding what a found update does: see [`Mode`].
const MODE_KEY: &str = "updates.mode";
/// Newest releases first (by creation date), pre-releases included.
const RELEASES_API: &str = "https://api.github.com/repos/HeyyCzer/windows-island/releases?per_page=30";
/// The updater manifest tauri-action uploads to each release.
const FEED_ASSET: &str = "latest.json";

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Channel {
    Stable,
    Beta,
}

/// The channel the user picked, or the one the running build belongs to.
fn channel(app: &AppHandle) -> Channel {
    let picked = app
        .try_state::<crate::settings::Settings>()
        .and_then(|s| s.get(CHANNEL_KEY));
    match picked.as_ref().and_then(Value::as_str) {
        Some("beta") => Channel::Beta,
        Some("stable") => Channel::Stable,
        _ => default_channel(&app.package_info().version),
    }
}

fn default_channel(version: &Version) -> Channel {
    if version.pre.is_empty() {
        Channel::Stable
    } else {
        Channel::Beta
    }
}

/// What the background checks do with a found update.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Mode {
    /// Download and install it without asking.
    Auto,
    /// Download it and offer to install it.
    Download,
    /// Only offer it; it's downloaded when the user picks it.
    Notify,
    /// No background checks.
    Off,
}

fn mode(app: &AppHandle) -> Mode {
    let picked = app
        .try_state::<crate::settings::Settings>()
        .and_then(|s| s.get(MODE_KEY));
    parse_mode(picked.as_ref().and_then(Value::as_str))
}

fn parse_mode(value: Option<&str>) -> Mode {
    match value {
        Some("download") => Mode::Download,
        Some("notify") => Mode::Notify,
        Some("off") => Mode::Off,
        _ => Mode::Auto,
    }
}

/// An update waiting for the user, with the channel it came from (dropped if
/// the user switches channels).
struct Found {
    update: Update,
    /// The installer, once downloaded.
    bytes: Option<Vec<u8>>,
    channel: Channel,
}

#[derive(Default)]
pub struct Pending(Mutex<Option<Found>>);

pub fn spawn(app: AppHandle) {
    if cfg!(debug_assertions) {
        return; // dev builds would "update" into the released app
    }
    if crate::portable::is_portable() {
        return; // the installer would land elsewhere; portable users re-download
    }
    if crate::store::IS_STORE {
        return; // the Microsoft Store updates it
    }
    app.manage(Pending::default());
    std::thread::spawn(move || {
        std::thread::sleep(FIRST_CHECK);
        loop {
            let mode = mode(&app);
            if mode != Mode::Off {
                match tauri::async_runtime::block_on(check(&app, mode != Mode::Notify)) {
                    Ok(Some(_)) if mode == Mode::Auto => install(&app),
                    Ok(_) => {}
                    Err(e) => log::warn!("update check failed: {e}"),
                }
            }
            std::thread::sleep(INTERVAL);
        }
    });
}

/// Look for a newer release on the current channel and, with `download`,
/// download it. Returns the version waiting to be installed, if any.
async fn check(app: &AppHandle, download: bool) -> Result<Option<String>, String> {
    let channel = channel(app);
    let waiting = {
        let state = app.state::<Pending>();
        let mut pending = state.0.lock().unwrap();
        match pending.take() {
            Some(found) if found.channel == channel => Some(found),
            _ => None, // nothing, or from the other channel
        }
    };
    if let Some(mut found) = waiting {
        // Already waiting on the user; download it now if asked to.
        if download && found.bytes.is_none() {
            let bytes = found.update.download(|_, _| {}, || {}).await;
            found.bytes = bytes.inspect_err(|e| log::warn!("update download failed: {e}")).ok();
        }
        let version = found.update.version.clone();
        *app.state::<Pending>().0.lock().unwrap() = Some(found);
        return Ok(Some(version));
    }
    let updater = match channel {
        Channel::Stable => app.updater(),
        Channel::Beta => {
            let feed = tauri::async_runtime::spawn_blocking(beta_feed)
                .await
                .map_err(|e| e.to_string())??;
            app.updater_builder().endpoints(vec![feed]).and_then(|b| b.build())
        }
    }
    .map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Ok(None);
    };
    let bytes = if download {
        Some(
            update
                .download(|_, _| {}, || {})
                .await
                .map_err(|e| e.to_string())?,
        )
    } else {
        None
    };
    let version = update.version.clone();
    *app.state::<Pending>().0.lock().unwrap() = Some(Found {
        update,
        bytes,
        channel,
    });
    crate::tray::show_update(app, &version);
    Ok(Some(version))
}

/// URL of the newest release's `latest.json`, pre-releases included.
fn beta_feed() -> Result<url::Url, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(20)))
        .build()
        .into();
    let body = agent
        .get(RELEASES_API)
        .header("User-Agent", "windows-island")
        .header("Accept", "application/vnd.github+json")
        .call()
        .map_err(|e| format!("release list: {e}"))?
        .body_mut()
        .read_to_string()
        .map_err(|e| format!("release list: {e}"))?;
    let releases: Vec<Value> = serde_json::from_str(&body).map_err(|e| format!("release list: {e}"))?;
    let feed = newest_feed(&releases).ok_or("no release with an update manifest")?;
    url::Url::parse(&feed).map_err(|e| e.to_string())
}

/// The `latest.json` download URL of the highest-versioned published release
/// (GitHub API release objects) that has one.
fn newest_feed(releases: &[Value]) -> Option<String> {
    releases
        .iter()
        .filter(|r| !r["draft"].as_bool().unwrap_or(false))
        .filter_map(|r| {
            let tag = r["tag_name"].as_str()?;
            let version = Version::parse(tag.strip_prefix('v').unwrap_or(tag)).ok()?;
            let url = r["assets"]
                .as_array()?
                .iter()
                .find(|a| a["name"].as_str() == Some(FEED_ASSET))?["browser_download_url"]
                .as_str()?
                .to_owned();
            Some((version, url))
        })
        .max_by(|(a, _), (b, _)| a.cmp(b))
        .map(|(_, url)| url)
}

/// Manual check from the About page. Errors with `"portable"` on portable
/// builds, `"store"` on the Microsoft Store edition and `"dev"` on dev builds,
/// which never self-update.
#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<Option<String>, String> {
    if crate::portable::is_portable() {
        return Err("portable".into());
    }
    if crate::store::IS_STORE {
        return Err("store".into());
    }
    if app.try_state::<Pending>().is_none() {
        return Err("dev".into());
    }
    check(&app, true)
        .await
        .inspect_err(|e| log::warn!("update check failed: {e}"))
}

/// The update a background check found, so the About page can offer it
/// without checking again.
#[tauri::command]
pub fn pending_update(app: AppHandle) -> Option<String> {
    let pending = app.try_state::<Pending>()?;
    let found = pending.0.lock().unwrap();
    found.as_ref().map(|f| f.update.version.clone())
}

/// Install the pending update from the About page.
#[tauri::command]
pub fn install_update(app: AppHandle) {
    install(&app);
}

/// Install the pending update, downloading it first if it isn't yet (notify
/// mode). On Windows the installer takes over and the app exits; the
/// installer starts it again when done.
pub fn install(app: &AppHandle) {
    let Some(pending) = app.try_state::<Pending>() else {
        return;
    };
    let Some(found) = pending.0.lock().unwrap().take() else {
        return;
    };
    let app = app.clone();
    // Off the caller's thread: the tray menu calls this on the main thread.
    std::thread::spawn(move || {
        let Found { update, bytes, channel } = found;
        let bytes = match bytes {
            Some(bytes) => bytes,
            None => match tauri::async_runtime::block_on(update.download(|_, _| {}, || {})) {
                Ok(bytes) => bytes,
                Err(e) => {
                    log::error!("update download failed: {e}");
                    // Keep offering it: the user can try again.
                    let state = app.state::<Pending>();
                    state.0.lock().unwrap().get_or_insert(Found {
                        update,
                        bytes: None,
                        channel,
                    });
                    return;
                }
            },
        };
        if let Err(e) = update.install(bytes) {
            log::error!("update install failed: {e}");
            return;
        }
        app.restart();
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn release(tag: &str, draft: bool, feed: bool) -> Value {
        let assets = if feed {
            json!([
                { "name": "setup.exe", "browser_download_url": format!("https://x/{tag}/setup.exe") },
                { "name": "latest.json", "browser_download_url": format!("https://x/{tag}/latest.json") },
            ])
        } else {
            json!([])
        };
        json!({ "tag_name": tag, "draft": draft, "assets": assets })
    }

    #[test]
    fn newest_feed_takes_the_highest_version_prereleases_included() {
        // Listed by creation date: a stable hotfix published after a beta.
        let releases = [
            release("v0.6.5", false, true),
            release("v0.7.0-beta.2", false, true),
            release("v0.7.0-beta.1", false, true),
            release("v0.6.4", false, true),
        ];
        assert_eq!(newest_feed(&releases).as_deref(), Some("https://x/v0.7.0-beta.2/latest.json"));
    }

    #[test]
    fn newest_feed_prefers_the_final_release_over_its_betas() {
        let releases = [release("v0.7.0-beta.2", false, true), release("v0.7.0", false, true)];
        assert_eq!(newest_feed(&releases).as_deref(), Some("https://x/v0.7.0/latest.json"));
    }

    #[test]
    fn newest_feed_skips_drafts_and_releases_without_a_manifest() {
        let releases = [
            release("v0.8.0", true, true),
            release("v0.7.1", false, false),
            release("not-a-version", false, true),
            release("v0.7.0", false, true),
        ];
        assert_eq!(newest_feed(&releases).as_deref(), Some("https://x/v0.7.0/latest.json"));
        assert_eq!(newest_feed(&[]), None);
    }

    #[test]
    fn mode_defaults_to_auto() {
        assert_eq!(parse_mode(None), Mode::Auto);
        assert_eq!(parse_mode(Some("auto")), Mode::Auto);
        assert_eq!(parse_mode(Some("something-newer")), Mode::Auto);
        assert_eq!(parse_mode(Some("download")), Mode::Download);
        assert_eq!(parse_mode(Some("notify")), Mode::Notify);
        assert_eq!(parse_mode(Some("off")), Mode::Off);
    }

    #[test]
    fn default_channel_follows_the_build() {
        assert_eq!(default_channel(&Version::parse("0.6.4").unwrap()), Channel::Stable);
        assert_eq!(default_channel(&Version::parse("0.7.0-beta.1").unwrap()), Channel::Beta);
    }
}
