import { getSettings, moduleEnabled, readSetting, setSetting } from "../../core/settings";
import { changed, defineMock, provider } from "./kit";

/** Off by default like in the app; switched here or in the settings tab. */
const enabled = moduleEnabled({ id: "weather", title: "weather.title", enabledByDefault: false });

/** Sample cities for the settings search (made-up coordinates are fine here). */
const CITIES = [
	{ name: "São Paulo", admin: "São Paulo", country: "Brasil", latitude: -23.55, longitude: -46.63 },
	{ name: "Lisboa", admin: "Lisboa", country: "Portugal", latitude: 38.72, longitude: -9.14 },
	{ name: "Seattle", admin: "Washington", country: "United States", latitude: 47.61, longitude: -122.33 },
];

/** Next hours from now: a dry afternoon that turns to rain, or not. */
function hours(rainSoon: boolean) {
	const start = Math.floor(Date.now() / 3_600_000) * 3600;
	return Array.from({ length: 12 }, (_, i) => {
		const wet = rainSoon && i >= 2 && i <= 4;
		return {
			time: start + i * 3600,
			temp: 27 - i * 0.8 + (i % 3) * 0.4,
			code: wet ? 63 : i < 2 ? 1 : 3,
			isDay: i < 6,
			rain: wet ? 85 : i < 2 ? 5 : 25,
		};
	});
}

/** Today and the next six days. */
function days(rainSoon: boolean) {
	const midnight = new Date();
	midnight.setHours(0, 0, 0, 0);
	const codes = [rainSoon ? 63 : 2, 1, 3, 61, 95, 0, 2];
	return codes.map((code, i) => ({
		time: midnight.getTime() / 1000 + i * 86_400,
		code,
		min: 19 + (i % 3),
		max: 27 + ((i * 2) % 5),
		rain: [rainSoon ? 85 : 25, 5, 30, 70, 90, 0, 15][i],
	}));
}

function forecast(rainSoon: boolean) {
	return {
		location: CITIES[0],
		current: { temp: 26.8, feelsLike: 29.5, code: 2, isDay: true, humidity: 66, wind: 14 },
		hourly: hours(rainSoon),
		today: { min: 20.4, max: 28, rain: rainSoon ? 85 : 25 },
		days: days(rainSoon),
		utcOffset: -10800,
		fahrenheit: false,
		updatedAt: Date.now(),
		error: null,
	};
}

let rainSoon = false;
const state = provider("weather", forecast(rainSoon));

export const weather = defineMock({
	label: "Weather",
	start: () => state.publish(),
	controls: [
		{
			kind: "toggle",
			label: "Module on",
			value: () => readSetting(getSettings(), enabled),
			set: (on) => {
				setSetting(enabled, on);
				changed();
			},
		},
		{
			kind: "toggle",
			label: "Rain in the next hours",
			value: () => rainSoon,
			set: (on) => {
				rainSoon = on;
				state.set(() => forecast(on));
			},
		},
	],
	actions: {
		weather: {
			refresh: () => state.set(() => forecast(rainSoon)),
			search: (payload) => {
				const q = String((payload as { query?: string }).query ?? "").toLowerCase();
				return CITIES.filter((c) => c.name.toLowerCase().includes(q));
			},
		},
	},
});
