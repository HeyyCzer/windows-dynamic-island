import type { WeatherState } from "../types";
import { degrees, WeatherIcon } from "./WeatherIcon";

/** Side bubble: the sky over the temperature. */
export function WeatherBubble({ current }: { current: NonNullable<WeatherState["current"]> }) {
	return (
		<span className="flex size-8.5 flex-col items-center justify-center gap-px">
			<WeatherIcon code={current.code} isDay={current.isDay} size={15} />
			<span className="text-[10.5px]/none font-bold tabular-nums">{degrees(current.temp)}</span>
		</span>
	);
}
