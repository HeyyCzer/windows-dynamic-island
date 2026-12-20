import { CloudSunIcon, LocateFixedIcon, MapPinIcon } from "lucide-react";
import { LinkButton } from "../../../components/ui/button";
import { command, providerAction } from "../../../core/bridge";
import { cn } from "../../../core/cn";
import { useLocale, useT } from "../../../core/i18n";
import { createStore } from "../../../core/island";
import { dayLabel, hourLabel, skyLabel, skyOf } from "../sky";
import { LOCATION_OFF, WEATHER_PROVIDER, type WeatherState } from "../types";
import { degrees, skyGlow, WeatherIcon } from "./WeatherIcon";

/** Hours shown in the strip (the backend sends a few more). */
const HOURS_SHOWN = 6;
/** Days shown, today first. */
const DAYS_SHOWN = 7;
/** From this chance of rain (%) an hour shows it. */
const SHOW_RAIN = 20;

/** The panel's strip: the next hours, or the coming days. Kept while the island closes. */
export const weatherView = createStore<"hours" | "days">("hours");

/** One column of the strip. */
interface Column {
	key: number;
	label: string;
	code: number;
	isDay: boolean;
	/** The hour's temperature, or the day's high. */
	temp: number;
	/** The day's low. */
	min?: number;
	rain: number | null;
}

/** Chance of rain: a small bar, with the number once it matters. */
function RainChance({ rain }: { rain: number }) {
	return (
		<span className="flex h-4 flex-col items-center justify-end gap-0.5">
			{rain >= SHOW_RAIN && <span className="text-[10px]/none font-semibold text-[#7cc4ff] tabular-nums">{rain}%</span>}
			<span className="h-0.75 w-6 overflow-hidden rounded-full bg-white/8">
				<span className="block h-full rounded-full bg-[#5aaeff]" style={{ width: `${rain}%` }} />
			</span>
		</span>
	);
}

/** Now on the left (sky, temperature, today's range), the next hours on the right. */
export function WeatherPanel({ state, useDevice }: { state: WeatherState | undefined; useDevice: boolean }) {
	const t = useT();
	const locale = useLocale();
	const view = weatherView.use();

	if (!state?.location) {
		const off = state?.error === LOCATION_OFF;
		return (
			<div className="flex h-full flex-col items-center justify-center gap-1.5 text-center">
				{useDevice ? (
					<LocateFixedIcon size={26} className="text-text-faint" />
				) : (
					<CloudSunIcon size={26} className="text-text-faint" />
				)}
				<span className="text-[13.5px] font-semibold text-text-dim">
					{useDevice ? t(off ? "weather.device.off" : "weather.device.locating") : t("weather.noCity")}
				</span>
				{useDevice ? (
					off && (
						<LinkButton onClick={() => providerAction(WEATHER_PROVIDER, "openLocationSettings")}>
							{t("weather.device.openSettings")}
						</LinkButton>
					)
				) : (
					<LinkButton onClick={() => command("open_settings")}>{t("weather.pickCity")}</LinkButton>
				)}
			</div>
		);
	}

	const { current, today, location } = state;
	if (!current) {
		return (
			<div className="flex h-full items-center justify-center text-[13.5px] font-semibold text-text-faint">
				{state.error ? t("weather.error") : t("weather.loading")}
			</div>
		);
	}

	const now = Date.now() / 1000;
	// The current hour, already under way, is the big number on the left.
	const hours = state.hourly.filter((h) => h.time > now - 1800).slice(1, HOURS_SHOWN + 1);
	const name = location.name || t("weather.device.unnamed");
	const columns: Column[] =
		view === "hours"
			? hours.map((h) => ({
					key: h.time,
					label: hourLabel(h.time, state.utcOffset, locale),
					code: h.code,
					isDay: h.isDay,
					temp: h.temp,
					rain: h.rain,
				}))
			: state.days.slice(0, DAYS_SHOWN).map((d, i) => ({
					key: d.time,
					label: dayLabel(d.time, state.utcOffset, locale, i === 0) ?? t("weather.today"),
					code: d.code,
					isDay: true,
					temp: d.max,
					min: d.min,
					rain: d.rain,
				}));

	return (
		<div className="relative flex h-full items-center gap-4 px-1">
			{/* The sky's color, softly, behind the big glyph. */}
			<div
				className="pointer-events-none absolute -top-6 -left-8 size-44 rounded-full blur-2xl"
				style={{ background: skyGlow(current.code, current.isDay) }}
			/>
			<div className="relative flex min-w-0 flex-none flex-col gap-1.5">
				<div className="flex items-center gap-2.5">
					<WeatherIcon code={current.code} isDay={current.isDay} size={54} />
					<div className="flex flex-col">
						<span className="text-[42px]/none font-[650] tracking-[-0.04em] tabular-nums">{degrees(current.temp)}</span>
						<strong className="mt-1 truncate text-[13px] font-[650] text-text">
							{t(skyLabel(skyOf(current.code)))}
						</strong>
					</div>
				</div>
				<div className="flex items-center gap-1.5 text-[12px] text-text-dim">
					{today && (
						<span className="rounded-full bg-white/8 px-2 py-0.5 font-semibold text-text tabular-nums">
							{t("weather.range", { max: degrees(today.max), min: degrees(today.min) })}
						</span>
					)}
					{current.feelsLike != null && (
						<span className="truncate">{t("weather.feelsLike", { t: degrees(current.feelsLike) })}</span>
					)}
				</div>
				<span className="flex max-w-56 items-center gap-1 truncate text-[11.5px] text-text-faint">
					{useDevice ? <LocateFixedIcon size={11} /> : <MapPinIcon size={11} />}
					<span className="truncate">{name}</span>
					{state.error && <span className="flex-none">· {t("weather.stale")}</span>}
				</span>
			</div>
			<div className="relative flex min-w-0 flex-1 flex-col gap-1.5">
				<div className="flex justify-end gap-0.5" role="tablist">
					{(["hours", "days"] as const).map((v) => (
						<button
							type="button"
							role="tab"
							key={v}
							aria-selected={view === v}
							className={cn(
								"h-5.5 rounded-full px-2.5 text-[11px] font-semibold text-text-faint transition-colors duration-150 hover:text-text",
								view === v && "bg-white/10 text-text",
							)}
							onClick={(e) => {
								e.stopPropagation();
								weatherView.set(v);
							}}
						>
							{t(v === "hours" ? "weather.view.hours" : "weather.view.days")}
						</button>
					))}
				</div>
				<div
					className="grid rounded-2xl bg-white/5 py-2"
					style={{ gridTemplateColumns: `repeat(${columns.length || 1}, minmax(0, 1fr))` }}
				>
					{columns.map((c) => (
						<div key={c.key} className="flex flex-col items-center gap-1">
							<span className="text-[11px] font-semibold text-text-dim">{c.label}</span>
							<WeatherIcon code={c.code} isDay={c.isDay} size={24} />
							<span className="text-[13.5px] font-bold tabular-nums">
								{degrees(c.temp)}
								{c.min != null && <span className="ml-0.5 font-semibold text-text-faint">{degrees(c.min)}</span>}
							</span>
							<RainChance rain={c.rain ?? 0} />
						</div>
					))}
				</div>
			</div>
		</div>
	);
}
