import { describe, expect, test } from "bun:test";
import { timerClockTarget } from "./timerClock";
import { workSchedule } from "./workSchedule";

describe("Timer clock deadlines", () => {
	test("uses the exact selected minute, even if started late in the current minute", () => {
		const now = new Date(2026, 10, 30, 17, 59, 58, 450).getTime();
		expect(timerClockTarget("18:00", now)).toBe(new Date(2026, 10, 30, 18).getTime());
	});
	test("rolls an elapsed local time into the next day and rejects invalid input", () => {
		const now = new Date(2026, 11, 31, 23, 58).getTime();
		expect(timerClockTarget("00:01", now)).toBe(new Date(2027, 0, 1, 0, 1).getTime());
		expect(timerClockTarget("25:00", now)).toBeUndefined();
	});
});

describe("Work Countdown schedule", () => {
	const noHoliday = () => false;
	test("starts the weekend on Saturday and keeps Sunday off", () => {
		const friday = workSchedule(new Date(2026, 10, 27, 17), "09:00", "18:00", "1,2,3,4,5", noHoliday);
		const sunday = workSchedule(new Date(2026, 10, 29, 12), "09:00", "18:00", "1,2,3,4,5", noHoliday);
		expect(friday.weekend).toBe(1);
		expect(sunday.weekend).toBe(0);
		expect(sunday.shift).toBeUndefined();
		expect(sunday.remaining).toBe(0);
	});
	test("supports custom working days, holidays, and overnight shifts", () => {
		const saturday = new Date(2026, 10, 28, 2);
		const night = workSchedule(saturday, "22:00", "06:00", "5", noHoliday);
		expect(night.remaining).toBe(4 * 3600);
		expect(night.progress).toBe(50);
		expect(workSchedule(saturday, "22:00", "06:00", "5", () => true).shift).toBeUndefined();
		expect(workSchedule(saturday, "01:00", "09:00", "6", noHoliday).remaining).toBe(7 * 3600);
	});
	test("caps elapsed work time after the shift", () => {
		const result = workSchedule(new Date(2026, 10, 30, 23), "09:00", "18:00", "1,2,3,4,5", noHoliday);
		expect(result.elapsed).toBe(9 * 3600);
		expect(result.remaining).toBe(0);
	});
});
