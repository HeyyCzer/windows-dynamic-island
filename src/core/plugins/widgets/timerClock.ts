export function timerClockTarget(value: string | undefined, now: number) {
	if (!value || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return undefined;
	const [hour, minute] = value.split(":").map(Number);
	const target = new Date(now);
	target.setHours(hour, minute, 0, 0);
	if (+target <= now) target.setDate(target.getDate() + 1);
	return +target;
}
