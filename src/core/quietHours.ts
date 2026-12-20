/**
 * Quiet hours: during the times in the schedule (22:00 to 08:00 every day by
 * default) no module opens the island by itself. What would have peeked
 * waits, and the last of it shows when quiet hours end; hovering the island
 * still opens it. A permission request can be let through
 * (`ModuleView.blocking`).
 */
import { useEffect, useState } from "react";
import { readSetting, type SettingDef, type Values } from "./settings";

/** One stretch of quiet time, on some days of the week. */
export interface QuietRange {
	/** Days it starts on, 0 = Sunday. */
	days: number[];
	/** Minutes after midnight. Before `start` it runs into the next day; equal means the whole day. */
	start: number;
	end: number;
}

export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

export const quietSettings = {
	enabled: {
		key: "island.quiet.enabled",
		label: "behavior.quiet.label",
		description: "behavior.quiet.desc",
		default: false,
	} satisfies SettingDef,
	schedule: {
		key: "island.quiet.schedule",
		label: "behavior.quiet.when",
		default: [{ days: EVERY_DAY, start: 22 * 60, end: 8 * 60 }] as QuietRange[],
	} satisfies SettingDef<QuietRange[]>,
	allowBlocking: {
		key: "island.quiet.allowBlocking",
		label: "behavior.quiet.allowBlocking.label",
		description: "behavior.quiet.allowBlocking.desc",
		default: true,
	} satisfies SettingDef,
};

const DAY = 24 * 60;

/** Whether `date` (local time) falls in one of the ranges. */
export function isQuiet(date: Date, schedule: QuietRange[]): boolean {
	const day = date.getDay();
	const yesterday = (day + 6) % 7;
	const minute = date.getHours() * 60 + date.getMinutes();
	return schedule.some(({ days, start, end }) => {
		if (start === end) return days.includes(day);
		if (start < end) return days.includes(day) && minute >= start && minute < end;
		// Crosses midnight: the evening part today, or the morning part of one that started yesterday.
		return (days.includes(day) && minute >= start) || (days.includes(yesterday) && minute < end);
	});
}

/** Only well-formed ranges count (the stored value is user data). */
export function validSchedule(value: unknown): QuietRange[] {
	if (!Array.isArray(value)) return [];
	const minute = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n < DAY;
	return value.flatMap((r) => {
		const o = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
		if (!minute(o.start) || !minute(o.end) || !Array.isArray(o.days)) return [];
		const days = o.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6);
		return [{ days, start: o.start as number, end: o.end as number }];
	});
}

/** Ms until the next full minute. */
function untilNextMinute(now: Date): number {
	return 60_000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 50;
}

/** True during quiet hours (when they are on); checked every minute. */
export function useQuietHours(settings: Values): boolean {
	const on = readSetting(settings, quietSettings.enabled);
	const schedule = validSchedule(readSetting(settings, quietSettings.schedule));
	const key = JSON.stringify(schedule);
	const [quiet, setQuiet] = useState(() => on && isQuiet(new Date(), schedule));
	// biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the schedule's JSON, so a new array with the same ranges keeps the timer
	useEffect(() => {
		let timer: number | undefined;
		const check = () => {
			const now = new Date();
			setQuiet(on && isQuiet(now, schedule));
			if (on) timer = window.setTimeout(check, untilNextMinute(now));
		};
		check();
		return () => window.clearTimeout(timer);
	}, [on, key]);
	return quiet;
}
