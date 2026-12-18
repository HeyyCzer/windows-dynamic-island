/**
 * Release notes bundled with the app, from `docs/whats-new/` (next to their
 * media; see its README): `<version>.md` in English, required, and optionally
 * `<version>.<locale>.md` for a translation (e.g. `0.7.0.pt-BR.md`); a locale
 * without its own file falls back to English. Only the file names are
 * known up front: a note's text loads when the window shows it, so the island
 * (which only asks "are there notes for this version?") doesn't carry them.
 */

import { matchLocale } from "../core/i18n";
import { type Note, parseNote } from "./markdown";

const files = import.meta.glob<string>("../../docs/whats-new/*.md", { query: "?raw", import: "default" });

/** version → locale → loader */
const releases = new Map<string, Map<string, () => Promise<string>>>();
for (const [path, load] of Object.entries(files)) {
	const name = path.match(/([^/]+)\.md$/)?.[1] ?? "";
	const [, version, locale = "en"] = name.match(/^(\d+\.\d+\.\d+)(?:\.(.+))?$/) ?? [];
	if (!version) continue;
	if (!releases.has(version)) releases.set(version, new Map());
	releases.get(version)?.set(locale, load);
}

/** `-1`, `0` or `1`, comparing `major.minor.patch` numerically (anything after is ignored). */
export function compareVersions(a: string, b: string): number {
	const parts = (v: string) => v.split(/[.+-]/).slice(0, 3).map(Number);
	const [pa, pb] = [parts(a), parts(b)];
	for (let i = 0; i < 3; i++) {
		const d = (pa[i] || 0) - (pb[i] || 0);
		if (d) return Math.sign(d);
	}
	return 0;
}

/** Notes are per release: a pre-release (`0.7.0-beta.1`) shows those of its release (`0.7.0`). */
export const hasNotes = (version: string) => releases.has(version.replace(/[-+].*$/, ""));

/**
 * Versions with notes, newest first, up to `current`: notes written ahead of
 * a release only show in dev builds.
 */
export function noteVersions(current: string, includeFuture = import.meta.env.DEV): string[] {
	return [...releases.keys()]
		.filter((v) => includeFuture || compareVersions(v, current) <= 0)
		.sort((a, b) => compareVersions(b, a));
}

export interface Release extends Note {
	version: string;
}

export async function loadRelease(version: string, locale: string): Promise<Release | null> {
	const byLocale = releases.get(version);
	if (!byLocale) return null;
	const code = matchLocale(locale, [...byLocale.keys()]).find((c) => byLocale.has(c));
	const load = code && byLocale.get(code);
	if (!load) return null;
	return { version, ...parseNote(await load()) };
}
