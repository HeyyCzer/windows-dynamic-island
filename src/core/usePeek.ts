import { useCallback, useEffect, useRef, useState } from "react";
import type { ModuleEntry } from "./types";

/**
 * Briefly shows a module when it reports new activity (its `activityKey`
 * changes), or on demand with `peek`.
 */
export function usePeek(entries: ModuleEntry[]) {
	const [request, setRequest] = useState<{ id: string } | null>(null);

	const peek = useCallback((moduleId: string) => {
		setRequest({ id: moduleId });
	}, []);

	const endPeek = useCallback(() => {
		setRequest(null);
	}, []);

	const lastKeys = useRef(new Map<string, string | undefined>());
	const keySignature = entries.map((e) => `${e.module.id}=${e.view.activityKey ?? ""}`).join("|");
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs only when an activity key changes, not on every new entries array
	useEffect(() => {
		for (const { module, view } of entries) {
			const seen = lastKeys.current.has(module.id);
			const prev = lastKeys.current.get(module.id);
			lastKeys.current.set(module.id, view.activityKey);
			if (seen && view.activityKey && view.activityKey !== prev) peek(module.id);
		}
	}, [keySignature]);

	return { peekId: request?.id ?? null, request, peek, endPeek };
}
