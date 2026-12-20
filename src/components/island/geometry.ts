import type { Transition } from "motion/react";
import type { Appearance } from "../../core/appearance";
import { ALERT_SIZE, type IslandMode, type ModuleEntry } from "../../core/types";
import type { Dock } from "../../core/useDock";

export interface Geo {
	width: number;
	height: number;
	radius: number;
	ear: number;
	/** Sits right against the top edge (a sliver), like the tucked island. */
	flush?: boolean;
}

/** Everything that differs between the two looks (see `IslandStyle`). */
export interface Variant {
	idle: Geo;
	compact: Geo;
	expanded: Geo;
	/** Out of the way of the app in front: a sliver at the top edge. */
	tucked: Geo;
	tabBar: number;
	/** Gap between the screen edge it hangs from (or, in the taskbar, the screen's bottom) and the island. */
	edge: number;
	/** Sits in the taskbar and opens upward, instead of hanging from the top edge. */
	docked: boolean;
	tabsAtBottom: boolean;
	shellSpring: Transition;
	expandSpring: Transition;
}

/** Hangs from the top edge, notch-like, with concave ears. */
const DYNAMIC: Variant = {
	idle: { width: 150, height: 8, radius: 8, ear: 6 },
	compact: { width: 265, height: 38, radius: 19, ear: 10 },
	expanded: { width: 560, height: 190, radius: 32, ear: 14 },
	tucked: { width: 150, height: 8, radius: 8, ear: 6 },
	tabBar: 46,
	edge: 0,
	docked: false,
	tabsAtBottom: false,
	shellSpring: { type: "spring", stiffness: 420, damping: 34, mass: 0.9 },
	expandSpring: { type: "spring", stiffness: 330, damping: 27, mass: 0.9 },
};

/** Windows Island: a floating pill with a livelier bounce, tabs at the bottom. */
const WINDOWS: Variant = {
	idle: { width: 140, height: 34, radius: 17, ear: 0 },
	compact: { width: 265, height: 38, radius: 19, ear: 0 },
	expanded: { width: 560, height: 190, radius: 34, ear: 0 },
	tucked: { width: 96, height: 6, radius: 3, ear: 0 },
	tabBar: 44,
	edge: 8,
	docked: false,
	tabsAtBottom: true,
	shellSpring: { type: "spring", stiffness: 380, damping: 29, mass: 0.9 },
	expandSpring: { type: "spring", stiffness: 300, damping: 20, mass: 0.9 },
};
/** Windows Island at rest without the clock: just a thin line at the top edge, to show it's there. */
const WINDOWS_BARE_IDLE: Geo = { width: 110, height: 5, radius: 2.5, ear: 0, flush: true };

/**
 * In the taskbar the resting island is drawn like the taskbar's own buttons
 * (flat, small corners) and opens into a flyout with Windows 11's softer ones.
 */
const DOCKED_IDLE: Geo = { width: 44, height: 38, radius: 6, ear: 0 };
const DOCKED_RADIUS = 6;
const DOCKED_FLYOUT_RADIUS = 12;

/** Gap left above a tucked island (px). */
const TUCKED_EDGE = 2;

/**
 * Tallest the island may grow (px). The window is `STRIP_HEIGHT` (640, see
 * `window.rs`) tall; the rest is room for the top gap, the shadow and the
 * spring's overshoot, so the bottom corners never get cut off.
 */
export const MAX_HEIGHT = 560;

export const BUBBLE = 38;
export const BUBBLE_GAP = 10;
/** Gap between ambient bubbles (px). */
const AMBIENT_GAP = 8;

/** Height of the page dots row that can replace the tab bar (px). */
const DOTS_BAR = 18;

export function variantOf(look: Appearance, dock?: Dock): Variant {
	const v = baseVariant(look, dock);
	// Page dots always sit under the content, in a much shorter row.
	return look.pageDots ? { ...v, tabBar: DOTS_BAR, tabsAtBottom: true } : v;
}

function baseVariant(look: Appearance, dock?: Dock): Variant {
	if (look.style !== "windows") return DYNAMIC;
	const windows = { ...WINDOWS, tabsAtBottom: look.tabsPosition === "bottom" };
	if (!dock?.taskbar) return windows;
	// The compact island centered in the taskbar's band; it opens upward from there.
	return {
		...windows,
		docked: true,
		edge: Math.max(2, (dock.band - WINDOWS.compact.height) / 2),
		idle: DOCKED_IDLE,
		compact: { ...WINDOWS.compact, radius: DOCKED_RADIUS },
		expanded: { ...WINDOWS.expanded, radius: DOCKED_FLYOUT_RADIUS },
	};
}

/**
 * Vertical shift (px) of the island from its resting spot: out of sight while
 * hidden; in the taskbar, pills shorter than the compact one stay centered in
 * the band; tucked, it hugs the top edge.
 */
export function shiftY(v: Variant, g: Geo, mode: IslandMode): number {
	if (v.docked) {
		if (mode === "hidden") return g.height + 12 + v.edge;
		const lift = Math.max(0, v.compact.height - g.height) / 2;
		return lift ? -lift : 0;
	}
	if (mode === "hidden") return -g.height - 12 - v.edge;
	if (mode === "tucked" || g.flush) return Math.min(0, TUCKED_EDGE - v.edge);
	return 0;
}

/** The island's size and shape in a given mode. */
export function geometry(
	v: Variant,
	look: Appearance,
	mode: IslandMode,
	bigSize: { width: number; height: number } | undefined,
	primary: ModuleEntry | undefined,
): Geo {
	switch (mode) {
		case "tucked":
			return v.tucked;
		case "hidden":
		case "swallowed":
		case "idle":
			if (v.docked) return v.idle;
			return look.style === "windows" && !look.idleClock ? WINDOWS_BARE_IDLE : v.idle;
		case "compact":
			return { ...v.compact, width: primary?.view.compact?.width ?? v.compact.width };
		case "alert": {
			// `bigSize` is the alert's own size here. A pill, except in the taskbar, which keeps its flyout corners.
			const { width, height } = { ...ALERT_SIZE, ...bigSize };
			const h = Math.min(height, MAX_HEIGHT);
			return { ...v.compact, width, height: h, radius: v.docked ? v.expanded.radius : h / 2 };
		}
		case "peek":
		case "expanded": {
			const size = bigSize ?? v.expanded;
			const extra = mode === "expanded" ? v.tabBar : 0;
			return { ...v.expanded, width: size.width, height: Math.min(size.height + extra, MAX_HEIGHT) };
		}
	}
}

/** Width taken by the ambient bubbles left of the island. */
export function ambientWidth(count: number) {
	return count ? BUBBLE_GAP + count * BUBBLE + (count - 1) * AMBIENT_GAP : 0;
}

/** CSS corner radii: the notch-like look hangs from the top, so only its bottom is round. */
export function cornerRadius(g: Geo, windows: boolean) {
	const top = windows ? g.radius : 0;
	return {
		borderTopLeftRadius: top,
		borderTopRightRadius: top,
		borderBottomLeftRadius: g.radius,
		borderBottomRightRadius: g.radius,
	};
}
