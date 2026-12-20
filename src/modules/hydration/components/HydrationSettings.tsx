import { useEffect, useState } from "react";
import { Divider, Row } from "../../../components/ui/card";
import { NumberField, Select } from "../../../components/ui/form";
import { useLocale, useT } from "../../../core/i18n";
import { setSetting, useSetting } from "../../../core/settings";
import { hydrationCupMl, hydrationGoal, hydrationInterval, hydrationSnooze } from "../settings";

const INTERVALS = [15, 30, 45, 60, 90, 120];
const SNOOZES = [5, 10, 15, 30];
const GOALS = [4, 6, 8, 10, 12, 14, 16];
const CUP_SIZES = [150, 200, 250, 300, 350, 500];
const CUSTOM = "custom";
const MAX_MINUTES = 1440;

/** Duration controls live beside the module's standard toggle settings. */
export function HydrationSettings() {
	const t = useT();
	const interval = useSetting(hydrationInterval);
	const snooze = useSetting(hydrationSnooze);
	const goal = useSetting(hydrationGoal);
	const cupMl = useSetting(hydrationCupMl);
	const liters = new Intl.NumberFormat(useLocale(), { maximumFractionDigits: 2 });
	return (
		<>
			<Row label={t("hydration.goal.label")} desc={t("hydration.goal.desc")}>
				<Select<number>
					value={goal}
					aria-label={t("hydration.goal.label")}
					onChange={(v) => setSetting(hydrationGoal, v)}
					options={withCurrent(GOALS, goal).map((n) => ({
						value: n,
						label: `${t("hydration.glasses", { n })} (${liters.format((n * cupMl) / 1000)} L)`,
					}))}
				/>
			</Row>
			<Divider />
			<Row label={t("hydration.cupSize.label")} desc={t("hydration.cupSize.desc")}>
				<Select<number>
					value={cupMl}
					aria-label={t("hydration.cupSize.label")}
					onChange={(v) => setSetting(hydrationCupMl, v)}
					options={withCurrent(CUP_SIZES, cupMl).map((ml) => ({ value: ml, label: `${ml} ml` }))}
				/>
			</Row>
			<Divider />
			<DurationRow
				label={t("hydration.interval.label")}
				description={t("hydration.interval.desc")}
				value={interval}
				options={INTERVALS}
				onChange={(value) => setSetting(hydrationInterval, value)}
			/>
			<Divider />
			<DurationRow
				label={t("hydration.snooze.label")}
				description={t("hydration.snooze.desc")}
				value={snooze}
				options={SNOOZES}
				onChange={(value) => setSetting(hydrationSnooze, value)}
			/>
		</>
	);
}

/** The presets, plus a saved value that isn't one of them, in order. */
function withCurrent(options: number[], current: number) {
	return options.includes(current) ? options : [...options, current].sort((a, b) => a - b);
}

/** A preset picker that also accepts any whole number of minutes. */
function DurationRow({
	label,
	description,
	value,
	options,
	onChange,
}: {
	label: string;
	description: string;
	value: number;
	options: number[];
	onChange: (value: number) => void;
}) {
	const t = useT();
	const [custom, setCustom] = useState(!options.includes(value));
	const [draft, setDraft] = useState(String(value));
	useEffect(() => setDraft(String(value)), [value]);
	const commit = () => {
		const n = Math.round(Number(draft));
		if (Number.isFinite(n) && n >= 1 && n <= MAX_MINUTES) onChange(n);
		else setDraft(String(value));
	};

	return (
		<Row label={label} desc={description}>
			<span className="flex flex-none items-center gap-2">
				{custom && (
					<NumberField
						unit="min"
						min={1}
						max={MAX_MINUTES}
						step={1}
						value={draft}
						aria-label={label}
						onChange={(e) => setDraft(e.target.value)}
						onBlur={commit}
						onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
					/>
				)}
				<Select<number | typeof CUSTOM>
					value={custom ? CUSTOM : value}
					aria-label={label}
					onChange={(v) => {
						if (v === CUSTOM) return setCustom(true);
						setCustom(false);
						onChange(v);
					}}
					options={[
						...options.map((minutes) => ({ value: minutes, label: t("hydration.minutes", { n: minutes }) })),
						{ value: CUSTOM, label: t("hydration.custom") },
					]}
				/>
			</span>
		</Row>
	);
}
