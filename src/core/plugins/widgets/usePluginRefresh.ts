import { useEffect, useRef, useState } from "react";

/** Refresh only while this panel is mounted. Abort when its query changes. */
function withTimeout<T>(result: Promise<T>, signal: AbortSignal): Promise<T> {
	return new Promise((resolve, reject) => {
		const abort = () => reject(signal.reason);
		signal.addEventListener("abort", abort, { once: true });
		result.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
	});
}

export function usePluginRefresh<T>(
	key: string,
	intervalMs: number,
	load: (signal: AbortSignal) => Promise<T>,
	enabled: boolean,
	cache = false,
) {
	const refresh = useRef<() => void>(() => {});
	const [snapshot, setSnapshot] = useState<{
		key: string;
		data?: T;
		updated?: number;
		error?: string;
		loading: boolean;
	}>();
	useEffect(() => {
		if (!enabled) return;
		let active = true;
		let request: AbortController | undefined;
		const storageKey = `island.plugin.cache.${key}`;
		let previous: { data?: T; updated?: number } = {};
		if (cache) {
			try {
				previous = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
			} catch {
				/* cache is optional */
			}
		}
		const run = async () => {
			if (request) return;
			request = new AbortController();
			const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15000)]);
			setSnapshot({ key, ...previous, loading: true });
			try {
				const data = await withTimeout(load(signal), signal);
				if (!active) return;
				previous = { data, updated: Date.now() };
				setSnapshot({ key, ...previous, loading: false });
				if (cache) {
					try {
						localStorage.setItem(storageKey, JSON.stringify(previous));
					} catch {
						/* cache is optional */
					}
				}
			} catch (error) {
				if (active)
					setSnapshot({
						key,
						...previous,
						error: error instanceof Error ? error.message : "unavailable",
						loading: false,
					});
			} finally {
				request = undefined;
			}
		};
		refresh.current = () => void run();
		void run();
		const timer = window.setInterval(run, intervalMs);
		return () => {
			active = false;
			refresh.current = () => {};
			request?.abort();
			window.clearInterval(timer);
		};
	}, [key, intervalMs, load, enabled, cache]);
	return {
		...(snapshot?.key === key ? snapshot : { loading: enabled, data: undefined, updated: undefined, error: undefined }),
		refresh: () => refresh.current(),
	};
}
