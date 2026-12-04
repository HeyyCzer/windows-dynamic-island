import { createStore } from "../../core/island";
import type { GithubKind, GithubRepo } from "./types";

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
