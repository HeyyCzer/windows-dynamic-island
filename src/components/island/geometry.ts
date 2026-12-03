import type { Transition } from "motion/react";
import type { Appearance } from "../../core/appearance";
import type { IslandOverlayRect } from "../../core/plugins/types";
import type { IslandMode, ModuleEntry } from "../../core/types";

export interface Geo {
	width: number;
	height: number;
	radius: number;
	ear: number;
}

export interface FittedGeo extends Geo {
	radiusY: number;
	earHeight: number;
}

/** Everything that differs between the two looks (see `IslandStyle`). */
export interface Variant {
	idle: Geo;
	compact: Geo;
	expanded: Geo;
	tabBar: number;
	/** Gap between the top of the screen and the island. */
	top: number;
	tabsAtBottom: boolean;
	shellSpring: Transition;
	expandSpring: Transition;
}

/** Hangs from the top edge, notch-like, with concave ears. */
const DYNAMIC: Variant = {
	idle: { width: 150, height: 8, radius: 10, ear: 6 },
	compact: { width: 265, height: 38, radius: 19, ear: 10 },
	expanded: { width: 560, height: 190, radius: 32, ear: 14 },
	tabBar: 46,
	top: 0,
	tabsAtBottom: false,
	shellSpring: { type: "spring", stiffness: 420, damping: 34, mass: 0.9 },
	expandSpring: { type: "spring", stiffness: 330, damping: 27, mass: 0.9 },
};

/** Windows Island: a floating pill with a livelier bounce, tabs at the bottom. */
const WINDOWS: Variant = {
	idle: { width: 140, height: 34, radius: 17, ear: 0 },
	compact: { width: 265, height: 38, radius: 19, ear: 0 },
	expanded: { width: 560, height: 190, radius: 34, ear: 0 },
	tabBar: 44,
	top: 8,
	tabsAtBottom: true,
	shellSpring: { type: "spring", stiffness: 380, damping: 29, mass: 0.9 },
	expandSpring: { type: "spring", stiffness: 300, damping: 20, mass: 0.9 },
};
/** Windows Island at rest without the clock: a small, empty pill. */
const WINDOWS_BARE_IDLE: Geo = { width: 110, height: 30, radius: 15, ear: 0 };
const MAC_IDLE: Geo = { width: 40, height: 24, radius: 12, ear: 0 };
const MAC_COMPACT_WIDTH = 128;
const MAC_COMPACT_HEIGHT = 38;

/** Space for the fixed camera above activity and expanded content. */
export const MAC_CAMERA_BAND = 22;

export const BUBBLE = 38;
export const BUBBLE_GAP = 10;
export const SEPARATED_CAPSULE_GAP = 8;
export const SEPARATED_PILL_WIDTH = 136;
export const SEPARATED_NOTCH_WIDTH = 124;
export const SEPARATED_OVERFLOW_WIDTH = 38;
export const SEPARATED_STATUS_WIDTH = 32;
/** 32 px for the second task icon and its divider, plus the 4 px row gap. */
export const SECONDARY_TASK_WIDTH = 36;
/** Compact task icons use this intrinsic size and are scaled into their fitted viewport. */
export const SIDE_ICON_BASE_SIZE = 22;
/** Gap between ambient bubbles (px). */
const AMBIENT_GAP = 8;

export function variantOf(look: Appearance): Variant {
	return look.style === "windows" ? { ...WINDOWS, tabsAtBottom: look.tabsPosition === "bottom" } : DYNAMIC;
}

/** The island's size and shape in a given mode. */
export function geometry(
	v: Variant,
	look: Appearance,
	mode: IslandMode,
	bigSize: { width: number; height: number } | undefined,
	primary: ModuleEntry | undefined,
	macCompact = false,
	macCompactWidth = MAC_COMPACT_WIDTH,
): Geo {
	switch (mode) {
		case "hidden":
		case "swallowed":
		case "idle":
			if (macCompact) return MAC_IDLE;
			return look.style === "windows" && !look.idleClock ? WINDOWS_BARE_IDLE : v.idle;
		case "compact":
			return {
				...v.compact,
				width: macCompact ? macCompactWidth : (primary?.view.compact?.width ?? v.compact.width),
				radius: macCompact ? MAC_COMPACT_HEIGHT / 2 : v.compact.radius,
				height: macCompact ? MAC_COMPACT_HEIGHT : v.compact.height,
			};
		case "peek":
		case "expanded": {
			const size = bigSize ?? v.expanded;
			const extra = mode === "expanded" || mode === "peek" ? v.tabBar : 0;
			return { ...v.expanded, width: size.width, height: size.height + extra + (macCompact ? MAC_CAMERA_BAND : 0) };
		}
	}
}

/** Apply user proportions while keeping the island inside the available screen area. */
export function fitGeometry(
	geo: Geo,
	{
		widthPercent,
		heightPercent,
		maxWidth,
		maxHeight,
		attachedNotch,
		extraWidth = 0,
	}: {
		widthPercent: number;
		heightPercent: number;
		maxWidth: number;
		maxHeight: number;
		attachedNotch: boolean;
		extraWidth?: number;
	},
): FittedGeo {
	const heightScale = heightPercent / 100;
	const width = Math.max(1, Math.min(maxWidth, Math.round((geo.width * widthPercent) / 100) + extraWidth));
	const height = Math.max(1, Math.min(maxHeight, Math.round(geo.height * heightScale)));
	const ear = Math.min(geo.ear * heightScale, height);
	// Keep room for the bottom curve when the notch is only a few pixels tall.
	const earHeight = attachedNotch ? Math.min(ear, height / 2) : 0;
	const radiusY = Math.min(geo.radius * heightScale, width / 2, height - earHeight);
	return {
		width,
		height,
		radius: geo.ear > 0 ? Math.min(geo.radius * heightScale, width / 2) : radiusY,
		radiusY,
		ear,
		earHeight,
	};
}

/** Width taken by the ambient bubbles left of the island. */
export function ambientWidth(count: number, scale = 1) {
	return count ? BUBBLE_GAP * scale + count * BUBBLE * scale + (count - 1) * AMBIENT_GAP * scale : 0;
}

/** Fit side capsules and reserve a compact overflow affordance when needed. */
export function fitSeparatedCapsuleSize(
	attachedNotch: boolean,
	widthPercent: number,
	heightPercent: number,
	notchHeight?: number,
) {
	const widthScale = Math.max(0, widthPercent) / 100;
	const heightScale = Math.max(0, heightPercent) / 100;
	return {
		widthScale,
		heightScale,
		width: (attachedNotch ? SEPARATED_NOTCH_WIDTH : SEPARATED_PILL_WIDTH) * widthScale,
		height: attachedNotch ? (notchHeight ?? 38 * heightScale) : 38 * heightScale,
		overflowWidth: SEPARATED_OVERFLOW_WIDTH * widthScale,
		gap: SEPARATED_CAPSULE_GAP * widthScale,
	};
}

/** Icon-only side islands share the collapsed island's size preference while keeping their own proportions. */
export function fitTaskBubbleSize(widthPercent: number, heightPercent: number) {
	const widthScale = Math.max(0, widthPercent) / 100;
	const heightScale = Math.max(0, heightPercent) / 100;
	const scale = Math.sqrt(widthScale * heightScale);
	return {
		scale,
		widthScale,
		heightScale,
		diameter: BUBBLE * scale,
		height: BUBBLE * scale,
		notchWidth: 52 * widthScale,
		gap: 8 * scale,
		offset: BUBBLE_GAP * scale,
		icon: 20 * scale,
		statusDiameter: SEPARATED_STATUS_WIDTH * scale,
	};
}

/** Fit a compact icon into a scaled side-island viewport without clipping its intrinsic content. */
export function fitSideIslandIcon(
	viewportWidth: number,
	viewportHeight = viewportWidth,
	intrinsicSize = SIDE_ICON_BASE_SIZE,
	safeInset = 0,
) {
	const size = Math.max(0, Math.min(viewportWidth, viewportHeight) - Math.max(0, safeInset) * 2);
	const baseSize = Math.max(1, intrinsicSize);
	return { viewportSize: size, baseSize, scale: size / baseSize };
}

export function splitIslandTasks<T>(
	tasks: T[],
	arrangement: number,
	limit: number,
	sideEligible: (task: T) => boolean,
) {
	const capacity = arrangement === 2 && limit >= 2 ? 2 : 1;
	return {
		main: tasks.slice(0, capacity),
		side: tasks
			.slice(capacity)
			.filter(sideEligible)
			.slice(0, Math.max(0, limit - capacity)),
		labeled: arrangement === 3,
	};
}

export function sideIslandLayout<T>({
	tasks,
	labeled,
	notch,
	widthPercent,
	heightPercent,
	main,
	space,
	status,
}: {
	tasks: { item: T; label: string; width?: number; shape?: "pill" }[];
	labeled: boolean;
	notch: boolean;
	widthPercent: number;
	heightPercent: number;
	main: FittedGeo;
	space: number;
	status: boolean;
}) {
	const size = fitTaskBubbleSize(widthPercent, heightPercent);
	const shape = notch ? "notch" : labeled ? "pill" : "circle";
	// Side islands share the fitted main island's vertical bounds. Using a
	// width/height average here can extend them beyond the main island and clip icons.
	const height = main.height;
	const iconWidth = notch ? size.notchWidth : height;
	const ear = notch ? Math.min(main.ear, iconWidth / 4) : 0;
	const gap = 8 * size.widthScale;
	const offset = BUBBLE_GAP * size.widthScale + (notch ? main.ear : 0);
	const scaledWidths = tasks.map(({ label, width }) =>
		width !== undefined
			? Math.max(iconWidth, width * size.widthScale)
			: labeled
				? Math.max(iconWidth, separatedTaskWidth(label, notch, widthPercent))
				: iconWidth,
	);
	const statusWidth = status ? Math.min(main.height, size.statusDiameter) : 0;
	const fit = fitSeparatedCapsules(
		tasks.length,
		space - offset,
		scaledWidths.map((width) => width + 2 * ear),
		statusWidth,
		gap,
		iconWidth + 2 * ear,
	);
	const rects: (IslandOverlayRect & { item?: T; label?: string; ear: number; earHeight: number })[] = [];
	let x = offset;
	const add = (
		width: number,
		role: IslandOverlayRect["role"],
		task?: { item: T; label: string; width?: number; shape?: "pill" },
	) => {
		const isStatus = role === "status";
		const h = isStatus ? statusWidth : height;
		const e = isStatus ? 0 : ear;
		const earHeight = e ? main.earHeight : 0;
		const radius = Math.min(width / 2, h / 2);
		rects.push({
			...task,
			x: x + e,
			y: notch ? 0 : (main.height - h) / 2,
			width,
			height: h,
			ear: e,
			earHeight,
			radius,
			radiusY: Math.min(radius, h - earHeight),
			shape: isStatus
				? "circle"
				: role === "overflow" && !notch
					? "circle"
					: ((notch ? "notch" : task?.shape) ?? shape),
			role,
		});
		x += width + 2 * e + gap;
	};
	for (const [index, task] of tasks.slice(0, fit.visible).entries()) add(scaledWidths[index], "task", task);
	if (fit.overflow && x + iconWidth + 2 * ear + (statusWidth ? gap + statusWidth : 0) <= space)
		add(iconWidth, "overflow", tasks[fit.visible]);
	if (statusWidth && x + statusWidth <= space) add(statusWidth, "status");
	return { rects, rightExtra: rects.length ? x - gap : notch ? main.ear : 0, overflow: fit.overflow, size };
}

/** Estimate a compact capsule from its label, then clamp it to a practical range. */
export function separatedTaskWidth(label: string, attachedNotch: boolean, widthPercent: number) {
	const widthScale = Math.max(0, widthPercent) / 100;
	const glyphs = [...label].reduce((width, character) => width + (character.charCodeAt(0) > 255 ? 11 : 6.25), 0);
	const base = attachedNotch ? 48 : 52;
	const min = attachedNotch ? 66 : 72;
	const max = attachedNotch ? 184 : 208;
	return Math.max(min * widthScale, Math.min(max * widthScale, (base + glyphs) * widthScale));
}

export function fitSeparatedCapsules(
	count: number,
	availableWidth: number,
	capsuleWidth: number | number[],
	statusWidth = 0,
	gap = SEPARATED_CAPSULE_GAP,
	overflowWidth = SEPARATED_OVERFLOW_WIDTH,
) {
	const maxVisible = Math.max(0, count);
	const statusGap = statusWidth > 0 && maxVisible > 0 ? gap : 0;
	const availableForTasks = Math.max(0, availableWidth - statusWidth - statusGap);
	for (let visible = maxVisible; visible >= 0; visible--) {
		const overflow = maxVisible - visible;
		const capsules =
			(typeof capsuleWidth === "number"
				? visible * capsuleWidth
				: capsuleWidth.slice(0, visible).reduce((sum, width) => sum + width, 0)) +
			Math.max(0, visible - 1) * gap;
		const overflowSpace = overflow > 0 ? (visible > 0 ? gap : 0) + overflowWidth : 0;
		if (capsules + overflowSpace <= availableForTasks) return { visible, overflow };
	}
	return { visible: 0, overflow: maxVisible };
}

/** CSS corner radii: the notch-like look hangs from the top, so only its bottom is round. */
export function cornerRadius(g: FittedGeo, windows: boolean) {
	const bottom = `${g.radius}px ${g.radiusY}px`;
	const top = windows ? bottom : "0px 0px";
	return {
		borderTopLeftRadius: top,
		borderTopRightRadius: top,
		borderBottomLeftRadius: bottom,
		borderBottomRightRadius: bottom,
	};
}
