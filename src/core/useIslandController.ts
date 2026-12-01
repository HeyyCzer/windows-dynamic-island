import { useCallback, useEffect, useMemo, useRef, useState, type WheelEvent } from "react";
import { command, isTauri, useTauriEvent } from "./bridge";
import { usePluginModuleEntries } from "./plugins/registry";
import {
	generalSettings,
	ISLAND_HIDDEN_KEY,
	inOrder,
	layoutSettings,
	moduleEnabled,
	readSetting,
	type Values as Settings,
	setSetting,
	useSettings,
} from "./settings";
import {
	applyActivitySwipe,
	currentHiddenActivities,
	type HiddenActivity,
	type SwipeDirection,
} from "./swipeActivities";
import type { IslandMode, IslandModule, ModuleEntry } from "./types";
import { useIslandHover } from "./useIslandHover";
import { usePeek } from "./usePeek";
import { useTabMemory } from "./useTabMemory";

export type { ModuleEntry } from "./types";

/** Mouse wheel switches tabs at most this often. */
const WHEEL_STEP_MS = 260;

/** Pseudo tab: the grid with every module. */
export const LAUNCHER = "launcher";

export type IslandController = ReturnType<typeof useIslandController>;

/**
 * Decides what the island shows: which modules are active, which one owns the
 * main slot, and whether the island is idle, compact, peeking or expanded.
 */
export function useIslandController(modules: IslandModule[]) {
	const settings = useSettings();
	const entries = useModuleEntries(modules, settings);
	const fullscreen = useFullscreen();

	// Required actions (such as a hydration reminder at zero) take precedence
	// over ordinary attention requests when deciding which tab opens.
	const forcedId = entries.find((e) => e.view.forceExpanded)?.module.id ?? null;
	const attentionId = forcedId ?? entries.find((e) => e.view.attention)?.module.id ?? null;
	const tabMemory = useTabMemory(attentionId);
	const swipeEnabled = readSetting(settings, generalSettings.swipeToHide);
	// Keep compact activities available to grab when the swipe gesture is enabled.
	const expandOnHover = readSetting(settings, generalSettings.expandOnHover) && !swipeEnabled;
	const shortcutModule = useRef<string | null>(null);
	const { peekId, timedPeek, peek, endPeek } = usePeek(entries);
	const hover = useIslandHover({
		expandOnHover,
		onOpen: tabMemory.onIslandOpen,
		onClose: () => {
			if (entries.some((e) => e.module.id === tabMemory.tab && e.view.defaultTab === false)) {
				tabMemory.setTab(null);
			}
			tabMemory.onIslandClose();
		},
	});

	const allActiveTasks = useBusiest(entries);
	const swipeActivities = allActiveTasks.map(({ module, view }) => ({
		id: module.id,
		key: view.swipeActivityKey ?? view.activityKey,
	}));
	const [hiddenActivities, setHiddenActivities] = useState<HiddenActivity[]>([]);
	const hiddenTasks = swipeEnabled ? currentHiddenActivities(hiddenActivities, swipeActivities) : [];
	useEffect(() => {
		if (hiddenTasks.length !== hiddenActivities.length) setHiddenActivities(hiddenTasks);
	}, [hiddenActivities.length, hiddenTasks]);
	const activeTasks = allActiveTasks.filter((entry) => !hiddenTasks.some(({ id }) => id === entry.module.id));
	const [primary, secondary] = activeTasks;
	const swipeTask = (
		id: string | undefined,
		direction: SwipeDirection,
		restoreOnly: boolean,
		preferRestore: boolean,
	) => {
		if (!swipeEnabled) return;
		const activity = swipeActivities.find((item) => item.id === id);
		setHiddenActivities((hidden) =>
			applyActivitySwipe(
				currentHiddenActivities(hidden, swipeActivities),
				activity,
				direction,
				restoreOnly,
				preferRestore,
			),
		);
	};
	const forceExpanded = forcedId !== null;
	const enabled = useCallback((id: string) => entries.some((e) => e.module.id === id), [entries]);
	const mode = islandMode({
		swallowed: settings[ISLAND_HIDDEN_KEY] === true,
		hidden: fullscreen && readSetting(settings, generalSettings.hideInFullscreen),
		expanded: hover.open && !timedPeek,
		forceExpanded,
		peeking: peekId !== null,
		busy: primary !== undefined,
	});

	// A remembered tab whose module was turned off meanwhile doesn't count.
	const { tab } = tabMemory;
	const openTab = tab === LAUNCHER || entries.some((e) => e.module.id === tab) ? tab : null;
	const defaultEntry =
		activeTasks.find((e) => e.view.defaultTab !== false) ??
		entries.find((e) => !e.view.hidden && e.view.defaultTab !== false);
	const focusedId = forcedId ?? (mode === "peek" ? peekId : (openTab ?? defaultEntry?.module.id ?? LAUNCHER));
	const focused = entries.find((e) => e.module.id === focusedId);
	const tabs = tabBar(entries, settings, focusedId);
	const reorderTabs = (ids: string[]) => {
		const movable = new Set(tabs.map((entry) => entry.module.id));
		const ordered = [
			...new Set([...readSetting(settings, layoutSettings.order), ...entries.map((entry) => entry.module.id)]),
		];
		let next = 0;
		setSetting(
			layoutSettings.order,
			ordered.map((id) => (movable.has(id) ? (ids[next++] ?? id) : id)),
		);
	};

	/** A tab picked by the user: the island may shrink away from the pointer. */
	const selectTab = useCallback(
		(id: string | null) => {
			hover.expectResize();
			tabMemory.setTab(id);
		},
		[hover.expectResize, tabMemory.setTab],
	);

	const expand = useCallback(
		(moduleId?: string) => {
			shortcutModule.current = null;
			hover.keepOpen(false, "shortcut");
			if (moduleId) tabMemory.openOn(moduleId);
			endPeek();
			hover.expand();
		},
		[tabMemory.openOn, endPeek, hover.expand, hover.keepOpen],
	);

	const collapse = useCallback(() => {
		shortcutModule.current = null;
		endPeek();
		hover.collapse();
	}, [endPeek, hover.collapse]);

	const toggleShortcut = useCallback(
		(id: string) => {
			if (!enabled(id)) return false;
			if (shortcutModule.current === id) {
				collapse();
				return false;
			}
			shortcutModule.current = id;
			hover.keepOpen(true, "shortcut");

			tabMemory.openOn(id);
			endPeek();
			hover.expand();
			return true;
		},
		[collapse, hover.keepOpen, hover.expand, tabMemory.openOn, endPeek, enabled],
	);

	// The pinned video went back to the island: show the player for a moment.
	useTauriEvent("pip://return", () => peek("music"));
	useTauriEvent<{ inside: boolean; cursorMoved: boolean; moduleId?: string | null }>(
		"island://hover",
		({ inside, cursorMoved, moduleId }) => {
			if (
				inside &&
				cursorMoved &&
				moduleId &&
				expandOnHover &&
				!entries.some((e) => e.module.id === moduleId && e.view.defaultTab === false)
			) {
				tabMemory.openOn(moduleId);
			}
			hover.onPointer(inside, cursorMoved);
		},
	);

	const onWheel = useWheelTabs(
		mode === "expanded",
		tabs.map((e) => e.module.id),
		focusedId,
		selectTab,
	);

	return {
		entries,
		activeTasks,
		swipeEnabled,
		swipeTask,
		hiddenTaskCount: hiddenTasks.length,
		restoreHiddenTasks: () => setHiddenActivities([]),
		tabs,
		reorderTabs,
		launcher: mode === "expanded" && focusedId === LAUNCHER,
		mode,
		primary,
		secondary,
		focused,
		tab: focusedId,
		setTab: selectTab,
		expand,
		toggleShortcut,
		peek,
		collapse,
		keepOpen: hover.keepOpen,
		lockHover: hover.lockHover,
		pointerHoverArmed: hover.pointerHoverArmed,
		onWheel,
		/** Browser-only hover handlers (Tauri uses the backend hit-test). */
		domHover: isTauri ? {} : { onMouseEnter: () => hover.onPointer(true), onMouseLeave: () => hover.onPointer(false) },
	};
}

/**
 * Every enabled module with its current view, in the order chosen in the
 * settings. The registry is static, so calling each module's hook in order is
 * stable; disabled modules still run their hook (rules of hooks) but are dropped.
 */
function useModuleEntries(builtinModules: IslandModule[], settings: Settings): ModuleEntry[] {
	// Stable dynamic plugin entries: zero fluctuating hook calls across installs/deletions
	const pluginEntries = usePluginModuleEntries();

	const builtinEntries = inOrder(
		builtinModules
			// biome-ignore lint/correctness/useHookAtTopLevel: the module registry is static, so the hook order is stable
			.map((module) => ({ module, view: module.useView() }))
			.filter(({ module }) => readSetting(settings, moduleEnabled(module))),
		(e) => e.module.id,
		readSetting(settings, layoutSettings.order),
	);

	return inOrder(
		[...builtinEntries, ...pluginEntries],
		(e) => e.module.id,
		readSetting(settings, layoutSettings.order),
	);
}

/** Active modules ordered by priority, with current entries for every task. */
function useBusiest(entries: ModuleEntry[]) {
	// biome-ignore lint/correctness/useExhaustiveDependencies: keyed on a signature so a new entries array with the same views keeps the memo
	const active = useMemo(
		() => entries.filter((e) => e.view.active).sort((a, b) => b.view.priority - a.view.priority),
		[entries.map((e) => `${e.module.id}:${e.view.active}:${e.view.priority}`).join()],
	);
	// Looked up again so the views are this render's, not the memoized ones.
	const fresh = (e?: ModuleEntry) => (e ? entries.find((x) => x.module.id === e.module.id) : undefined);
	const activeTasks = active.map((entry) => fresh(entry)).filter((entry): entry is ModuleEntry => Boolean(entry));
	return activeTasks;
}

/** Fullscreen apps hide the island. */
function useFullscreen() {
	const [fullscreen, setFullscreen] = useState(false);
	useTauriEvent<boolean>("island://fullscreen", setFullscreen);
	useEffect(() => {
		command<boolean>("is_fullscreen_active").then((v) => setFullscreen(!!v));
	}, []);
	return fullscreen;
}

function islandMode(s: {
	swallowed: boolean;
	hidden: boolean;
	expanded: boolean;
	forceExpanded: boolean;
	peeking: boolean;
	busy: boolean;
}): IslandMode {
	if (s.swallowed) return "swallowed";
	if (s.hidden) return "hidden";
	if (s.expanded || s.forceExpanded) return "expanded";
	if (s.peeking) return "peek";
	if (s.busy) return "compact";
	return "idle";
}

/**
 * Tab bar: the pinned modules that aren't hidden (empty), those pinned "even
 * when empty", any busy one, and the focused one. Everything enabled is in the
 * launcher.
 */
function tabBar(entries: ModuleEntry[], settings: Settings, focusedId: string | null) {
	const pinned = readSetting(settings, layoutSettings.pinned);
	const pinnedAlways = readSetting(settings, layoutSettings.pinnedAlways);
	return entries.filter(
		(e) =>
			pinnedAlways.includes(e.module.id) ||
			(!e.view.hidden && (pinned.includes(e.module.id) || e.view.active)) ||
			e.module.id === focusedId,
	);
}

/** Mouse wheel over the open island flips through the tabs. */
function useWheelTabs(enabled: boolean, tabIds: string[], current: string | null, select: (id: string) => void) {
	const lastWheel = useRef(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the joined ids so a new array with the same tabs keeps the callback
	return useCallback(
		(e: WheelEvent) => {
			if (!enabled || Math.abs(e.deltaY) < 4) return;
			// Scrollable content (chat, lists) keeps the wheel for itself.
			if ((e.target as Element).closest("[data-scroll]")) return;
			const now = performance.now();
			if (now - lastWheel.current < WHEEL_STEP_MS) return;
			lastWheel.current = now;
			const i = tabIds.indexOf(current ?? "");
			const next = tabIds[Math.min(tabIds.length - 1, Math.max(0, i + Math.sign(e.deltaY)))];
			if (next && next !== current) select(next);
		},
		[enabled, current, tabIds.join(), select],
	);
}
