import { type MouseEvent, type PointerEvent, useCallback, useEffect, useRef } from "react";
import { command, isTauri } from "./bridge";
import { isCommittedSwipe, type SwipeDirection, swipeDirection } from "./swipeActivities";

type Options = {
	enabled: boolean;
	onSwipe: (id: string | undefined, direction: SwipeDirection, restoreOnly: boolean, preferRestore: boolean) => void;
	lockHover: (locked: boolean) => void;
};

interface SwipeTarget {
	id?: string;
	restoreOnly: boolean;
	preferRestore: boolean;
	element: HTMLElement;
}

function findTarget(target: EventTarget | null): SwipeTarget | undefined {
	if (!(target instanceof Element)) return;
	const direct = target.closest<HTMLElement>("[data-swipe-task]");
	if (direct) return { id: direct.dataset.swipeTask, restoreOnly: false, preferRestore: false, element: direct };
	if (target.closest("button, input, select, textarea, a, [data-no-drag]")) return;
	const shell = target.closest<HTMLElement>("[data-swipe-main]");
	const element = shell?.querySelector<HTMLElement>("[data-swipe-surface]");
	if (shell && element) {
		const id = shell.dataset.swipeMain || undefined;
		return { id, restoreOnly: !id, preferRestore: true, element };
	}
}

function pose(distance: number, progress: number) {
	return {
		translate: `${distance}px 0`,
		scale: `${1 - 0.28 * progress} ${1 - 0.12 * progress}`,
	};
}

function threshold(element: HTMLElement) {
	return Math.max(22, Math.min(68, element.offsetWidth * 0.42));
}

export function useActivitySwipe(options: Options) {
	const latest = useRef(options);
	latest.current = options;
	const shellRef = useRef<HTMLDivElement>(null);
	const stop = useRef<(() => void) | undefined>(undefined);
	const animation = useRef<Animation | undefined>(undefined);
	const suppressedClick = useRef<{ until: number; x: number; y: number } | undefined>(undefined);

	const lock = useCallback((locked: boolean) => {
		latest.current.lockHover(locked);
		if (isTauri) void command("set_dragging", { dragging: locked });
	}, []);

	const draw = useCallback(({ element }: SwipeTarget, distance: number) => {
		const limit = threshold(element);
		const displacement = Math.sign(distance) * Math.min(limit * 1.3, Math.abs(distance) * 0.78);
		const progress = Math.min(1, Math.abs(distance) / limit);
		Object.assign(element.style, pose(displacement, progress));
	}, []);

	const settle = useCallback((target: SwipeTarget, distance: number, allowCommit: boolean) => {
		const { element, id, restoreOnly, preferRestore } = target;
		const direction = allowCommit ? swipeDirection(distance, threshold(element)) : undefined;
		const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		animation.current?.cancel();
		const from = { translate: element.style.translate, scale: element.style.scale };
		element.style.translate = "";
		element.style.scale = "";
		if (!distance) return;
		const to = direction && !restoreOnly ? pose(direction * threshold(element) * 1.3, 1.65) : pose(0, 0);
		const next = element.animate(direction ? [from, to] : [from, pose(-distance * 0.1, 0), to], {
			duration: reduced ? 1 : direction ? 140 : 260,
			easing: "cubic-bezier(.2,.75,.3,1)",
		});
		animation.current = next;
		next.onfinish = () => {
			if (animation.current === next) animation.current = undefined;
		};
		if (direction && latest.current.enabled) latest.current.onSwipe(id, direction, restoreOnly, preferRestore);
	}, []);

	const onPointerDown = useCallback(
		(event: PointerEvent<HTMLElement>) => {
			if (!latest.current.enabled || event.button !== 0 || event.shiftKey || !event.isPrimary) return false;
			const target = findTarget(event.target);
			if (!target) return false;
			stop.current?.();
			animation.current?.cancel();
			const capture = target.element;
			const { pointerId, clientX, clientY } = event;
			let distance = 0;
			let active = false;
			let locked = false;
			const move = (next: globalThis.PointerEvent) => {
				if (next.pointerId !== pointerId) return;
				const dx = next.clientX - clientX;
				const dy = next.clientY - clientY;
				if (!active) {
					if (Math.abs(dy) > 7 && Math.abs(dy) > Math.abs(dx)) return finish(false);
					if (Math.abs(dx) < 7 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
					active = true;
					try {
						capture.setPointerCapture(pointerId);
					} catch {
						return finish(false);
					}
					locked = true;
					lock(true);
				}
				distance = dx;
				draw(target, distance);
			};
			const end = (next: globalThis.PointerEvent) => {
				if (next.pointerId === pointerId) finish(next.type === "pointerup", next.clientX, next.clientY);
			};
			const cancel = () => finish(false);
			const finish = (commit: boolean, releaseX = clientX, releaseY = clientY) => {
				window.removeEventListener("pointermove", move);
				window.removeEventListener("pointerup", end);
				window.removeEventListener("pointercancel", end);
				window.removeEventListener("blur", cancel);
				if (capture.hasPointerCapture(pointerId)) capture.releasePointerCapture(pointerId);
				stop.current = undefined;
				if (active) {
					if (isCommittedSwipe(distance, threshold(capture), commit)) {
						suppressedClick.current = { until: performance.now() + 170, x: releaseX, y: releaseY };
					}
					settle(target, distance, commit);
				}
				if (locked) lock(false);
			};
			stop.current = cancel;
			window.addEventListener("pointermove", move);
			window.addEventListener("pointerup", end);
			window.addEventListener("pointercancel", end);
			window.addEventListener("blur", cancel);
			return true;
		},
		[draw, lock, settle],
	);

	const onClickCapture = useCallback((event: MouseEvent) => {
		const pending = suppressedClick.current;
		if (event.detail === 0 || !pending) return;
		if (performance.now() >= pending.until) {
			suppressedClick.current = undefined;
			return;
		}
		if (Math.hypot(event.clientX - pending.x, event.clientY - pending.y) > 5) return;
		suppressedClick.current = undefined;
		event.preventDefault();
		event.stopPropagation();
	}, []);

	const { enabled } = options;
	useEffect(() => {
		const shell = shellRef.current;
		if (!enabled || !shell) return;
		let target: SwipeTarget | undefined;
		let distance = 0;
		let quiet: number | undefined;
		let committed = false;
		const reset = () => {
			if (target && !committed) settle(target, distance, false);
			if (target) lock(false);
			target = undefined;
			distance = 0;
			committed = false;
		};
		const wheel = (event: WheelEvent) => {
			if (event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) <= Math.abs(event.deltaY) * 1.4 || stop.current)
				return;
			const next = findTarget(event.target);
			if (!target && !next) return;
			event.preventDefault();
			event.stopPropagation();
			window.clearTimeout(quiet);
			quiet = window.setTimeout(reset, 180);
			if (committed) return;
			if (!target && next) {
				target = next;
				animation.current?.cancel();
				lock(true);
			}
			if (!target) return;
			distance -= event.deltaX * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? shell.clientWidth : 1);
			draw(target, distance);
			if (swipeDirection(distance, threshold(target.element))) {
				committed = true;
				settle(target, distance, true);
			}
		};
		shell.addEventListener("wheel", wheel, { passive: false, capture: true });
		return () => {
			shell.removeEventListener("wheel", wheel, true);
			window.clearTimeout(quiet);
			reset();
			stop.current?.();
			animation.current?.cancel();
		};
	}, [enabled, draw, lock, settle]);

	return { shellRef, onPointerDown, onClickCapture };
}
