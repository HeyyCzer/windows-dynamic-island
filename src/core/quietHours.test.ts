import { describe, expect, test } from "bun:test";
import { EVERY_DAY, isQuiet, type QuietRange, validSchedule } from "./quietHours";

/** 2026-12-20 is a Sunday; `day` 0–6 picks a date that week. */
const at = (day: number, h: number, m = 0) => new Date(2026, 11, 20 + day, h, m);
const range = (days: number[], start: string, end: string): QuietRange => {
	const min = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
	return { days, start: min(start), end: min(end) };
};

describe("isQuiet", () => {
	test("a night range runs into the next morning", () => {
		const s = [range(EVERY_DAY, "22:00", "08:00")];
		expect(isQuiet(at(0, 21, 59), s)).toBe(false);
		expect(isQuiet(at(0, 22), s)).toBe(true);
		expect(isQuiet(at(1, 3), s)).toBe(true);
		expect(isQuiet(at(1, 7, 59), s)).toBe(true);
		expect(isQuiet(at(1, 8), s)).toBe(false);
	});

	test("only on its days, and its morning belongs to the day it started", () => {
		// Friday night only.
		const s = [range([5], "23:00", "09:00")];
		expect(isQuiet(at(5, 23, 30), s)).toBe(true);
		expect(isQuiet(at(6, 8), s)).toBe(true);
		expect(isQuiet(at(4, 23, 30), s)).toBe(false);
		expect(isQuiet(at(5, 8), s)).toBe(false);
	});

	test("several ranges, with minutes", () => {
		const weekdays = [1, 2, 3, 4, 5];
		const s = [range(weekdays, "12:30", "13:15"), range(weekdays, "18:00", "18:45")];
		expect(isQuiet(at(1, 12, 29), s)).toBe(false);
		expect(isQuiet(at(1, 12, 30), s)).toBe(true);
		expect(isQuiet(at(1, 13, 15), s)).toBe(false);
		expect(isQuiet(at(3, 18, 44), s)).toBe(true);
		expect(isQuiet(at(0, 12, 45), s)).toBe(false);
	});

	test("equal start and end mean the whole day", () => {
		const s = [range([0], "00:00", "00:00")];
		expect(isQuiet(at(0, 0), s)).toBe(true);
		expect(isQuiet(at(0, 23, 59), s)).toBe(true);
		expect(isQuiet(at(1, 0), s)).toBe(false);
	});
});

test("a malformed schedule is dropped, not trusted", () => {
	expect(validSchedule("x")).toEqual([]);
	expect(validSchedule([{ days: [1, 9], start: 60, end: 120 }, { days: [1], start: -1, end: 5 }, null])).toEqual([
		{ days: [1], start: 60, end: 120 },
	]);
});
