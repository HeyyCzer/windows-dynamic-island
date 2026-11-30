import { describe, expect, it } from "bun:test";
import { accessProblem, defaultParental, scheduleAllows } from "./access";

describe("game parental access rules", () => {
	it("allows games when no restrictions are enabled", () => {
		expect(accessProblem(defaultParental, { day: "", totalSeconds: 0, byGame: {}, plays: 0 }, 0)).toBe("");
	});

	it("enforces a shared daily and per-session limit", () => {
		const config = { ...defaultParental, mode: "limited" as const, weekdayMinutes: 30, sessionMinutes: 10 };
		const usage = { day: "", totalSeconds: 30 * 60, byGame: {}, plays: 1 };
		expect(accessProblem(config, usage, 0, new Date(2026, 10, 30))).toContain("limit has been reached");
		expect(accessProblem({ ...config, weekdayMinutes: 60 }, { ...usage, totalSeconds: 0 }, 600)).toContain("session");
	});

	it("supports windows crossing midnight and blocks Pomodoro focus time", () => {
		const config = {
			...defaultParental,
			mode: "scheduled" as const,
			schedule: defaultParental.schedule.map((slot) => ({ ...slot, start: "22:00", end: "06:00" })),
			blockDuringFocus: true,
		};
		expect(scheduleAllows(config, new Date(2026, 10, 30, 23, 0))).toBe(true);
		expect(scheduleAllows(config, new Date(2026, 10, 30, 12, 0))).toBe(false);
		expect(
			accessProblem(config, { day: "", totalSeconds: 0, byGame: {}, plays: 0 }, 0, new Date(2026, 10, 30, 23), true),
		).toContain("focus");
	});
});
