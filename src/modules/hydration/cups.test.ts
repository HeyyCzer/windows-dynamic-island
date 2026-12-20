import { describe, expect, test } from "bun:test";
import { countFor, litersLeft, localDay } from "./cups";

describe("hydration cups", () => {
	test("the local day is used, not the UTC one", () => {
		// 23:30 on Dec 20 is still the 20th locally, whatever UTC says.
		expect(localDay(new Date(2026, 11, 20, 23, 30))).toBe("2026-12-20");
	});

	test("yesterday's glasses don't count today", () => {
		expect(countFor({ day: "2026-12-19", count: 6 }, "2026-12-20")).toBe(0);
		expect(countFor({ day: "2026-12-20", count: 3 }, "2026-12-20")).toBe(3);
		expect(countFor(null, "2026-12-20")).toBe(0);
	});

	test("liters left stop at zero once the goal is reached", () => {
		expect(litersLeft(3, 8, 250)).toBe(1.25);
		expect(litersLeft(10, 8, 250)).toBe(0);
	});
});
