/**
 * Opens "What's new" once after the app updates. Runs in the island window,
 * the one that's always there, at startup: it compares the running version
 * with the last one it saw (a setting) and opens the window when the version
 * changed and has notes.
 */

import { command, isTauri } from "../core/bridge";
import { getSettings, type SettingDef, setSetting, startSettings } from "../core/settings";

export const showAfterUpdate: SettingDef = {
	key: "whatsNew.showAfterUpdate",
	label: "whatsNew.showAfterUpdate.label",
	description: "whatsNew.showAfterUpdate.desc",
	default: true,
};

/** The version the app last started as. */
export const LAST_SEEN_KEY = "whatsNew.lastSeen";
/**
 * The version seen before the update that opened the window: releases after
 * it get a "New" badge until the window is dismissed. `null`: only the current one.
 */
export const UNSEEN_SINCE_KEY = "whatsNew.unseenSince";

export interface StartupState {
	current: string;
	lastSeen: string | undefined;
	/** Any other setting stored: the app ran before, from a version that didn't track `lastSeen`. */
	ranBefore: boolean;
	enabled: boolean;
	hasNotes: boolean;
}

/** Whether to open "What's new" now. A fresh install doesn't, nor does the same version again. */
export function shouldShow({ current, lastSeen, ranBefore, enabled, hasNotes }: StartupState): boolean {
	if (lastSeen === current) return false;
	if (lastSeen === undefined && !ranBefore) return false;
	return enabled && hasNotes;
}

export async function checkWhatsNew() {
	if (!isTauri) return;
	await startSettings();
	const values = getSettings();
	const current = __APP_VERSION__;
	const lastSeen = typeof values[LAST_SEEN_KEY] === "string" ? (values[LAST_SEEN_KEY] as string) : undefined;
	if (lastSeen === current) return;

	const state: StartupState = {
		current,
		lastSeen,
		ranBefore: Object.keys(values).some((k) => !k.startsWith("whatsNew.")),
		enabled: values[showAfterUpdate.key] !== false,
		// Loaded here: `releases.ts` needs Vite (`import.meta.glob`), the tests don't have it.
		hasNotes: (await import("./releases")).hasNotes(current),
	};
	// Saved first, whatever happens next: it opens once per version, not every start.
	setSetting(LAST_SEEN_KEY, current);
	if (!shouldShow(state)) return;
	setSetting(UNSEEN_SINCE_KEY, lastSeen ?? null);
	command("open_whats_new");
}
