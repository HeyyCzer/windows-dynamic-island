import { expect, test } from "bun:test";
import { applyActivitySwipe, currentHiddenActivities, isCommittedSwipe, swipeDirection } from "./swipeActivities";

test("a short drag stays a click or rebounds without hiding", () => {
	expect(swipeDirection(21, 22)).toBeUndefined();
	expect(swipeDirection(-22, 22)).toBe(-1);
	expect(swipeDirection(68, 68)).toBe(1);
	expect(isCommittedSwipe(8, 22, true)).toBe(false);
	expect(isCommittedSwipe(22, 22, true)).toBe(true);
	expect(isCommittedSwipe(68, 68, false)).toBe(false);
});

test("hides individual activities and restores in reverse order with the opposite gesture", () => {
	const first = { id: "music", key: "track-A" };
	const second = { id: "timer", key: "timer-A" };
	let hidden = applyActivitySwipe([], first, -1);
	hidden = applyActivitySwipe(hidden, second, 1, false, false);
	expect(hidden.map(({ id }) => id)).toEqual(["music", "timer"]);
	expect(applyActivitySwipe(hidden, undefined, 1, true).map(({ id }) => id)).toEqual(["timer"]);
	expect(applyActivitySwipe(hidden, undefined, -1, true).map(({ id }) => id)).toEqual(["music"]);
	expect(currentHiddenActivities(hidden, [{ ...first, key: "track-B" }])).toEqual([]);
});
