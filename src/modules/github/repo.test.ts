import { describe, expect, test } from "bun:test";
import { freshNews, NEW_ITEM_MS, notifies } from "./repo";
import type { GithubNewItem, GithubState } from "./types";
import { ITEM_ROW, listHeight, REPO_ROW } from "./view";

describe("notifies", () => {
	test("follows the module's switch per kind", () => {
		expect(notifies({}, "a/b", "issues")).toBe(true);
		expect(notifies({}, "a/b", "commits")).toBe(false);
		expect(notifies({ "github.notify.pulls": false }, "a/b", "pulls")).toBe(false);
	});

	test("a repo's own choice wins, matched case-insensitively", () => {
		const values = {
			"github.notify.commits": false,
			"github.peekOnNew": true,
			"github.repoOptions": { "a/b": { notify: { commits: true, issues: false } } },
		};
		expect(notifies(values, "A/B", "commits")).toBe(true);
		expect(notifies(values, "a/b", "issues")).toBe(false);
		expect(notifies(values, "a/b", "pulls")).toBe(true);
		expect(notifies(values, "c/d", "commits")).toBe(false);
	});
});

describe("freshNews", () => {
	const item = (kind: GithubNewItem["kind"], repo: string, seenAt: number): GithubNewItem => ({
		kind,
		repo,
		seenAt,
		item: { id: "#1", title: "", url: "", author: null, at: "" },
	});
	const state = (news: GithubNewItem[]) => ({ news }) as GithubState;

	test("drops muted repos, muted kinds and stale items, newest first", () => {
		const now = 10 * NEW_ITEM_MS;
		const values = { "github.repoOptions": { "muted/repo": { notify: { issues: false } } } };
		const news = [
			item("issues", "a/b", now - 2),
			item("issues", "muted/repo", now - 1),
			item("commits", "a/b", now - 1),
			item("pulls", "a/b", now - 1),
			item("releases", "a/b", now - NEW_ITEM_MS),
		];
		expect(freshNews(state(news), now, values).map((n) => `${n.kind}:${n.repo}`)).toEqual(["pulls:a/b", "issues:a/b"]);
	});
});

describe("listHeight", () => {
	const repo = (name: string, items: number, error: GithubState["repos"][number]["error"] = null) => ({
		name,
		issues: {
			count: items,
			items: Array.from({ length: items }, () => ({ id: "", title: "", url: "", author: null, at: "" })),
		},
		pulls: null,
		commits: null,
		releases: null,
		error,
	});

	test("grows with unfolded repos only", () => {
		const repos = [repo("a/b", 3), repo("c/d", 0), repo("e/f", 2, "notFound")];
		const folded = listHeight(repos, "issues", []);
		expect(folded).toBe(3 * REPO_ROW);
		expect(listHeight(repos, "issues", ["a/b"]) - folded).toBeGreaterThanOrEqual(3 * ITEM_ROW);
		// An empty list still shows its "nothing here" line; an error shows nothing.
		expect(listHeight(repos, "issues", ["c/d"]) - folded).toBeGreaterThanOrEqual(ITEM_ROW);
		expect(listHeight(repos, "issues", ["e/f"])).toBe(folded);
	});
});
