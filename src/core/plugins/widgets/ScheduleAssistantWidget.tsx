import {
	BookOpenIcon,
	CalculatorIcon,
	CalendarDaysIcon,
	ClipboardCheckIcon,
	CoffeeIcon,
	ComputerIcon,
	DumbbellIcon,
	FlaskConicalIcon,
	GraduationCapIcon,
	LandmarkIcon,
	MoonIcon,
	PaletteIcon,
	SparklesIcon,
	TrendingUpIcon,
	UtensilsIcon,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Marquee } from "../../../components/Marquee";
import { LinkButton } from "../../../components/ui/button";
import { command } from "../../bridge";
import { type Translate, useT } from "../../i18n";
import { createStore, useIsland } from "../../island";
import { setPluginActivity } from "../activity";
import {
	avatarEntry,
	courseBoundaries,
	DEFAULT_ACCENT,
	DEFAULT_COLORS,
	type IconChoice,
	imageFor,
	type Kind,
	MULTITASK_KEY,
	NOTICE_MS,
	readSchedule,
	remaining,
	SCHEDULE_ID,
	SCHEDULE_KEY,
	type ScheduleEntry,
	SHOW_AVATAR_KEY,
	scheduleDisplayMode,
	scheduleIconImage,
	scheduleStatus,
	TEACHERS_KEY,
	USE_TEACHER_AVATAR_AS_ICON_KEY,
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

const activeCourseNotice = createStore<ReturnType<typeof courseBoundaries>[number] | undefined>(undefined);

function useCourseNotice(schedule: ReturnType<typeof readSchedule>, enabled: boolean) {
	const [notice, setNotice] = useState<ReturnType<typeof courseBoundaries>[number]>();
	const shown = useRef<{ key: string; until: number } | undefined>(undefined);
	useEffect(() => {
		if (!enabled) {
			shown.current = undefined;
			setNotice(undefined);
			return;
		}
		let timer: number | undefined;
		const storageKey = "island_schedule_last_reminder";
		const tick = () => {
			window.clearTimeout(timer);
			const date = new Date();
			const now = date.getTime();
			const boundaries = courseBoundaries(schedule, date);
			const due = boundaries.find((event) => event.at <= now && now - event.at < NOTICE_MS);
			if (due) {
				let duplicate = due.key === shown.current?.key;
				try {
					duplicate ||= localStorage.getItem(storageKey) === due.key;
					if (!duplicate) localStorage.setItem(storageKey, due.key);
				} catch {
					/* The in-memory key still prevents duplicates in this session. */
				}
				if (!duplicate) {
					shown.current = { key: due.key, until: now + NOTICE_MS };
					setNotice(due);
				}
			}
			const until = shown.current?.until ?? 0;
			if (now >= until) setNotice(undefined);
			const next = boundaries.find(({ at }) => at > now)?.at;
			const wait = Math.min(30_000, (next ?? Infinity) - now, until > now ? until - now : Infinity);
			timer = window.setTimeout(tick, Math.max(1, wait));
		};
		tick();
		window.addEventListener("focus", tick);
		document.addEventListener("visibilitychange", tick);
		return () => {
			window.clearTimeout(timer);
			window.removeEventListener("focus", tick);
			document.removeEventListener("visibilitychange", tick);
		};
	}, [enabled, schedule]);
	return useMemo(
		() =>
			enabled && notice
				? courseBoundaries(schedule, new Date(notice.at)).find(({ key }) => key === notice.key)
				: undefined,
		[enabled, notice, schedule],
	);
}

function useScheduleView(settings: Record<string, unknown>) {
	const raw = settings[SCHEDULE_KEY];
	const teachers = settings[TEACHERS_KEY];
	const schedule = useMemo(() => readSchedule(raw, teachers), [raw, teachers]);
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
	return { now, status, active, schedule };
}

export function ScheduleAssistantBackground({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const { now, status, active, schedule } = useScheduleView(settings);
	const multiTask = settings[MULTITASK_KEY] !== false;
	const notice = useCourseNotice(schedule, true);
	useEffect(() => {
		activeCourseNotice.set(notice);
		return () => activeCourseNotice.set(undefined);
	}, [notice]);
	const item = status.state === "between" ? (status.next?.entry ?? status.current?.entry) : status.current?.entry;
	const useTeacherIcon = settings[USE_TEACHER_AVATAR_AS_ICON_KEY] === true;
	const scheduleIcon = scheduleIconImage(avatarEntry(status), settings, useTeacherIcon);
	const title = item ? nameFor(item, t) : t("scheduleAssistant.kind.break");
	const left = status.state === "between" && status.next ? t("scheduleAssistant.nextCompact", { name: title }) : title;
	const accent = item?.color || DEFAULT_COLORS[item?.kind ?? "break"];
	const right = active && status.deadline ? remaining(status.deadline, now) : "";
	const icon = scheduleIcon ?? iconFor(item)[0];
	const displayMode = scheduleDisplayMode(multiTask, active, Boolean(notice));
	useEffect(() => {
		setPluginActivity(
			SCHEDULE_ID,
			displayMode === "reminder" && notice
				? { activityKey: notice.key, peekDuration: NOTICE_MS }
				: displayMode === "activity"
					? {
							active,
							priority: status.state === "running" ? 54 : 38,
							left,
							right,
							accent,
							icon,
							useActivityIconInTabs: useTeacherIcon,
							swipeActivityKey: item ? `${item.id}:${status.state}` : undefined,
							sideLabel: right ? `${title} · ${right}` : title,
						}
					: null,
		);
	}, [active, accent, displayMode, icon, item, left, notice, right, status.state, title, useTeacherIcon]);
	useEffect(() => () => setPluginActivity(SCHEDULE_ID, null), []);
	return null;
}

export function ScheduleAssistantWidget({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const { now, status } = useScheduleView(settings);
	const { mode } = useIsland();
	const notice = activeCourseNotice.use();
	const reminder = mode === "peek" ? notice : undefined;
	const portrait = settings[SHOW_AVATAR_KEY] === true ? avatarEntry(status) : undefined;
	const useTeacherIcon = settings[USE_TEACHER_AVATAR_AS_ICON_KEY] === true;
	const current = status.current?.entry;
	const next = status.next?.entry;
	const iconEntry = avatarEntry(status);
	const scheduleIcon = scheduleIconImage(iconEntry, settings, useTeacherIcon);
	const title = current ? nameFor(current, t) : t(`scheduleAssistant.state.${status.state}`);
	const accent = current?.color || DEFAULT_COLORS[current?.kind ?? "break"];
	const PhaseIcon =
		useTeacherIcon && iconEntry
			? iconFor(iconEntry)[1]
			: current
				? iconFor(current)[1]
				: status.state === "between"
					? CoffeeIcon
					: GraduationCapIcon;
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
			{reminder && <CourseReminder notice={reminder} t={t} now={now} settings={settings} />}
			{!reminder && (
				<div className="flex min-w-0 flex-wrap items-end gap-4">
					<div className="min-w-0 flex-[1_1_180px] space-y-3">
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
											<AnimatePresence initial={false} mode="wait">
												<motion.span
													key={scheduleIcon ?? `${iconEntry?.id ?? status.state}:${PhaseIcon.displayName ?? "course"}`}
													className="mt-0.5 grid size-5 shrink-0 place-items-center"
													initial={{ opacity: 0, scale: 0.88 }}
													animate={{ opacity: 1, scale: 1 }}
													exit={{ opacity: 0, scale: 0.88 }}
													transition={{ duration: 0.16 }}
												>
													{scheduleIcon ? (
														<img
															src={scheduleIcon}
															alt=""
															draggable={false}
															className="size-full rounded-full object-cover"
														/>
													) : (
														<PhaseIcon size={17} style={{ color: accent }} />
													)}
												</motion.span>
											</AnimatePresence>
											<Marquee text={title} className="min-w-0 flex-1 text-base font-semibold leading-snug" />
										</div>
										{current && (
											<div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1 text-[11px] text-text-dim">
												<span className="shrink-0 tabular-nums">
													{current.start} – {current.end}
												</span>
												{current.room && <span className="max-w-24 shrink-0 truncate">· {current.room}</span>}
												{current.teacher && (
													<Marquee text={current.teacher} className="min-w-0 flex-1 text-[11px] text-text-dim" />
												)}
											</div>
										)}
										{!current && status.state === "between" && next && (
											<Marquee
												text={t("scheduleAssistant.nextCompact", { name: nameFor(next, t) })}
												className="mt-1 min-w-0 text-[11px] text-text-dim"
											/>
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
										const image = scheduleIconImage(entry, settings, useTeacherIcon);
										return (
											<li
												key={entry.id}
												className="flex min-w-0 items-center gap-2 rounded-lg bg-white/5 px-2.5 py-1.5"
											>
												{image ? (
													<img
														src={image}
														alt=""
														draggable={false}
														className="size-3.5 shrink-0 rounded-full object-cover"
													/>
												) : (
													<Icon
														size={13}
														className="shrink-0"
														style={{ color: entry.color || DEFAULT_COLORS[entry.kind] }}
													/>
												)}
												<span className="shrink-0 tabular-nums text-text-dim">
													{entry.start} – {entry.end}
												</span>
												<Marquee text={nameFor(entry, t)} className="min-w-0 flex-1 text-xs" />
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
					</div>
					<AnimatePresence mode="wait" initial={false}>
						{portrait && (
							<motion.div
								key={portrait.teacher || portrait.name}
								className="ml-auto mb-3 flex w-23 shrink-0 flex-col items-center gap-1.5 pb-0.5 text-center"
								initial={{ opacity: 0 }}
								animate={{ opacity: 1 }}
								exit={{ opacity: 0 }}
								transition={{ duration: 0.18 }}
							>
								<CoursePortrait entry={portrait} source={imageFor(portrait, settings)} />
								<Marquee
									text={portrait.teacher || nameFor(portrait, t)}
									className="max-w-full min-w-0 text-xs text-text-dim"
								/>
							</motion.div>
						)}
					</AnimatePresence>
				</div>
			)}
		</section>
	);
}

function CoursePortrait({ entry, source, size = "size-17" }: { entry: ScheduleEntry; source?: string; size?: string }) {
	const name = entry.name.toLowerCase();
	const Icon = /计算机|电脑|编程|computer|coding/.test(name)
		? ComputerIcon
		: /数学|math|calculus/.test(name)
			? CalculatorIcon
			: /历史|history/.test(name)
				? LandmarkIcon
				: /商业|理财|经济|business|finance|economics/.test(name)
					? TrendingUpIcon
					: /体育|sport|physical education/.test(name)
						? DumbbellIcon
						: iconFor(entry)[1];
	return source ? (
		<img className={`${size} rounded-full object-cover`} src={source} alt="" draggable={false} />
	) : (
		<div
			className={`grid ${size} place-items-center rounded-full bg-current/8`}
			style={{ color: entry.color || DEFAULT_COLORS[entry.kind] }}
		>
			<Icon size={30} strokeWidth={1.5} />
		</div>
	);
}

function CourseReminder({
	notice,
	t,
	now,
	settings,
}: {
	notice: ReturnType<typeof courseBoundaries>[number];
	t: Translate;
	now: Date;
	settings: Record<string, unknown>;
}) {
	const { starting, ending, next } = notice;
	const featured = starting ?? next ?? ending;
	const showPortrait = settings[SHOW_AVATAR_KEY] === true;
	const useTeacherIcon = settings[USE_TEACHER_AVATAR_AS_ICON_KEY] === true;
	const source = featured
		? showPortrait
			? imageFor(featured, settings)
			: scheduleIconImage(featured, settings, useTeacherIcon)
		: undefined;
	const title =
		starting && ending
			? "scheduleAssistant.reminder.change"
			: starting
				? "scheduleAssistant.reminder.start"
				: "scheduleAssistant.reminder.end";
	let nextCountdown = "";
	if (next && !starting) {
		const nextTime = new Date(notice.at);
		const [hours, minutes] = next.start.split(":").map(Number);
		nextTime.setHours(hours, minutes, 0, 0);
		nextCountdown = remaining(nextTime.getTime(), now);
	}
	return (
		<div role="status" className="flex items-center gap-3 rounded-2xl bg-indigo-400/12 px-3 py-2.5">
			{featured && (showPortrait || useTeacherIcon) && (
				<CoursePortrait entry={featured} source={source} size="size-12" />
			)}
			<div className="min-w-0 flex-1">
				<p className="text-[11px] font-semibold text-indigo-200">{t(title)}</p>
				{ending && starting && (
					<p className="text-xs text-text-dim">{t("scheduleAssistant.reminder.ended", { name: nameFor(ending, t) })}</p>
				)}
				{starting ? (
					<>
						<Marquee text={nameFor(starting, t)} className="text-sm font-semibold" />
						<div className="flex min-w-0 flex-wrap items-center gap-x-1 text-xs text-text-dim">
							<span className="shrink-0 tabular-nums">
								{starting.start} – {starting.end}
							</span>
							{starting.teacher && <Marquee text={starting.teacher} className="min-w-0 flex-1 text-xs text-text-dim" />}
						</div>
					</>
				) : (
					<Marquee
						text={`${ending ? nameFor(ending, t) : ""}${next ? ` · ${t("scheduleAssistant.nextCompact", { name: nameFor(next, t) })} · ${next.start} · ${nextCountdown}` : ` · ${t("scheduleAssistant.reminder.finished")}`}${next?.teacher ? ` · ${next.teacher}` : ""}`}
						className="text-sm"
					/>
				)}
			</div>
		</div>
	);
}
