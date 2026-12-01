import { useCallback, useEffect, useRef, useState } from "react";
import type { ModuleEntry } from "./types";

const PEEK_DURATION = 3800;

/**
 * Briefly shows a module when it reports new activity (its `activityKey`
 * changes), or on demand with `peek`.
 */
export function usePeek(entries: ModuleEntry[]) {
	const [notice, setNotice] = useState<{ id: string; takesOver: boolean } | null>(null);
	const timer = useRef<number | undefined>(undefined);
	const noticeRef = useRef(false);

	const peek = useCallback((moduleId: string, duration?: number) => {
		if (!duration && noticeRef.current) return;
		noticeRef.current = Boolean(duration);
		setNotice({ id: moduleId, takesOver: Boolean(duration) });
		window.clearTimeout(timer.current);
		timer.current = window.setTimeout(
			() => {
				noticeRef.current = false;
				setNotice(null);
			},
			duration ? Math.max(100, Math.min(30_000, duration)) : PEEK_DURATION,
		);
	}, []);

	const endPeek = useCallback(() => {
		window.clearTimeout(timer.current);
		noticeRef.current = false;
		setNotice(null);
	}, []);

	useEffect(() => () => window.clearTimeout(timer.current), []);

	const lastKeys = useRef(new Map<string, string | undefined>());
	const keySignature = entries.map((e) => `${e.module.id}=${e.view.activityKey ?? ""}`).join("|");
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs only when an activity key changes, not on every new entries array
	useEffect(() => {
		for (const { module, view } of entries) {
			const seen = lastKeys.current.has(module.id);
			const prev = lastKeys.current.get(module.id);
			lastKeys.current.set(module.id, view.activityKey);
			if (view.activityKey && view.activityKey !== prev && (seen || view.peekDuration))
				peek(module.id, view.peekDuration);
			if (prev && !view.activityKey && notice?.id === module.id && notice.takesOver) endPeek();
		}
	}, [keySignature]);

	useEffect(() => {
		if (notice && !entries.some((entry) => entry.module.id === notice.id)) endPeek();
	}, [notice, entries, endPeek]);

	return { peekId: notice?.id ?? null, timedPeek: notice?.takesOver ?? false, peek, endPeek };
}
