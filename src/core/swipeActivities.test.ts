import { expect, test } from "bun:test";
import { applyActivitySwipe, currentHiddenActivities, swipeDirection } from "./swipeActivities";

test("a short drag stays a click or rebounds without hiding", () => {
	expect(swipeDirection(21, 22)).toBeUndefined();
	expect(swipeDirection(-22, 22)).toBe(-1);
	expect(swipeDirection(68, 68)).toBe(1);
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
