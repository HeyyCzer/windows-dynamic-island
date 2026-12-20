import { PlusIcon, XIcon } from "lucide-react";
import { LinkButton } from "../../components/ui/button";
import { Card, Row } from "../../components/ui/card";
import { Input, Select } from "../../components/ui/form";
import { cn } from "../../core/cn";
import { useLocale, useT } from "../../core/i18n";
import { EVERY_DAY, type QuietRange, quietSettings, validSchedule } from "../../core/quietHours";
import {
	behaviorSettings,
	type CloseTrigger,
	monitorSettings,
	type OpenTrigger,
	openTrigger,
	placementSettings,
	readSetting,
	setSetting,
} from "../../core/settings";
import { Title } from "../components/Heading";
import { Toggle, ToggleRow } from "../components/Toggle";

/** How the island opens, closes and hides. */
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
			<QuietCard values={values} />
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

/** "22:00" from minutes after midnight, and back. */
const toClock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromClock = (text: string) => {
	const [h, m] = text.split(":").map(Number);
	return Number.isInteger(h) && Number.isInteger(m) ? h * 60 + m : null;
};

/** Quiet hours: when they run (any number of ranges, each on its days), and whether a permission request still gets through. */
function QuietCard({ values }: { values: Record<string, unknown> }) {
	const t = useT();
	const { enabled, schedule, allowBlocking } = quietSettings;
	const on = readSetting(values, enabled);
	const ranges = validSchedule(readSetting(values, schedule));
	const save = (next: QuietRange[]) => setSetting(schedule, next);
	const change = (i: number, patch: Partial<QuietRange>) =>
		save(ranges.map((r, j) => (j === i ? { ...r, ...patch } : r)));
	return (
		<Card>
			<ToggleRow def={enabled} value={on} />
			{ranges.map((r, i) => (
				<QuietRangeRow
					// biome-ignore lint/suspicious/noArrayIndexKey: ranges have no identity besides their position
					key={i}
					range={r}
					disabled={!on}
					onChange={(patch) => change(i, patch)}
					onRemove={() => save(ranges.filter((_, j) => j !== i))}
				/>
			))}
			<div data-row className="py-2.5">
				<LinkButton
					className="inline-flex items-center gap-1.5"
					disabled={!on}
					onClick={() => save([...ranges, { days: [...EVERY_DAY], start: 22 * 60, end: 8 * 60 }])}
				>
					<PlusIcon size={13} /> {t("behavior.quiet.add")}
				</LinkButton>
			</div>
			<Row as="label" label={t(allowBlocking.label)} desc={t(allowBlocking.description)} disabled={!on}>
				<Toggle
					checked={readSetting(values, allowBlocking)}
					disabled={!on}
					onChange={(v) => setSetting(allowBlocking, v)}
				/>
			</Row>
		</Card>
	);
}

/** One range: its days as toggles, from and to, and a remove button. */
function QuietRangeRow({
	range,
	disabled,
	onChange,
	onRemove,
}: {
	range: QuietRange;
	disabled: boolean;
	onChange: (patch: Partial<QuietRange>) => void;
	onRemove: () => void;
}) {
	const t = useT();
	const locale = useLocale();
	const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });
	// 2026-12-20 is a Sunday: day `d` of that week.
	const dayName = (d: number) => weekday.format(new Date(2026, 11, 20 + d)).replace(/\.$/, "");
	const toggleDay = (d: number) =>
		onChange({
			days: range.days.includes(d) ? range.days.filter((x) => x !== d) : [...range.days, d].sort(),
		});
	return (
		<div data-row className={cn("flex flex-wrap items-center justify-between gap-3 py-3", disabled && "opacity-50")}>
			<span className="flex flex-wrap items-center gap-1">
				{EVERY_DAY.map((d) => (
					<button
						type="button"
						key={d}
						disabled={disabled}
						aria-pressed={range.days.includes(d)}
						className={cn(
							"h-7 min-w-10 rounded-full px-2 text-[12px] font-semibold capitalize transition-colors duration-150",
							range.days.includes(d) ? "bg-white/16 text-text" : "bg-white/5 text-text-faint hover:text-text-dim",
						)}
						onClick={() => toggleDay(d)}
					>
						{dayName(d)}
					</button>
				))}
			</span>
			<span className="flex items-center gap-2">
				<Input
					type="time"
					className="w-26"
					value={toClock(range.start)}
					disabled={disabled}
					aria-label={t("behavior.quiet.start")}
					onChange={(e) => {
						const m = fromClock(e.target.value);
						if (m !== null) onChange({ start: m });
					}}
				/>
				<span className="text-[13px] text-text-dim">{t("behavior.quiet.to")}</span>
				<Input
					type="time"
					className="w-26"
					value={toClock(range.end)}
					disabled={disabled}
					aria-label={t("behavior.quiet.end")}
					onChange={(e) => {
						const m = fromClock(e.target.value);
						if (m !== null) onChange({ end: m });
					}}
				/>
				<button
					type="button"
					disabled={disabled}
					title={t("behavior.quiet.remove")}
					aria-label={t("behavior.quiet.remove")}
					className="grid size-7 place-items-center rounded-full text-text-faint transition-colors duration-150 enabled:hover:bg-white/8 enabled:hover:text-text"
					onClick={onRemove}
				>
					<XIcon size={14} />
				</button>
			</span>
		</div>
	);
}
