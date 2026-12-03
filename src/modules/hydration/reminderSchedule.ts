const clockTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function isReminderTime(value: unknown): value is string {
	return typeof value === "string" && clockTime.test(value);
}

/** Resolves a pending reminder against daily half-open windows in local time. */
export function getReminderSchedule(earliest: number, now: number, start: string | null, end: string | null) {
	if (!isReminderTime(start) || !isReminderTime(end) || start === end) {
		return { deadline: earliest, due: now >= earliest, wakeAt: now < earliest ? earliest : null };
	}

	const candidate = Math.max(now, earliest);
	const date = new Date(candidate);
	const [startHour, startMinute] = start.split(":").map(Number);
	const [endHour, endMinute] = end.split(":").map(Number);
	const overnight = end < start ? 1 : 0;
	const localTime = (day: number, hour: number, minute: number) =>
		new Date(date.getFullYear(), date.getMonth(), date.getDate() + day, hour, minute).getTime();

	// The previous day's overnight window can still be open after midnight.
	for (let day = -overnight; ; day += 1) {
		const opens = localTime(day, startHour, startMinute);
		const closes = localTime(day + overnight, endHour, endMinute);
		// A clock change can collapse a day's window. Continue to the next one.
		if (closes <= opens || candidate >= closes) continue;
		const deadline = Math.max(earliest, opens);
		const due = now >= deadline;
		return { deadline, due, wakeAt: due ? closes : deadline };
	}
}

export function getPausedReminderRemaining(
	earliest: number | null,
	now: number,
	start: string | null,
	end: string | null,
): number | null {
	if (earliest === null) return null;
	return Math.max(0, getReminderSchedule(earliest, now, start, end).deadline - now);
}
