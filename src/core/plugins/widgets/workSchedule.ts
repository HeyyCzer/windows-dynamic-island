function atTime(day: Date, value: string) {
	if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(value)) return new Date(Number.NaN);
	const [hour, minute] = value.split(":").map(Number);
	const date = new Date(day);
	date.setHours(hour, minute, 0, 0);
	return date;
}

export function workSchedule(now: Date, start: string, end: string, days: string, isHoliday: (day: Date) => boolean) {
	const weekdays = new Set(
		days
			.split(",")
			.map((value) => value.trim())
			.filter((value) => /^[1-7]$/.test(value))
			.map(Number),
	);
	const today = new Date(now);
	today.setHours(0, 0, 0, 0);
	const yesterday = new Date(today);
	yesterday.setDate(yesterday.getDate() - 1);
	const shiftFor = (day: Date) => {
		if (!weekdays.has(day.getDay() || 7) || isHoliday(day)) return undefined;
		const startAt = atTime(day, start);
		const endAt = atTime(day, end);
		if (!Number.isFinite(+startAt) || !Number.isFinite(+endAt) || +startAt === +endAt) return undefined;
		if (endAt < startAt) endAt.setDate(endAt.getDate() + 1);
		return { startAt, endAt };
	};
	const overnight = shiftFor(yesterday);
	const shift = overnight && now < overnight.endAt ? overnight : shiftFor(today);
	const duration = shift ? (+shift.endAt - +shift.startAt) / 1000 : 0;
	const elapsed = shift ? Math.min(duration, Math.max(0, (+now - +shift.startAt) / 1000)) : 0;
	const remaining = shift ? Math.max(0, Math.ceil((+shift.endAt - +now) / 1000)) : 0;
	const weekday = today.getDay();
	return {
		shift,
		elapsed,
		remaining,
		progress: duration ? Math.round((elapsed / duration) * 100) : 0,
		weekend: weekday === 0 ? 0 : Math.max(0, 6 - weekday),
	};
}
