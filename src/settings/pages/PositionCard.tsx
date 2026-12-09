import { useEffect, useState } from "react";
import { Card, Row } from "../../components/ui/card";
import { NumberField, Select } from "../../components/ui/form";
import { command } from "../../core/bridge";
import { useT } from "../../core/i18n";
import {
	type IslandPlacement,
	monitorSettings,
	placementSettings,
	positionSettings,
	readSetting,
	setSetting,
} from "../../core/settings";
import { ToggleRow } from "../components/Toggle";

/** Where the island sits: its screen, its spot on it, and whether it comes back after a drag. */
export function PositionCard({ values }: { values: Record<string, unknown> }) {
	return (
		<Card>
			<MonitorRow value={readSetting(values, monitorSettings.monitor)} />
			<PlacementRow value={readSetting(values, placementSettings.placement)} />
			<ToggleRow def={positionSettings.returnToCenter} value={readSetting(values, positionSettings.returnToCenter)} />
			<SecondsRow
				value={readSetting(values, positionSettings.returnDelay)}
				disabled={!readSetting(values, positionSettings.returnToCenter)}
			/>
		</Card>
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

function SecondsRow({ value, disabled }: { value: number; disabled: boolean }) {
	const t = useT();
	const def = positionSettings.returnDelay;
	const [draft, setDraft] = useState(String(value));
	useEffect(() => setDraft(String(value)), [value]);
	const commit = () => {
		const n = Math.round(Number(draft));
		if (Number.isFinite(n) && n >= 1 && n <= 3600) setSetting(def, n);
		else setDraft(String(value));
	};

	return (
		<Row as="label" label={t(def.label)} desc={t(def.description)} disabled={disabled}>
			<NumberField
				unit="s"
				min={1}
				max={3600}
				step={1}
				value={draft}
				disabled={disabled}
				onChange={(e) => setDraft(e.target.value)}
				onBlur={commit}
				onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
			/>
		</Row>
	);
}
