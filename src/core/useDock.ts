import { useCallback, useEffect, useRef, useState } from "react";
import { command, isTauri, useTauriEvent } from "./bridge";
import { placementSettings, useSetting } from "./settings";

/** Where the island's window is (`Dock` in `display.rs`). */
export interface Dock {
	/** Along the bottom of the monitor, over the taskbar, instead of the top edge. */
	taskbar: boolean;
	/** Taskbar height in px: the band the resting island sits in. */
	band: number;
}

const TOP: Dock = { taskbar: false, band: 48 };

/**
 * The island's dock as the backend last applied it, so the layout flips at
 * the moment the window moves. The browser preview has no window to move:
 * the page stands for the screen and follows the setting directly.
 */
export function useDock(): Dock {
	const placement = useSetting(placementSettings.placement);
	const [dock, setDock] = useState<Dock>(TOP);
	useTauriEvent<Dock>("island://dock", setDock);
	useEffect(() => {
		if (isTauri) command<Dock>("island_dock").then((d) => d && setDock(d));
	}, []);
	return isTauri ? dock : { ...TOP, taskbar: placement === "taskbar" };
}

/** Whether the app in front reaches under the island (`foreground_under_island` in `window.rs`). */
export function useCovered() {
	const [covered, setCovered] = useState(false);
	useTauriEvent<boolean>("island://covered", setCovered);
	useEffect(() => {
		command<boolean>("is_island_covered").then((v) => setCovered(!!v));
	}, []);
	return covered;
}

/** How long a tucked island stays out after the pointer leaves it. */
const RETUCK_DELAY = 700;

/**
 * Hovering a tucked island brings it back; it tucks away again shortly after
 * the pointer leaves, so moving along it doesn't make it flicker.
 */
export function useReveal() {
	const [revealed, setRevealed] = useState(false);
	const timer = useRef<number | undefined>(undefined);
	useEffect(() => () => window.clearTimeout(timer.current), []);
	const onPointer = useCallback((inside: boolean) => {
		window.clearTimeout(timer.current);
		if (inside) setRevealed(true);
		else timer.current = window.setTimeout(() => setRevealed(false), RETUCK_DELAY);
	}, []);
	return { revealed, onPointer };
}
