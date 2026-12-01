export type SwipeDirection = -1 | 1;

export interface SwipeActivity {
	id: string;
	key?: string;
}

export interface HiddenActivity extends SwipeActivity {
	direction: SwipeDirection;
}

export function currentHiddenActivities(hidden: HiddenActivity[], active: SwipeActivity[]) {
	return hidden.filter((item) => active.some(({ id, key }) => item.id === id && item.key === key));
}

export function applyActivitySwipe(
	hidden: HiddenActivity[],
	activity: SwipeActivity | undefined,
	direction: SwipeDirection,
	restoreOnly = false,
	preferRestore = true,
) {
	const restore = preferRestore ? [...hidden].reverse().find((item) => item.direction === -direction) : undefined;
	if (restore) return hidden.filter((item) => item !== restore);
	if (restoreOnly || !activity || hidden.some((item) => item.id === activity.id)) return hidden;
	return [...hidden, { ...activity, direction }];
}

export function swipeDirection(distance: number, threshold: number): SwipeDirection | undefined {
	return Math.abs(distance) >= threshold ? (distance < 0 ? -1 : 1) : undefined;
}

export function isCommittedSwipe(distance: number, threshold: number, allowCommit: boolean) {
	return allowCommit && swipeDirection(distance, threshold) !== undefined;
}
