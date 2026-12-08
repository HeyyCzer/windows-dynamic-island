import { useEffect, useState } from "react";
import { Card, Row } from "../../components/ui/card";
import { Select } from "../../components/ui/form";
import { command, isTauri } from "../../core/bridge";
import { type LanguagePref, languageSetting, locales, systemLocale, useT } from "../../core/i18n";
import { type IslandPlacement, monitorSettings, placementSettings, readSetting, setSetting } from "../../core/settings";
import { Title } from "../components/Heading";
import { Toggle } from "../components/Toggle";

export function GeneralPage({ values }: { values: Record<string, unknown> }) {
	const t = useT();
	return (
		<>
			<Title>{t("settings.general")}</Title>
			<Card>
				<LanguageRow value={readSetting(values, languageSetting)} />
				<AutostartRow />
			</Card>
			<Card>
				<MonitorRow value={readSetting(values, monitorSettings.monitor)} />
				<PlacementRow value={readSetting(values, placementSettings.placement)} />
			</Card>
		</>
	);
}

function LanguageRow({ value }: { value: LanguagePref }) {
	const t = useT();
	const system = locales[systemLocale()].name;
	return (
		<Row as="label" label={t("settings.language.label")} desc={t("settings.language.desc")}>
			<Select<LanguagePref>
				value={value}
				onChange={(v) => setSetting(languageSetting, v)}
				options={[
					{ value: "auto", label: t("settings.language.auto", { language: system }) },
					...Object.entries(locales).map(([code, { name }]) => ({ value: code as LanguagePref, label: name })),
				]}
			/>
		</Row>
	);
}

function PlacementRow({ value }: { value: IslandPlacement }) {
	const t = useT();
	const def = placementSettings.placement;
	return (
		<Row as="label" label={t(def.label)} desc={t(def.description)}>
			<Select<IslandPlacement>
				value={value}
				onChange={(v) => setSetting(def, v)}
				options={[
					{ value: "top", label: t("settings.placement.top") },
					{ value: "taskbar", label: t("settings.placement.taskbar") },
				]}
			/>
		</Row>
	);
}

interface MonitorInfo {
	id: string;
	name: string | null;
	width: number;
	height: number;
	primary: boolean;
}

/** Monitors come from the backend; re-read when the window gets focus (plugged in meanwhile). */
function useMonitors() {
	const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
	useEffect(() => {
		const load = () => command<MonitorInfo[]>("list_monitors").then((list) => setMonitors(list ?? []));
		load();
		window.addEventListener("focus", load);
		return () => window.removeEventListener("focus", load);
	}, []);
	return monitors;
}

function MonitorRow({ value }: { value: string }) {
	const t = useT();
	const def = monitorSettings.monitor;
	const monitors = useMonitors();
	const nameOf = (m: MonitorInfo) => m.name || t("settings.monitor.generic", { n: monitors.indexOf(m) + 1 });
	const primary = monitors.find((m) => m.primary);
	const missing = value !== "primary" && monitors.length > 0 && !monitors.some((m) => m.id === value);

	return (
		<Row as="label" label={t(def.label)} desc={def.description && t(def.description)}>
			<Select
				value={value}
				onChange={(v) => setSetting(def, v)}
				options={[
					{ value: "primary", label: t("settings.monitor.auto", { name: primary ? nameOf(primary) : "—" }) },
					...monitors.map((m) => ({
						value: m.id,
						label: `${nameOf(m)} · ${m.width}×${m.height}${m.primary ? ` (${t("settings.monitor.primary")})` : ""}`,
					})),
					...(missing ? [{ value, label: t("settings.monitor.missing") }] : []),
				]}
			/>
		</Row>
	);
}

function AutostartRow() {
	const t = useT();
	const [on, setOn] = useState<boolean | null>(null);
	// Store edition: turned off in Task Manager, which only lets it back on there.
	const [blocked, setBlocked] = useState(false);
	useEffect(() => {
		command<boolean>("get_autostart").then((v) => setOn(!!v));
	}, []);

	const desc = !isTauri ? t("settings.autostart.appOnly") : blocked && t("settings.autostart.disabledByUser");
	return (
		<Row as="label" label={t("settings.autostart.label")} desc={desc}>
			<Toggle
				checked={!!on}
				disabled={on === null}
				onChange={async (v) => {
					setOn(v);
					try {
						const result = await command<boolean>("set_autostart", { enabled: v });
						if (typeof result === "boolean") setOn(result);
						setBlocked(false);
					} catch (e) {
						setOn(false);
						setBlocked(e === "disabledByUser");
					}
				}}
			/>
		</Row>
	);
}
