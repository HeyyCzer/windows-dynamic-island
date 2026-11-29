import { useCallback, useEffect, useRef, useState } from "react";

const HOVER_IN_DELAY = 220;

interface Options {
	/** Entering expands the island; when off, only a click does. */
	expandOnHover: boolean;
	onOpen: () => void;
	onClose: () => void;
}

/**
 * Whether the island is expanded, as driven by the pointer (the Rust hit-test
 * thread inside Tauri, DOM events in the browser), clicks and shortcuts.
 *
 * Pointer presence and holds pause the shared auto-collapse timer.
 */
export function useIslandHover({ expandOnHover, onOpen, onClose }: Options) {
	const [open, setOpen] = useState(false);
	const openRef = useRef(false);
	const timer = useRef<number | undefined>(undefined);
	const latest = useRef({ expandOnHover, onOpen, onClose });
	latest.current = { expandOnHover, onOpen, onClose };

	const pointerInside = useRef(false);
	const locked = useRef(false);
	const holds = useRef(new Set<string>());
	const [blocked, setBlocked] = useState(false);
	const updateBlocked = useCallback(() => {
		setBlocked(pointerInside.current || locked.current || holds.current.size > 0);
	}, []);

	useEffect(() => () => window.clearTimeout(timer.current), []);

	const transition = useCallback((inside: boolean, delay = 0) => {
		window.clearTimeout(timer.current);
		// Back in before the island closed (or out before it opened): nothing to do.
		if (inside === openRef.current) return;
		const apply = () => {
			if (inside && delay > 0 && !latest.current.expandOnHover) return;
			openRef.current = inside;
			setOpen(inside);
			if (inside) latest.current.onOpen();
			else latest.current.onClose();
		};
		if (delay === 0) return apply();
		timer.current = window.setTimeout(apply, delay);
	}, []);

	const onPointer = useCallback(
		(inside: boolean) => {
			pointerInside.current = inside;
			updateBlocked();
			if (!inside) window.clearTimeout(timer.current);
			if (locked.current || holds.current.size > 0) return;
			if (inside && latest.current.expandOnHover) transition(true, HOVER_IN_DELAY);
		},
		[transition, updateBlocked],
	);

	const lockHover = useCallback(
		(on: boolean) => {
			locked.current = on;
			if (on) window.clearTimeout(timer.current);
			updateBlocked();
		},
		[updateBlocked],
	);

	const keepOpen = useCallback(
		(on: boolean, reason = "default") => {
			if (on) holds.current.add(reason);
			else holds.current.delete(reason);
			if (holds.current.size > 0) window.clearTimeout(timer.current);
			updateBlocked();
		},
		[updateBlocked],
	);

	const expand = useCallback(() => {
		transition(true, 0);
	}, [transition]);
	const collapse = useCallback(() => {
		holds.current.clear();
		updateBlocked();
		transition(false, 0);
	}, [transition, updateBlocked]);

	return { open, blocked, expand, collapse, onPointer, keepOpen, lockHover };
}
