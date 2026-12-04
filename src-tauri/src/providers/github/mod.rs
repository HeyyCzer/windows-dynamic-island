//! GitHub: open issues and pull requests, newest commit and newest release of
//! the repositories the user follows.
//!
//! The repo list lives in the regular settings store (`github.repos`, edited by
//! the settings window); this provider polls each repo on its own schedule
//! (`github.pollMinutes`, overridable per repo in `github.repoOptions`) and
//! fetches new repos right away. Issue counts come from the search API, which
//! excludes pull requests (a repo's `open_issues_count` doesn't).
//!
//! Auth, in order: a token saved from the settings window (kept in the Windows
//! Credential Manager, see `providers/credentials.rs`), the GitHub CLI (`gh auth token`),
//! or anonymous — public repos only, with a much lower rate limit.

mod api;

use std::collections::HashMap;
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;
use tauri::{Listener, Manager};

use super::{Provider, credentials, now_ms};
use crate::hub::Hub;
use crate::settings::{self, Settings};

pub const ID: &str = "github";

const TOKEN_TARGET: &str = "dynamic-island:github";
const REPOS_KEY: &str = "github.repos";
const POLL_KEY: &str = "github.pollMinutes";
/// `{ "owner/name" (lowercase): { "pollMinutes"?: number, … } }`; the rest is read by the frontend.
const REPO_OPTIONS_KEY: &str = "github.repoOptions";
const ENABLED_KEY: &str = "module.github.enabled";
const DEFAULT_POLL_MIN: u64 = 5;
const MIN_POLL_MIN: u64 = 1;
const MAX_POLL_MIN: u64 = 24 * 60;
/// How long the worker sleeps when there's nothing to poll (it still wakes on settings changes).
const IDLE_MS: u64 = 60 * 60 * 1000;
/// Manual refreshes closer than this to the last round are ignored.
const MIN_REFRESH_GAP_MS: u64 = 20_000;
const MAX_REPOS: usize = 30;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Auth {
    #[default]
    None,
    Token,
    Gh,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Issues,
    Pulls,
    Commits,
    Releases,
}

impl Kind {
    const ALL: [Kind; 4] = [Kind::Issues, Kind::Pulls, Kind::Commits, Kind::Releases];

    /// `login`: the token's owner, for an `@me` commit author.
    fn fetch(
        self,
        repo: &RepoConfig,
        login: Option<&str>,
        token: Option<&str>,
    ) -> Result<api::Section, api::Error> {
        let (name, filters) = (repo.name.as_str(), &repo.filters);
        match self {
            Kind::Issues => api::issues(name, filters, token),
            Kind::Pulls => api::pulls(name, filters, token),
            Kind::Commits => {
                let author = match filters.author.as_deref() {
                    Some(a) if a.eq_ignore_ascii_case("@me") => login,
                    other => other,
                };
                api::commits(name, author, token)
            }
            Kind::Releases => api::releases(name, token),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RepoState {
    /// `owner/name`, as the user typed it.
    pub name: String,
    /// `None` until first fetched.
    pub issues: Option<api::Section>,
    pub pulls: Option<api::Section>,
    pub commits: Option<api::Section>,
    pub releases: Option<api::Section>,
    pub error: Option<&'static str>,
}

impl RepoState {
    fn section(&mut self, kind: Kind) -> &mut Option<api::Section> {
        match kind {
            Kind::Issues => &mut self.issues,
            Kind::Pulls => &mut self.pulls,
            Kind::Commits => &mut self.commits,
            Kind::Releases => &mut self.releases,
        }
    }
}

/// An issue, pull request, commit or release that showed up since the previous
/// poll (drives the peek; the frontend drops the kinds and repos the user muted).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NewItem {
    pub kind: Kind,
    pub repo: String,
    pub item: api::Entry,
    pub seen_at: u64,
}

/// The newest entry of `next`, if it wasn't there at the previous poll. Nothing
/// on the first fetch, which only learns what already exists.
fn arrived<'a>(
    kind: Kind,
    prev: Option<&api::Section>,
    next: &'a api::Section,
) -> Option<&'a api::Entry> {
    let prev = prev?;
    let latest = next.items.first()?;
    let is_new = if kind == Kind::Commits {
        // No order in a sha: new when the head moved to one not seen before.
        !prev.items.iter().any(|e| e.id == latest.id)
    } else {
        latest.key > prev.items.iter().map(|e| e.key).max().unwrap_or(0)
    };
    is_new.then_some(latest)
}

#[derive(Debug, Clone, PartialEq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GithubState {
    pub repos: Vec<RepoState>,
    pub auth: Auth,
    pub login: Option<String>,
    /// The saved token was rejected.
    pub auth_error: bool,
    pub rate_limited_until: Option<u64>,
    pub loading: bool,
    pub updated_at: Option<u64>,
    /// Newest arrival per kind and repo.
    pub news: Vec<NewItem>,
}

/// A followed repo, how often to poll it and what to narrow its lists to.
#[derive(Debug, Clone, PartialEq)]
struct RepoConfig {
    name: String,
    poll_ms: u64,
    filters: api::Filters,
}

enum Wake {
    Settings,
    Refresh,
    Auth,
}

#[derive(Default)]
pub struct GithubProvider {
    tx: Mutex<Option<Sender<Wake>>>,
}

impl GithubProvider {
    fn wake(&self, w: Wake) {
        if let Some(tx) = self.tx.lock().unwrap().as_ref() {
            let _ = tx.send(w);
        }
    }
}

impl Provider for GithubProvider {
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
            let mut w = Worker {
                hub,
                state: GithubState::default(),
                signature: String::new(),
                last_round: 0,
                auth_dirty: true,
                fetched_at: HashMap::new(),
            };
            let mut next_at = 0u64;
            loop {
                let wait = next_at.saturating_sub(now_ms());
                let reason = match rx.recv_timeout(Duration::from_millis(wait)) {
                    Ok(w) => Some(w),
                    Err(RecvTimeoutError::Timeout) => None,
                    Err(RecvTimeoutError::Disconnected) => return,
                };
                let (enabled, repos) = w.config();
                let signature = format!("{enabled}|{repos:?}");
                let force = match reason {
                    // Some other setting changed.
                    Some(Wake::Settings) if signature == w.signature => continue,
                    Some(Wake::Refresh)
                        if now_ms().saturating_sub(w.last_round) < MIN_REFRESH_GAP_MS =>
                    {
                        continue;
                    }
                    Some(Wake::Refresh) => true,
                    Some(Wake::Auth) => {
                        w.auth_dirty = true;
                        true
                    }
                    // A timer, or new repos / intervals: only what is due.
                    Some(Wake::Settings) | None => false,
                };
                w.signature = signature;
                next_at = if enabled {
                    w.round(&repos, force);
                    w.next_due(&repos)
                        .max(w.state.rate_limited_until.unwrap_or(0))
                } else {
                    now_ms() + IDLE_MS
                };
            }
        });
    }

    fn action(&self, action: &str, payload: Value) -> Result<Value, String> {
        match action {
            "refresh" => self.wake(Wake::Refresh),
            "setToken" => {
                let token = payload["token"].as_str().unwrap_or_default().trim();
                if token.is_empty() {
                    return Err("empty token".into());
                }
                // Only keep tokens GitHub accepts.
                let login = api::login(token).map_err(|e| e.code().to_string())?;
                credentials::write(TOKEN_TARGET, token)?;
                self.wake(Wake::Auth);
                return Ok(Value::String(login));
            }
            "clearToken" => {
                credentials::delete(TOKEN_TARGET)?;
                self.wake(Wake::Auth);
            }
            "open" => {
                let url = payload["url"].as_str().unwrap_or_default();
                if !url.starts_with("https://github.com/") {
                    return Err("only github.com links can be opened".into());
                }
                settings::open_url(url);
            }
            _ => return Err(format!("github: unknown action '{action}'")),
        }
        Ok(Value::Null)
    }
}

struct Worker {
    hub: Arc<Hub>,
    state: GithubState,
    /// Module switch + repo list at the last round, to skip unrelated settings changes.
    signature: String,
    last_round: u64,
    auth_dirty: bool,
    /// Last poll of each repo (lowercase name), to schedule the next one,
    /// and the filters it was made with.
    fetched_at: HashMap<String, (u64, api::Filters)>,
}

impl Worker {
    fn config(&self) -> (bool, Vec<RepoConfig>) {
        let settings = self.hub.app().state::<Settings>();
        let enabled = settings
            .get(ENABLED_KEY)
            .and_then(|v| v.as_bool())
            .unwrap_or(true);
        let repos = repo_configs(
            settings.get(REPOS_KEY).as_ref(),
            settings.get(POLL_KEY).as_ref(),
            settings.get(REPO_OPTIONS_KEY).as_ref(),
        );
        (enabled, repos)
    }

    /// When the soonest repo is due again.
    fn next_due(&self, repos: &[RepoConfig]) -> u64 {
        repos
            .iter()
            .map(|r| self.due_at(r))
            .min()
            .unwrap_or(now_ms() + IDLE_MS)
    }

    fn due_at(&self, repo: &RepoConfig) -> u64 {
        match self.fetched_at.get(&repo.name.to_ascii_lowercase()) {
            // New filters: refetch now.
            Some((at, filters)) if *filters == repo.filters => at + repo.poll_ms,
            _ => 0,
        }
    }

    fn publish(&self) {
        self.hub.publish(ID, &self.state);
    }

    /// Polls the repos that are due (all of them when `force`d).
    fn round(&mut self, repos: &[RepoConfig], force: bool) {
        self.last_round = now_ms();
        let (mut token, auth) = resolve_token();
        if auth != self.state.auth {
            self.auth_dirty = true;
        }
        self.state.auth = auth;
        if self.auth_dirty {
            self.state.login = None;
            self.state.auth_error = false;
            match token.as_deref().map(api::login) {
                Some(Ok(login)) => {
                    self.state.login = Some(login);
                    self.auth_dirty = false;
                }
                Some(Err(api::Error::Unauthorized)) => {
                    self.state.auth_error = true;
                    self.auth_dirty = false;
                }
                // Offline / rate limited: try again next round.
                Some(Err(_)) => {}
                None => self.auth_dirty = false,
            }
        }
        if self.state.auth_error {
            token = None;
        }

        // Keep what we know about repos still in the list, in the user's order.
        let mut previous = std::mem::take(&mut self.state.repos);
        let fetched_at = &self.fetched_at;
        self.state.repos = repos
            .iter()
            .map(|RepoConfig { name, filters, .. }| {
                let same_filters = fetched_at
                    .get(&name.to_ascii_lowercase())
                    .is_none_or(|(_, f)| f == filters);
                previous
                    .iter()
                    .position(|r| r.name.eq_ignore_ascii_case(name))
                    .map(|i| previous.swap_remove(i))
                    // Lists of other filters would read as news once refetched.
                    .filter(|_| same_filters)
                    .map(|r| RepoState {
                        name: name.clone(),
                        ..r
                    })
                    .unwrap_or_else(|| RepoState {
                        name: name.clone(),
                        ..Default::default()
                    })
            })
            .collect();
        if self.state.rate_limited_until.is_some_and(|t| t <= now_ms()) {
            self.state.rate_limited_until = None;
        }
        let now = now_ms();
        let due: Vec<bool> = repos
            .iter()
            .map(|r| force || self.due_at(r) <= now)
            .collect();
        // News of repos no longer followed.
        let names = &self.state.repos;
        self.state
            .news
            .retain(|n| names.iter().any(|r| r.name.eq_ignore_ascii_case(&n.repo)));
        if !due.contains(&true) {
            // Only the list changed (a repo removed, reordered).
            self.publish();
            return;
        }
        self.state.loading = true;
        self.publish();

        let due = due.iter().enumerate().filter(|(_, d)| **d).map(|(i, _)| i);
        'repos: for i in due {
            let name = self.state.repos[i].name.clone();
            for kind in Kind::ALL {
                if self.state.rate_limited_until.is_some() {
                    break 'repos;
                }
                let login = self.state.login.as_deref();
                match kind.fetch(&repos[i], login, token.as_deref()) {
                    Ok(next) => {
                        let section = self.state.repos[i].section(kind);
                        if let Some(item) = arrived(kind, section.as_ref(), &next) {
                            let item = NewItem {
                                kind,
                                repo: name.clone(),
                                item: item.clone(),
                                seen_at: now_ms(),
                            };
                            self.state
                                .news
                                .retain(|n| n.kind != kind || !n.repo.eq_ignore_ascii_case(&name));
                            self.state.news.push(item);
                        }
                        *self.state.repos[i].section(kind) = Some(next);
                        self.state.repos[i].error = None;
                    }
                    Err(api::Error::RateLimited(until)) => {
                        self.state.rate_limited_until = Some(until);
                    }
                    Err(e) => {
                        if matches!(e, api::Error::Unauthorized) && token.is_some() {
                            self.state.auth_error = true;
                        }
                        self.state.repos[i].error = Some(e.code());
                        // Missing repo, offline…: the other lists would fail alike.
                        break;
                    }
                }
            }
            // Retried with the others once a rate limit lifts.
            if self.state.rate_limited_until.is_none() {
                self.fetched_at.insert(
                    name.to_ascii_lowercase(),
                    (now_ms(), repos[i].filters.clone()),
                );
            }
            self.publish();
        }

        self.state.loading = false;
        self.state.updated_at = Some(now_ms());
        self.publish();
    }
}

/// Valid, unique followed repos (at most `MAX_REPOS`) with their poll interval:
/// the repo's own `pollMinutes` option, else the global one.
fn repo_configs(
    repos: Option<&Value>,
    poll: Option<&Value>,
    options: Option<&Value>,
) -> Vec<RepoConfig> {
    let minutes_ms = |v: Option<&Value>| {
        v.and_then(Value::as_f64)
            .filter(|m| m.is_finite() && *m > 0.0)
            .map(|m| (m.round() as u64).clamp(MIN_POLL_MIN, MAX_POLL_MIN) * 60_000)
    };
    let default_ms = minutes_ms(poll).unwrap_or(DEFAULT_POLL_MIN * 60_000);
    let mut out: Vec<RepoConfig> = Vec::new();
    for v in repos.and_then(Value::as_array).into_iter().flatten() {
        let Some(name) = v.as_str().map(str::trim) else {
            continue;
        };
        if !valid_repo(name) || out.iter().any(|r| r.name.eq_ignore_ascii_case(name)) {
            continue;
        }
        let own = options.and_then(|o| o.get(name.to_ascii_lowercase()));
        let poll = own.and_then(|o| minutes_ms(o.get("pollMinutes")));
        out.push(RepoConfig {
            name: name.to_string(),
            poll_ms: poll.unwrap_or(default_ms),
            filters: own.map(|o| filters(&o["filters"])).unwrap_or_default(),
        });
    }
    out.truncate(MAX_REPOS);
    out
}

/// `{ assignee?, author?, labels?: [] }`, invalid values dropped.
fn filters(v: &Value) -> api::Filters {
    let login = |key: &str| v[key].as_str().and_then(api::login_filter);
    let mut labels: Vec<String> = Vec::new();
    for l in v["labels"].as_array().into_iter().flatten() {
        if let Some(l) = l.as_str().and_then(api::label_filter)
            && !labels.iter().any(|x| x.eq_ignore_ascii_case(&l))
        {
            labels.push(l);
        }
    }
    labels.truncate(10);
    api::Filters {
        assignee: login("assignee"),
        author: login("author"),
        labels,
    }
}

/// `owner/name` with GitHub's allowed characters.
fn valid_repo(r: &str) -> bool {
    let ok = |s: &str| {
        !s.is_empty()
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
    };
    matches!(r.split_once('/'), Some((owner, name)) if ok(owner) && ok(name))
}

fn resolve_token() -> (Option<String>, Auth) {
    if let Some(t) = credentials::read(TOKEN_TARGET) {
        return (Some(t), Auth::Token);
    }
    if let Some(t) = gh_token() {
        return (Some(t), Auth::Gh);
    }
    (None, Auth::None)
}

/// Token of a logged-in GitHub CLI, if installed.
fn gh_token() -> Option<String> {
    let mut cmd = std::process::Command::new("gh");
    cmd.args(["auth", "token"]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    let token = String::from_utf8(out.stdout).ok()?.trim().to_string();
    (!token.is_empty()).then_some(token)
}

#[cfg(test)]
mod tests {
    use super::*;

    use serde_json::json;

    fn entry(id: &str, key: u64) -> api::Entry {
        api::Entry {
            id: id.to_string(),
            title: String::new(),
            url: String::new(),
            author: None,
            at: String::new(),
            key,
        }
    }

    /// Issues with these numbers, newest first.
    fn section(keys: &[u64]) -> api::Section {
        api::Section {
            count: Some(keys.len() as u64),
            items: keys.iter().map(|&k| entry(&format!("#{k}"), k)).collect(),
        }
    }

    fn commits(shas: &[&str]) -> api::Section {
        api::Section {
            count: None,
            items: shas.iter().map(|s| entry(s, 0)).collect(),
        }
    }

    #[test]
    fn first_fetch_announces_nothing() {
        assert!(arrived(Kind::Issues, None, &section(&[5])).is_none());
        assert!(arrived(Kind::Commits, None, &commits(&["a"])).is_none());
    }

    #[test]
    fn newer_entry_is_announced() {
        let key = |prev: &[u64], next: &[u64]| {
            arrived(Kind::Issues, Some(&section(prev)), &section(next)).map(|e| e.key)
        };
        assert_eq!(key(&[5, 3], &[6, 5, 3]), Some(6));
        assert_eq!(key(&[6, 5], &[6, 5]), None);
        // The newest one got closed: not new.
        assert_eq!(key(&[6, 4], &[4]), None);
    }

    #[test]
    fn first_entry_of_an_empty_list_is_announced() {
        assert_eq!(
            arrived(Kind::Pulls, Some(&section(&[])), &section(&[1])).map(|e| e.key),
            Some(1)
        );
    }

    #[test]
    fn new_commit_is_told_apart_by_sha() {
        let id = |prev: &[&str], next: &[&str]| {
            arrived(Kind::Commits, Some(&commits(prev)), &commits(next)).map(|e| e.id.clone())
        };
        assert_eq!(id(&["b", "a"], &["c", "b", "a"]), Some("c".into()));
        assert_eq!(id(&["b", "a"], &["b", "a"]), None);
        // Back to a commit already listed (e.g. a force push).
        assert_eq!(id(&["c", "b"], &["b"]), None);
    }

    #[test]
    fn repo_configs_use_own_or_global_interval() {
        let repos = json!(["a/b", "A/B", "bad", "c/d", 3]);
        let options = json!({ "c/d": { "pollMinutes": 30 } });
        let got = repo_configs(Some(&repos), Some(&json!(2)), Some(&options));
        let got: Vec<_> = got.iter().map(|r| (r.name.as_str(), r.poll_ms)).collect();
        assert_eq!(got, [("a/b", 2 * 60_000), ("c/d", 30 * 60_000)]);
        // Missing or nonsense values fall back to the default, tiny ones to the minimum.
        let one = |poll: Value| repo_configs(Some(&json!(["a/b"])), Some(&poll), None)[0].poll_ms;
        assert_eq!(one(json!(-1)), DEFAULT_POLL_MIN * 60_000);
        assert_eq!(one(json!("x")), DEFAULT_POLL_MIN * 60_000);
        assert_eq!(one(json!(0.2)), MIN_POLL_MIN * 60_000);
    }

    #[test]
    fn repo_filters_drop_invalid_values() {
        let options = json!({ "a/b": { "filters": {
            "assignee": "@me",
            "author": "two words",
            "labels": ["bug", "Bug", " ", 4, "ui"],
        } } });
        let got = repo_configs(Some(&json!(["a/b", "c/d"])), None, Some(&options));
        assert_eq!(
            got[0].filters,
            api::Filters {
                assignee: Some("@me".into()),
                author: None,
                labels: vec!["bug".into(), "ui".into()],
            }
        );
        assert!(got[1].filters.is_empty());
    }
}
