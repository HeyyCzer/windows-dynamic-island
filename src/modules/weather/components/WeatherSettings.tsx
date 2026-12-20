import { MapPinIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { LinkButton } from "../../../components/ui/button";
import { Block, Desc, Divider, List, Row } from "../../../components/ui/card";
import { Input, Segmented } from "../../../components/ui/form";
import { providerAction, useProvider } from "../../../core/bridge";
import { useLocale, useT } from "../../../core/i18n";
import { setSetting, useSetting } from "../../../core/settings";
import { Toggle } from "../../../settings/components/Toggle";
import { weatherLocation, weatherUnits, weatherUseDevice } from "../settings";
import { LOCATION_OFF, WEATHER_PROVIDER, type WeatherLocation, type WeatherState } from "../types";

/** Typing pauses this long before the city search runs (ms). */
const SEARCH_DELAY = 350;

const place = (l: WeatherLocation) => [l.name, l.admin, l.country].filter(Boolean).join(", ");

/** Where (this PC's location, or a city searched by name; never the IP) and the temperature unit. */
export function WeatherSettings() {
	const t = useT();
	const units = useSetting(weatherUnits);
	const useDevice = useSetting(weatherUseDevice);
	return (
		<>
			<Row as="label" label={t(weatherUseDevice.label)} desc={t("weather.device.desc")}>
				<Toggle checked={useDevice} onChange={(v) => setSetting(weatherUseDevice, v)} />
			</Row>
			<Divider />
			{useDevice ? <Here /> : <City />}
			<Divider />
			<Row label={t("weather.units.label")} desc={t("weather.units.desc")}>
				<Segmented
					value={units}
					onChange={(v) => setSetting(weatherUnits, v)}
					options={[
						{ value: "celsius", label: "°C" },
						{ value: "fahrenheit", label: "°F" },
					]}
				/>
			</Row>
		</>
	);
}

/** Where the PC was found, or why it wasn't. */
function Here() {
	const t = useT();
	const state = useProvider<WeatherState>(WEATHER_PROVIDER);
	const off = state?.error === LOCATION_OFF;
	const found = state?.location;
	return (
		<Block>
			<Row
				label={t("weather.device.here")}
				desc={
					off
						? t("weather.device.off")
						: found
							? place(found) || t("weather.device.unnamed")
							: t("weather.device.locating")
				}
				descTone={off ? "warn" : undefined}
			>
				{off && (
					<LinkButton onClick={() => providerAction(WEATHER_PROVIDER, "openLocationSettings")}>
						{t("weather.device.openSettings")}
					</LinkButton>
				)}
			</Row>
		</Block>
	);
}

function City() {
	const t = useT();
	const locale = useLocale();
	const location = useSetting(weatherLocation);
	const [query, setQuery] = useState("");
	const [results, setResults] = useState<WeatherLocation[] | null>(null);
	const [failed, setFailed] = useState(false);

	useEffect(() => {
		const q = query.trim();
		if (q.length < 2) {
			setResults(null);
			return;
		}
		let live = true;
		const timer = window.setTimeout(() => {
			providerAction<WeatherLocation[]>(WEATHER_PROVIDER, "search", { query: q, language: locale })
				.then((found) => {
					if (!live) return;
					setResults(found ?? []);
					setFailed(false);
				})
				.catch(() => live && setFailed(true));
		}, SEARCH_DELAY);
		return () => {
			live = false;
			window.clearTimeout(timer);
		};
	}, [query, locale]);

	const pick = (l: WeatherLocation) => {
		setSetting(weatherLocation, l);
		setQuery("");
		setResults(null);
	};

	return (
		<Block>
			<Row
				label={t("weather.location.label")}
				desc={location ? place(location) : t("weather.location.desc")}
				descTone={location ? undefined : "warn"}
			/>
			<Input
				value={query}
				placeholder={t("weather.location.placeholder")}
				spellCheck={false}
				aria-label={t("weather.location.label")}
				onChange={(e) => setQuery(e.target.value)}
			/>
			{failed && <Desc tone="error">{t("weather.error")}</Desc>}
			{results?.length === 0 && <Desc>{t("weather.location.none")}</Desc>}
			{!!results?.length && (
				<List>
					{results.map((l) => (
						<li key={`${l.latitude},${l.longitude}`}>
							<button
								type="button"
								className="flex min-h-8.5 w-full items-center gap-2.5 rounded-[9px] bg-white/4 px-3 text-left text-[13px] font-[550] transition-colors duration-150 hover:bg-white/9"
								onClick={() => pick(l)}
							>
								<MapPinIcon size={13} className="flex-none text-text-faint" />
								<span className="min-w-0 flex-1 truncate">{place(l)}</span>
							</button>
						</li>
					))}
				</List>
			)}
		</Block>
	);
}
