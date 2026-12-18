//! A backend that does whatever the test asks through panel messages.

wit_bindgen::generate!({ path: "../../../wit", world: "backend" });

use island::plugin::{clipboard, island as isl, log, panels, state, storage, timers, types, view};

struct Fixture;

fn note(json: &str) {
    state::set(json).unwrap();
}

impl Guest for Fixture {
    fn init() {
        log::write(log::Level::Info, "started");
        let ready = view::Segment {
            text: Some("ready".into()),
            icon: None,
            color: Some("#00ff00".into()),
            bold: true,
            mono: false,
            dim: false,
        };
        view::set(
            "main",
            Some(&view::ModuleView {
                active: true,
                priority: Some(60),
                compact: Some(view::Compact { left: vec![ready], right: vec![], width: None }),
                ambient: None,
                icon: None,
                accent: None,
                activity_key: None,
                attention: false,
                hidden: false,
            }),
        )
        .unwrap();
        note(r#"{"started":true}"#);
    }

    fn on_event(event: Event) {
        match event {
            Event::Message((_, message)) => match message.as_str() {
                "\"loop\"" => {
                    let mut n: u64 = 0;
                    loop {
                        n = std::hint::black_box(n.wrapping_add(1));
                    }
                }
                "\"alloc\"" => {
                    let big = vec![1u8; 200 << 20];
                    std::hint::black_box(&big);
                }
                "\"panic\"" => panic!("boom"),
                "\"echo\"" => panels::send(Some("main"), "\"echoed\"").unwrap(),
                "\"timer\"" => {
                    timers::set_timeout(50).unwrap();
                }
                "\"denied\"" => match clipboard::read_text() {
                    Err(types::Error::Denied(_)) => note(r#"{"denied":true}"#),
                    _ => note(r#"{"denied":false}"#),
                },
                "\"storage\"" => {
                    storage::set("k", "41").unwrap();
                    let got = storage::get("k").unwrap_or_default();
                    note(&format!(r#"{{"storage":{got}}}"#));
                }
                "\"t\"" => {
                    let text = isl::t("hello", Some(r#"{"name":"Ana"}"#));
                    note(&format!(r#"{{"t":"{text}"}}"#));
                }
                "\"bad-module\"" => {
                    let refused = view::set("other", None).is_err();
                    note(&format!(r#"{{"refused":{refused}}}"#));
                }
                _ => {}
            },
            Event::Timer(_) => note(r#"{"timer":true}"#),
            Event::Shortcut(id) => note(&format!(r#"{{"shortcut":"{id}"}}"#)),
            Event::StateChanged(_) => panels::send(None, "\"state-seen\"").unwrap(),
            _ => {}
        }
    }
}

export!(Fixture);
