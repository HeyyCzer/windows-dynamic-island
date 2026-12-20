import { type MouseEvent, useCallback, useEffect, useMemo, useRef, useState, type WheelEvent } from "react";
import { command, isTauri, useTauriEvent } from "./bridge";
import { usePluginEntries, usePluginModules } from "./plugins/modules";
import { quietSettings, useQuietHours } from "./quietHours";
import {
	behaviorSettings,
	ISLAND_HIDDEN_KEY,
	inOrder,
	layoutSettings,
	moduleEnabled,
	openTrigger,
	placementSettings,
	readSetting,
	type Values as Settings,
	useSettings,
} from "./settings";
import type { IslandMode, IslandModule, ModuleEntry } from "./types";
import { useCovered, useReveal } from "./useDock";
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
	const pluginModules = usePluginModules();
	const entries = useModuleEntries(modules, pluginModules, settings);
	const fullscreen = useFullscreen();
	const covered = useCovered();
	const reveal = useReveal();

	// Quiet hours: nothing opens the island by itself, except (when allowed) a request that blocks work.
	const quiet = useQuietHours(settings);
	const allowBlocking = readSetting(settings, quietSettings.allowBlocking);
	const mayInterrupt = (e: ModuleEntry) => !quiet || (allowBlocking && !!e.view.blocking);

	// Required actions (such as a hydration reminder at zero) take precedence
	// over ordinary attention requests when deciding which tab opens.
	const forced = entries.find((e) => e.view.forceExpanded && mayInterrupt(e));
	const forcedId = forced?.module.id ?? null;
	const attentionId = forcedId ?? entries.find((e) => e.view.attention)?.module.id ?? null;
	const tabMemory = useTabMemory(attentionId);
	const { peekId, peekFull, peek, endPeek, hold: holdPeek } = usePeek(entries, quiet);
	const peeking = entries.find((e) => e.module.id === peekId);
	const peekAlert = peekFull ? undefined : peeking?.view.alert;
	// A one-line alert takes the place of the panel; a forced one wins over a peek.
	const alert = forced ? forced.view.alert : peekAlert;
	const alertId = alert ? (forcedId ?? peekId) : null;
	useEndPeekWithAlert(peekId, !!peekAlert, endPeek);
	const settling = useAlertSettling(alertId);
	const hover = useIslandHover({
		// Over an alert the pointer is on its way to a button: the panel opens on click only.
		// Right after one is answered, the island shrinks under the pointer: that isn't a hover either.
		expandOnHover: openTrigger(settings) === "hover" && (!alert || !!alert.opensOnHover) && !settling,
		collapseOnLeave: readSetting(settings, behaviorSettings.closeOn) === "leave",
		onOpen: tabMemory.onIslandOpen,
		onClose: tabMemory.onIslandClose,
	});

	const { primary, secondary } = useBusiest(entries);
	const forceExpanded = forcedId !== null;
	const mode = islandMode({
		swallowed: settings[ISLAND_HIDDEN_KEY] === true,
		hidden: fullscreen && readSetting(settings, behaviorSettings.hideInFullscreen),
		expanded: hover.open,
		alert: alertId !== null,
		forceExpanded,
		peeking: peekId !== null,
		// Out of the way of the app in front, unless something waits on the user (and may say so now).
		tucked:
			covered &&
			readSetting(settings, placementSettings.tuck) &&
			!reveal.revealed &&
			(quiet ? forcedId : attentionId) === null,
		busy: primary !== undefined,
	});

	// A remembered tab whose module was turned off meanwhile doesn't count.
	const { tab } = tabMemory;
	const openTab = tab === LAUNCHER || entries.some((e) => e.module.id === tab) ? tab : null;
	const focusedId =
		forcedId ??
		(mode === "peek" || mode === "alert"
			? peekId
			: (openTab ?? primary?.module.id ?? entries.find((e) => !e.view.hidden)?.module.id ?? null));
	const focused = entries.find((e) => e.module.id === focusedId);
	// A page of another tab (see `ModuleView.partOf`) lights up that tab.
	const host = focused?.view.partOf;
	const barId = host && entries.some((e) => e.module.id === host) ? host : focusedId;
	const tabs = tabBar(entries, settings, barId);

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
			if (moduleId) tabMemory.openOn(moduleId);
			endPeek();
			hover.expand();
		},
		[tabMemory.openOn, endPeek, hover.expand],
	);

	const collapse = useCallback(() => {
		endPeek();
		hover.collapse();
	}, [endPeek, hover.collapse]);

	// The pinned video went back to the island: show the player for a moment.
	useTauriEvent("pip://return", () => peek("music", { full: true }));
	// Global shortcuts (`core/shortcuts.ts`) open "Ask Claude" and "Find on screen".
	const enabled = (id: string) => entries.some((e) => e.module.id === id);
	useTauriEvent("island://ask", () => enabled("ask") && expand("ask"));
	useTauriEvent("island://find", () => enabled("find") && expand("find"));
	useTauriEvent<string>("island://open-module", (id) => enabled(id) && expand(id));
	const onPointer = useCallback(
		(inside: boolean) => {
			reveal.onPointer(inside);
			hover.onPointer(inside);
			holdPeek(inside);
		},
		[reveal.onPointer, hover.onPointer, holdPeek],
	);
	useTauriEvent<boolean>("island://hover", onPointer);
	useTauriEvent("island://press-outside", hover.onPressOutside);
	usePressOutsideInBrowser(hover.onPressOutside);

	const onWheel = useWheelTabs(
		mode === "expanded",
		tabs.map((e) => e.module.id),
		barId,
		selectTab,
	);

	return {
		entries,
		tabs,
		launcher: mode === "expanded" && focusedId === LAUNCHER,
		mode,
		primary,
		secondary,
		focused,
		tab: focusedId,
		/** The tab bar's highlighted tab: the focused module, or the tab it's a page of. */
		barTab: barId,
		setTab: selectTab,
		expand,
		peek,
		collapse,
		keepOpen: hover.keepOpen,
		pinned: hover.pinned,
		setPinned: hover.setPin,
		lockHover: hover.lockHover,
		onWheel,
		/** Browser-only hover handlers (Tauri uses the backend hit-test). */
		domHover: isTauri
			? {}
			: {
					onMouseEnter: () => onPointer(true),
					// Moving onto a plugin's iframe "leaves" the page; the pointer is still over the island.
					onMouseLeave: (e: MouseEvent<HTMLElement>) => {
						const r = e.currentTarget.getBoundingClientRect();
						const inside = e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom;
						if (!inside) onPointer(false);
					},
				},
	};
}

/**
 * Every enabled module with its current view, in the order chosen in the
 * settings. The built-in registry is static, so calling each module's hook in
 * order is stable; disabled modules still run their hook (rules of hooks) but
 * are dropped. Plugins come and go, so their views come from one hook for all.
 */
function useModuleEntries(modules: IslandModule[], pluginModules: IslandModule[], settings: Settings): ModuleEntry[] {
	const plugins = usePluginEntries(pluginModules);
	return inOrder(
		modules
			// biome-ignore lint/correctness/useHookAtTopLevel: the module registry is static, so the hook order is stable
			.map((module) => ({ module, view: module.useView() }))
			.concat(plugins)
			.filter(({ module }) => readSetting(settings, moduleEnabled(module))),
		(e) => e.module.id,
		readSetting(settings, layoutSettings.order),
	);
}

/** The two active modules with the highest priority. */
function useBusiest(entries: ModuleEntry[]) {
	// biome-ignore lint/correctness/useExhaustiveDependencies: keyed on a signature so a new entries array with the same views keeps the memo
	const active = useMemo(
		() => entries.filter((e) => e.view.active).sort((a, b) => b.view.priority - a.view.priority),
		[entries.map((e) => `${e.module.id}:${e.view.active}:${e.view.priority}`).join()],
	);
	// Looked up again so the views are this render's, not the memoized ones.
	const fresh = (e?: ModuleEntry) => (e ? entries.find((x) => x.module.id === e.module.id) : undefined);
	return { primary: fresh(active[0]), secondary: fresh(active[1]) };
}

/**
 * A peek that showed an alert ends with it: once the reminder is answered,
 * the full panel must not take its place for the rest of the peek.
 */
function useEndPeekWithAlert(peekId: string | null, hasAlert: boolean, endPeek: () => void) {
	const had = useRef(false);
	useEffect(() => {
		if (had.current && !hasAlert && peekId) endPeek();
		had.current = hasAlert;
	}, [peekId, hasAlert, endPeek]);
}

/** After an alert goes away, hovering doesn't open the island for this long (ms). */
const ALERT_SETTLE_MS = 900;

/** True for a moment after an alert goes away (answered, snoozed, or ran out). */
function useAlertSettling(alertId: string | null) {
	const [settling, setSettling] = useState(false);
	const prev = useRef(alertId);
	useEffect(() => {
		const ended = prev.current !== null && alertId === null;
		prev.current = alertId;
		if (!ended) return;
		setSettling(true);
		const t = window.setTimeout(() => setSettling(false), ALERT_SETTLE_MS);
		return () => window.clearTimeout(t);
	}, [alertId]);
	return settling;
}

/** Browser preview: a press on the page but off the island counts as outside. */
function usePressOutsideInBrowser(onPressOutside: () => void) {
	const latest = useRef(onPressOutside);
	latest.current = onPressOutside;
	useEffect(() => {
		if (isTauri) return;
		const onDown = (e: PointerEvent) => {
			if (!(e.target as Element).closest("[data-hit]")) latest.current();
		};
		window.addEventListener("pointerdown", onDown);
		return () => window.removeEventListener("pointerdown", onDown);
	}, []);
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

export function islandMode(s: {
	swallowed: boolean;
	hidden: boolean;
	expanded: boolean;
	alert: boolean;
	forceExpanded: boolean;
	peeking: boolean;
	tucked: boolean;
	busy: boolean;
}): IslandMode {
	if (s.swallowed) return "swallowed";
	if (s.hidden) return "hidden";
	if (s.expanded) return "expanded";
	if (s.alert) return "alert";
	if (s.forceExpanded) return "expanded";
	if (s.peeking) return "peek";
	if (s.tucked) return "tucked";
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
			e.module.id === focusedId ||
			(!e.view.partOf && pinnedAlways.includes(e.module.id)) ||
			(!e.view.hidden && !e.view.partOf && (pinned.includes(e.module.id) || e.view.active)),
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
