import { useCallback, useSyncExternalStore } from "react";

/** Glasses drunk today, kept in this window's localStorage. */
const KEY = "hydration.cups";

interface Saved {
	/** Local date, `YYYY-MM-DD`. */
	day: string;
	count: number;
}

/** Today's local date (never `toISOString`, which is UTC). */
export function localDay(now = new Date()): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The count saved for `day`; a count from another day doesn't carry over. */
export function countFor(saved: Saved | null, day: string): number {
	return saved && saved.day === day && Number.isFinite(saved.count) ? Math.max(0, Math.floor(saved.count)) : 0;
}

/** Liters still to drink to reach the goal (never below zero). */
export function litersLeft(count: number, goal: number, cupMl: number): number {
	return Math.max(0, goal - count) * (cupMl / 1000);
}

function read(): Saved | null {
	try {
		const raw = localStorage.getItem(KEY);
		return raw ? (JSON.parse(raw) as Saved) : null;
	} catch {
		return null;
	}
}

const listeners = new Set<() => void>();
let cache = "";

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

/** A string snapshot keeps `useSyncExternalStore` from re-rendering on every read. */
function snapshot() {
	const next = `${localDay()}:${countFor(read(), localDay())}`;
	if (next !== cache) cache = next;
	return cache;
}

/** Today's glass count and a setter; it starts over at midnight. */
export function useCups(): [number, (count: number) => void] {
	const snap = useSyncExternalStore(subscribe, snapshot);
	const count = Number(snap.split(":")[1]);
	const set = useCallback((next: number) => {
		try {
			localStorage.setItem(KEY, JSON.stringify({ day: localDay(), count: Math.max(0, next) } satisfies Saved));
		} catch {
			/* private mode: the count just isn't kept */
		}
		for (const l of listeners) l();
	}, []);
	return [count, set];
}
