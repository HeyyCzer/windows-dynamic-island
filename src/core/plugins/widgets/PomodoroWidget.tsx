import { CoffeeIcon, PauseIcon, PlayIcon, RotateCcwIcon, SkipForwardIcon, TimerIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { useLocale, useT } from "../../../core/i18n";
import { type PomodoroMode, usePomodoroLive } from "../pluginActivityStore";

function fromRound(completed: number, total: number, mode: PomodoroMode) {
	const cycle = Math.max(1, Math.min(12, total || 4));
	return mode === "longBreak" ? cycle : completed % cycle;
}

export function PomodoroWidget({ settings }: { settings: Record<string, unknown> }) {
	const t = useT(),
		pomodoro = usePomodoroLive();
	const locale = useLocale();
	const formatHours = (seconds: number) =>
		t("pluginQuality.workedTime", { h: Math.floor(seconds / 3600), m: Math.floor((seconds % 3600) / 60) });
	const workMinutes = Number(settings.workDuration ?? 25),
		breakMinutes = Number(settings.breakDuration ?? 5);
	const longBreakMinutes = Number(settings.longBreakDuration ?? 15),
		roundTarget = Number(settings.longBreakEvery ?? 4);
	const autoStart = Boolean(settings.autoStartBreak ?? true);
	const [taskInput, setTaskInput] = useState(pomodoro.task);
	useEffect(() => {
		pomodoro.setDurations(
			workMinutes,
			breakMinutes,
			longBreakMinutes,
			roundTarget,
			autoStart,
			settings.soundEnabled !== false,
			settings.notificationEnabled !== false,
			Number(settings.volume ?? 65),
			String(settings.soundTone ?? "classic"),
		);
	}, [
		workMinutes,
		breakMinutes,
		longBreakMinutes,
		roundTarget,
		autoStart,
		settings.soundEnabled,
		settings.notificationEnabled,
		settings.volume,
		settings.soundTone,
		pomodoro.setDurations,
	]);
	useEffect(() => setTaskInput(pomodoro.task), [pomodoro.task]);
	const isWork = pomodoro.mode === "work",
		color = isWork ? "#f87171" : "#34d399";
	const modes: PomodoroMode[] = ["work", "break", "longBreak"];
	const updateTask = () => pomodoro.setTask(taskInput);
	return (
		<div className="flex h-full min-h-0 flex-col justify-between gap-2 px-4 py-3 text-text select-none">
			<div className="flex min-w-0 items-center justify-between gap-3">
				<div className="flex min-w-0 items-center gap-2">
					<motion.div
						key={pomodoro.mode}
						initial={{ scale: 0.85, rotate: -12, opacity: 0 }}
						animate={{ scale: 1, rotate: 0, opacity: 1 }}
						transition={{ type: "spring", stiffness: 450, damping: 25 }}
						className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${isWork ? "bg-red-500/18 text-red-400" : "bg-emerald-500/18 text-emerald-400"}`}
					>
						{isWork ? <TimerIcon size={19} /> : <CoffeeIcon size={19} />}
					</motion.div>
					<div className="flex min-w-0 flex-col gap-1">
						<div className="flex items-center gap-2">
							<span className="text-xs font-semibold">
								{t(`marketplace.widgets.pomodoro.${pomodoro.mode === "work" ? "focus" : "break"}`)}
								{pomodoro.mode === "longBreak" ? ` · ${t("marketplace.widgets.pomodoro.longBreak")}` : ""}
							</span>
							{pomodoro.isRunning && (
								<span className="size-1.5 rounded-full animate-pulse" style={{ backgroundColor: color }} />
							)}
						</div>
						<input
							aria-label={t("marketplace.widgets.pomodoro.task")}
							value={taskInput}
							maxLength={100}
							onBlur={updateTask}
							onChange={(event) => setTaskInput(event.target.value)}
							onKeyDown={(event) => {
								if (event.key === "Enter" && !event.nativeEvent.isComposing) {
									updateTask();
									(event.currentTarget as HTMLInputElement).blur();
								}
							}}
							placeholder={t("marketplace.widgets.pomodoro.taskPlaceholder")}
							className="w-44 max-w-full rounded-md border border-white/8 bg-white/5 px-2 py-1 text-[11px] text-text placeholder:text-text-faint"
						/>
					</div>
				</div>
				<div className="flex shrink-0 items-center gap-1">
					{modes.map((mode) => (
						<button
							key={mode}
							type="button"
							onClick={() => pomodoro.switchMode(mode)}
							className={`rounded-full px-2 py-1 text-[10px] ${pomodoro.mode === mode ? "bg-white/14 font-semibold text-text" : "text-text-faint hover:bg-white/8 hover:text-text"}`}
						>
							{t(
								`marketplace.widgets.pomodoro.${mode === "work" ? "focus" : mode === "longBreak" ? "longBreak" : "shortBreak"}`,
							)}
						</button>
					))}
				</div>
			</div>
			<div className="flex min-h-0 items-center justify-between gap-3">
				<div className="flex min-w-0 flex-col gap-1.5">
					<div className="flex items-center gap-2 text-[10px] text-text-dim">
						<span>
							{t("marketplace.widgets.pomodoro.rounds")}:{" "}
							{fromRound(pomodoro.completedRounds, roundTarget, pomodoro.mode)} / {roundTarget}
						</span>
						<span>·</span>
						<span>
							{autoStart ? t("marketplace.widgets.pomodoro.autoNext") : t("marketplace.widgets.pomodoro.manualNext")}
						</span>
					</div>
					<div className="flex items-center gap-3 text-[10px] text-text-faint">
						<span>
							{t("marketplace.widgets.pomodoro.today")}: {formatHours(pomodoro.totals.day)}
						</span>
						<span>
							{t("marketplace.widgets.pomodoro.week")}: {formatHours(pomodoro.totals.week)}
						</span>
						<span>
							{t("marketplace.widgets.pomodoro.month")}: {formatHours(pomodoro.totals.month)}
						</span>
					</div>
					<div className="h-1.5 w-48 max-w-full overflow-hidden rounded-full bg-white/10">
						<motion.div
							className="h-full origin-left rounded-full"
							style={{ backgroundColor: color }}
							animate={{ scaleX: Math.max(0.01, pomodoro.progressPercent / 100) }}
							transition={{ type: "spring", stiffness: 140, damping: 22 }}
						/>
					</div>
					{pomodoro.history.length > 0 && (
						<details className="max-w-64 text-[10px] text-text-faint">
							<summary className="cursor-pointer">
								{t("marketplace.widgets.pomodoro.history")} · {pomodoro.history.length}
							</summary>
							<div className="mt-1 max-h-16 overflow-auto">
								{pomodoro.history
									.slice(-5)
									.reverse()
									.map((entry) => (
										<div key={`${entry.startedAt}-${entry.rounds}`} className="truncate">
											{new Date(entry.startedAt).toLocaleString(locale)} ·{" "}
											{entry.task || t("marketplace.widgets.pomodoro.focus")} · {formatHours(entry.durationSeconds)}
										</div>
									))}
							</div>
						</details>
					)}
				</div>
				<div className="flex shrink-0 items-center gap-2">
					<div className="flex flex-col items-end gap-1">
						<div className="font-mono text-[30px]/[1] font-bold tracking-tight tabular-nums">
							{pomodoro.formattedTime}
						</div>
						<div className="flex items-center gap-1">
							<button
								type="button"
								onClick={() => pomodoro.adjustTime(-60)}
								className="rounded bg-white/8 px-1.5 py-0.5 text-[10px] text-text-dim"
							>
								−1m
							</button>
							<button
								type="button"
								onClick={() => pomodoro.adjustTime(60)}
								className="rounded bg-white/8 px-1.5 py-0.5 text-[10px] text-text-dim"
							>
								+1m
							</button>
							<span className="text-[10px] text-text-faint">{t("marketplace.widgets.pomodoro.remaining")}</span>
						</div>
					</div>
					<motion.button
						type="button"
						whileHover={{ scale: 1.04 }}
						whileTap={{ scale: 0.92 }}
						onClick={() => (pomodoro.isRunning ? pomodoro.pause() : pomodoro.start())}
						className={`flex h-9 w-24 items-center justify-center gap-1.5 rounded-full text-[11px] font-semibold text-white ${pomodoro.isRunning ? "bg-white/15" : isWork ? "bg-red-500" : "bg-emerald-500"}`}
					>
						<AnimatePresence mode="popLayout" initial={false}>
							<motion.span
								key={pomodoro.isRunning ? "pause" : "play"}
								initial={{ scale: 0.5, opacity: 0 }}
								animate={{ scale: 1, opacity: 1 }}
								exit={{ scale: 0.5, opacity: 0 }}
								className="grid"
							>
								{pomodoro.isRunning ? (
									<PauseIcon size={13} className="fill-white" />
								) : (
									<PlayIcon size={13} className="fill-white" />
								)}
							</motion.span>
						</AnimatePresence>
						<span>
							{pomodoro.isRunning ? t("marketplace.widgets.pomodoro.pause") : t("marketplace.widgets.pomodoro.start")}
						</span>
					</motion.button>
					<button
						type="button"
						onClick={pomodoro.skip}
						title={t("marketplace.widgets.pomodoro.skip")}
						className="flex size-8 items-center justify-center rounded-full bg-white/8 text-text-dim hover:bg-white/16"
					>
						<SkipForwardIcon size={14} />
					</button>
					<button
						type="button"
						onClick={pomodoro.reset}
						title={t("marketplace.widgets.pomodoro.reset")}
						className="flex size-8 items-center justify-center rounded-full bg-white/8 text-text-dim hover:bg-white/16"
					>
						<RotateCcwIcon size={14} />
					</button>
				</div>
			</div>
		</div>
	);
}
