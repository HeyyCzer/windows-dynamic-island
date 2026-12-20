import { describe, expect, test } from "bun:test";
import { hourLabel, rainComing, skyOf } from "./sky";
import type { WeatherHour } from "./types";

describe("skyOf", () => {
	test("groups WMO codes", () => {
		expect(skyOf(0)).toBe("clear");
		expect(skyOf(2)).toBe("partly");
		expect(skyOf(48)).toBe("fog");
		expect(skyOf(53)).toBe("drizzle");
		expect(skyOf(81)).toBe("rain");
		expect(skyOf(86)).toBe("snow");
		expect(skyOf(99)).toBe("storm");
	});
});

describe("rainComing", () => {
	const now = 1_000_000;
	const hour = (h: number, rain: number, code = 61): WeatherHour => ({
		time: now + h * 3600 - 600,
		temp: 20,
		code,
		isDay: true,
		rain,
	});

	test("warns about likely rain in the next two hours", () => {
		expect(rainComing([hour(0, 90), hour(1, 40), hour(2, 80)], 1, now)?.time).toBe(now + 2 * 3600 - 600);
	});

	test("says nothing when it already rains, or rain is unlikely or far off", () => {
		expect(rainComing([hour(1, 90)], 63, now)).toBeNull();
		expect(rainComing([hour(1, 50)], 1, now)).toBeNull();
		expect(rainComing([hour(4, 90)], 1, now)).toBeNull();
	});

	test("a high chance on a cloudy hour isn't rain", () => {
		expect(rainComing([hour(1, 90, 3)], 1, now)).toBeNull();
	});
});

describe("hourLabel", () => {
	// 18:00 UTC, in a city at UTC−3.
	const time = Date.UTC(2026, 11, 20, 18) / 1000;
	test("uses the city's own time", () => {
		expect(hourLabel(time, -10800, "en-US")).toBe("3 PM");
	});
	test("a bare hour number gets an h", () => {
		expect(hourLabel(time, -10800, "pt-BR")).toBe("15h");
	});
});
