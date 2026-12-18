//! The runtime with a real component (`tests/fixtures/backend-guest`, which
//! does what panel messages ask) and an `Env` that records what it's told.

use std::time::Duration;

use super::*;

const FIXTURE: &[u8] = include_bytes!("../../../tests/fixtures/backend-guest.wasm");

#[derive(Default)]
struct FakeEnv {
    emitted: Mutex<Vec<(String, Value)>>,
    storage: Mutex<Map<String, Value>>,
}

impl Env for FakeEnv {
    fn emit(&self, event: &str, payload: Value) {
        self.emitted.lock().unwrap().push((event.to_string(), payload));
    }
    fn setting(&self, _key: &str) -> Option<Value> {
        None
    }
    fn set_setting(&self, _key: &str, _value: Value) {}
    fn locale(&self) -> String {
        "pt-BR".into()
    }
    fn provider(&self, _id: &str) -> Option<Value> {
        None
    }
    fn storage(&self, _plugin: &str, op: &str, key: Option<String>, value: Option<Value>) -> Result<Value, String> {
        let mut data = self.storage.lock().unwrap();
        match op {
            "get" => Ok(data.get(&key.unwrap()).cloned().unwrap_or(Value::Null)),
            "set" => {
                data.insert(key.unwrap(), value.unwrap_or(Value::Null));
                Ok(Value::Null)
            }
            _ => Ok(Value::Null),
        }
    }
    fn read_file(&self, _granted: &[Permission], _path: &str) -> Result<String, String> {
        Err("no files here".into())
    }
    fn clipboard_read(&self) -> Result<Option<String>, String> {
        Ok(Some("secret".into()))
    }
    fn clipboard_write(&self, _text: &str) -> Result<(), String> {
        Ok(())
    }
    fn open_url(&self, _url: &str) -> Result<(), String> {
        Ok(())
    }
    fn launch(&self, _target: &str, _args: &[String], _quiet: bool) -> Result<bool, String> {
        Ok(true)
    }
    fn is_running(&self, _target: &str) -> Result<bool, String> {
        Ok(false)
    }
    fn media_control(&self, _action: &str, _app: Option<&str>) -> Result<bool, String> {
        Ok(false)
    }
    fn cache_dir(&self) -> Option<PathBuf> {
        None
    }
}

fn manifest(persistent: bool) -> Manifest {
    Manifest::parse(
        &json!({
            "id": "demo", "version": "1.0.0", "sdk": "1.2", "name": "n",
            "backend": "backend.wasm", "persistent": persistent,
            "modules": [{ "id": "main", "title": "t" }],
        })
        .to_string(),
    )
    .unwrap()
}

/// A spec with only translations, for `host::translate`.
pub fn spec_with_messages(entries: &[(&str, &str, &str)]) -> Spec {
    let mut messages = Messages::new();
    for (code, key, text) in entries {
        messages
            .entry(code.to_string())
            .or_default()
            .insert(key.to_string(), text.to_string());
    }
    Spec {
        messages,
        ..spec(false)
    }
}

fn spec(persistent: bool) -> Spec {
    Spec {
        id: "demo".into(),
        key: "demo@1.0.0".into(),
        manifest: manifest(persistent),
        granted: Vec::new(),
        messages: Messages::new(),
        source: Source::Bytes(Arc::from(FIXTURE)),
    }
}

fn start(spec: Spec) -> (Arc<FakeEnv>, Arc<Inner>) {
    let env = Arc::new(FakeEnv::default());
    let inner = Inner::new(env.clone());
    inner.set_plugins(vec![spec]);
    (env, inner)
}

/// Waits (up to 10 s) for something to be emitted.
fn wait_for(env: &FakeEnv, what: impl Fn(&str, &Value) -> bool) -> Value {
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        if let Some((_, v)) = env.emitted.lock().unwrap().iter().find(|(e, v)| what(e, v)) {
            return v.clone();
        }
        assert!(Instant::now() < deadline, "timed out waiting");
        std::thread::sleep(Duration::from_millis(10));
    }
}

fn wait_state(env: &FakeEnv, key: &str) -> Value {
    wait_for(env, |e, v| e == STATE_EVENT && v["value"].get(key).is_some())["value"][key].clone()
}

fn ask(inner: &Arc<Inner>, what: &str) {
    inner.message("demo", "main", json!(what)).unwrap();
}

#[test]
fn runs_init_and_shows_its_view() {
    let (env, inner) = start(spec(false));
    assert_eq!(wait_state(&env, "started"), true);
    let views = wait_for(&env, |e, _| e == VIEWS_EVENT);
    let view = &views["plugin:demo:main"];
    assert_eq!(view["active"], true);
    assert_eq!(view["priority"], 60);
    assert_eq!(view["compact"]["left"][0]["text"], "ready");
    assert_eq!(inner.state("demo"), Some(json!({ "started": true })));
}

#[test]
fn answers_panels() {
    let (env, inner) = start(spec(false));
    ask(&inner, "echo");
    let msg = wait_for(&env, |e, _| e == host::MESSAGE_EVENT);
    assert_eq!(msg, json!({ "plugin": "demo", "module": "main", "message": "echoed" }));

    inner.set_state_from_panel("demo", json!({ "from": "panel" })).unwrap();
    wait_for(&env, |e, v| e == host::MESSAGE_EVENT && v["message"] == "state-seen");
    assert_eq!(inner.state("demo"), Some(json!({ "from": "panel" })));
}

#[test]
fn refuses_what_wasnt_granted() {
    let (env, inner) = start(spec(false));
    ask(&inner, "denied");
    assert_eq!(wait_state(&env, "denied"), true);
    ask(&inner, "bad-module");
    assert_eq!(wait_state(&env, "refused"), true);
}

#[test]
fn reaches_storage_timers_and_translations() {
    let mut s = spec(false);
    s.messages = spec_with_messages(&[("pt-BR", "hello", "Olá, {name}")]).messages;
    let (env, inner) = start(s);
    ask(&inner, "storage");
    assert_eq!(wait_state(&env, "storage"), 41);
    ask(&inner, "t");
    assert_eq!(wait_state(&env, "t"), "Olá, Ana");
    ask(&inner, "timer");
    assert_eq!(wait_state(&env, "timer"), true);
    inner.shortcut("demo", "toggle");
    assert_eq!(wait_state(&env, "shortcut"), "toggle");
}

#[test]
fn a_runaway_backend_is_stopped_then_suspended() {
    let (env, inner) = start(spec(false));
    wait_state(&env, "started");
    let started = Instant::now();
    ask(&inner, "loop");
    // A new instance takes the next event.
    ask(&inner, "echo");
    wait_for(&env, |e, _| e == host::MESSAGE_EVENT);
    assert!(started.elapsed() < Duration::from_secs(5));
    assert!(inner.problems().is_empty());

    ask(&inner, "loop");
    ask(&inner, "echo"); // wakes a third instance
    ask(&inner, "loop");
    let problems = wait_for(&env, |e, v| e == PROBLEMS_EVENT && v.get("demo").is_some());
    assert!(problems["demo"].as_str().unwrap().contains("more than 1 s"));
}

#[test]
fn reload_gives_a_suspended_backend_another_chance() {
    let (env, inner) = start(spec(false));
    wait_state(&env, "started");
    for _ in 0..3 {
        ask(&inner, "panic");
    }
    wait_for(&env, |e, v| e == PROBLEMS_EVENT && v.get("demo").is_some());
    env.emitted.lock().unwrap().clear();
    inner.retry();
    assert!(inner.problems().is_empty());
    ask(&inner, "echo");
    wait_for(&env, |e, _| e == host::MESSAGE_EVENT);
}

#[test]
fn memory_is_capped() {
    let (env, inner) = start(spec(false));
    wait_state(&env, "started");
    ask(&inner, "alloc");
    ask(&inner, "panic");
    ask(&inner, "alloc");
    let problems = wait_for(&env, |e, v| e == PROBLEMS_EVENT && v.get("demo").is_some());
    let reason = problems["demo"].as_str().unwrap();
    assert!(reason.contains("memory allocation") || reason.contains("unreachable"), "{reason}");
}

#[test]
fn a_panic_reports_its_message() {
    let (env, inner) = start(spec(false));
    wait_state(&env, "started");
    for _ in 0..3 {
        ask(&inner, "panic");
    }
    let problems = wait_for(&env, |e, v| e == PROBLEMS_EVENT && v.get("demo").is_some());
    assert!(problems["demo"].as_str().unwrap().contains("boom"));
}

#[test]
fn leaves_nothing_behind_when_removed() {
    let (env, inner) = start(spec(true));
    wait_for(&env, |e, v| e == VIEWS_EVENT && v.get("plugin:demo:main").is_some());
    inner.alarm_create("demo", "a", Some(60), None).unwrap();
    assert_eq!(inner.alarms("demo").len(), 1);
    inner.set_plugins(Vec::new());
    wait_for(&env, |e, v| e == VIEWS_EVENT && v.as_object().unwrap().is_empty());
    assert!(inner.alarms("demo").is_empty());
    assert_eq!(inner.state("demo"), None);
}

#[test]
fn an_idle_backend_stops_and_wakes_up_again() {
    let (env, inner) = start(spec(false));
    wait_state(&env, "started");
    let deadline = Instant::now() + Duration::from_secs(5);
    while inner.awake("demo") {
        assert!(Instant::now() < deadline, "never went idle");
        std::thread::sleep(Duration::from_millis(20));
    }
    ask(&inner, "echo");
    wait_for(&env, |e, _| e == host::MESSAGE_EVENT);
}

#[test]
fn a_persistent_backend_stays_awake() {
    let (env, inner) = start(spec(true));
    wait_state(&env, "started");
    std::thread::sleep(worker::IDLE * 3);
    assert!(inner.awake("demo"));
}

#[test]
fn checks_alarms() {
    let (_env, inner) = start(spec(false));
    assert!(inner.alarm_create("demo", "a", Some(10), None).is_err());
    assert!(inner.alarm_create("demo", "a", None, None).is_err());
    assert!(inner.alarm_create("demo", "", Some(60), None).is_err());
    inner.alarm_create("demo", "a", None, Some(60)).unwrap();
    inner.alarm_create("demo", "a", Some(120), None).unwrap(); // replaces
    let alarms = inner.alarms("demo");
    assert_eq!(alarms.len(), 1);
    assert_eq!(alarms[0].every, None);
    inner.alarm_clear("demo", "a");
    assert!(inner.alarms("demo").is_empty());
}

#[test]
fn a_broken_component_is_reported() {
    let mut s = spec(false);
    s.source = Source::Bytes(Arc::from(&b"not wasm"[..]));
    let (env, inner) = start(s);
    wait_for(&env, |e, v| e == PROBLEMS_EVENT && v.get("demo").is_some());
    assert!(inner.problems().contains_key("demo"));
}

#[test]
fn the_queue_keeps_the_latest_and_what_the_host_counts() {
    let mut queue = VecDeque::new();
    worker::push(&mut queue, Event::StateChanged("1".into()), "demo");
    worker::push(&mut queue, Event::ProviderChanged(("music".into(), None)), "demo");
    worker::push(&mut queue, Event::StateChanged("2".into()), "demo");
    worker::push(&mut queue, Event::ProviderChanged(("monitor".into(), None)), "demo");
    worker::push(&mut queue, Event::ProviderChanged(("music".into(), Some("x".into()))), "demo");
    assert_eq!(queue.len(), 3);
    assert!(matches!(&queue[0], Event::StateChanged(s) if s == "2"));

    let mut queue = VecDeque::new();
    worker::push(&mut queue, Event::PipeClosed((1, "gone".into())), "demo");
    for i in 0..300 {
        worker::push(&mut queue, Event::Timer(i), "demo");
    }
    assert_eq!(queue.len(), 256);
    assert!(matches!(queue[0], Event::PipeClosed(_)));
}
