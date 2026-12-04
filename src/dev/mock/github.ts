import { defineMock, provider } from "./kit";

const REPO = "HeyyCzer/windows-island";
const TAURI = "tauri-apps/tauri";
const HOUR = 3_600_000;

type Entry = { id: string; title: string; url: string; author: string | null; at: string };
type Section = { count: number | null; items: Entry[] };
type Kind = "issues" | "pulls" | "commits" | "releases";

const entry = (id: string, title: string, url: string, ago = HOUR, author = "octocat"): Entry => ({
	id,
	title,
	url,
	author,
	at: new Date(Date.now() - ago).toISOString(),
});
const numbered = (repo: string, path: string, n: number, title: string, ago?: number) =>
	entry(`#${n}`, title, `https://github.com/${repo}/${path}/${n}`, ago);
const commit = (repo: string, sha: string, title: string, ago?: number) =>
	entry(sha.slice(0, 7), title, `https://github.com/${repo}/commit/${sha}`, ago);
const release = (repo: string, tag: string, title: string, ago?: number) =>
	entry(tag, title, `https://github.com/${repo}/releases/tag/${tag}`, ago);

const newest = numbered(REPO, "issues", 128, "Island flickers when switching monitors");
const state = provider("github", {
	repos: [
		{
			name: REPO,
			issues: {
				count: 7,
				items: [
					newest,
					numbered(REPO, "issues", 126, "Bubble overlaps the taskbar on 125% scaling", 5 * HOUR),
					numbered(REPO, "issues", 121, "Support for multiple calendars", 30 * HOUR),
					numbered(REPO, "issues", 117, "Spotify cover art is blurry", 50 * HOUR),
					numbered(REPO, "issues", 109, "Settings window opens off-screen", 90 * HOUR),
				],
			},
			pulls: {
				count: 2,
				items: [
					numbered(REPO, "pull", 127, "✨ added GitHub tabs", 2 * HOUR),
					numbered(REPO, "pull", 119, "🐛 fixed clipboard history order", 40 * HOUR),
				],
			},
			commits: {
				count: null,
				items: [
					commit(REPO, "e55c887a1b2c", "Merge pull request #70", 20 * 60_000),
					commit(REPO, "d41a9b0c3e2f", "🐛 fixed peek timing", 3 * HOUR),
					commit(REPO, "a17f3c2d9e8b", "♻️ moved providers to their own folder", 8 * HOUR),
				],
			},
			releases: {
				count: null,
				items: [release(REPO, "v0.5.0", "v0.5.0", 5 * 24 * HOUR), release(REPO, "v0.4.2", "v0.4.2", 19 * 24 * HOUR)],
			},
			error: null,
		},
		{
			name: TAURI,
			issues: {
				count: 1284,
				items: [
					numbered(TAURI, "issues", 14210, "[bug] Webview2 crash on resume"),
					numbered(TAURI, "issues", 14207, "[feat] tray icon badges", 4 * HOUR),
				],
			},
			pulls: { count: 143, items: [numbered(TAURI, "pull", 14211, "fix(windows): resize flicker")] },
			commits: { count: null, items: [commit(TAURI, "9f8e7d6c5b4a", "chore(deps): bump wry", 3 * HOUR)] },
			releases: { count: null, items: [release(TAURI, "tauri-v2.12.5", "tauri v2.12.5", 9 * 24 * HOUR)] },
			error: null,
		},
		{ name: "someone/private-thing", issues: null, pulls: null, commits: null, releases: null, error: "notFound" },
	] as {
		name: string;
		issues: Section | null;
		pulls: Section | null;
		commits: Section | null;
		releases: Section | null;
		error: string | null;
	}[],
	auth: "gh",
	login: "octocat",
	authError: false,
	rateLimitedUntil: null as number | null,
	loading: false,
	updatedAt: Date.now() - 90_000,
	news: [{ kind: "issues", repo: REPO, item: newest, seenAt: Date.now() }] as {
		kind: Kind;
		repo: string;
		item: Entry;
		seenAt: number;
	}[],
});

let next = 129;

function arrive(kind: Kind) {
	const n = next++;
	const item =
		kind === "issues"
			? numbered(REPO, "issues", n, "Codex icon does not open the app", 0)
			: kind === "pulls"
				? numbered(REPO, "pull", n, "🐛 fixed bubble position", 0)
				: kind === "commits"
					? commit(REPO, `${n}abcdef0123`, "🔧 tweaked poll interval", 0)
					: release(REPO, `v0.${n - 123}.0`, `v0.${n - 123}.0`, 0);
	state.set((s) => ({
		...s,
		repos: s.repos.map((r) => {
			if (r.name !== REPO) return r;
			const prev = r[kind];
			return {
				...r,
				[kind]: {
					count: prev?.count == null ? null : prev.count + 1,
					items: [item, ...(prev?.items ?? [])].slice(0, 5),
				},
			};
		}),
		news: [...s.news.filter((x) => x.kind !== kind || x.repo !== REPO), { kind, repo: REPO, item, seenAt: Date.now() }],
		updatedAt: Date.now(),
	}));
}

export const github = defineMock({
	label: "GitHub",
	start: () => state.publish(),
	controls: [
		{ kind: "button", label: "New issue", run: () => arrive("issues") },
		{ kind: "button", label: "New PR", run: () => arrive("pulls") },
		{ kind: "button", label: "New commit", run: () => arrive("commits") },
		{ kind: "button", label: "New release", run: () => arrive("releases") },
		{
			kind: "toggle",
			label: "Auth error",
			value: () => state.get().authError,
			set: (authError) => state.set((s) => ({ ...s, authError })),
		},
		{
			kind: "toggle",
			label: "Rate limited",
			value: () => state.get().rateLimitedUntil !== null,
			set: (on) => state.set((s) => ({ ...s, rateLimitedUntil: on ? Date.now() + 15 * 60_000 : null })),
		},
	],
	actions: {
		github: { refresh: () => state.set((s) => ({ ...s, updatedAt: Date.now() })) },
	},
});
