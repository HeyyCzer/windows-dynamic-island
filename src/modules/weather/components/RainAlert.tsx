import { useLocale, useT } from "../../../core/i18n";
import { hourLabel } from "../sky";
import type { WeatherHour } from "../types";
import { WeatherIcon } from "./WeatherIcon";

/** "Rain at 3 PM · 80%" as a one-line alert. */
export function RainAlert({ hour, utcOffset, city }: { hour: WeatherHour; utcOffset: number; city: string }) {
	const t = useT();
	const locale = useLocale();
	return (
		<>
			<span className="grid size-9 flex-none place-items-center rounded-xl bg-[rgba(96,165,250,0.16)]">
				<WeatherIcon code={hour.code} isDay={hour.isDay} size={26} />
			</span>
			<span className="flex min-w-0 flex-1 flex-col">
				<strong className="truncate text-[14px]/[1.2] font-[650]">
					{t("weather.rainAt", { hour: hourLabel(hour.time, utcOffset, locale) })}
				</strong>
				<span className="truncate text-[12px] text-text-dim">{city || t("weather.device.unnamed")}</span>
			</span>
			<span className="flex-none pr-1 text-[15px] font-bold text-[#7cc4ff] tabular-nums">{hour.rain}%</span>
		</>
	);
}
