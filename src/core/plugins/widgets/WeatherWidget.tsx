import {
	CloudFogIcon,
	CloudLightningIcon,
	CloudRainIcon,
	CloudSnowIcon,
	CloudSunIcon,
	RefreshCwIcon,
	SunIcon,
} from "lucide-react";
import { useCallback, useState } from "react";
import { useLocale, useT } from "../../i18n";
import { updatePluginSettings } from "../registry";
import { NeedsConfigCard } from "./NeedsConfigCard";
import { usePluginRefresh } from "./usePluginRefresh";

type City = {
	id: number;
	name: string;
	latitude: number;
	longitude: number;
	admin1?: string;
	admin2?: string;
	country?: string;
};
type Forecast = {
	current: {
		temperature_2m: number;
		apparent_temperature: number;
		relative_humidity_2m: number;
		wind_speed_10m: number;
		weather_code: number;
	};
	daily: { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[] };
};
const interval = 15 * 60_000;
const pluginId = "com.island.weather";
const label = (city: City) =>
	[...new Set([city.name, city.admin2, city.admin1, city.country].filter(Boolean))].join(", ");
function weather(code: number) {
	if (code === 0) return ["clear", SunIcon] as const;
	if (code >= 1 && code <= 3) return ["cloudy", CloudSunIcon] as const;
	if (code === 45 || code === 48) return ["fog", CloudFogIcon] as const;
	if ([71, 73, 75, 77, 85, 86].includes(code)) return ["snow", CloudSnowIcon] as const;
	if ([95, 96, 99].includes(code)) return ["storm", CloudLightningIcon] as const;
	if ([51, 53, 55, 56, 57, 80, 81, 82].includes(code)) return ["showers", CloudRainIcon] as const;
	if ([61, 63, 65, 66, 67].includes(code)) return ["rain", CloudRainIcon] as const;
	return ["unknown", CloudSunIcon] as const;
}

export function WeatherWidget({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const [saveFailed, setSaveFailed] = useState(false);
	const locale = useLocale();
	const city = String(settings.city ?? "").trim();
	const selected = Number(settings.locationId);
	const fahrenheit = settings.unit === "fahrenheit";
	const getForecast = useCallback(
		async (signal: AbortSignal) => {
			const geocode = new URLSearchParams({ name: city, count: "10", language: locale.split("-")[0] });
			const geo = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${geocode}`, { signal });
			if (!geo.ok) throw Error("unavailable");
			const { results: cities = [] } = (await geo.json()) as { results?: City[] };
			if (!cities.length) throw Error("cityNotFound");
			const location = cities.find((result) => result.id === selected) ?? (cities.length === 1 ? cities[0] : undefined);
			if (!location) return { cities, location, forecast: undefined };
			const params = new URLSearchParams({
				latitude: String(location.latitude),
				longitude: String(location.longitude),
				timezone: "auto",
				temperature_unit: fahrenheit ? "fahrenheit" : "celsius",
				current: "temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m",
				daily: "weather_code,temperature_2m_max,temperature_2m_min",
				forecast_days: "3",
			});
			const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, { signal });
			if (!response.ok) throw Error("unavailable");
			const forecast = (await response.json()) as Forecast;
			if (!Number.isFinite(forecast.current?.temperature_2m) || !Array.isArray(forecast.daily?.time))
				throw Error("unavailable");
			return { cities, location, forecast };
		},
		[city, selected, fahrenheit, locale],
	);
	const { data, updated, loading, error, refresh } = usePluginRefresh(
		`weather:${city}:${selected}:${fahrenheit}:${locale}`,
		interval,
		getForecast,
		Boolean(city),
		true,
	);

	if (!city)
		return (
			<NeedsConfigCard
				pluginId={pluginId}
				title={t("marketplace.widgets.pluginExtras.weather.needsTitle")}
				description={t("marketplace.widgets.pluginExtras.weather.needsDescription")}
				icon={<CloudSunIcon size={18} />}
				settingsDefs={[
					{ key: "city", label: t("marketplace.widgets.pluginExtras.weather.cityLabel"), type: "text", default: "" },
				]}
				currentSettings={settings}
			/>
		);
	const forecast = data?.forecast;
	const [condition, Icon] = weather(forecast?.current.weather_code ?? -1);
	const stale = Boolean(forecast && (error || (updated && Date.now() - updated > 2 * interval)));
	const temperature = fahrenheit ? "°F" : "°C";
	return (
		<section className="flex h-full min-h-0 flex-col gap-2 overflow-y-auto text-xs" data-no-drag>
			<header className="flex flex-wrap items-center gap-2">
				{data && data.cities.length > 1 ? (
					<select
						className="min-w-0 max-w-full rounded-lg bg-[#25252b] p-1"
						aria-label={t("pluginQuality.weatherCity")}
						value={data.location?.id ?? ""}
						onChange={(event) => {
							setSaveFailed(false);
							void updatePluginSettings(pluginId, { locationId: Number(event.target.value) }).catch(() =>
								setSaveFailed(true),
							);
						}}
					>
						<option value="" disabled>
							{t("pluginQuality.weatherCity")}
						</option>
						{data.cities.map((entry) => (
							<option value={entry.id} key={entry.id}>
								{label(entry)}
							</option>
						))}
					</select>
				) : (
					<strong className="min-w-0 wrap-anywhere">{data?.location ? label(data.location) : city}</strong>
				)}
				<button
					type="button"
					className="ml-auto rounded-lg bg-white/8 p-1.5"
					onClick={refresh}
					disabled={loading}
					aria-label={t("marketplace.ui.refresh")}
				>
					<RefreshCwIcon size={13} className={loading ? "animate-spin" : ""} />
				</button>
			</header>
			{saveFailed && (
				<p role="alert" className="text-rose-300">
					{t("pluginQuality.settingsFailed")}
				</p>
			)}
			{error && (
				<p role="status" className="text-amber-200">
					{t(
						error === "cityNotFound"
							? "marketplace.widgets.pluginExtras.weather.cityNotFound"
							: "marketplace.widgets.pluginExtras.weather.unavailable",
						{ city },
					)}
				</p>
			)}
			{loading && !forecast && <p>{t("marketplace.widgets.pluginExtras.weather.loading", { city })}</p>}
			{forecast && (
				<>
					<div className="flex flex-wrap items-center gap-3">
						<Icon size={26} className="text-sky-300" />
						<strong className="text-xl">
							{Math.round(forecast.current.temperature_2m)}
							{temperature}
						</strong>
						<span>
							{t(
								condition === "fog" || condition === "unknown"
									? `pluginQuality.${condition}`
									: `marketplace.widgets.pluginExtras.weather.${condition}`,
							)}
						</span>
						<div className="flex flex-wrap gap-x-3 text-text-dim">
							<span>
								{t("marketplace.widgets.weather.feelsLike")} {Math.round(forecast.current.apparent_temperature)}
								{temperature}
							</span>
							<span>
								{t("marketplace.widgets.weather.humidity")} {forecast.current.relative_humidity_2m}%
							</span>
							<span>
								{t("marketplace.widgets.weather.wind")} {Math.round(forecast.current.wind_speed_10m)} km/h
							</span>
						</div>
					</div>
					<div className="flex flex-wrap gap-2">
						{forecast.daily.time.map((day, index) => {
							const [, DayIcon] = weather(forecast.daily.weather_code[index]);
							return (
								<span key={day} className="flex items-center gap-1.5 rounded-lg bg-white/6 px-2 py-1">
									{t(
										index === 0
											? "marketplace.widgets.weather.today"
											: index === 1
												? "marketplace.widgets.weather.tomorrow"
												: "marketplace.widgets.weather.dayAfter",
									)}
									<DayIcon size={14} /> {Math.round(forecast.daily.temperature_2m_max[index])}° /{" "}
									{Math.round(forecast.daily.temperature_2m_min[index])}°
								</span>
							);
						})}
					</div>
					{updated && (
						<p className="flex flex-wrap justify-between gap-x-3 text-text-dim">
							<span>
								{t(stale ? "pluginQuality.weatherStale" : "pluginQuality.weatherUpdated", {
									time: new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(updated),
								})}
							</span>
							<span>Open-Meteo</span>
						</p>
					)}
				</>
			)}
		</section>
	);
}
