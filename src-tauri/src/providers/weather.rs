//! Weather: the current conditions and the next hours for one city, from
//! Open-Meteo (<https://open-meteo.com>), which needs no account or key.
//!
//! The city is picked by name in the settings window (the `search` action, a
//! geocoding lookup; never the IP address) and kept as coordinates in
//! `weather.location`. Or, with `weather.useDevice`, it's where this PC is
//! (Windows location services, which the user has to allow), rounded to about
//! a kilometer; its name then comes from OpenStreetMap's Nominatim, once per
//! place. Only those coordinates go out, every [`POLL_MS`], and only while the
//! module is on.

use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::{Listener, Manager};

use super::{Provider, now_ms};
use crate::hub::Hub;
use crate::settings::{self, Settings};

pub const ID: &str = "weather";

/// `{ name, admin?, country?, latitude, longitude }`, written by the settings window.
const LOCATION_KEY: &str = "weather.location";
/// `"celsius"` (default) or `"fahrenheit"`.
const UNITS_KEY: &str = "weather.units";
const ENABLED_KEY: &str = "module.weather.enabled";
/// `true`: the forecast is for where this PC is, not `weather.location`.
const DEVICE_KEY: &str = "weather.useDevice";
/// The app's language (`"auto"` or a code), for the place name.
const LANGUAGE_KEY: &str = "app.language";
/// `error` when Windows won't tell where the PC is (location off or denied).
pub const LOCATION_OFF: &str = "locationOff";
const POLL_MS: u64 = 15 * 60 * 1000;
/// After a failed fetch, the next try comes sooner than a regular poll.
const RETRY_MS: u64 = 2 * 60 * 1000;
/// With nothing to fetch, the worker only wakes on settings changes.
const IDLE_MS: u64 = 24 * 60 * 60 * 1000;
/// A manual refresh closer than this to the last fetch is ignored.
const MIN_REFRESH_GAP_MS: u64 = 60 * 1000;
const HOURS: u32 = 12;
/// Today and the next six.
const DAYS: u32 = 7;
const FORECAST: &str = "https://api.open-meteo.com/v1/forecast";
const GEOCODING: &str = "https://geocoding-api.open-meteo.com/v1/search";
const REVERSE: &str = "https://nominatim.openstreetmap.org/reverse";
/// Nominatim asks clients to name themselves.
const USER_AGENT: &str = concat!(
    "windows-island/",
    env!("CARGO_PKG_VERSION"),
    " (https://github.com/HeyyCzer/windows-island)"
);

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Location {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub admin: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub country: Option<String>,
    pub latitude: f64,
    pub longitude: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Current {
    pub temp: f64,
    pub feels_like: Option<f64>,
    /// WMO weather code.
    pub code: u16,
    pub is_day: bool,
    pub humidity: Option<f64>,
    pub wind: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hour {
    /// Unix seconds (UTC).
    pub time: i64,
    pub temp: f64,
    pub code: u16,
    pub is_day: bool,
    /// Chance of rain, %.
    pub rain: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Day {
    pub min: f64,
    pub max: f64,
    pub rain: Option<f64>,
}

/// One of the coming days.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayForecast {
    /// Unix seconds (UTC) of the day's local midnight.
    pub time: i64,
    /// WMO weather code.
    pub code: u16,
    pub min: f64,
    pub max: f64,
    /// Highest chance of rain, %.
    pub rain: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WeatherState {
    pub location: Option<Location>,
    pub current: Option<Current>,
    pub hourly: Vec<Hour>,
    pub today: Option<Day>,
    /// Today first.
    pub days: Vec<DayForecast>,
    /// Seconds to add to a UTC time to get the city's local time.
    pub utc_offset: i64,
    pub fahrenheit: bool,
    pub updated_at: u64,
    /// The last fetch failed (the data shown, if any, is older).
    pub error: Option<String>,
}

enum Wake {
    Settings,
    Refresh,
}

#[derive(Default)]
pub struct WeatherProvider {
    tx: Mutex<Option<Sender<Wake>>>,
}

impl WeatherProvider {
    fn wake(&self, why: Wake) {
        if let Some(tx) = self.tx.lock().unwrap().as_ref() {
            let _ = tx.send(why);
        }
    }
}

impl Provider for WeatherProvider {
    fn id(&self) -> &'static str {
        ID
    }

    fn start(self: Arc<Self>, hub: Arc<Hub>) {
        let (tx, rx) = mpsc::channel();
        let on_settings = tx.clone();
        hub.app().listen(settings::CHANGED_EVENT, move |_| {
            let _ = on_settings.send(Wake::Settings);
        });
        *self.tx.lock().unwrap() = Some(tx);

        std::thread::spawn(move || {
            let mut state = WeatherState::default();
            let mut signature = String::new();
            let mut fetched_at = 0u64;
            let mut next_at = 0u64;
            let mut places = Places::default();
            loop {
                let wait = next_at.saturating_sub(now_ms());
                let reason = match rx.recv_timeout(Duration::from_millis(wait)) {
                    Ok(w) => Some(w),
                    Err(RecvTimeoutError::Timeout) => None,
                    Err(RecvTimeoutError::Disconnected) => return,
                };
                let Config {
                    enabled,
                    source,
                    fahrenheit,
                    language,
                } = config(&hub);
                let next_signature = format!("{enabled}|{source:?}|{fahrenheit}");
                match reason {
                    Some(Wake::Settings) if next_signature == signature => continue,
                    Some(Wake::Refresh)
                        if now_ms().saturating_sub(fetched_at) < MIN_REFRESH_GAP_MS =>
                    {
                        continue;
                    }
                    _ => {}
                }
                // Another city or unit: what was shown no longer applies.
                if next_signature != signature {
                    state = WeatherState::default();
                }
                signature = next_signature;

                let location = match source {
                    _ if !enabled => None,
                    Source::City(location) => location.map(Ok),
                    Source::Device => Some(here(&mut places, language.as_deref())),
                };
                let location = match location {
                    None => {
                        hub.publish(ID, WeatherState::default());
                        next_at = now_ms() + IDLE_MS;
                        continue;
                    }
                    Some(Err(e)) => {
                        state.error = Some(e);
                        hub.publish(ID, &state);
                        next_at = now_ms() + RETRY_MS;
                        continue;
                    }
                    Some(Ok(location)) => location,
                };
                state.location = Some(location.clone());
                state.fahrenheit = fahrenheit;
                fetched_at = now_ms();
                match fetch(&location, fahrenheit) {
                    Ok(f) => {
                        state.current = Some(f.current);
                        state.hourly = f.hourly;
                        state.today = f.today;
                        state.days = f.days;
                        state.utc_offset = f.utc_offset;
                        state.updated_at = fetched_at;
                        state.error = None;
                        next_at = fetched_at + POLL_MS;
                    }
                    Err(e) => {
                        state.error = Some(e);
                        next_at = fetched_at + RETRY_MS;
                    }
                }
                hub.publish(ID, &state);
            }
        });
    }

    fn action(&self, action: &str, payload: Value) -> Result<Value, String> {
        match action {
            "refresh" => {
                self.wake(Wake::Refresh);
                Ok(Value::Null)
            }
            "openLocationSettings" => {
                settings::open_url("ms-settings:privacy-location");
                Ok(Value::Null)
            }
            "search" => {
                let query = payload["query"].as_str().unwrap_or_default().trim();
                let language = payload["language"].as_str().unwrap_or("en");
                if query.chars().count() < 2 {
                    return Ok(json!([]));
                }
                search(query, language).map(|found| json!(found))
            }
            _ => Err(format!("weather: unknown action '{action}'")),
        }
    }
}

/// Where the forecast is for.
#[derive(Debug)]
enum Source {
    /// The city picked in the settings (none yet: nothing to fetch).
    City(Option<Location>),
    /// Where this PC is.
    Device,
}

struct Config {
    enabled: bool,
    source: Source,
    fahrenheit: bool,
    /// For the place name; `None` lets Nominatim use the local one.
    language: Option<String>,
}

fn config(hub: &Hub) -> Config {
    let settings = hub.app().state::<Settings>();
    let flag = |key: &str| settings.get(key).and_then(|v| v.as_bool()) == Some(true);
    let source = if flag(DEVICE_KEY) {
        Source::Device
    } else {
        Source::City(
            settings
                .get(LOCATION_KEY)
                .and_then(|v| serde_json::from_value::<Location>(v).ok())
                .filter(|l| l.latitude.is_finite() && l.longitude.is_finite()),
        )
    };
    let language = settings
        .get(LANGUAGE_KEY)
        .and_then(|v| v.as_str().map(str::to_owned))
        .filter(|l| !l.is_empty() && l != "auto");
    Config {
        enabled: flag(ENABLED_KEY),
        source,
        fahrenheit: settings
            .get(UNITS_KEY)
            .and_then(|v| v.as_str().map(|s| s == "fahrenheit"))
            == Some(true),
        language,
    }
}

/// The last place found from the PC's position, so its name is looked up once.
#[derive(Default)]
struct Places {
    last: Option<Location>,
}

/// About a kilometer: enough for a forecast, without pinpointing a home.
fn round_coord(x: f64) -> f64 {
    (x * 100.0).round() / 100.0
}

/// Where this PC is, as a place with a name (empty when the lookup failed).
fn here(places: &mut Places, language: Option<&str>) -> Result<Location, String> {
    let (lat, lon) = device::position()?;
    let (lat, lon) = (round_coord(lat), round_coord(lon));
    if let Some(last) = &places.last
        && last.latitude == lat
        && last.longitude == lon
        && !last.name.is_empty()
    {
        return Ok(last.clone());
    }
    let place = reverse(lat, lon, language).unwrap_or(Location {
        name: String::new(),
        admin: None,
        country: None,
        latitude: lat,
        longitude: lon,
    });
    places.last = Some(place.clone());
    Ok(place)
}

fn reverse(lat: f64, lon: f64, language: Option<&str>) -> Result<Location, String> {
    let mut req = agent()
        .get(REVERSE)
        .header("User-Agent", USER_AGENT)
        .query("lat", format!("{lat:.2}"))
        .query("lon", format!("{lon:.2}"))
        .query("format", "jsonv2")
        // City level.
        .query("zoom", "10");
    if let Some(language) = language {
        req = req.query("accept-language", language);
    }
    let mut res = req.call().map_err(|e| e.to_string())?;
    let body = res.body_mut().read_to_string().map_err(|e| e.to_string())?;
    parse_reverse(&body, lat, lon).ok_or_else(|| "no place here".into())
}

fn parse_reverse(body: &str, lat: f64, lon: f64) -> Option<Location> {
    let v: Value = serde_json::from_str(body).ok()?;
    let address = v.get("address")?;
    let text = |key: &str| address.get(key).and_then(Value::as_str).map(str::to_owned);
    let name = ["city", "town", "village", "municipality", "county"]
        .iter()
        .find_map(|k| text(k))?;
    Some(Location {
        name,
        admin: text("state"),
        country: text("country"),
        latitude: lat,
        longitude: lon,
    })
}

#[cfg(windows)]
mod device {
    use windows::Devices::Geolocation::{GeolocationAccessStatus, Geolocator};
    use windows::Foundation::TimeSpan;
    use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx};

    use super::LOCATION_OFF;

    /// `E_ACCESSDENIED`: location services are off.
    const ACCESS_DENIED: u32 = 0x8007_0005;

    const fn seconds(s: i64) -> TimeSpan {
        TimeSpan {
            duration: s * 10_000_000,
        }
    }

    /// The PC's position from Windows (Wi-Fi, GPS…), if the user allows it.
    pub fn position() -> Result<(f64, f64), String> {
        // SAFETY: initializes COM for this worker thread; already initialized is fine.
        let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        let fail = |e: windows::core::Error| {
            if e.code().0 as u32 == ACCESS_DENIED {
                LOCATION_OFF.to_string()
            } else {
                e.message()
            }
        };
        let access = Geolocator::RequestAccessAsync()
            .and_then(|op| op.join())
            .map_err(fail)?;
        if access != GeolocationAccessStatus::Allowed {
            return Err(LOCATION_OFF.into());
        }
        let locator = Geolocator::new().map_err(fail)?;
        // A position from the last 10 minutes is fine; give up after 15 s.
        let found = locator
            .GetGeopositionAsyncWithAgeAndTimeout(seconds(10 * 60), seconds(15))
            .and_then(|op| op.join())
            .map_err(fail)?;
        let p = found
            .Coordinate()
            .and_then(|c| c.Point())
            .and_then(|p| p.Position())
            .map_err(fail)?;
        Ok((p.Latitude, p.Longitude))
    }
}

#[cfg(not(windows))]
mod device {
    pub fn position() -> Result<(f64, f64), String> {
        Err(super::LOCATION_OFF.into())
    }
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(10)))
        .build()
        .into()
}

fn get(url: &str, query: &[(&str, String)]) -> Result<String, String> {
    let mut req = agent().get(url);
    for (k, v) in query {
        req = req.query(*k, v);
    }
    let mut res = req.call().map_err(|e| e.to_string())?;
    res.body_mut().read_to_string().map_err(|e| e.to_string())
}

struct Forecast {
    current: Current,
    hourly: Vec<Hour>,
    today: Option<Day>,
    days: Vec<DayForecast>,
    utc_offset: i64,
}

fn fetch(location: &Location, fahrenheit: bool) -> Result<Forecast, String> {
    let mut query = vec![
        // Four decimals (about 10 m) is plenty for a forecast.
        ("latitude", format!("{:.4}", location.latitude)),
        ("longitude", format!("{:.4}", location.longitude)),
        (
            "current",
            "temperature_2m,apparent_temperature,weather_code,is_day,relative_humidity_2m,wind_speed_10m".into(),
        ),
        ("hourly", "temperature_2m,weather_code,is_day,precipitation_probability".into()),
        (
            "daily",
            "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max".into(),
        ),
        ("forecast_hours", HOURS.to_string()),
        ("forecast_days", DAYS.to_string()),
        ("timezone", "auto".into()),
        ("timeformat", "unixtime".into()),
    ];
    if fahrenheit {
        query.push(("temperature_unit", "fahrenheit".into()));
    }
    parse_forecast(&get(FORECAST, &query)?)
}

#[derive(Deserialize)]
struct RawForecast {
    #[serde(default)]
    utc_offset_seconds: i64,
    current: RawCurrent,
    #[serde(default)]
    hourly: Option<RawHourly>,
    #[serde(default)]
    daily: Option<RawDaily>,
}

#[derive(Deserialize)]
struct RawCurrent {
    temperature_2m: f64,
    apparent_temperature: Option<f64>,
    weather_code: u16,
    #[serde(default)]
    is_day: u8,
    relative_humidity_2m: Option<f64>,
    wind_speed_10m: Option<f64>,
}

#[derive(Deserialize)]
struct RawHourly {
    time: Vec<i64>,
    temperature_2m: Vec<Option<f64>>,
    weather_code: Vec<Option<u16>>,
    #[serde(default)]
    is_day: Vec<Option<u8>>,
    #[serde(default)]
    precipitation_probability: Vec<Option<f64>>,
}

#[derive(Deserialize)]
struct RawDaily {
    #[serde(default)]
    time: Vec<i64>,
    #[serde(default)]
    weather_code: Vec<Option<u16>>,
    temperature_2m_max: Vec<Option<f64>>,
    temperature_2m_min: Vec<Option<f64>>,
    #[serde(default)]
    precipitation_probability_max: Vec<Option<f64>>,
}

fn parse_forecast(body: &str) -> Result<Forecast, String> {
    let raw: RawForecast = serde_json::from_str(body).map_err(|e| e.to_string())?;
    let c = raw.current;
    let current = Current {
        temp: c.temperature_2m,
        feels_like: c.apparent_temperature,
        code: c.weather_code,
        is_day: c.is_day == 1,
        humidity: c.relative_humidity_2m,
        wind: c.wind_speed_10m,
    };
    // Hours with a gap in the data are left out rather than shown as zero.
    let hourly = raw
        .hourly
        .map(|h| {
            (0..h.time.len())
                .filter_map(|i| {
                    Some(Hour {
                        time: h.time[i],
                        temp: (*h.temperature_2m.get(i)?)?,
                        code: (*h.weather_code.get(i)?)?,
                        is_day: h.is_day.get(i).copied().flatten() == Some(1),
                        rain: h.precipitation_probability.get(i).copied().flatten(),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    let today = raw.daily.as_ref().and_then(|d| {
        Some(Day {
            min: (*d.temperature_2m_min.first()?)?,
            max: (*d.temperature_2m_max.first()?)?,
            rain: d.precipitation_probability_max.first().copied().flatten(),
        })
    });
    // Like the hours, a day with a gap in the data is left out.
    let days = raw
        .daily
        .map(|d| {
            (0..d.time.len())
                .filter_map(|i| {
                    Some(DayForecast {
                        time: d.time[i],
                        code: (*d.weather_code.get(i)?)?,
                        min: (*d.temperature_2m_min.get(i)?)?,
                        max: (*d.temperature_2m_max.get(i)?)?,
                        rain: d.precipitation_probability_max.get(i).copied().flatten(),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(Forecast {
        current,
        hourly,
        today,
        days,
        utc_offset: raw.utc_offset_seconds,
    })
}

fn search(query: &str, language: &str) -> Result<Vec<Location>, String> {
    let body = get(
        GEOCODING,
        &[
            ("name", query.to_owned()),
            ("count", "6".into()),
            ("language", language.chars().take(2).collect()),
            ("format", "json".into()),
        ],
    )?;
    Ok(parse_places(&body))
}

fn parse_places(body: &str) -> Vec<Location> {
    #[derive(Deserialize)]
    struct Raw {
        #[serde(default)]
        results: Vec<Place>,
    }
    #[derive(Deserialize)]
    struct Place {
        name: String,
        latitude: f64,
        longitude: f64,
        admin1: Option<String>,
        country: Option<String>,
    }
    serde_json::from_str::<Raw>(body)
        .map(|r| {
            r.results
                .into_iter()
                .map(|p| Location {
                    name: p.name,
                    admin: p.admin1,
                    country: p.country,
                    latitude: p.latitude,
                    longitude: p.longitude,
                })
                .collect()
        })
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    const FORECAST_BODY: &str = r#"{"latitude":-23.5,"longitude":-46.6,"utc_offset_seconds":-10800,
        "current":{"time":1797788700,"interval":900,"temperature_2m":26.8,"apparent_temperature":29.5,
            "weather_code":51,"is_day":1,"wind_speed_10m":14.3,"relative_humidity_2m":66},
        "hourly":{"time":[1797786000,1797789600,1797793200],"temperature_2m":[26.3,null,27.3],
            "weather_code":[95,51,53],"precipitation_probability":[72,82,null],"is_day":[1,1,0]},
        "daily":{"time":[1797735600,1797822000,1797908400],"weather_code":[95,3,null],
            "temperature_2m_max":[28.0,30.5,29.0],"temperature_2m_min":[20.4,19.0,18.0],
            "precipitation_probability_max":[86,10,5]}}"#;

    #[test]
    fn reads_current_conditions_hours_and_today() {
        let f = parse_forecast(FORECAST_BODY).unwrap();
        assert_eq!(f.current.temp, 26.8);
        assert_eq!(f.current.code, 51);
        assert!(f.current.is_day);
        assert_eq!(f.utc_offset, -10800);
        assert_eq!(
            f.today,
            Some(Day {
                min: 20.4,
                max: 28.0,
                rain: Some(86.0)
            })
        );
    }

    #[test]
    fn reads_the_coming_days_and_skips_gaps() {
        let f = parse_forecast(FORECAST_BODY).unwrap();
        assert_eq!(f.days.len(), 2);
        assert_eq!(f.days[1].code, 3);
        assert_eq!(f.days[1].max, 30.5);
        assert_eq!(f.days[1].rain, Some(10.0));
    }

    #[test]
    fn an_hour_with_missing_data_is_left_out() {
        let f = parse_forecast(FORECAST_BODY).unwrap();
        assert_eq!(f.hourly.len(), 2);
        assert_eq!(f.hourly[1].time, 1797793200);
        assert!(!f.hourly[1].is_day);
        assert_eq!(f.hourly[1].rain, None);
    }

    #[test]
    fn names_the_pc_s_place_from_a_reverse_lookup() {
        let body = r#"{"place_id":1,"lat":"-20.81","lon":"-49.38","display_name":"x",
            "address":{"town":"São José do Rio Preto","state":"São Paulo","country":"Brasil"}}"#;
        let place = parse_reverse(body, -20.81, -49.38).unwrap();
        assert_eq!(place.name, "São José do Rio Preto");
        assert_eq!(place.admin.as_deref(), Some("São Paulo"));
        assert_eq!(place.latitude, -20.81);
        assert!(parse_reverse(r#"{"error":"Unable to geocode"}"#, 0.0, 0.0).is_none());
    }

    #[test]
    fn the_pc_s_position_is_rounded_to_about_a_kilometer() {
        assert_eq!(round_coord(-20.812_345), -20.81);
        assert_eq!(round_coord(-49.378_9), -49.38);
    }

    #[test]
    fn reads_geocoding_results_and_survives_no_results() {
        let body = r#"{"results":[{"id":1,"name":"Campinas","latitude":-22.9,"longitude":-47.06,
            "country":"Brasil","admin1":"São Paulo"}]}"#;
        let places = parse_places(body);
        assert_eq!(places.len(), 1);
        assert_eq!(places[0].admin.as_deref(), Some("São Paulo"));
        assert!(parse_places(r#"{"generationtime_ms":0.1}"#).is_empty());
    }
}
