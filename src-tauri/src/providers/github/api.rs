//! Minimal GitHub REST client (blocking, via ureq).
//!
//! Responses are cached with their `ETag`: polls send `If-None-Match`, and
//! GitHub's `304 Not Modified` answers don't count against the rate limit.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;

use super::super::now_ms;

const API: &str = "https://api.github.com";
/// Dropped wholesale past this many URLs (only stale repos pile up).
const CACHE_MAX: usize = 400;
/// Entries kept per list (newest first), shown when a repo is expanded.
pub const LIST_LEN: usize = 5;
const LIST_LEN_STR: &str = "5";

/// One issue, pull request, commit or release, in a shape the panel renders as is.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    /// What the panel prints first: `#128`, a short sha or a release tag.
    pub id: String,
    pub title: String,
    pub url: String,
    pub author: Option<String>,
    /// ISO 8601, straight from GitHub.
    pub at: String,
    /// Grows with newer entries (issue/PR number, release id); 0 for commits
    /// (told apart by sha instead).
    #[serde(skip)]
    pub key: u64,
}

/// Open count (issues, PRs) and the newest entries of one list of a repo.
#[derive(Debug, Clone, PartialEq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Section {
    pub count: Option<u64>,
    /// Newest first, at most `LIST_LEN`.
    pub items: Vec<Entry>,
}

/// What a repo's issues and pull requests are narrowed to (commits: the author only).
#[derive(Debug, Clone, PartialEq, Eq, Hash, Default)]
pub struct Filters {
    /// A login, `@me`, or `none` for unassigned ones.
    pub assignee: Option<String>,
    /// A login or `@me`.
    pub author: Option<String>,
    /// All of them required.
    pub labels: Vec<String>,
}

impl Filters {
    pub fn is_empty(&self) -> bool {
        self.assignee.is_none() && self.author.is_none() && self.labels.is_empty()
    }

    /// Search qualifiers, each with a leading space.
    fn qualifiers(&self) -> String {
        let mut q = String::new();
        match self.assignee.as_deref() {
            Some(a) if a.eq_ignore_ascii_case("none") => q.push_str(" no:assignee"),
            Some(a) => q.push_str(&format!(" assignee:{a}")),
            None => {}
        }
        if let Some(a) = &self.author {
            q.push_str(&format!(" author:{a}"));
        }
        for l in &self.labels {
            q.push_str(&format!(" label:\"{l}\""));
        }
        q
    }
}

/// A login as typed in a filter (`@me` allowed, bots' `name[bot]` too); `None` when empty or invalid.
pub fn login_filter(s: &str) -> Option<String> {
    let s = s.trim();
    let body = s.strip_prefix('@').filter(|b| b.eq_ignore_ascii_case("me"));
    let ok = body.is_some()
        || (!s.is_empty()
            && s.len() <= 60
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || "-_[]".contains(c)));
    ok.then(|| s.to_string())
}

/// A label name as typed; quotes and line breaks dropped (they'd break the query).
pub fn label_filter(s: &str) -> Option<String> {
    let s: String = s.chars().filter(|c| *c != '"' && !c.is_control()).collect();
    let s = s.trim();
    (!s.is_empty() && s.len() <= 100).then(|| s.to_string())
}

/// Error codes are worded by the frontend (`github.error.*`).
#[derive(Debug)]
pub enum Error {
    /// Missing or private without access (GitHub answers 404 / 422).
    NotFound,
    Unauthorized,
    /// Rate limited until this unix time in ms.
    RateLimited(u64),
    /// 409: the repository is empty (no commits yet).
    Empty,
    Network,
    Http,
}

impl Error {
    pub fn code(&self) -> &'static str {
        match self {
            Error::NotFound => "notFound",
            Error::Unauthorized => "unauthorized",
            Error::RateLimited(_) => "rateLimited",
            Error::Network => "network",
            Error::Empty | Error::Http => "http",
        }
    }
}

struct Page {
    body: Value,
    /// From the `Link` header: with `per_page=1`, the number of items.
    last_page: Option<u64>,
}

struct Cached {
    etag: String,
    body: Value,
    last_page: Option<u64>,
}

static CACHE: LazyLock<Mutex<HashMap<String, Cached>>> = LazyLock::new(Default::default);

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .http_status_as_error(false)
        .timeout_global(Some(Duration::from_secs(15)))
        .build()
        .into()
}

fn get(path: &str, query: &[(&str, &str)], token: Option<&str>) -> Result<Page, Error> {
    let cache_key = format!("{}|{path}|{query:?}", token.is_some());
    let etag = CACHE
        .lock()
        .unwrap()
        .get(&cache_key)
        .map(|c| c.etag.clone());

    let mut req = agent()
        .get(format!("{API}{path}"))
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .header("User-Agent", "windows-island");
    for (k, v) in query {
        req = req.query(*k, *v);
    }
    if let Some(token) = token {
        req = req.header("Authorization", &format!("Bearer {token}"));
    }
    if let Some(etag) = &etag {
        req = req.header("If-None-Match", etag);
    }
    let mut res = req.call().map_err(|_| Error::Network)?;

    let status = res.status().as_u16();
    let text = |name: &str| {
        res.headers()
            .get(name)
            .and_then(|h| h.to_str().ok())
            .map(str::to_string)
    };
    let number = |name: &str| text(name).and_then(|s| s.trim().parse::<u64>().ok());
    match status {
        200 => {}
        304 => {
            if let Some(c) = CACHE.lock().unwrap().get(&cache_key) {
                return Ok(Page {
                    body: c.body.clone(),
                    last_page: c.last_page,
                });
            }
            return Err(Error::Http);
        }
        401 => return Err(Error::Unauthorized),
        404 | 422 => return Err(Error::NotFound),
        409 => return Err(Error::Empty),
        403 | 429 => {
            let until = number("retry-after")
                .map(|secs| now_ms() + secs * 1000)
                .or_else(|| {
                    let exhausted = number("x-ratelimit-remaining") == Some(0);
                    number("x-ratelimit-reset")
                        .filter(|_| exhausted)
                        .map(|secs| secs * 1000)
                })
                // Secondary limits don't always say when; back off a minute.
                .unwrap_or_else(|| now_ms() + 60_000);
            return Err(Error::RateLimited(until));
        }
        _ => return Err(Error::Http),
    }
    let new_etag = text("etag");
    let last_page = text("link").as_deref().and_then(last_page);
    let raw = res
        .body_mut()
        .read_to_string()
        .map_err(|_| Error::Network)?;
    let body: Value = serde_json::from_str(&raw).map_err(|_| Error::Http)?;
    if let Some(etag) = new_etag {
        let mut cache = CACHE.lock().unwrap();
        if cache.len() >= CACHE_MAX {
            cache.clear();
        }
        cache.insert(
            cache_key,
            Cached {
                etag,
                body: body.clone(),
                last_page,
            },
        );
    }
    Ok(Page { body, last_page })
}

/// Page number of the `rel="last"` link of a `Link` header.
fn last_page(link: &str) -> Option<u64> {
    link.split(',')
        .find(|part| part.contains("rel=\"last\""))
        .and_then(|part| {
            let url = part.split(['<', '>']).nth(1)?;
            let query = url.split_once('?')?.1;
            query
                .split('&')
                .find_map(|kv| kv.strip_prefix("page="))
                .and_then(|n| n.parse().ok())
        })
}

/// First line of a commit message.
fn first_line(s: &str) -> String {
    s.lines().next().unwrap_or_default().trim().to_string()
}

fn str_of(v: &Value) -> String {
    v.as_str().unwrap_or_default().to_string()
}

/// An issue or a pull request (same fields in both APIs).
fn numbered(i: &Value) -> Entry {
    let number = i["number"].as_u64().unwrap_or(0);
    Entry {
        id: format!("#{number}"),
        title: str_of(&i["title"]),
        url: str_of(&i["html_url"]),
        author: i["user"]["login"].as_str().map(str::to_string),
        at: str_of(&i["created_at"]),
        key: number,
    }
}

/// Open issues (pull requests excluded) and the newest ones.
pub fn issues(repo: &str, filters: &Filters, token: Option<&str>) -> Result<Section, Error> {
    search(repo, "is:issue", filters, token)
}

/// Open issues or pull requests (`is`) matching `filters`, through the search API.
fn search(repo: &str, is: &str, filters: &Filters, token: Option<&str>) -> Result<Section, Error> {
    let q = format!("repo:{repo} {is} is:open{}", filters.qualifiers());
    let v = get(
        "/search/issues",
        &[
            ("q", &q),
            ("sort", "created"),
            ("order", "desc"),
            ("per_page", LIST_LEN_STR),
        ],
        token,
    )?
    .body;
    Ok(Section {
        count: Some(v["total_count"].as_u64().unwrap_or(0)),
        items: list(&v["items"]).iter().map(numbered).collect(),
    })
}

/// Open pull requests and the newest ones. Counted from the pagination instead
/// of the search API, whose limit (30 a minute) the issues already use: full
/// pages before the last one, plus what the last one holds (fetched only when
/// there is more than one page). Filtered ones go through the search API, as the
/// pulls endpoint can't filter.
pub fn pulls(repo: &str, filters: &Filters, token: Option<&str>) -> Result<Section, Error> {
    if !filters.is_empty() {
        return search(repo, "is:pr", filters, token);
    }
    let path = format!("/repos/{repo}/pulls");
    let page = |n: &str| {
        get(
            &path,
            &[
                ("state", "open"),
                ("sort", "created"),
                ("direction", "desc"),
                ("per_page", LIST_LEN_STR),
                ("page", n),
            ],
            token,
        )
    };
    let first = page("1")?;
    let items: Vec<Entry> = list(&first.body).iter().map(numbered).collect();
    let count = match first.last_page.filter(|&p| p > 1) {
        Some(last) => pulls_count(last, list(&page(&last.to_string())?.body).len()),
        None => items.len() as u64,
    };
    Ok(Section {
        count: Some(count),
        items,
    })
}

/// Open pull requests from the number of pages and the size of the last one.
fn pulls_count(last_page: u64, last_len: usize) -> u64 {
    (last_page - 1) * LIST_LEN as u64 + last_len as u64
}

fn list(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}

/// Newest commits of the default branch, by `author` (a login) if given.
pub fn commits(repo: &str, author: Option<&str>, token: Option<&str>) -> Result<Section, Error> {
    let mut query = vec![("per_page", LIST_LEN_STR)];
    if let Some(a) = author {
        query.push(("author", a));
    }
    let body = match get(&format!("/repos/{repo}/commits"), &query, token) {
        Ok(page) => page.body,
        Err(Error::Empty) => return Ok(Section::default()),
        Err(e) => return Err(e),
    };
    let items = list(&body).iter().map(|c| {
        let sha = c["sha"].as_str().unwrap_or_default();
        Entry {
            id: sha.chars().take(7).collect(),
            title: first_line(c["commit"]["message"].as_str().unwrap_or_default()),
            url: str_of(&c["html_url"]),
            author: c["author"]["login"]
                .as_str()
                .or(c["commit"]["author"]["name"].as_str())
                .map(str::to_string),
            at: str_of(&c["commit"]["committer"]["date"]),
            key: 0,
        }
    });
    Ok(Section {
        count: None,
        items: items.collect(),
    })
}

/// Newest published releases (drafts skipped).
pub fn releases(repo: &str, token: Option<&str>) -> Result<Section, Error> {
    let body = get(
        &format!("/repos/{repo}/releases"),
        &[("per_page", "10")],
        token,
    )?
    .body;
    Ok(Section {
        count: None,
        items: published_releases(&body),
    })
}

fn published_releases(body: &Value) -> Vec<Entry> {
    list(body)
        .iter()
        .filter(|r| !r["draft"].as_bool().unwrap_or(false))
        .take(LIST_LEN)
        .map(release)
        .collect()
}

fn release(r: &Value) -> Entry {
    let tag = str_of(&r["tag_name"]);
    let name = r["name"].as_str().map(str::trim).unwrap_or_default();
    Entry {
        title: if name.is_empty() {
            tag.clone()
        } else {
            name.to_string()
        },
        id: tag,
        url: str_of(&r["html_url"]),
        author: r["author"]["login"].as_str().map(str::to_string),
        at: str_of(&r["published_at"]),
        key: r["id"].as_u64().unwrap_or(0),
    }
}

/// Login of the token's owner.
pub fn login(token: &str) -> Result<String, Error> {
    let v = get("/user", &[], Some(token))?.body;
    Ok(v["login"].as_str().unwrap_or_default().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_last_page_from_link_header() {
        let link = r#"<https://api.github.com/repositories/1/pulls?state=open&per_page=1&page=2>; rel="next", <https://api.github.com/repositories/1/pulls?state=open&per_page=1&page=42>; rel="last""#;
        assert_eq!(last_page(link), Some(42));
        let no_last = r#"<https://api.github.com/x?page=1>; rel="prev", <https://api.github.com/x?page=1>; rel="first""#;
        assert_eq!(last_page(no_last), None);
    }

    #[test]
    fn keeps_first_line_of_commit_message() {
        assert_eq!(first_line("fix: thing\n\nlong body"), "fix: thing");
        assert_eq!(first_line(""), "");
    }

    #[test]
    fn release_skips_drafts_and_falls_back_to_tag() {
        let list = serde_json::json!([
            {"tag_name": "v2.0.0", "name": "Next", "id": 11, "draft": true},
            {"tag_name": "v1.0.0", "name": " ", "id": 9, "draft": false},
        ]);
        let r = published_releases(&list);
        assert_eq!(r.len(), 1);
        assert_eq!(
            (r[0].id.as_str(), r[0].title.as_str(), r[0].key),
            ("v1.0.0", "v1.0.0", 9)
        );
        assert!(published_releases(&serde_json::json!([])).is_empty());
    }

    #[test]
    fn builds_search_qualifiers() {
        assert_eq!(Filters::default().qualifiers(), "");
        let f = Filters {
            assignee: Some("none".into()),
            author: Some("@me".into()),
            labels: vec!["bug".into(), "good first issue".into()],
        };
        assert_eq!(
            f.qualifiers(),
            r#" no:assignee author:@me label:"bug" label:"good first issue""#
        );
        let f = Filters {
            assignee: Some("octocat".into()),
            ..Default::default()
        };
        assert_eq!(f.qualifiers(), " assignee:octocat");
    }

    #[test]
    fn sanitizes_filter_values() {
        assert_eq!(login_filter(" octocat "), Some("octocat".into()));
        assert_eq!(login_filter("@me"), Some("@me".into()));
        assert_eq!(
            login_filter("dependabot[bot]"),
            Some("dependabot[bot]".into())
        );
        assert_eq!(login_filter("a b"), None);
        assert_eq!(login_filter("x repo:other/repo"), None);
        assert_eq!(login_filter(""), None);
        assert_eq!(
            label_filter(" needs \"triage\" "),
            Some("needs triage".into())
        );
        assert_eq!(label_filter("  "), None);
    }

    #[test]
    fn counts_pulls_from_pagination() {
        assert_eq!(pulls_count(2, 1), LIST_LEN as u64 + 1);
        assert_eq!(pulls_count(4, LIST_LEN), 4 * LIST_LEN as u64);
    }
}
