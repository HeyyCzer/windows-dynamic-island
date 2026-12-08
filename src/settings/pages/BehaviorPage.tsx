import { useEffect, useState } from "react";
import { Card, Row } from "../../components/ui/card";
import { NumberField, Select } from "../../components/ui/form";
import { useT } from "../../core/i18n";
import {
	behaviorSettings,
	type CloseTrigger,
	monitorSettings,
	type OpenTrigger,
	openTrigger,
	placementSettings,
	positionSettings,
	readSetting,
	setSetting,
} from "../../core/settings";
import { Title } from "../components/Heading";
import { Toggle, ToggleRow } from "../components/Toggle";

/** How the island opens, closes, hides and moves. */
export function BehaviorPage({ values }: { values: Record<string, unknown> }) {
	const t = useT();
	const { openOn, closeOn, hideInFullscreen } = behaviorSettings;
	return (
		<>
			<Title>{t("behavior.title")}</Title>
			<Card>
				<Row as="label" label={t(openOn.label)} desc={t(openOn.description)}>
					<Select<OpenTrigger>
						value={openTrigger(values)}
						onChange={(v) => setSetting(openOn, v)}
						options={[
							{ value: "hover", label: t("behavior.openOn.hover") },
							{ value: "click", label: t("behavior.openOn.click") },
						]}
					/>
				</Row>
				<Row as="label" label={t(closeOn.label)} desc={t(closeOn.description)}>
					<Select<CloseTrigger>
						value={readSetting(values, closeOn)}
						onChange={(v) => setSetting(closeOn, v)}
						options={[
							{ value: "leave", label: t("behavior.closeOn.leave") },
							{ value: "clickOutside", label: t("behavior.closeOn.clickOutside") },
						]}
					/>
				</Row>
			</Card>
			<Card>
				<TuckRow values={values} />
				<ToggleRow def={hideInFullscreen} value={readSetting(values, hideInFullscreen)} />
				<ToggleRow def={monitorSettings.avoidMaximized} value={readSetting(values, monitorSettings.avoidMaximized)} />
			</Card>
			<Card>
				<ToggleRow def={positionSettings.returnToCenter} value={readSetting(values, positionSettings.returnToCenter)} />
				<SecondsRow
					value={readSetting(values, positionSettings.returnDelay)}
					disabled={!readSetting(values, positionSettings.returnToCenter)}
				/>
			</Card>
		</>
	);
}

/** Only at the top of the screen: nothing reaches under the island in the taskbar. */
function TuckRow({ values }: { values: Record<string, unknown> }) {
	const t = useT();
	const def = placementSettings.tuck;
	const taskbar = readSetting(values, placementSettings.placement) === "taskbar";
	return (
		<Row
			as="label"
			label={t(def.label)}
			desc={taskbar ? t("settings.tuck.taskbarOnly") : t(def.description)}
			disabled={taskbar}
		>
			<Toggle checked={readSetting(values, def)} disabled={taskbar} onChange={(v) => setSetting(def, v)} />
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
