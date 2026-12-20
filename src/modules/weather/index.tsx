import { CloudSunIcon } from "lucide-react";
/**
 * Weather — the sky and temperature for one city in a side bubble, the next
 * hours in the panel, and a one-line alert when rain is likely soon.
 * Backend: `src-tauri/src/providers/weather.rs` (Open-Meteo, no key).
 */
import { useProvider } from "../../core/bridge";
import { useSetting } from "../../core/settings";
import type { IslandModule, ModuleView } from "../../core/types";
import { useNow } from "../ai-agents/common/format";
import { RainAlert } from "./components/RainAlert";
import { WeatherBubble } from "./components/WeatherBubble";
import { WeatherPanel } from "./components/WeatherPanel";
import { WeatherSettings } from "./components/WeatherSettings";
import { weatherSettings, weatherUseDevice } from "./settings";
import { rainComing } from "./sky";
import { WEATHER_BLUE, WEATHER_PROVIDER, type WeatherState } from "./types";

export const weatherModule: IslandModule = {
	id: "weather",
	title: "weather.title",
	settingsIcon: <CloudSunIcon size={15} />,
	// Off until the user turns it on and picks a city (or this PC's location): nothing is sent before that.
	enabledByDefault: false,
	settings: Object.values(weatherSettings),
	SettingsSection: WeatherSettings,
	useView(): ModuleView {
		const state = useProvider<WeatherState>(WEATHER_PROVIDER);
		const showBubble = useSetting(weatherSettings.showBubble);
		const warnRain = useSetting(weatherSettings.rainAlert);
		const useDevice = useSetting(weatherUseDevice);
		// The forecast changes every 15 minutes; checking each minute is plenty.
		const now = useNow(60_000);
		const current = state?.current;
		const rain = warnRain && current ? rainComing(state.hourly, current.code, now / 1000) : null;

		return {
			active: false,
			priority: 0,
			accent: WEATHER_BLUE,
			icon: <CloudSunIcon size={15} color={WEATHER_BLUE} />,
			ambient: showBubble && current ? <WeatherBubble current={current} /> : undefined,
			alert:
				rain && state?.location
					? {
							content: <RainAlert hour={rain} utcOffset={state.utcOffset} city={state.location.name} />,
							width: 340,
							height: 58,
							opensOnHover: true,
						}
					: undefined,
			expanded: <WeatherPanel state={state} useDevice={useDevice} />,
			expandedSize: { width: 640, height: 158 },
			// Once per rainy hour (and city): the island peeks with the alert.
			activityKey: rain && state?.location ? `rain:${state.location.name}:${rain.time}` : undefined,
		};
	},
};
