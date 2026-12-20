import type { MessageKey } from "../../core/i18n";
import type { WeatherHour } from "./types";

/** The few kinds of sky the island tells apart, from a WMO weather code. */
export type Sky = "clear" | "partly" | "cloudy" | "fog" | "drizzle" | "rain" | "snow" | "storm";

export function skyOf(code: number): Sky {
	if (code === 0) return "clear";
	if (code <= 2) return "partly";
	if (code === 3) return "cloudy";
	if (code === 45 || code === 48) return "fog";
	if (code >= 51 && code <= 57) return "drizzle";
	if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
	if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
	if (code >= 95) return "storm";
	return "cloudy";
}

export const skyLabel = (sky: Sky): MessageKey => `weather.sky.${sky}`;

const WET: Sky[] = ["drizzle", "rain", "storm"];

/** Chance of rain (%) from which an hour counts as rainy. */
export const RAIN_LIKELY = 70;

/**
 * The first of the next hours that will likely rain while it isn't raining
 * now, to warn about it. `now` in Unix seconds; only the coming `withinHours`
 * count (the current hour, already under way, doesn't).
 */
export function rainComing(hours: WeatherHour[], nowCode: number, now: number, withinHours = 2): WeatherHour | null {
	if (WET.includes(skyOf(nowCode))) return null;
	return (
		hours.find(
			(h) =>
				h.time > now &&
				h.time <= now + withinHours * 3600 &&
				(h.rain ?? 0) >= RAIN_LIKELY &&
				WET.includes(skyOf(h.code)),
		) ?? null
	);
}

/** A day of the city's calendar as a short weekday ("Seg", "Tue"); `null` for today. */
export function dayLabel(time: number, utcOffset: number, locale: string, today: boolean): string | null {
	if (today) return null;
	const text = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" })
		.format(new Date((time + utcOffset) * 1000))
		.replace(/\.$/, "");
	return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
}

/** An hour of the city's own day (`utcOffset` in seconds), e.g. "15h" or "3 PM". */
export function hourLabel(time: number, utcOffset: number, locale: string): string {
	const text = new Intl.DateTimeFormat(locale, { hour: "numeric", timeZone: "UTC" }).format(
		new Date((time + utcOffset) * 1000),
	);
	// A bare number ("15", as pt-BR writes it) reads as a temperature next to one: mark it as an hour.
	return /^\d+$/.test(text) ? `${text}h` : text;
}
