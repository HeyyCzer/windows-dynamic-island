//! BYOK AI requests for the optional Island Intelligence plugin.
//! Credentials are resolved from Windows Credential Manager only when a request starts.

use std::collections::HashMap;
use std::io::{BufRead, BufReader};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicU8, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use base64::Engine;
use tauri::{PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

const PLUGIN_ID: &str = "com.island.island-intelligence";
const MAX_MESSAGES: usize = 80;
const MAX_PROMPT_BYTES: usize = 128 * 1024;
const MAX_IMAGE_BYTES: usize = 8 * 1024 * 1024;
const MAX_RESPONSE_BYTES: u64 = 8 * 1024 * 1024;
static LAST_LATENCY_MS: AtomicU64 = AtomicU64::new(0);
static API_ERRORS: AtomicU64 = AtomicU64::new(0);
static RENDERING_ERRORS: AtomicU64 = AtomicU64::new(0);
static LAST_CONNECTION: AtomicU8 = AtomicU8::new(0);
static AUDIO_CAPTURE_ACTIVE: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Default)]
pub struct Requests(Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>);

#[derive(Default)]
pub struct EffectWindows(Mutex<Vec<String>>);

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
    pub role: String,
    pub text: String,
    #[serde(default)]
    pub image_data_url: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatRequest {
    pub request_id: String,
    pub messages: Vec<ChatMessage>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StreamEvent {
    request_id: String,
    delta: Option<String>,
    error: Option<String>,
    done: bool,
    latency_ms: Option<u128>,
}

fn authorized(window: &WebviewWindow, settings: &crate::settings::Settings) -> Result<Value, String> {
    if !matches!(window.label(), "island" | "settings") {
        return Err("AI requests are not allowed from this window".into());
    }
    let installed = settings.get("plugins.installed").unwrap_or_default();
    let plugin = installed
        .as_array()
        .and_then(|items| items.iter().find(|item| item["manifest"]["id"] == PLUGIN_ID))
        .filter(|item| item["enabled"] == true && item["customSettings"]["enabled"] != false)
        .ok_or("Island Intelligence is not installed and enabled")?;
    Ok(crate::providers::credentials::resolve_plugin_settings(PLUGIN_ID, plugin))
}

fn get_string<'a>(settings: &'a Value, key: &str) -> Result<&'a str, String> {
    settings[key]
        .as_str()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| format!("Missing {key} configuration"))
}

fn endpoint(base: &str, suffix: &str) -> Result<String, String> {
    let parsed = url::Url::parse(base).map_err(|_| "Invalid provider URL")?;
    let local_http = parsed.scheme() == "http"
        && matches!(parsed.host_str(), Some("localhost" | "127.0.0.1" | "::1"));
    if parsed.scheme() != "https" && !local_http {
        return Err("Provider URL must use HTTPS (HTTP is allowed only for localhost)".into());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() || parsed.fragment().is_some() {
        return Err("Provider URL must not contain credentials or fragments".into());
    }
    let mut url = base.trim_end_matches('/').to_owned();
    url.push('/');
    url.push_str(suffix.trim_start_matches('/'));
    Ok(url)
}

fn provider_settings(settings: &Value) -> Result<(String, String, String, u64), String> {
    let provider = get_string(settings, "provider")?.to_ascii_lowercase();
    let model_key = match provider.as_str() {
        "openai" => "openaiChatModel",
        "gemini" => "geminiChatModel",
        "qwen" => "qwenChatModel",
        "deepseek" => "deepseekChatModel",
        "custom" => "customChatModel",
        _ => return Err("Unknown AI provider".into()),
    };
    let key_name = match provider.as_str() {
        "openai" => "openaiApiKey",
        "gemini" => "geminiApiKey",
        "qwen" => "qwenApiKey",
        "deepseek" => "deepseekApiKey",
        "custom" => "customApiKey",
        _ => unreachable!(),
    };
    let api_key = get_string(settings, key_name)?.to_owned();
    let model = get_string(settings, model_key)?.to_owned();
    let base = match provider.as_str() {
        "openai" => "https://api.openai.com/v1".to_owned(),
        "gemini" => "https://generativelanguage.googleapis.com/v1beta".to_owned(),
        "qwen" => settings["qwenBaseUrl"].as_str().unwrap_or("https://dashscope.aliyuncs.com/compatible-mode/v1").to_owned(),
        "deepseek" => "https://api.deepseek.com".to_owned(),
        "custom" => get_string(settings, "customBaseUrl")?.to_owned(),
        _ => unreachable!(),
    };
    let timeout = settings["connectionTimeout"]
        .as_u64()
        .unwrap_or(45)
        .clamp(5, 120);
    Ok((provider, api_key, model, timeout))
}

fn image_parts(message: &ChatMessage) -> Result<Value, String> {
    let text = message.text.trim();
    if let Some(image) = message.image_data_url.as_deref() {
        image_payload(image)?;
        Ok(json!([
            {"type":"text", "text":text},
            {"type":"image_url", "image_url":{"url":image,"detail":"auto"}}
        ]))
    } else {
        Ok(json!(text))
    }
}

fn image_payload(data_url: &str) -> Result<(&str, &str), String> {
    if data_url.len() > 12 * 1024 * 1024 {
        return Err("Image attachment exceeds the 8 MB limit".into());
    }
    let (mime, encoded) = data_url
        .strip_prefix("data:image/")
        .and_then(|value| value.split_once(";base64,"))
        .ok_or("Invalid image attachment")?;
    let mime = match mime.to_ascii_lowercase().as_str() {
        "png" => "image/png",
        "jpeg" | "jpg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        _ => return Err("Use a PNG, JPEG, WebP, or GIF image".into()),
    };
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .map_err(|_| "Invalid image attachment")?;
    if decoded.len() > MAX_IMAGE_BYTES {
        return Err("Image attachment exceeds the 8 MB limit".into());
    }
    Ok((mime, encoded))
}

fn openai_messages(messages: &[ChatMessage], instruction: Option<&str>) -> Result<Vec<Value>, String> {
    let mut result = Vec::with_capacity(messages.len() + usize::from(instruction.is_some()));
    if let Some(instruction) = instruction.filter(|value| !value.trim().is_empty()) {
        result.push(json!({"role":"system","content":instruction}));
    }
    result.extend(messages
        .iter()
        .map(|message| {
            if !matches!(message.role.as_str(), "user" | "assistant") {
                return Err("Invalid conversation role".into());
            }
            Ok(json!({"role":message.role,"content":image_parts(message)?}))
        })
        .collect::<Result<Vec<_>, String>>()?);
    Ok(result)
}

fn system_instruction(settings: &Value) -> Option<String> {
    let custom = settings["systemPrompt"].as_str().unwrap_or("").trim();
    let language = settings["responseLanguage"].as_str().unwrap_or("auto");
    let language_instruction = match language {
        "auto" | "" => "Reply in the same language as the user's latest message.",
        "zh-CN" => "Reply in Simplified Chinese.",
        "zh-TW" => "Reply in Traditional Chinese.",
        "en" => "Reply in English.",
        "ja" => "Reply in Japanese.",
        "ko" => "Reply in Korean.",
        "fr" => "Reply in French.",
        "de" => "Reply in German.",
        "es" => "Reply in Spanish.",
        _ => "Reply in the language selected by the user.",
    };
    let instruction = if custom.is_empty() {
        language_instruction.to_owned()
    } else {
        format!("{language_instruction}\n\n{custom}")
    };
    Some(instruction)
}

fn emit(app: &AppHandle, request_id: &str, delta: Option<String>, error: Option<String>, done: bool, latency: Option<u128>) {
    let _ = app.emit(
        "island-intelligence://stream",
        StreamEvent { request_id: request_id.to_owned(), delta, error, done, latency_ms: latency },
    );
}

fn read_body(mut response: ureq::http::Response<ureq::Body>) -> Result<Value, String> {
    let status = response.status().as_u16();
    let text = response.body_mut().with_config().limit(MAX_RESPONSE_BYTES).read_to_string()
        .map_err(|_| "Could not read provider response")?;
    if !(200..300).contains(&status) {
        return Err(format!("Provider returned HTTP {status}: {}", safe_api_error(&text)));
    }
    serde_json::from_str(&text).map_err(|_| "Provider returned invalid JSON".into())
}

fn safe_api_error(body: &str) -> String {
    let value = serde_json::from_str::<Value>(body).unwrap_or(Value::Null);
    let message = value["error"]["message"].as_str().or(value["message"].as_str()).unwrap_or("request failed");
    message.chars().take(240).collect()
}

fn stream_request(
    app: &AppHandle,
    request_id: &str,
    settings: &Value,
    messages: &[ChatMessage],
    cancel: &AtomicBool,
) -> Result<(), String> {
    let (provider, key, mut model, timeout) = provider_settings(settings)?;
    if messages.iter().any(|message| message.image_data_url.is_some()) {
        if settings["allowImages"] == false {
            return Err("Image analysis is disabled in plugin permissions".into());
        }
        let vision_key = match provider.as_str() {
            "openai" => Some("openaiVisionModel"),
            "gemini" => Some("geminiVisionModel"),
            "qwen" => Some("qwenVisionModel"),
            "deepseek" => Some("deepseekVisionModel"),
            "custom" => Some("customVisionModel"),
            _ => None,
        };
        if let Some(key) = vision_key {
            model = get_string(settings, key)?.to_owned();
        }
    }
    let instruction = system_instruction(settings);
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .http_status_as_error(false)
        .timeout_global(Some(Duration::from_secs(timeout)))
        .build()
        .into();
    let (url, request, gemini) = if provider == "gemini" {
        let mut parts = Vec::new();
        let mut system = Vec::new();
        for message in messages {
            if !matches!(message.role.as_str(), "user" | "assistant") {
                return Err("Invalid conversation role".into());
            }
            if message.role == "user" {
                let mut user_parts = vec![json!({"text":message.text})];
                if let Some(data) = &message.image_data_url {
                    let (mime, encoded) = image_payload(data)?;
                    user_parts.push(json!({"inline_data":{"mime_type":mime,"data":encoded}}));
                }
                parts.push(json!({"role":"user","parts":user_parts}));
            } else {
                parts.push(json!({"role":"model","parts":[{"text":message.text}]}));
            }
        }
        if let Some(prompt) = instruction.as_deref() {
            system.push(json!({"text":prompt}));
        }
        let base = settings["geminiBaseUrl"].as_str().unwrap_or("https://generativelanguage.googleapis.com/v1beta");
        let encoded_model = url::form_urlencoded::byte_serialize(model.as_bytes()).collect::<String>();
        let url = format!("{}?alt=sse", endpoint(base, &format!("models/{encoded_model}:streamGenerateContent"))?);
        let body = if system.is_empty() { json!({"contents":parts}) }
            else { json!({"systemInstruction":{"parts":system},"contents":parts}) };
        (url.clone(), agent.post(&url).header("x-goog-api-key", &key).header("Content-Type","application/json").send_json(body)
            .map_err(|_| "Gemini request failed; check the key, model, and network".to_owned())?, true)
    } else {
        let base = match provider.as_str() {
            "openai" => "https://api.openai.com/v1".to_owned(),
            "qwen" => settings["qwenBaseUrl"].as_str().unwrap_or("https://dashscope.aliyuncs.com/compatible-mode/v1").to_owned(),
            "deepseek" => "https://api.deepseek.com".to_owned(),
            "custom" => get_string(settings, "customBaseUrl")?.to_owned(),
            _ => return Err("Unknown AI provider".into()),
        };
        let url = endpoint(&base, "chat/completions")?;
        let body = json!({"model":model,"messages":openai_messages(messages, instruction.as_deref())?,"stream":true});
        (url.clone(), agent.post(&url).header("Authorization", &format!("Bearer {key}"))
            .header("Content-Type","application/json").send_json(body)
            .map_err(|_| "AI request failed; check the key, model, and network".to_owned())?, false)
    };

    let status = request.status().as_u16();
    if !(200..300).contains(&status) {
        let error = read_body(request).map(|v| safe_api_error(&v.to_string())).unwrap_or_else(|e| e);
        return Err(format!("Provider returned HTTP {status}: {error}"));
    }
    let started = Instant::now();
    let mut reader = BufReader::new(request.into_body().into_reader());
    let mut line = String::new();
    let mut bytes_read = 0_u64;
    loop {
        if cancel.load(Ordering::Relaxed) { break; }
        line.clear();
        let count = reader.read_line(&mut line).map_err(|_| "AI stream was interrupted")?;
        if count == 0 { break; }
        bytes_read = bytes_read.saturating_add(count as u64);
        if bytes_read > MAX_RESPONSE_BYTES { return Err("AI response exceeds the 8 MB limit".into()); }
        let data = line.trim().strip_prefix("data:").map(str::trim);
        let Some(data) = data else { continue };
        if data == "[DONE]" { break; }
        let Ok(chunk) = serde_json::from_str::<Value>(data) else { continue };
        let delta = if gemini {
            chunk["candidates"][0]["content"]["parts"].as_array()
                .and_then(|parts| parts.iter().filter_map(|part| part["text"].as_str()).next())
        } else { chunk["choices"][0]["delta"]["content"].as_str() };
        if let Some(delta) = delta.filter(|text| !text.is_empty()) {
            emit(app, request_id, Some(delta.to_owned()), None, false, None);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn island_intelligence_chat(
    window: WebviewWindow,
    app: AppHandle,
    settings: State<'_, crate::settings::Settings>,
    requests: State<'_, Requests>,
    request: ChatRequest,
) -> Result<(), String> {
    let config = authorized(&window, &settings)?;
    if request.request_id.len() > 80 || request.messages.is_empty() || request.messages.len() > MAX_MESSAGES
        || request.messages.iter().any(|m| m.text.len() > MAX_PROMPT_BYTES)
        || request.messages.iter().map(|m| m.text.len()).sum::<usize>() > 512 * 1024
    { return Err("Conversation is too long".into()); }
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut active = requests.0.lock().map_err(|_| "AI request state unavailable")?;
        if active.contains_key(&request.request_id) { return Err("Duplicate request id".into()); }
        active.insert(request.request_id.clone(), cancel.clone());
    }
    let app_clone = app.clone();
    let id = request.request_id.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let started = Instant::now();
        let result = stream_request(&app_clone, &id, &config, &request.messages, &cancel);
        let latency = started.elapsed().as_millis();
        LAST_LATENCY_MS.store(latency.min(u64::MAX as u128) as u64, Ordering::Relaxed);
        if result.is_err() {
            API_ERRORS.fetch_add(1, Ordering::Relaxed);
        }
        emit(&app_clone, &id, None, result.as_ref().err().cloned(), true, Some(latency));
        result
    }).await.unwrap_or_else(|_| Err("AI request task failed".into()));
    requests.0.lock().map_err(|_| "AI request state unavailable")?.remove(&request.request_id);
    result
}

#[tauri::command]
pub fn island_intelligence_cancel(
    window: WebviewWindow,
    requests: State<Requests>,
    request_id: String,
) -> Result<(), String> {
    if !matches!(window.label(), "island" | "settings") { return Err("AI request is not allowed from this window".into()); }
    if let Some(cancel) = requests.0.lock().map_err(|_| "AI request state unavailable")?.get(&request_id) {
        cancel.store(true, Ordering::Relaxed);
    }
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo { id: String, display_name: String }

#[tauri::command]
pub async fn island_intelligence_models(
    window: WebviewWindow,
    settings: State<'_, crate::settings::Settings>,
) -> Result<Vec<ModelInfo>, String> {
    let config = authorized(&window, &settings)?;
    let (provider, key, _, timeout) = provider_settings(&config)?;
    let (url, gemini) = match provider.as_str() {
        "openai" => ("https://api.openai.com/v1/models".to_owned(), false),
        "deepseek" => ("https://api.deepseek.com/models".to_owned(), false),
        "gemini" => (endpoint(config["geminiBaseUrl"].as_str().unwrap_or("https://generativelanguage.googleapis.com/v1beta"), "models")?, true),
        "qwen" | "custom" => return Err("This provider requires a model ID from its model console".into()),
        _ => return Err("Unknown AI provider".into()),
    };
    let agent: ureq::Agent = ureq::Agent::config_builder().http_status_as_error(false)
        .timeout_global(Some(Duration::from_secs(timeout))).build().into();
    let mut req = agent.get(&url);
    if gemini { req = req.header("x-goog-api-key", &key); }
    else { req = req.header("Authorization", &format!("Bearer {key}")); }
    let response = req.call().map_err(|_| "Could not retrieve model list".to_owned())?;
    let value = read_body(response)?;
    let rows = value["data"].as_array().or(value["models"].as_array()).ok_or("Provider model list was not recognized")?;
    Ok(rows.iter().filter_map(|row| {
        let id = row["id"].as_str().or(row["name"].as_str())?.strip_prefix("models/").unwrap_or(row["id"].as_str().or(row["name"].as_str())?).to_owned();
        if row.get("supportedGenerationMethods").and_then(Value::as_array).is_some_and(|methods| !methods.iter().any(|method| method.as_str() == Some("generateContent"))) {
            return None;
        }
        let display_name = row["displayName"].as_str().unwrap_or(&id).to_owned();
        Some(ModelInfo { id, display_name })
    }).take(500).collect())
}

#[tauri::command]
pub async fn island_intelligence_test_connection(
    window: WebviewWindow,
    settings: State<'_, crate::settings::Settings>,
) -> Result<u64, String> {
    let config = authorized(&window, &settings)?;
    let (_, key, model, timeout) = provider_settings(&config)?;
    let provider = get_string(&config, "provider")?.to_ascii_lowercase();
    let agent: ureq::Agent = ureq::Agent::config_builder().http_status_as_error(false)
        .timeout_global(Some(Duration::from_secs(timeout))).build().into();
    let started = Instant::now();
    let response = if provider == "gemini" {
        let base = config["geminiBaseUrl"].as_str().unwrap_or("https://generativelanguage.googleapis.com/v1beta");
        let encoded_model = url::form_urlencoded::byte_serialize(model.as_bytes()).collect::<String>();
        let url = endpoint(base, &format!("models/{encoded_model}:generateContent"))?;
        agent.post(&url).header("Content-Type","application/json")
            .header("x-goog-api-key", &key)
            .send_json(json!({"contents":[{"parts":[{"text":"Reply with OK."}]}]}))
    } else {
        let base = match provider.as_str() {
            "openai" => "https://api.openai.com/v1".to_owned(),
            "qwen" => config["qwenBaseUrl"].as_str().unwrap_or("https://dashscope.aliyuncs.com/compatible-mode/v1").to_owned(),
            "deepseek" => "https://api.deepseek.com".to_owned(),
            "custom" => get_string(&config,"customBaseUrl")?.to_owned(),
            _ => return Err("Unknown AI provider".into()),
        };
        agent.post(&endpoint(&base,"chat/completions")?).header("Authorization",&format!("Bearer {key}"))
            .header("Content-Type","application/json")
            .send_json(json!({"model":model,"messages":[{"role":"user","content":"Reply with OK."}],"max_tokens":8}))
    }.map_err(|_| "Connection test failed; check provider, key, model, and network".to_owned());
    let response = match response {
        Ok(response) => response,
        Err(error) => {
            LAST_CONNECTION.store(2, Ordering::Relaxed);
            API_ERRORS.fetch_add(1, Ordering::Relaxed);
            return Err(error);
        }
    };
    let status = response.status().as_u16();
    if !(200..300).contains(&status) {
        LAST_CONNECTION.store(2, Ordering::Relaxed);
        API_ERRORS.fetch_add(1, Ordering::Relaxed);
        return Err(format!("Provider returned HTTP {status}"));
    }
    let latency = started.elapsed().as_millis().min(u64::MAX as u128) as u64;
    LAST_LATENCY_MS.store(latency, Ordering::Relaxed);
    LAST_CONNECTION.store(1, Ordering::Relaxed);
    Ok(latency)
}

#[tauri::command]
pub fn island_intelligence_set_audio_capture(
    window: WebviewWindow,
    settings: State<'_, crate::settings::Settings>,
    active: bool,
) -> Result<(), String> {
    if !matches!(window.label(), "island" | "settings") {
        return Err("Microphone state cannot be changed from this window".into());
    }
    if active {
        let config = authorized(&window, &settings)?;
        if config["voiceInput"] != true || config["allowMicrophone"] != true {
            return Err("Voice input and microphone permission must both be enabled".into());
        }
    }
    AUDIO_CAPTURE_ACTIVE.store(active, Ordering::Relaxed);
    Ok(())
}

/// Diagnostics expose only non-secret status and counters. Credential values are never returned.
pub fn diagnostic_status(
    settings: &crate::settings::Settings,
    requests: &Requests,
    effect_windows: &EffectWindows,
) -> Value {
    let installed = settings.get("plugins.installed").unwrap_or_default();
    let plugin = installed.as_array().and_then(|rows| rows.iter().find(|row| row["manifest"]["id"] == PLUGIN_ID));
    let enabled = plugin.is_some_and(|row| row["enabled"] == true && row["customSettings"]["enabled"] != false);
    let custom = plugin.map(|row| &row["customSettings"]);
    let provider = custom.and_then(|value| value["provider"].as_str()).unwrap_or("—");
    let key = match provider {
        "openai" => "openaiApiKey",
        "gemini" => "geminiApiKey",
        "qwen" => "qwenApiKey",
        "deepseek" => "deepseekApiKey",
        "custom" => "customApiKey",
        _ => "",
    };
    let credential_configured = !key.is_empty() && custom.and_then(|value| value[key].as_str()).is_some_and(|value| !value.trim().is_empty());
    let active_requests = requests.0.lock().map(|active| active.len()).unwrap_or(0);
    let overlay_windows = effect_windows.0.lock().map(|windows| windows.len()).unwrap_or(0);
    let connection = match LAST_CONNECTION.load(Ordering::Relaxed) {
        1 => "connected",
        2 => "error",
        _ => "not-tested",
    };
    json!({
        "installed": plugin.is_some(),
        "enabled": enabled,
        "provider": if enabled { provider } else { "—" },
        "credentialConfigured": enabled && credential_configured,
        "connectionState": if enabled { connection } else { "inactive" },
        "lastLatencyMs": match LAST_LATENCY_MS.load(Ordering::Relaxed) { 0 => None, value => Some(value) },
        "activeRequests": active_requests,
        "renderingState": if overlay_windows > 0 { "active" } else { "idle" },
        "overlayWindows": overlay_windows,
        "animationFps": Value::Null,
        "memoryUsageBytes": Value::Null,
        "audioCapture": AUDIO_CAPTURE_ACTIVE.load(Ordering::Relaxed),
        "apiErrors": API_ERRORS.load(Ordering::Relaxed),
        "renderingErrors": RENDERING_ERRORS.load(Ordering::Relaxed),
    })
}

#[tauri::command]
pub async fn island_intelligence_transcribe(
    window: WebviewWindow,
    settings: State<'_, crate::settings::Settings>,
    audio_base64: String,
    content_type: String,
) -> Result<String, String> {
    let config = authorized(&window, &settings)?;
    if config["voiceInput"] != true || config["allowMicrophone"] != true {
        return Err("Voice input and microphone permission must both be enabled".into());
    }
    let (provider, key, _, timeout) = provider_settings(&config)?;
    if provider != "openai" { return Err("Speech recognition is available for OpenAI in this release".into()); }
    if audio_base64.len() > 25 * 1024 * 1024 { return Err("Recording exceeds 18 MB".into()); }
    let mime = match content_type.split(';').next().unwrap_or("") {
        "audio/webm" => ("audio/webm", "recording.webm"),
        "audio/mp4" => ("audio/mp4", "recording.m4a"),
        "audio/ogg" => ("audio/ogg", "recording.ogg"),
        "audio/wav" => ("audio/wav", "recording.wav"),
        "audio/mpeg" => ("audio/mpeg", "recording.mp3"),
        _ => return Err("Unsupported recording format".into()),
    };
    let bytes = base64::engine::general_purpose::STANDARD.decode(audio_base64)
        .map_err(|_| "Invalid recording data")?;
    if bytes.len() > 18 * 1024 * 1024 { return Err("Recording exceeds 18 MB".into()); }
    let boundary = format!("island-{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos());
    let model = config["openaiSpeechModel"].as_str().unwrap_or("gpt-4o-mini-transcribe");
    if model.len() > 100 { return Err("Invalid speech recognition model".into()); }
    let mut body = Vec::with_capacity(bytes.len() + 512);
    body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\n{model}\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{}\"\r\nContent-Type: {}\r\n\r\n", mime.1, mime.0).as_bytes());
    body.extend_from_slice(&bytes);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    let agent: ureq::Agent = ureq::Agent::config_builder().http_status_as_error(false)
        .timeout_global(Some(Duration::from_secs(timeout))).build().into();
    let mut response = agent.post("https://api.openai.com/v1/audio/transcriptions")
        .header("Authorization", &format!("Bearer {key}"))
        .header("Content-Type", &format!("multipart/form-data; boundary={boundary}"))
        .send_bytes(&body).map_err(|_| "Speech recognition request failed")?;
    let status = response.status().as_u16();
    let text = response.body_mut().with_config().limit(1024 * 1024).read_to_string()
        .map_err(|_| "Could not read speech recognition response")?;
    if !(200..300).contains(&status) { return Err(format!("Provider returned HTTP {status}: {}", safe_api_error(&text))); }
    let value: Value = serde_json::from_str(&text).map_err(|_| "Speech recognition returned invalid data")?;
    value["text"].as_str().map(str::to_owned).filter(|text| !text.trim().is_empty()).ok_or("No speech was recognized".into())
}

#[tauri::command]
pub async fn island_intelligence_speak(
    window: WebviewWindow,
    settings: State<'_, crate::settings::Settings>,
    text: String,
) -> Result<String, String> {
    let config = authorized(&window, &settings)?;
    if config["voiceResponse"] != true {
        return Err("Voice response is disabled in plugin settings".into());
    }
    let (provider, key, _, timeout) = provider_settings(&config)?;
    if provider != "openai" { return Err("Speech response is available for OpenAI in this release".into()); }
    if text.trim().is_empty() || text.len() > 24_000 { return Err("Speech text is empty or too long".into()); }
    let model = config["openaiTtsModel"].as_str().unwrap_or("gpt-4o-mini-tts");
    let voice = config["voiceSelection"].as_str().unwrap_or("alloy");
    if !matches!(voice, "alloy" | "ash" | "ballad" | "coral" | "echo" | "fable" | "nova" | "onyx" | "sage" | "shimmer") {
        return Err("Unsupported speech voice".into());
    }
    let agent: ureq::Agent = ureq::Agent::config_builder().http_status_as_error(false)
        .timeout_global(Some(Duration::from_secs(timeout))).build().into();
    let mut response = agent.post("https://api.openai.com/v1/audio/speech")
        .header("Authorization", &format!("Bearer {key}"))
        .header("Content-Type", "application/json")
        .send_json(json!({"model":model,"input":text,"voice":voice,"response_format":"mp3"}))
        .map_err(|_| "Speech response request failed")?;
    let status = response.status().as_u16();
    if !(200..300).contains(&status) {
        let message = response.body_mut().with_config().limit(1024 * 1024).read_to_string().unwrap_or_default();
        return Err(format!("Provider returned HTTP {status}: {}", safe_api_error(&message)));
    }
    let audio = response.body_mut().with_config().limit(16 * 1024 * 1024).read_to_vec()
        .map_err(|_| "Speech audio exceeds size limit")?;
    Ok(base64::engine::general_purpose::STANDARD.encode(audio))
}

#[tauri::command]
pub async fn island_intelligence_show_effect(
    window: WebviewWindow,
    app: AppHandle,
    settings: State<'_, crate::settings::Settings>,
    effect_windows: State<'_, EffectWindows>,
    style: String,
    intensity: u8,
    speed: u8,
    orb_size: u16,
    display: String,
    phase: String,
    reduce_motion: bool,
) -> Result<(), String> {
    let _config = authorized(&window, &settings)?;
    if !matches!(style.as_str(), "edgeGlow" | "orb")
        || !matches!(display.as_str(), "current" | "all")
        || !matches!(phase.as_str(), "activating" | "listening" | "thinking" | "speaking")
    {
        return Err("Invalid visual effect options".into());
    }
    let monitors = if display == "all" {
        app.available_monitors().map_err(|_| "Could not read connected displays")?
    } else {
        vec![window.current_monitor().ok().flatten()
            .or_else(|| app.primary_monitor().ok().flatten())
            .ok_or("No available display")?]
    };
    if monitors.is_empty() || monitors.len() > 16 { return Err("Display selection is unavailable".into()); }
    let old = std::mem::take(&mut *effect_windows.0.lock().map_err(|_| "Visual effect state unavailable")?);
    for label in old {
        if let Some(old_window) = app.get_webview_window(&label) { let _ = old_window.close(); }
    }
    let query = url::form_urlencoded::Serializer::new(String::new())
        .append_pair("island_intelligence_overlay", "1")
        .append_pair("style", &style)
        .append_pair("intensity", &intensity.clamp(0, 100).to_string())
        .append_pair("speed", &speed.clamp(0, 100).to_string())
        .append_pair("orbSize", &orb_size.clamp(140, 520).to_string())
        .append_pair("phase", &phase)
        .append_pair("reduceMotion", if reduce_motion { "1" } else { "0" })
        .finish();
    let url = WebviewUrl::App(format!("index.html?{query}").into());
    let mut labels = Vec::new();
    for (index, monitor) in monitors.iter().enumerate() {
        let size = monitor.size();
        if size.width < 320 || size.height < 240 || size.width > 16_384 || size.height > 16_384 {
            for label in &labels { if let Some(w) = app.get_webview_window(label) { let _ = w.close(); } }
            return Err("Display dimensions are outside the safe effect range".into());
        }
        let label = format!("island-intelligence-overlay-{index}");
        let builder = WebviewWindowBuilder::new(&app, &label, url.clone())
            .title("Island Intelligence")
            .inner_size(1.0, 1.0)
            .position(0.0, 0.0)
            .decorations(false)
            .transparent(true)
            .background_color(tauri::webview::Color(0, 0, 0, 0))
            .focusable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .shadow(false)
            .resizable(false)
            .visible(false);
        let overlay = match builder.build() {
            Ok(overlay) => overlay,
            Err(_) => {
                RENDERING_ERRORS.fetch_add(1, Ordering::Relaxed);
                crate::diagnostics::record(&app, "error", "rendering", "Island Intelligence visual surface could not be created.");
                for label in &labels { if let Some(w) = app.get_webview_window(label) { let _ = w.close(); } }
                return Err("Could not create the transparent effect surface".into());
            }
        };
        if overlay.set_position(PhysicalPosition::new(monitor.position().x, monitor.position().y)).is_err()
            || overlay.set_size(PhysicalSize::new(size.width, size.height)).is_err()
            || overlay.set_ignore_cursor_events(true).is_err()
            || overlay.show().is_err()
        {
            RENDERING_ERRORS.fetch_add(1, Ordering::Relaxed);
            crate::diagnostics::record(&app, "error", "rendering", "Island Intelligence visual surface could not be placed safely.");
            let _ = overlay.close();
            for label in &labels { if let Some(w) = app.get_webview_window(label) { let _ = w.close(); } }
            return Err("Transparent effect surface could not be placed safely".into());
        }
        labels.push(label);
    }
    *effect_windows.0.lock().map_err(|_| "Visual effect state unavailable")? = labels;
    crate::diagnostics::record(&app, "info", "island-intelligence", "Transient transparent visual effect started.");
    Ok(())
}

#[tauri::command]
pub fn island_intelligence_stop_effect(
    window: WebviewWindow,
    app: AppHandle,
    effect_windows: State<EffectWindows>,
) -> Result<(), String> {
    if !matches!(window.label(), "island" | "settings") { return Err("Visual effect cannot be stopped from this window".into()); }
    let labels = std::mem::take(&mut *effect_windows.0.lock().map_err(|_| "Visual effect state unavailable")?);
    for label in labels {
        if let Some(effect) = app.get_webview_window(&label) { let _ = effect.close(); }
    }
    crate::diagnostics::record(&app, "info", "island-intelligence", "Transient visual effect stopped and its windows released.");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn endpoint_requires_secure_transport_except_loopback() {
        assert!(endpoint("https://api.example.com/v1", "chat/completions").is_ok());
        assert!(endpoint("http://localhost:9000/v1", "chat/completions").is_ok());
        assert!(endpoint("http://example.com", "chat/completions").is_err());
        assert!(endpoint("https://user:pass@example.com", "chat/completions").is_err());
    }

    #[test]
    fn image_input_is_kept_as_multimodal_content() {
        let content = image_parts(&ChatMessage { role: "user".into(), text: "look".into(), image_data_url: Some("data:image/png;base64,AAAA".into()) }).unwrap();
        assert_eq!(content[1]["type"], "image_url");
    }

    #[test]
    fn provider_settings_select_provider_specific_credentials_and_models() {
        let cfg = json!({"provider":"deepseek","deepseekApiKey":"test-key","deepseekChatModel":"deepseek-chat"});
        let (provider, key, model, _) = provider_settings(&cfg).unwrap();
        assert_eq!((provider.as_str(), key.as_str(), model.as_str()), ("deepseek", "test-key", "deepseek-chat"));
    }
}

