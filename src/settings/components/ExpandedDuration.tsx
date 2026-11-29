import { useEffect, useState } from "react";
import { Row } from "../../components/ui/card";
import { NumberField, Select } from "../../components/ui/form";
import { useT } from "../../core/i18n";
import {
	collapseManualExpansion,
	expandedDuration,
	expandedDurationOverride,
	neverAutoCollapse,
	readNumberSetting,
	readSetting,
	setSetting,
	useSettings,
} from "../../core/settings";
import { ToggleRow } from "./Toggle";

export function ExpandedDuration({ moduleId }: { moduleId?: string }) {
	const t = useT();
	const values = useSettings();
	const def = moduleId ? expandedDurationOverride(moduleId) : expandedDuration;
	const value = readNumberSetting(values, def);
	const never = readSetting(values, neverAutoCollapse);
	const seconds = value > 0 ? value : readNumberSetting(values, expandedDuration);
	const [draft, setDraft] = useState(String(seconds));
	useEffect(() => setDraft(String(seconds)), [seconds]);
	const label = t(expandedDuration.label);
	const commit = () => {
		const n = Number(draft);
		if (Number.isInteger(n) && n >= expandedDuration.min && n <= expandedDuration.max) setSetting(def, n);
		else setDraft(String(seconds));
	};
	return (
		<>
			<Row label={label}>
				<div className="flex flex-wrap items-center justify-end gap-2">
					{moduleId && (
						<Select
							aria-label={label}
							value={value > 0 ? 1 : value}
							onChange={(e) => {
								const next = Number(e.target.value);
								setSetting(def, next === 1 ? seconds : next);
							}}
						>
							<option value={0}>{t("settings.inheritDuration")}</option>
							<option value={1}>{t("settings.customDuration")}</option>
							<option value={-1}>{t("settings.neverAutoCollapse")}</option>
						</Select>
					)}
					{value > 0 && (moduleId || !never) && (
						<>
							<input
								type="range"
								className="w-24 accent-accent"
								aria-label={label}
								min={expandedDuration.min}
								max={expandedDuration.max}
								value={seconds}
								onChange={(e) => setSetting(def, Number(e.target.value))}
							/>
							<NumberField
								unit="s"
								aria-label={label}
								min={expandedDuration.min}
								max={expandedDuration.max}
								value={draft}
								onChange={(e) => setDraft(e.target.value)}
								onBlur={commit}
								onKeyDown={(e) => {
									if (e.key === "Enter") e.currentTarget.blur();
								}}
							/>
						</>
					)}
				</div>
			</Row>
			{!moduleId && (
				<>
					<ToggleRow def={neverAutoCollapse} value={never} />
					<ToggleRow def={collapseManualExpansion} value={readSetting(values, collapseManualExpansion)} />
				</>
			)}
		</>
	);
}
