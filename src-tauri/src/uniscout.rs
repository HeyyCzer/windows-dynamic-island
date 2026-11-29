use std::time::Duration;

use serde_json::Value;

#[tauri::command]
pub async fn uniscout_courses(
    window: tauri::WebviewWindow,
    query: String,
    institution: String,
    offset: u32,
    institutions: bool,
) -> Result<Value, String> {
    if !matches!(
        window.label(),
        crate::window::ISLAND_LABEL | crate::settings::SETTINGS_LABEL
    ) || query.len() > 512
        || institution.len() > 16
        || !institution.bytes().all(|b| b.is_ascii_digit())
        || offset > 25_000
    {
        return Err("Invalid UniScout request".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let path = if institutions { "by-institution" } else { "" };
        let mut url = url::Url::parse("https://uniscout.uk/api/courses").expect("valid static URL");
        if institutions {
            url.path_segments_mut().expect("HTTPS path").push(path);
        } else {
            url.query_pairs_mut()
                .append_pair("limit", "20")
                .append_pair("offset", &offset.to_string());
            if !query.is_empty() {
                url.query_pairs_mut().append_pair("q", &query);
            }
            if !institution.is_empty() {
                url.query_pairs_mut()
                    .append_pair("institution", &institution);
            }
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
            .map_err(|_| "Could not connect to UniScout")?;
        let status = response.status();
        if !status.is_success() {
            return Err(if status.as_u16() == 429 {
                "UniScout rate limit reached. Try again later.".into()
            } else {
                format!("UniScout returned HTTP {}", status.as_u16())
            });
        }
        let body = response
            .body_mut()
            .with_config()
            .limit(512 * 1024)
            .read_to_string()
            .map_err(|_| "Could not read UniScout response")?;
        serde_json::from_str(&body).map_err(|_| "Invalid UniScout response".into())
    })
    .await
    .map_err(|_| "UniScout request stopped")?
}
