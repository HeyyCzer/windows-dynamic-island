//! A backend's view, turned into what the island draws (`PluginView` in
//! `src/core/plugins/types.ts`) and kept within the same bounds the frontend
//! applies to JavaScript plugins (`sanitizeView` in `host.ts`).

use serde_json::{Map, Value, json};

const TEXT_MAX: usize = 80;
const PATH_MAX: usize = 200;
const KEY_MAX: usize = 120;
const SEGMENTS_MAX: usize = 4;

/// What a segment holds, from the WIT `segment` record.
pub struct Segment {
    pub text: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub bold: bool,
    pub mono: bool,
    pub dim: bool,
}

pub struct Compact {
    pub left: Vec<Segment>,
    pub right: Vec<Segment>,
    pub width: Option<u32>,
}

pub struct View {
    pub active: bool,
    pub priority: Option<u8>,
    pub compact: Option<Compact>,
    pub ambient: Option<Segment>,
    pub icon: Option<String>,
    pub accent: Option<String>,
    pub activity_key: Option<String>,
    pub attention: bool,
    pub hidden: bool,
}

fn short(text: Option<String>, max: usize) -> Value {
    match text {
        Some(t) => Value::String(t.chars().take(max).collect()),
        None => Value::Null,
    }
}

fn insert(map: &mut Map<String, Value>, key: &str, value: Value) {
    if !value.is_null() {
        map.insert(key.to_string(), value);
    }
}

/// `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb(…)` or `rgba(…)`; else dropped.
pub fn color(text: Option<String>) -> Value {
    let Some(text) = text else {
        return Value::Null;
    };
    let c = text.trim();
    let ok = if let Some(hex) = c.strip_prefix('#') {
        (3..=8).contains(&hex.len()) && hex.bytes().all(|b| b.is_ascii_hexdigit())
    } else {
        let lower = c.to_ascii_lowercase();
        lower
            .strip_prefix("rgba(")
            .or_else(|| lower.strip_prefix("rgb("))
            .and_then(|rest| rest.strip_suffix(')'))
            .is_some_and(|args| {
                let parts: Vec<&str> = args.split(',').map(str::trim).collect();
                (3..=4).contains(&parts.len())
                    && parts.iter().all(|p| {
                        let n = p.strip_suffix('%').unwrap_or(p);
                        !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit() || b == b'.')
                    })
            })
    };
    if ok {
        Value::String(c.to_string())
    } else {
        Value::Null
    }
}

fn segment(s: Segment) -> Value {
    let mut map = Map::new();
    insert(&mut map, "text", short(s.text, TEXT_MAX));
    insert(&mut map, "icon", short(s.icon, PATH_MAX));
    insert(&mut map, "color", color(s.color));
    map.insert("bold".into(), s.bold.into());
    map.insert("mono".into(), s.mono.into());
    map.insert("dim".into(), s.dim.into());
    Value::Object(map)
}

fn segments(list: Vec<Segment>) -> Value {
    Value::Array(list.into_iter().take(SEGMENTS_MAX).map(segment).collect())
}

/// The view as the island's frontend expects it.
pub fn to_json(v: View) -> Value {
    let mut map = Map::new();
    map.insert("active".into(), v.active.into());
    map.insert("priority".into(), v.priority.unwrap_or(50).min(100).into());
    if let Some(c) = v.compact {
        map.insert(
            "compact".into(),
            json!({
                "left": segments(c.left),
                "right": segments(c.right),
                "width": c.width.unwrap_or(300).clamp(180, 420),
            }),
        );
    }
    map.insert("ambient".into(), v.ambient.map_or(Value::Null, segment));
    insert(&mut map, "icon", short(v.icon, PATH_MAX));
    insert(&mut map, "accent", color(v.accent));
    insert(&mut map, "activityKey", short(v.activity_key, KEY_MAX));
    map.insert("attention".into(), v.attention.into());
    map.insert("hidden".into(), v.hidden.into());
    Value::Object(map)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seg(text: &str) -> Segment {
        Segment {
            text: Some(text.into()),
            icon: None,
            color: Some("#ff6b63".into()),
            bold: true,
            mono: false,
            dim: false,
        }
    }

    #[test]
    fn checks_colors() {
        for ok in ["#fff", "#ff6b63", "#ff6b6380", "rgb(1, 2, 3)", "rgba(1,2,3,0.5)", "RGB(10%,2,3)"] {
            assert!(color(Some(ok.into())).is_string(), "{ok}");
        }
        for bad in ["red", "#ff", "#ggg", "url(x)", "rgb(1,2)", "rgb(1,2,3", "rgb(a,b,c)", "#fff;x"] {
            assert!(color(Some(bad.into())).is_null(), "{bad}");
        }
    }

    #[test]
    fn keeps_views_within_bounds() {
        let view = to_json(View {
            active: true,
            priority: Some(250),
            compact: Some(Compact {
                left: (0..6).map(|i| seg(&i.to_string())).collect(),
                right: vec![seg(&"x".repeat(200))],
                width: Some(1000),
            }),
            ambient: None,
            icon: Some("icons/a.svg".into()),
            accent: Some("javascript:alert(1)".into()),
            activity_key: None,
            attention: false,
            hidden: false,
        });
        assert_eq!(view["priority"], 100);
        assert_eq!(view["compact"]["left"].as_array().unwrap().len(), 4);
        assert_eq!(view["compact"]["right"][0]["text"].as_str().unwrap().len(), 80);
        assert_eq!(view["compact"]["width"], 420);
        assert_eq!(view["compact"]["left"][0]["color"], "#ff6b63");
        assert!(view.get("accent").is_none());
        assert!(view["ambient"].is_null());
        assert_eq!(view["icon"], "icons/a.svg");
    }
}
