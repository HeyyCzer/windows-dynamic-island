import { describe, expect, test } from "bun:test";
import { getPausedReminderRemaining, getReminderSchedule } from "./reminderSchedule";

const time = (day: number, hour: number, minute: number) => new Date(2026, 11, day, hour, minute).getTime();
const daytime = (earliest: number, now: number) => getReminderSchedule(earliest, now, "07:30", "19:30");

describe("hydration reminder schedule", () => {
	test("keeps legacy timing with reminder hours off or equal", () => {
		const evening = time(3, 21, 0);
		expect(getReminderSchedule(evening, time(3, 20, 0), null, null)).toEqual({
			deadline: evening,
			due: false,
			wakeAt: evening,
		});
		expect(getReminderSchedule(evening, evening, "07:30", "07:30")).toEqual({
			deadline: evening,
			due: true,
			wakeAt: null,
		});
	});

	test("defers an early reminder to the opening and wakes again at closing", () => {
		const early = time(3, 7, 15);
		const opening = time(3, 7, 30);
		expect(daytime(early, early)).toEqual({ deadline: opening, due: false, wakeAt: opening });
		expect(daytime(early, opening)).toEqual({ deadline: opening, due: true, wakeAt: time(3, 19, 30) });
	});

	test("clears a due reminder at closing and defers a snooze across closing", () => {
		const closing = time(3, 19, 30);
		const nextOpening = time(4, 7, 30);
		const deferred = { deadline: nextOpening, due: false, wakeAt: nextOpening };
		expect(daytime(time(3, 19, 29), closing)).toEqual(deferred);
		expect(daytime(time(3, 19, 35), time(3, 19, 25))).toEqual(deferred);
		expect(daytime(closing, closing)).toEqual(deferred);
	});

	test("handles late wakeups from sleep using the current local window", () => {
		const nextOpening = time(4, 7, 30);
		expect(daytime(time(3, 18, 0), time(3, 20, 30))).toEqual({
			deadline: nextOpening,
			due: false,
			wakeAt: nextOpening,
		});
		expect(daytime(time(3, 18, 0), time(4, 8, 0))).toEqual({
			deadline: nextOpening,
			due: true,
			wakeAt: time(4, 19, 30),
		});
	});

	test("keeps an overnight window open after midnight and defers at the end", () => {
		const midnight = time(4, 0, 0);
		const closing = time(4, 6, 0);
		const nextOpening = time(4, 22, 0);
		expect(getReminderSchedule(midnight, midnight, "22:00", "06:00")).toEqual({
			deadline: midnight,
			due: true,
			wakeAt: closing,
		});
		expect(getReminderSchedule(midnight, closing, "22:00", "06:00")).toEqual({
			deadline: nextOpening,
			due: false,
			wakeAt: nextOpening,
		});
	});
});

test("pause preserves the visible countdown when a reminder is waiting for opening", () => {
	const beforeOpening = time(3, 7, 20);
	const remaining = getPausedReminderRemaining(time(3, 7, 15), beforeOpening, "07:30", "19:30");
	expect(remaining).toBe(10 * 60_000);
	if (remaining === null) throw new Error("Expected a pending reminder");
	const resumeAt = time(3, 7, 25);
	expect(getReminderSchedule(resumeAt + remaining, resumeAt, "07:30", "19:30").deadline).toBe(time(3, 7, 35));
});

test("pause keeps overnight, immediate, and disabled-window timing consistent", () => {
	expect(getPausedReminderRemaining(time(4, 6, 10), time(4, 6, 15), "22:00", "06:00")).toBe(945 * 60_000);
	expect(getPausedReminderRemaining(time(3, 12, 0), time(3, 12, 1), "07:30", "19:30")).toBe(0);
	expect(getPausedReminderRemaining(time(3, 21, 5), time(3, 21, 0), null, null)).toBe(5 * 60_000);
	expect(getPausedReminderRemaining(null, time(3, 21, 0), null, null)).toBeNull();
});
