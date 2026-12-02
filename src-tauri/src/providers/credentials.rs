//! Secrets (tokens, private links) kept in the Windows Credential Manager, so
//! they never land in `settings.json` (which is plain text and readable by the
//! frontend). Each secret lives under its own `target` name.

/// Largest secret the Credential Manager stores (`CRED_MAX_CREDENTIAL_BLOB_SIZE`).
pub const MAX_LEN: usize = 5 * 512;

pub(crate) const PLUGIN_REFERENCE: &str = "island:credential";

fn plugin_target(id: &str, key: &str) -> String {
    format!("DynamicIsland.Plugin/{id}/{key}")
}

fn reference_id(value: &str) -> Option<&str> {
    value
        .strip_prefix("island:credential:")
        .filter(|id| id.len() == 32 && id.bytes().all(|byte| byte.is_ascii_hexdigit()))
}

fn plugin_secret_field(key: &str, declared_password: bool) -> bool {
    let name: String = key
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .flat_map(char::to_lowercase)
        .collect();
    declared_password
        || [
            "apikey",
            "accesstoken",
            "refreshtoken",
            "secret",
            "password",
            "authorization",
        ]
        .iter()
        .any(|suffix| name.ends_with(suffix))
        || name.ends_with("token")
}

pub(crate) fn store_plugin_settings(plugins: &mut serde_json::Value) -> Result<(), String> {
    let rows = plugins.as_array_mut().ok_or("Invalid plugin settings")?;
    for plugin in rows {
        let manifest = plugin["manifest"].clone();
        let Some(id) = manifest["id"].as_str() else {
            continue;
        };
        let Some(settings) = plugin["customSettings"].as_object_mut() else {
            continue;
        };
        for (key, entry) in settings {
            let password = manifest["settings"].as_array().is_some_and(|fields| {
                fields.iter().any(|field| {
                    field["key"].as_str() == Some(key.as_str()) && field["type"] == "password"
                })
            });
            if !plugin_secret_field(key, password) {
                continue;
            }
            if entry.is_null() {
                continue;
            }
            let secret = entry.as_str().ok_or("Invalid plugin credential")?;
            if secret.is_empty() || secret == PLUGIN_REFERENCE || reference_id(secret).is_some() {
                continue;
            }
            let mut random = [0_u8; 16];
            getrandom::fill(&mut random).map_err(|_| "Could not save plugin credential")?;
            let reference = u128::from_be_bytes(random);
            let target = format!("{}/{reference:032x}", plugin_target(id, key));
            write(&target, secret).map_err(|_| "Could not save plugin credential")?;
            *entry = format!("{PLUGIN_REFERENCE}:{reference:032x}").into();
        }
    }
    Ok(())
}

/// Remove credential entries whose references were replaced or removed by a plugin save.
pub(crate) fn delete_replaced_plugin_credentials(previous: &serde_json::Value, next: &serde_json::Value) {
    let Some(previous) = previous.as_array() else { return };
    let next = next.as_array();
    for plugin in previous {
        let Some(id) = plugin["manifest"]["id"].as_str() else { continue };
        let Some(old_settings) = plugin["customSettings"].as_object() else { continue };
        let new_settings = next
            .and_then(|rows| rows.iter().find(|row| row["manifest"]["id"] == id))
            .and_then(|row| row["customSettings"].as_object());
        for (key, value) in old_settings {
            let Some(reference) = value.as_str() else { continue };
            let target = if reference == PLUGIN_REFERENCE {
                Some(plugin_target(id, key))
            } else {
                reference_id(reference).map(|version| format!("{}/{version}", plugin_target(id, key)))
            };
            if new_settings.and_then(|settings| settings.get(key)) == Some(value) {
                continue;
            }
            if let Some(target) = target {
                let _ = delete(&target);
            }
        }
    }
}

pub(crate) fn resolve_plugin_settings(id: &str, plugin: &serde_json::Value) -> serde_json::Value {
    let mut settings = plugin["customSettings"].clone();
    if let Some(settings) = settings.as_object_mut() {
        for (key, value) in settings {
            if let Some(reference) = value.as_str() {
                let target = if reference == PLUGIN_REFERENCE {
                    Some(plugin_target(id, key))
                } else {
                    reference_id(reference)
                        .map(|version| format!("{}/{version}", plugin_target(id, key)))
                };
                if let Some(target) = target {
                    *value = read(&target).unwrap_or_default().into();
                }
            }
        }
    }
    settings
}

pub(crate) fn hide_unmigrated_plugin_secrets(plugins: &mut serde_json::Value) {
    let Some(rows) = plugins.as_array_mut() else {
        return;
    };
    for plugin in rows {
        let fields = plugin["manifest"]["settings"].clone();
        let Some(settings) = plugin["customSettings"].as_object_mut() else {
            continue;
        };
        for (key, value) in settings {
            let password = fields.as_array().is_some_and(|fields| {
                fields.iter().any(|field| {
                    field["key"].as_str() == Some(key.as_str()) && field["type"] == "password"
                })
            });
            if plugin_secret_field(key, password)
                && let Some(secret) = value.as_str()
                && !secret.is_empty()
                && secret != PLUGIN_REFERENCE
                && reference_id(secret).is_none()
            {
                *value = PLUGIN_REFERENCE.into();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn public_plugin_settings_keep_references_and_hide_legacy_secrets() {
        let reference = "island:credential:3a0c53626b004d10930fe2c28a85909c";
        let mut settings = json!([{
            "manifest": { "settings": [{ "key": "login", "type": "password" }] },
            "customSettings": {
                "login": "legacy-password",
                "steamApiKey": "legacy-api-key",
                "access_token": reference,
                "city": "Beijing"
            }
        }]);
        hide_unmigrated_plugin_secrets(&mut settings);
        let fields = &settings[0]["customSettings"];
        assert_eq!(fields["login"], PLUGIN_REFERENCE);
        assert_eq!(fields["steamApiKey"], PLUGIN_REFERENCE);
        assert_eq!(fields["access_token"], reference);
        assert_eq!(fields["city"], "Beijing");
    }
}

#[cfg(windows)]
pub fn read(target: &str) -> Option<String> {
    use windows::Win32::Security::Credentials::{
        CRED_TYPE_GENERIC, CREDENTIALW, CredFree, CredReadW,
    };
    use windows::core::HSTRING;

    unsafe {
        let mut cred: *mut CREDENTIALW = std::ptr::null_mut();
        CredReadW(&HSTRING::from(target), CRED_TYPE_GENERIC, None, &mut cred).ok()?;
        let c = &*cred;
        let blob = std::slice::from_raw_parts(c.CredentialBlob, c.CredentialBlobSize as usize);
        let secret = String::from_utf8(blob.to_vec()).ok();
        CredFree(cred as *const _);
        secret.filter(|t| !t.is_empty())
    }
}

#[cfg(windows)]
pub fn write(target: &str, secret: &str) -> Result<(), String> {
    use windows::Win32::Security::Credentials::{
        CRED_FLAGS, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC, CREDENTIALW, CredWriteW,
    };
    use windows::core::{HSTRING, PWSTR};

    if secret.len() > MAX_LEN {
        return Err("too large for the Credential Manager".into());
    }
    let target = HSTRING::from(target);
    let mut blob = secret.as_bytes().to_vec();
    let cred = CREDENTIALW {
        Flags: CRED_FLAGS(0),
        Type: CRED_TYPE_GENERIC,
        TargetName: PWSTR(target.as_ptr() as *mut _),
        CredentialBlobSize: blob.len() as u32,
        CredentialBlob: blob.as_mut_ptr(),
        Persist: CRED_PERSIST_LOCAL_MACHINE,
        ..Default::default()
    };
    unsafe { CredWriteW(&cred, 0) }.map_err(|e| e.to_string())
}

#[cfg(windows)]
pub fn delete(target: &str) -> Result<(), String> {
    use windows::Win32::Security::Credentials::{CRED_TYPE_GENERIC, CredDeleteW};
    use windows::core::HSTRING;

    match unsafe { CredDeleteW(&HSTRING::from(target), CRED_TYPE_GENERIC, None) } {
        Ok(()) => Ok(()),
        // Nothing stored is fine.
        Err(e) if e.code() == windows::Win32::Foundation::ERROR_NOT_FOUND.to_hresult() => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(not(windows))]
pub fn read(_target: &str) -> Option<String> {
    None
}

#[cfg(not(windows))]
pub fn write(_target: &str, _secret: &str) -> Result<(), String> {
    Err("credential storage is only available on Windows".into())
}

#[cfg(not(windows))]
pub fn delete(_target: &str) -> Result<(), String> {
    Ok(())
}

