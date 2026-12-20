//! Short alert sounds: Windows' own (the calendar chime) and audio files (the
//! Claude Code alerts, MP3 / WAV / WMA through MCI), plus a picker for them.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

use tauri::{AppHandle, Manager};

use crate::settings::Settings;

/// Loudness in percent from a `*Volume` setting; full when unset.
pub fn volume(app: &AppHandle, key: &str) -> u32 {
    app.state::<Settings>()
        .get(key)
        .and_then(|v| v.as_f64())
        .map_or(100, percent)
}

/// A volume from the frontend, kept within 0–100.
pub fn percent(v: f64) -> u32 {
    v.clamp(0.0, 100.0).round() as u32
}

/// One of Windows' sounds by alias (`HKCU\AppEvents\EventLabels`), e.g.
/// "Notification.Reminder", at `volume` percent; nothing when the user turned
/// it off.
pub fn system(alias: &str, volume: u32) {
    if volume == 0 {
        return;
    }
    // PlaySound has no volume: below full, play the sound's file instead.
    if volume < 100
        && let Some(path) = system_file(alias)
    {
        file(&path, volume);
        return;
    }
    #[cfg(windows)]
    unsafe {
        use windows::Win32::Media::Audio::{PlaySoundW, SND_ALIAS, SND_ASYNC, SND_NODEFAULT};
        let alias = windows::core::HSTRING::from(alias);
        let _ = PlaySoundW(&alias, None, SND_ALIAS | SND_ASYNC | SND_NODEFAULT);
    }
    #[cfg(not(windows))]
    let _ = alias;
}

/// The file Windows plays for a sound alias, from the current sound scheme.
#[cfg(windows)]
fn system_file(alias: &str) -> Option<PathBuf> {
    use windows::Win32::System::Registry::{
        HKEY_CURRENT_USER, RRF_RT_REG_EXPAND_SZ, RRF_RT_REG_SZ, RegGetValueW,
    };
    let key =
        windows::core::HSTRING::from(format!(r"AppEvents\Schemes\Apps\.Default\{alias}\.Current"));
    let mut buf = [0u16; 1024];
    let mut size = std::mem::size_of_val(&buf) as u32;
    // Expands `%SystemRoot%` and the like by itself.
    let ok = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            &key,
            None,
            RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ,
            None,
            Some(buf.as_mut_ptr().cast()),
            Some(&mut size),
        )
    }
    .is_ok();
    if !ok {
        return None;
    }
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    let path = PathBuf::from(String::from_utf16_lossy(&buf[..len]));
    // Older schemes name a file in Windows' Media folder.
    let path = if path.is_absolute() {
        path
    } else {
        PathBuf::from(std::env::var_os("SystemRoot")?)
            .join("Media")
            .join(path)
    };
    path.is_file().then_some(path)
}

#[cfg(not(windows))]
fn system_file(_alias: &str) -> Option<PathBuf> {
    None
}

/// Plays an audio file in the background at `volume` percent; overlapping
/// calls play together.
pub fn file(path: &Path, volume: u32) {
    if volume == 0 {
        return;
    }
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let alias = format!("island-sound-{}", NEXT.fetch_add(1, Ordering::Relaxed));
    let path = path.to_string_lossy().replace('"', "");
    std::thread::spawn(move || {
        // `wait` blocks this thread until the end, so the device can be closed.
        if mci(&format!("open \"{path}\" type mpegvideo alias {alias}")) {
            // MCI's scale is 0–1000.
            let level = volume.min(100) * 10;
            mci(&format!("setaudio {alias} volume to {level}"));
            mci(&format!("play {alias} wait"));
            mci(&format!("close {alias}"));
        } else {
            log::warn!("sound: can't play {path}");
        }
    });
}

#[cfg(windows)]
fn mci(command: &str) -> bool {
    use windows::Win32::Media::Multimedia::mciSendStringW;
    let command = windows::core::HSTRING::from(command);
    unsafe { mciSendStringW(&command, None, None) == 0 }
}

#[cfg(not(windows))]
fn mci(_command: &str) -> bool {
    false
}

/// A sound shipped with the app, written next to its data on first use (MCI
/// plays files, not memory).
pub fn bundled(app: &AppHandle, name: &str, bytes: &[u8]) -> Option<PathBuf> {
    let path = app.path().app_data_dir().ok()?.join("sounds").join(name);
    if std::fs::metadata(&path).is_ok_and(|m| m.len() == bytes.len() as u64) {
        return Some(path);
    }
    std::fs::create_dir_all(path.parent()?).ok()?;
    std::fs::write(&path, bytes).ok()?;
    Some(path)
}

/// Windows' "Open" dialog for an audio file; `None` when cancelled. Blocks
/// until the user picks.
pub fn pick() -> Option<String> {
    crate::dialog::pick_file("Audio (MP3, WAV, WMA)", "*.mp3;*.wav;*.wma")
}
