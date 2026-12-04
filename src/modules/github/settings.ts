import type { SettingDef } from "../../core/settings";
import type { GithubKind } from "./types";

/** Rendered as toggle rows by the settings window. */
export const githubSettings = {
	showBubble: {
		key: "github.showBubble",
		label: "github.showBubble.label",
		description: "github.showBubble.desc",
		default: true,
	},
} satisfies Record<string, SettingDef>;

/** Peek on a new entry, per kind (each repo can override them in `github.repoOptions`). */
export const notifySettings = {
	// Key predates PRs and releases: keeps the user's old "expand on new issue" choice.
	issues: {
		key: "github.peekOnNew",
		label: "github.notify.issues.label",
		description: "github.notify.issues.desc",
		default: true,
	},
	pulls: {
		key: "github.notify.pulls",
		label: "github.notify.pulls.label",
		description: "github.notify.pulls.desc",
		default: true,
	},
	commits: {
		key: "github.notify.commits",
		label: "github.notify.commits.label",
		description: "github.notify.commits.desc",
		default: false,
	},
	releases: {
		key: "github.notify.releases",
		label: "github.notify.releases.label",
		description: "github.notify.releases.desc",
		default: true,
	},
} satisfies Record<GithubKind, SettingDef>;

/** Followed repositories (`owner/name`); also read by the backend provider. */
export const githubRepos: SettingDef<string[]> = {
	key: "github.repos",
	label: "github.repos.title",
	default: [],
};

/** Minutes between two polls of a repo; also read by the backend provider. */
export const githubPollMinutes: SettingDef<number> = {
	key: "github.pollMinutes",
	label: "github.poll.label",
	description: "github.poll.desc",
	default: 5,
};

/** Choices offered for the poll interval, in minutes. */
export const POLL_CHOICES = [1, 2, 5, 10, 15, 30, 60];

/** What a repo does differently from the module's settings; unset fields follow them. */
export interface RepoOptions {
	/** Read by the backend provider. */
	pollMinutes?: number;
	notify?: Partial<Record<GithubKind, boolean>>;
	/** Read by the backend provider: issues and PRs, plus commits for `author`. */
	filters?: RepoFilters;
}

export interface RepoFilters {
	/** A login, `@me`, or `none` for unassigned ones. */
	assignee?: string;
	/** A login or `@me`. */
	author?: string;
	/** All of them required. */
	labels?: string[];
}

/** Per-repo overrides, keyed by the lowercase `owner/name`. */
export const githubRepoOptions: SettingDef<Record<string, RepoOptions>> = {
	key: "github.repoOptions",
	label: "github.repos.title",
	default: {},
};
