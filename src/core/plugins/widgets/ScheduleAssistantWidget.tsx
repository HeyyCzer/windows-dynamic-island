import {
	BookOpenIcon,
	CalendarDaysIcon,
	ClipboardCheckIcon,
	CoffeeIcon,
	DumbbellIcon,
	FlaskConicalIcon,
	GraduationCapIcon,
	MoonIcon,
	PaletteIcon,
	SparklesIcon,
	UtensilsIcon,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { LinkButton } from "../../../components/ui/button";
import { command } from "../../bridge";
import { type Translate, useT } from "../../i18n";
import { setPluginActivity } from "../activity";
import {
	DEFAULT_ACCENT,
	DEFAULT_COLORS,
	type IconChoice,
	type Kind,
	readSchedule,
	remaining,
	SCHEDULE_ID,
	SCHEDULE_KEY,
	type ScheduleEntry,
	scheduleStatus,
} from "./schedule/model";

export { ScheduleAssistantConfigure } from "./schedule/Configure";

const customIcons = {
	book: ["BookOpen", BookOpenIcon],
	coffee: ["Coffee", CoffeeIcon],
	lunch: ["Utensils", UtensilsIcon],
	study: ["Moon", MoonIcon],
	exam: ["ClipboardCheck", ClipboardCheckIcon],
	event: ["Sparkles", SparklesIcon],
	science: ["FlaskConical", FlaskConicalIcon],
	palette: ["Palette", PaletteIcon],
	sport: ["Dumbbell", DumbbellIcon],
} as const satisfies Record<Exclude<IconChoice, "default">, readonly [string, typeof BookOpenIcon]>;

const automaticIcon: Record<Kind, Exclude<IconChoice, "default">> = {
	lesson: "book",
	break: "coffee",
	lunch: "lunch",
	study: "study",
	exam: "exam",
	event: "event",
};

function iconFor(entry?: ScheduleEntry) {
	if (!entry) return customIcons.coffee;
	return customIcons[entry.icon === "default" ? automaticIcon[entry.kind] : entry.icon];
}

function nameFor(entry: ScheduleEntry, t: Translate) {
	return entry.name || t(`scheduleAssistant.kind.${entry.kind}`);
}

function useScheduleView(settings: Record<string, unknown>) {
	const raw = settings[SCHEDULE_KEY];
	const schedule = useMemo(() => readSchedule(raw), [raw]);
	const [now, setNow] = useState(() => new Date());
	const status = scheduleStatus(schedule, now);
	const active = status.state === "running" || status.state === "between";
	const wakeAt = status.deadline;
	useEffect(() => {
		const refresh = () => setNow(new Date());
		const current = now.getTime();
		const delay = active
			? 1000 - (current % 1000)
			: Math.min(30_000, Math.max(100, (wakeAt ?? current + 30_000) - current));
		const timer = window.setTimeout(refresh, delay);
		window.addEventListener("focus", refresh);
		document.addEventListener("visibilitychange", refresh);
		return () => {
			window.clearTimeout(timer);
			window.removeEventListener("focus", refresh);
			document.removeEventListener("visibilitychange", refresh);
		};
	}, [active, now, wakeAt]);
	return { now, status, active };
}

export function ScheduleAssistantBackground({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const { now, status, active } = useScheduleView(settings);
	const item = status.state === "between" ? (status.next?.entry ?? status.current?.entry) : status.current?.entry;
	const title = item ? nameFor(item, t) : t("scheduleAssistant.kind.break");
	const left = status.state === "between" && status.next ? t("scheduleAssistant.nextCompact", { name: title }) : title;
	const accent = item?.color || DEFAULT_COLORS[item?.kind ?? "break"];
	const right = active && status.deadline ? remaining(status.deadline, now) : "";
	const icon = iconFor(item)[0];
	useEffect(() => {
		setPluginActivity(
			SCHEDULE_ID,
			active
				? {
						active,
						priority: status.state === "running" ? 54 : 38,
						left,
						right,
						accent,
						icon,
						sideLabel: right ? `${title} · ${right}` : title,
					}
				: null,
		);
	}, [active, accent, icon, left, right, status.state, title]);
	useEffect(() => () => setPluginActivity(SCHEDULE_ID, null), []);
	return null;
}

export function ScheduleAssistantWidget({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const { now, status } = useScheduleView(settings);
	const current = status.current?.entry;
	const next = status.next?.entry;
	const title = current ? nameFor(current, t) : t(`scheduleAssistant.state.${status.state}`);
	const accent = current?.color || DEFAULT_COLORS[current?.kind ?? "break"];
	const PhaseIcon = current ? iconFor(current)[1] : status.state === "between" ? CoffeeIcon : GraduationCapIcon;
	const showingProgress = status.state === "between" || status.state === "running";
	return (
		<section className="flex min-h-full min-w-0 flex-col gap-3 text-text" data-no-drag>
			<header className="flex min-w-0 items-center justify-between gap-2">
				<h2 className="flex min-w-0 items-center gap-2 truncate text-xs font-semibold text-text-dim">
					<CalendarDaysIcon size={15} className="shrink-0" />
					{t("scheduleAssistant.title")}
				</h2>
				<LinkButton
					className="shrink-0 rounded-lg px-2 py-1 text-[11px]"
					onClick={() => {
						localStorage.setItem("settings_navigate", `/plugins/${SCHEDULE_ID}`);
						void command("open_settings");
					}}
				>
					{t("scheduleAssistant.openSettings")}
				</LinkButton>
			</header>
			<AnimatePresence initial={false} mode="wait">
				<motion.div
					key={current?.id ?? status.state}
					initial={{ opacity: 0, y: 3 }}
					animate={{ opacity: 1, y: 0 }}
					exit={{ opacity: 0, y: -2 }}
					transition={{ duration: 0.14 }}
					className="min-w-0 rounded-2xl border border-white/8 bg-white/5 px-3 py-3"
				>
					<div className="flex items-center justify-between gap-3">
						<div className="min-w-0">
							<div className="flex items-start gap-2">
								<PhaseIcon size={17} className="mt-0.5 shrink-0" style={{ color: accent }} />
								<div className="min-w-0 break-words text-base font-semibold leading-snug">{title}</div>
							</div>
							{current && (
								<p className="mt-1 break-words text-[11px] text-text-dim">
									{current.start} – {current.end}
									{current.room && ` · ${current.room}`}
								</p>
							)}
							{!current && status.state === "between" && next && (
								<p className="mt-1 break-words text-[11px] text-text-dim">
									{t("scheduleAssistant.nextCompact", { name: nameFor(next, t) })}
								</p>
							)}
						</div>
						{status.deadline !== undefined && (
							<div className="shrink-0 text-right">
								<div
									role="timer"
									className="text-lg font-semibold tabular-nums"
									style={{ color: current ? accent : DEFAULT_ACCENT }}
								>
									{remaining(status.deadline, now)}
								</div>
								<div className="text-[10px] text-text-dim">
									{t(
										next && (!current || status.state === "between")
											? "scheduleAssistant.untilStart"
											: "scheduleAssistant.untilEnd",
									)}
								</div>
							</div>
						)}
					</div>
					{showingProgress && (
						<progress
							value={Math.min(1, Math.max(0, status.progress))}
							max={1}
							aria-label={t("scheduleAssistant.progress")}
							className="mt-2.5 block h-1 w-full appearance-none overflow-hidden rounded-full bg-white/10 [&::-webkit-progress-bar]:bg-white/10 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-(--schedule-accent) [&::-webkit-progress-value]:transition-[width]"
							style={{ "--schedule-accent": accent } as React.CSSProperties}
						/>
					)}
				</motion.div>
			</AnimatePresence>
			{status.following.length > 0 && (
				<div className="min-w-0">
					<h3 className="mb-1.5 text-[11px] font-semibold text-text-dim">{t("scheduleAssistant.upcoming")}</h3>
					<ul className="space-y-1 text-xs">
						{status.following.map(({ entry }) => {
							const Icon = iconFor(entry)[1];
							return (
								<li key={entry.id} className="flex min-w-0 items-center gap-2 rounded-lg bg-white/5 px-2.5 py-1.5">
									<Icon size={13} className="shrink-0" style={{ color: entry.color || DEFAULT_COLORS[entry.kind] }} />
									<span className="shrink-0 tabular-nums text-text-dim">
										{entry.start} – {entry.end}
									</span>
									<span className="min-w-0 flex-1 truncate" title={nameFor(entry, t)}>
										{nameFor(entry, t)}
									</span>
									{entry.room && (
										<span className="max-w-24 truncate text-text-faint" title={entry.room}>
											{entry.room}
										</span>
									)}
								</li>
							);
						})}
					</ul>
				</div>
			)}
		</section>
	);
}
