//! Synced lyrics from LRCLIB (<https://lrclib.net>): free, no account or key.
//!
//! Only asked for while the "Lyrics" setting is on (the frontend sends the
//! `lyrics` action), and only the track's title, artist, album and length go
//! out. Answers, including "no synced lyrics", are kept for the session so a
//! track is looked up once; network errors aren't, so the next play retries.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

use serde::Deserialize;
use serde_json::{Value, json};

const BASE: &str = "https://lrclib.net/api";
/// LRCLIB asks clients to name themselves.
const USER_AGENT: &str = concat!(
    "windows-island/",
    env!("CARGO_PKG_VERSION"),
    " (https://github.com/HeyyCzer/windows-island)"
);
/// A search result this far off the track's length (s) is another recording.
const MAX_LENGTH_GAP_S: f64 = 3.0;
/// Entries kept before the cache starts over.
const CACHE_LIMIT: usize = 500;

#[derive(Default)]
pub struct Lyrics {
    cache: Mutex<HashMap<String, Option<String>>>,
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct Record {
    synced_lyrics: Option<String>,
    #[serde(default)]
    instrumental: bool,
    duration: Option<f64>,
}

impl Record {
    fn synced(&self) -> Option<&str> {
        if self.instrumental {
            return None;
        }
        self.synced_lyrics
            .as_deref()
            .filter(|s| !s.trim().is_empty())
    }
}

impl Lyrics {
    /// `{ "synced": string | null }` (LRC text) for the track in `payload`:
    /// `title`, `artist`, `album`, `durationMs`.
    pub fn get(&self, payload: &Value) -> Result<Value, String> {
        let text = |k: &str| payload[k].as_str().unwrap_or_default().trim().to_owned();
        let (title, artist, album) = (text("title"), text("artist"), text("album"));
        let duration_s = (payload["durationMs"].as_u64().unwrap_or(0) + 500) / 1000;
        if title.is_empty() || artist.is_empty() {
            return Ok(json!({ "synced": null }));
        }
        let key = format!(
            "{}\u{1f}{}\u{1f}{duration_s}",
            title.to_lowercase(),
            artist.to_lowercase()
        );
        if let Some(hit) = self.cache.lock().unwrap().get(&key) {
            return Ok(json!({ "synced": hit }));
        }
        let found = fetch(&title, &artist, &album, duration_s)?;
        let mut cache = self.cache.lock().unwrap();
        if cache.len() >= CACHE_LIMIT {
            cache.clear();
        }
        cache.insert(key, found.clone());
        Ok(json!({ "synced": found }))
    }
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(8)))
        .build()
        .into()
}

fn fetch(
    title: &str,
    artist: &str,
    album: &str,
    duration_s: u64,
) -> Result<Option<String>, String> {
    let agent = agent();
    // The exact record first: same title, artist and length (LRCLIB allows ±2 s).
    if duration_s > 0 {
        let mut req = agent
            .get(format!("{BASE}/get"))
            .header("User-Agent", USER_AGENT)
            .query("track_name", title)
            .query("artist_name", artist)
            .query("duration", duration_s.to_string());
        if !album.is_empty() {
            req = req.query("album_name", album);
        }
        match req.call() {
            Ok(mut res) => {
                let body = res.body_mut().read_to_string().map_err(|e| e.to_string())?;
                let record: Record = serde_json::from_str(&body).map_err(|e| e.to_string())?;
                if let Some(lrc) = record.synced() {
                    return Ok(Some(lrc.to_owned()));
                }
            }
            // Not found: the search below may still have it (another album, a slightly different title).
            Err(ureq::Error::StatusCode(404)) => {}
            Err(e) => return Err(e.to_string()),
        }
    }
    let mut res = agent
        .get(format!("{BASE}/search"))
        .header("User-Agent", USER_AGENT)
        .query("track_name", title)
        .query("artist_name", artist)
        .call()
        .map_err(|e| e.to_string())?;
    let body = res.body_mut().read_to_string().map_err(|e| e.to_string())?;
    let records: Vec<Record> = serde_json::from_str(&body).map_err(|e| e.to_string())?;
    Ok(closest(&records, duration_s).map(str::to_owned))
}

/// The synced lyrics of the search result closest to the track's length.
/// Without a known length, the first result that has any.
fn closest(records: &[Record], duration_s: u64) -> Option<&str> {
    let wanted = duration_s as f64;
    let gap = |r: &Record| r.duration.map_or(f64::MAX, |d| (d - wanted).abs());
    records
        .iter()
        .filter(|r| r.synced().is_some())
        .filter(|r| duration_s == 0 || gap(r) <= MAX_LENGTH_GAP_S)
        .min_by(|a, b| {
            if duration_s == 0 {
                std::cmp::Ordering::Equal
            } else {
                gap(a).total_cmp(&gap(b))
            }
        })
        .and_then(Record::synced)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(lrc: Option<&str>, duration: Option<f64>, instrumental: bool) -> Record {
        Record {
            synced_lyrics: lrc.map(str::to_owned),
            instrumental,
            duration,
        }
    }

    #[test]
    fn picks_the_result_closest_to_the_track_length() {
        let list = [
            record(Some("[00:01.00]live"), Some(250.0), false),
            record(Some("[00:01.00]studio"), Some(201.0), false),
            record(Some("[00:01.00]edit"), Some(199.0), false),
        ];
        assert_eq!(closest(&list, 200), Some("[00:01.00]studio"));
    }

    #[test]
    fn ignores_other_recordings_plain_lyrics_and_instrumentals() {
        let list = [
            record(Some("[00:01.00]too long"), Some(260.0), false),
            record(None, Some(200.0), false),
            record(Some("   "), Some(200.0), false),
            record(Some("[00:01.00]la"), Some(200.0), true),
        ];
        assert_eq!(closest(&list, 200), None);
    }

    #[test]
    fn without_a_length_the_first_synced_result_wins() {
        let list = [
            record(None, Some(180.0), false),
            record(Some("[00:01.00]first"), Some(180.0), false),
            record(Some("[00:01.00]second"), Some(200.0), false),
        ];
        assert_eq!(closest(&list, 0), Some("[00:01.00]first"));
    }

    #[test]
    fn parses_lrclib_records() {
        let r: Record = serde_json::from_str(
            r#"{"id":1,"trackName":"x","syncedLyrics":"[00:12.34]hi","plainLyrics":"hi","instrumental":false,"duration":201.5}"#,
        )
        .unwrap();
        assert_eq!(r.synced(), Some("[00:12.34]hi"));
        assert_eq!(r.duration, Some(201.5));
    }
}
