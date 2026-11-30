//! Fixed-host transport for the optional Live Sports plugin.
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde_json::Value;

#[tauri::command]
pub async fn sports_data(
    route: String,
    value: String,
    season: Option<String>,
) -> Result<Value, String> {
    let (path, parameter) = match route.as_str() {
        "leagues" => ("all_leagues", None),
        "team_search" => ("searchteams", Some("t")),
        "player_search" => ("searchplayers", Some("p")),
        "event_search" => ("searchevents", Some("e")),
        "team_next" => ("eventsnext", Some("id")),
        "team_last" => ("eventslast", Some("id")),
        "league_next" => ("eventsnextleague", Some("id")),
        "league_last" => ("eventspastleague", Some("id")),
        "event" => ("lookupevent", Some("id")),
        "table" => ("lookuptable", Some("l")),
        _ => return Err("Unknown sports query".into()),
    };
    if parameter.is_some() && (value.trim().is_empty() || value.len() > 120)
        || matches!(parameter, Some("id" | "l"))
            && (value.len() > 12 || !value.bytes().all(|b| b.is_ascii_digit()))
        || season
            .as_ref()
            .is_some_and(|s| s.len() > 12 || !s.bytes().all(|b| b.is_ascii_digit() || b == b'-'))
    {
        return Err("Invalid sports query".into());
    }
    let mut url = url::Url::parse(&format!(
        "https://www.thesportsdb.com/api/v1/json/123/{path}.php"
    ))
    .map_err(|e| e.to_string())?;
    if let Some(parameter) = parameter {
        url.query_pairs_mut().append_pair(parameter, value.trim());
    }
    if let Some(season) = season.filter(|_| route == "table") {
        url.query_pairs_mut().append_pair("s", &season);
    }
    tauri::async_runtime::spawn_blocking(move || {
        static REQUESTS: OnceLock<Mutex<Vec<Instant>>> = OnceLock::new();
        {
            let mut calls = REQUESTS.get_or_init(Mutex::default).lock().unwrap();
            calls.retain(|call| call.elapsed() < Duration::from_secs(60));
            if calls.len() >= 24 {
                return Err("Sports requests are temporarily rate limited".into());
            }
            calls.push(Instant::now());
        }
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .proxy(ureq::Proxy::try_from_env())
            .http_status_as_error(false)
            .max_redirects(0)
            .timeout_global(Some(Duration::from_secs(12)))
            .build()
            .into();
        let mut response = agent
            .get(url.as_str())
            .header("Accept", "application/json")
            .call()
            .map_err(|_| "Unable to reach TheSportsDB")?;
        if !response.status().is_success() {
            return Err(format!("TheSportsDB HTTP {}", response.status().as_u16()));
        }
        let body = response
            .body_mut()
            .with_config()
            .limit(2 * 1024 * 1024)
            .read_to_string()
            .map_err(|_| "Could not read sports data")?;
        serde_json::from_str(&body)
            .map_err(|_| "This query is unavailable from the free TheSportsDB API".into())
    })
    .await
    .map_err(|_| "Sports request stopped")?
}
