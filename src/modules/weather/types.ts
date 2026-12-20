/** Mirrors `WeatherState` in `src-tauri/src/providers/weather.rs`. */
export interface WeatherState {
	location: WeatherLocation | null;
	current: {
		temp: number;
		feelsLike: number | null;
		/** WMO weather code. */
		code: number;
		isDay: boolean;
		humidity: number | null;
		wind: number | null;
	} | null;
	hourly: WeatherHour[];
	today: { min: number; max: number; rain: number | null } | null;
	/** Today first, then the next days. */
	days: WeatherDay[];
	/** Seconds to add to a UTC time to get the city's local time. */
	utcOffset: number;
	fahrenheit: boolean;
	updatedAt: number;
	error: string | null;
}

export interface WeatherHour {
	/** Unix seconds. */
	time: number;
	temp: number;
	code: number;
	isDay: boolean;
	/** Chance of rain, %. */
	rain: number | null;
}

export interface WeatherDay {
	/** Unix seconds of the day's local midnight. */
	time: number;
	code: number;
	min: number;
	max: number;
	/** Highest chance of rain, %. */
	rain: number | null;
}

/** Saved in `weather.location`; also what the city search returns. */
export interface WeatherLocation {
	name: string;
	admin?: string;
	country?: string;
	latitude: number;
	longitude: number;
}

export const WEATHER_PROVIDER = "weather";
/** `WeatherState.error` when Windows won't share the PC's location. */
export const LOCATION_OFF = "locationOff";
export const WEATHER_BLUE = "#7cc4ff";
