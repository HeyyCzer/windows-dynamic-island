import { useCallback, useEffect, useRef, useState } from "react";
import type { ModuleEntry } from "./types";

const PEEK_DURATION = 3800;
/** After the pointer leaves a held peek, it stays this long before closing. */
const PEEK_LINGER = 1500;

/**
 * Briefly shows a module when it reports new activity (its `activityKey`
 * changes), or on demand with `peek`. While the pointer is over the island
 * (`hold`), the peek doesn't run out, so its buttons can be reached.
 * During quiet hours (`quiet`) activity doesn't peek: the last module that
 * would have peeked does when they end, if it still has something to show.
 */
export function usePeek(entries: ModuleEntry[], quiet = false) {
	const [peekId, setPeekId] = useState<string | null>(null);
	/** The peek shows the full panel even if the module has an alert. */
	const [full, setFull] = useState(false);
	const timer = useRef<number | undefined>(undefined);
	const held = useRef(false);
	const current = useRef<string | null>(null);

	const schedule = useCallback((ms: number) => {
		window.clearTimeout(timer.current);
		timer.current = window.setTimeout(() => {
			current.current = null;
			setPeekId(null);
		}, ms);
	}, []);

	const peek = useCallback(
		(moduleId: string, options?: { full?: boolean }) => {
			current.current = moduleId;
			setPeekId(moduleId);
			setFull(!!options?.full);
			if (held.current) window.clearTimeout(timer.current);
			else schedule(PEEK_DURATION);
		},
		[schedule],
	);

	const endPeek = useCallback(() => {
		window.clearTimeout(timer.current);
		current.current = null;
		setPeekId(null);
	}, []);

	const hold = useCallback(
		(on: boolean) => {
			held.current = on;
			if (!current.current) return;
			if (on) window.clearTimeout(timer.current);
			else schedule(PEEK_LINGER);
		},
		[schedule],
	);

	useEffect(() => () => window.clearTimeout(timer.current), []);

	const lastKeys = useRef(new Map<string, string | undefined>());
	/** Held back by quiet hours. */
	const queued = useRef<string | null>(null);
	const quietRef = useRef(quiet);
	quietRef.current = quiet;
	const keySignature = entries.map((e) => `${e.module.id}=${e.view.activityKey ?? ""}`).join("|");
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs only when an activity key changes, not on every new entries array
	useEffect(() => {
		for (const { module, view } of entries) {
			const seen = lastKeys.current.has(module.id);
			const prev = lastKeys.current.get(module.id);
			lastKeys.current.set(module.id, view.activityKey);
			if (!seen || !view.activityKey || view.activityKey === prev) continue;
			if (quietRef.current) queued.current = module.id;
			else peek(module.id);
		}
	}, [keySignature]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: runs when quiet hours end, with that render's entries
	useEffect(() => {
		const id = queued.current;
		if (quiet || !id) return;
		queued.current = null;
		if (entries.some((e) => e.module.id === id && e.view.activityKey)) peek(id);
	}, [quiet]);

	return { peekId, peekFull: full, peek, endPeek, hold };
}
