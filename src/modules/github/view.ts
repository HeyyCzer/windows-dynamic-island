import { createStore } from "../../core/island";
import type { GithubKind, GithubRepo } from "./types";

const SEEN_KEY = "github.seenAt";

/**
 * When the user last opened the island (ms): news from before that no longer
 * makes the bubble pulse. Kept in localStorage, so it survives a restart
 * (there's none under `bun test`, which imports this through the module).
 */
const storage = globalThis.localStorage as Storage | undefined;
export const githubSeenAt = createStore<number>(Number(storage?.getItem(SEEN_KEY)) || 0);

export function markGithubSeen() {
	const now = Date.now();
	githubSeenAt.set(now);
	storage?.setItem(SEEN_KEY, String(now));
}

/** What the panel shows: the open list, and the repos unfolded in it. Read by `useView` for the panel's height. */
export const githubView = createStore<{ kind: GithubKind; expanded: string[] }>({ kind: "issues", expanded: [] });

export const setKind = (kind: GithubKind) => githubView.set((v) => ({ ...v, kind }));

export const toggleRepo = (name: string) =>
	githubView.set((v) => ({
		...v,
		expanded: v.expanded.includes(name) ? v.expanded.filter((n) => n !== name) : [...v.expanded, name],
	}));

export const REPO_ROW = 42;
export const ITEM_ROW = 30;
const ITEMS_PAD = 6;

/** Height of the repo list: one row per repo, plus the entries of the unfolded ones. */
export function listHeight(repos: GithubRepo[], kind: GithubKind, expanded: string[]): number {
	let h = 0;
	for (const repo of repos) {
		h += REPO_ROW;
		if (expanded.includes(repo.name) && !repo.error)
			h += Math.max(repo[kind]?.items.length ?? 0, 1) * ITEM_ROW + ITEMS_PAD;
	}
	return Math.max(h, REPO_ROW);
}
