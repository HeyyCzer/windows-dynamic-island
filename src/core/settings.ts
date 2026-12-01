/**
 * Settings store shared by every window.
 *
 * Values live in the backend (`src-tauri/src/settings.rs`) as a flat key/value
 * map; the schema lives here in the frontend: each setting is a `SettingDef`
 * declared next to the code that uses it (core or a module), carrying its own
 * default. Outside Tauri, values fall back to localStorage.
 */

import { listen } from "@tauri-apps/api/event";
import { useSyncExternalStore } from "react";
import type { BlurEffect } from "./appearance";
import { command, isTauri } from "./bridge";
import type { MessageKey } from "./i18n";
import type { IslandModule } from "./types";

export interface SettingDef<T = boolean> {
	key: string;
	/** Translation keys (see `src/locales`). */
	label: MessageKey;
	description?: MessageKey;
	default: T;
}

export interface NumberSettingDef extends SettingDef<number> {
	min: number;
	max?: number;
	step?: number;
}

export type Values = Record<string, unknown>;

let values: Values = {};
const listeners = new Set<() => void>();
const notify = () => {
	for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
	listeners.add(l);
	return () => listeners.delete(l);
};

const LOCAL_KEY = "island-settings";

let started = false;
export async function startSettings() {
	if (started) return;
	started = true;
	if (!isTauri) {
		try {
			values = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? "{}");
		} catch {
			values = {};
		}
		notify();
		return;
	}
	await listen<Values>("settings://changed", (e) => {
		values = e.payload;
		notify();
	});
	values = (await command<Values>("get_settings")) ?? {};
	notify();
}

export function readSetting<T>(all: Values, def: SettingDef<T>): T {
	return (def.key in all ? all[def.key] : def.default) as T;
}

export function readNumberSetting(all: Values, def: NumberSettingDef): number {
	const value = readSetting(all, def);
	return typeof value === "number" && Number.isFinite(value)
		? Math.min(def.max ?? Number.POSITIVE_INFINITY, Math.max(def.min, value))
		: def.default;
}

/** Whole settings map (re-renders on any change). */
export function useSettings(): Values {
	return useSyncExternalStore(subscribe, () => values);
}

export function getSetting<T>(def: SettingDef<T>): T {
	return readSetting(values, def);
}

export function useSetting<T>(def: SettingDef<T>): T {
	return readSetting(useSettings(), def);
}

export function setSetting<T>(def: SettingDef<T> | string, value: T) {
	const key = typeof def === "string" ? def : def.key;
	values = { ...values, [key]: value }; // optimistic
	notify();
	if (isTauri) {
		command("set_setting", { key, value });
	} else {
		try {
			localStorage.setItem(LOCAL_KEY, JSON.stringify(values));
		} catch {
			/* preview only */
		}
	}
}

/** Every module gets an on/off switch. */
export const moduleEnabled = ({
	id,
	title,
	enabledByDefault = true,
}: Pick<IslandModule, "id" | "title" | "enabledByDefault">): SettingDef => ({
	key: `module.${id}.enabled`,
	label: title,
	default: enabledByDefault,
});

export const generalSettings = {
	swipeToHide: {
		key: "island.swipeToHide",
		label: "settings.swipeToHide.label",
		description: "settings.swipeToHide.desc",
		default: false,
	},
	hideInFullscreen: {
		key: "island.hideInFullscreen",
		label: "settings.hideInFullscreen.label",
		description: "settings.hideInFullscreen.desc",
		default: true,
	},
	expandOnHover: {
		key: "island.expandOnHover",
		label: "settings.expandOnHover.label",
		description: "settings.expandOnHover.desc",
		default: true,
	},
	switchPanelsOnHover: {
		key: "island.switchPanelsOnHover",
		label: "settings.switchPanelsOnHover.label",
		description: "settings.switchPanelsOnHover.desc",
		default: true,
	},
} satisfies Record<string, SettingDef>;

export const taskCountSetting = {
	key: "island.taskCount",
	label: "settings.taskCount.label",
	description: "settings.taskCount.desc",
	default: 1,
	min: 1,
	max: 8,
} satisfies NumberSettingDef;

/** Number of active tasks shown together in the main island before side bubbles begin. */
export const mainTaskCountSetting = {
	key: "island.mainTaskCount",
	label: "settings.mainTaskCount.label",
	description: "settings.mainTaskCount.desc",
	default: 2,
	min: 1,
	max: 3,
} satisfies NumberSettingDef;

/** Whether installed builds automatically check for and install updates. */
export const updateSettings = {
	automatic: {
		key: "app.automaticUpdates",
		label: "settings.about.updates.automatic.label",
		description: "settings.about.updates.automatic.desc",
		default: true,
	} satisfies SettingDef,
};

/**
 * Tabs of the open island: their order, and which ones sit in the tab bar.
 * Every enabled module is also in the launcher (the grid button), so the bar
 * can stay short however many modules there are.
 */
export const layoutSettings = {
	/** Module ids in tab order; modules missing from it follow in registry order. */
	order: {
		key: "island.order",
		label: "modules.title",
		default: [],
	} satisfies SettingDef<string[]>,
	/** Module ids shown in the tab bar (a busy module shows up there anyway). */
	pinned: {
		key: "island.pinned",
		label: "layout.pinned",
		default: ["music", "ai-agents", "ask", "notifications", "clipboard", "monitor", "clock"],
	} satisfies SettingDef<string[]>,
	/** Module ids kept in the tab bar even when they have nothing to show (e.g. an empty shelf). */
	pinnedAlways: {
		key: "island.pinnedAlways",
		label: "layout.pinned",
		default: [] as string[],
	} satisfies SettingDef<string[]>,
};

/** Where a module's tab goes: the launcher only, the tab bar, or the tab bar even when empty. */
export type Placement = "launcher" | "bar" | "always";

export function placementOf(values: Record<string, unknown>, id: string): Placement {
	if (readSetting(values, layoutSettings.pinnedAlways).includes(id)) return "always";
	return readSetting(values, layoutSettings.pinned).includes(id) ? "bar" : "launcher";
}

export function setPlacement(values: Record<string, unknown>, id: string, placement: Placement) {
	const without = (list: string[]) => list.filter((p) => p !== id);
	const pinned = without(readSetting(values, layoutSettings.pinned));
	const always = without(readSetting(values, layoutSettings.pinnedAlways));
	setSetting(layoutSettings.pinned, placement === "bar" ? [...pinned, id] : pinned);
	setSetting(layoutSettings.pinnedAlways, placement === "always" ? [...always, id] : always);
}

/** `items` sorted by the saved order; unknown ones keep their place at the end. */
export function inOrder<T>(items: T[], idOf: (item: T) => string, order: string[]): T[] {
	const rank = (item: T) => {
		const i = order.indexOf(idOf(item));
		return i === -1 ? order.length + items.indexOf(item) : i;
	};
	return [...items].sort((a, b) => rank(a) - rank(b));
}

/** Where the island goes after being dragged along the top edge. */
export const positionSettings = {
	returnToCenter: {
		key: "island.returnToCenter",
		label: "settings.returnToCenter.label",
		description: "settings.returnToCenter.desc",
		default: true,
	} satisfies SettingDef,
	returnDelay: {
		key: "island.returnDelay",
		label: "settings.returnDelay.label",
		description: "settings.returnDelay.desc",
		default: 5,
		min: 1,
		max: 3600,
	} satisfies NumberSettingDef,
	horizontalOffset: {
		key: "island.horizontalOffset",
		label: "settings.horizontalOffset.label",
		description: "settings.horizontalOffset.desc",
		default: 0,
		min: -4000,
		max: 4000,
	} satisfies NumberSettingDef,
	topMargin: {
		key: "island.topMargin",
		label: "settings.topMargin.label",
		description: "settings.topMargin.desc",
		default: 0,
		min: 0,
		max: 240,
		step: 2,
	} satisfies NumberSettingDef,
};

/** Leave the floating island reachable even at the smallest supported size. */
export function topMarginSetting(style: IslandStyle): typeof positionSettings.topMargin {
	return style === "windows" ? { ...positionSettings.topMargin, min: -16 } : positionSettings.topMargin;
}

/** Width and height of the island while it is collapsed. */
const legacyCollapsedSize = {
	width: {
		key: "island.widthPercent",
		label: "settings.islandWidth.label",
		description: "settings.islandWidth.desc",
		default: 100,
		min: 1,
	} satisfies NumberSettingDef,
	height: {
		key: "island.heightPercent",
		label: "settings.islandHeight.label",
		description: "settings.islandHeight.desc",
		default: 100,
		min: 1,
	} satisfies NumberSettingDef,
};

export type IslandSizeMode = "idle" | "collapsed" | "expanded";

export function islandSizeSettings(style: IslandStyle, mode: IslandSizeMode) {
	const prefix = `island.size.${style}.${mode}`;
	return {
		width: {
			...legacyCollapsedSize.width,
			key: `${prefix}.widthPercent`,
			...(mode === "expanded" ? ({ label: "settings.expandedWidth", description: undefined } as const) : {}),
			...(mode === "idle" ? ({ label: "settings.idleWidth", description: undefined } as const) : {}),
		},
		height: {
			...legacyCollapsedSize.height,
			key: `${prefix}.heightPercent`,
			...(mode === "expanded" ? ({ label: "settings.expandedHeight", description: undefined } as const) : {}),
			...(mode === "idle" ? ({ label: "settings.idleHeight", description: undefined } as const) : {}),
		},
	};
}

/** Keep legacy percentages for the active capsule and give the idle capsule its own defaults. */
export function readIslandSize(values: Values, style: IslandStyle, mode: IslandSizeMode) {
	const defs = islandSizeSettings(style, mode);
	const read = (axis: keyof typeof defs) =>
		readNumberSetting(
			values,
			mode === "collapsed" && !(defs[axis].key in values) ? legacyCollapsedSize[axis] : defs[axis],
		);
	return { width: read("width"), height: read("height") };
}

/**
 * Which monitor the island lives on (applied by the backend, `display.rs`).
 * `monitor` is "primary" (follows Windows' primary monitor) or a monitor id
 * from the `list_monitors` command.
 */
export const monitorSettings = {
	monitor: {
		key: "island.monitor",
		label: "settings.monitor.label",
		description: "settings.monitor.desc",
		default: "primary",
	} satisfies SettingDef<string>,
	avoidMaximized: {
		key: "island.avoidMaximized",
		label: "settings.avoidMaximized.label",
		description: "settings.avoidMaximized.desc",
		default: false,
	} satisfies SettingDef,
};

/** Use the saved drag offset from older versions until the new position is saved. */
export function readHorizontalOffset(all: Values) {
	const setting = positionSettings.horizontalOffset;
	if (!(setting.key in all) && !readSetting(all, positionSettings.returnToCenter)) {
		return readNumberSetting(all, { ...setting, key: "island.offset" });
	}
	return readNumberSetting(all, setting);
}

/** Swallowed by the tray's black hole; written by the backend (`tray.rs`). */
export const ISLAND_HIDDEN_KEY = "island.hidden";

/**
 * Look of the island:
 * - `dynamic`: hangs from the top edge with concave "ears", like the notch.
 * - `windows`: a floating pill with rounded corners, a tab bar at the bottom,
 *   a clock at rest and an optional gradient rim (Windows Island's look).
 */
export type IslandStyle = "dynamic" | "windows";
export type SettingsInterfaceStyle = "classic" | "modern";
export type SettingsTheme = "dark" | "light";

export const appearanceSettings = {
	settingsInterface: {
		key: "appearance.settingsInterface",
		label: "appearance.settingsInterface.label",
		description: "appearance.settingsInterface.desc",
		default: "classic",
	} as SettingDef<SettingsInterfaceStyle>,
	settingsTheme: {
		key: "appearance.settingsTheme",
		label: "appearance.settingsTheme.label",
		description: "appearance.settingsTheme.desc",
		default: "dark",
	} as SettingDef<SettingsTheme>,
	style: {
		key: "appearance.style",
		label: "appearance.style.label",
		description: "appearance.style.desc",
		default: "dynamic",
	} as SettingDef<IslandStyle>,
	/** A preset id from `core/appearance.ts`, "none" (classic hairline) or "custom". */
	border: {
		key: "appearance.border",
		label: "appearance.border.label",
		description: "appearance.border.desc",
		default: "none",
	} satisfies SettingDef<string>,
	customColors: {
		key: "appearance.customColors",
		label: "appearance.custom.label",
		default: ["#BF5AF2", "#64D2FF"],
	} satisfies SettingDef<string[]>,
	thickness: {
		key: "appearance.borderThickness",
		label: "appearance.thickness.label",
		default: 2,
	} satisfies SettingDef<number>,
	animate: {
		key: "appearance.animateBorder",
		label: "appearance.animate.label",
		description: "appearance.animate.desc",
		default: false,
	} satisfies SettingDef,
	glow: {
		key: "appearance.glow",
		label: "appearance.glow.label",
		description: "appearance.glow.desc",
		default: true,
	} satisfies SettingDef,
	idleClock: {
		key: "appearance.idleClock",
		label: "appearance.idleClock.label",
		description: "appearance.idleClock.desc",
		default: true,
	} satisfies SettingDef,
	tabsPosition: {
		key: "appearance.tabsPosition",
		label: "appearance.tabsPosition.label",
		description: "appearance.tabsPosition.desc",
		default: "bottom" as "top" | "bottom",
	} satisfies SettingDef<"top" | "bottom">,
	blurEffect: {
		key: "appearance.blurEffect",
		label: "appearance.blur.label",
		description: "appearance.blur.desc",
		default: "none" as BlurEffect,
	} satisfies SettingDef<BlurEffect>,
};
