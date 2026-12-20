import type { SettingDef } from "../../core/settings";
import type { WeatherLocation } from "./types";

export const weatherSettings = {
	showBubble: {
		key: "weather.showBubble",
		label: "weather.showBubble.label",
		description: "weather.showBubble.desc",
		default: true,
	},
	rainAlert: {
		key: "weather.rainAlert",
		label: "weather.rainAlert.label",
		description: "weather.rainAlert.desc",
		default: true,
	},
} satisfies Record<string, SettingDef>;

/** Read by the backend (`providers/weather.rs`), edited in the module's settings. */
export const weatherLocation: SettingDef<WeatherLocation | null> = {
	key: "weather.location",
	label: "weather.location.label",
	description: "weather.location.desc",
	default: null,
};

/** The forecast follows where this PC is (Windows location), instead of `weatherLocation`. */
export const weatherUseDevice: SettingDef = {
	key: "weather.useDevice",
	label: "weather.device.label",
	description: "weather.device.desc",
	default: false,
};

export const weatherUnits: SettingDef<"celsius" | "fahrenheit"> = {
	key: "weather.units",
	label: "weather.units.label",
	description: "weather.units.desc",
	default: "celsius",
};
