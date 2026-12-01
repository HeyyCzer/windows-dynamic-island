import { useEffect, useMemo, useState } from "react";
import { languageSetting, resolveLocale, translator, useT } from "../../i18n";
import { useIsland } from "../../island";
import { getSetting } from "../../settings";

import { timerClockTarget } from "./timerClock";

type TimerMode = "countdown" | "stopwatch" | "clock";
interface TimerEntry {
	id: string;
	name: string;
	mode: TimerMode;
	durationSeconds: number;
	remainingSeconds: number;
	startedAt: number | null;
	endAt: number | null;
	running: boolean;
	completed: boolean;
	hasStarted: boolean;
	lastCompletedAt: number | null;
	clockTime?: string;
	countdownSeconds?: number;
	durationDraft?: Partial<Record<"hours" | "minutes" | "seconds", string>>;
}
interface TimerState {
	timers: TimerEntry[];
	selectedId: string;
}
const STORAGE_KEY = "island_timer_state";
const DEFAULT_DURATION = 10 * 60;
const createTimer = (name = "", durationSeconds = DEFAULT_DURATION, mode: TimerMode = "countdown"): TimerEntry => ({
	id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
	name,
	mode,
	durationSeconds,
	remainingSeconds: durationSeconds,
	startedAt: null,
	endAt: null,
	running: false,
	completed: false,
	hasStarted: false,
	lastCompletedAt: null,
});
function loadState(): TimerState {
	try {
		const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null") as
			| TimerState
			| (Partial<TimerEntry> & { mode?: TimerMode })
			| null;
		if (saved && "timers" in saved && Array.isArray(saved.timers)) {
			const timers = saved.timers;
			return {
				timers: timers.length ? timers : [createTimer()],
				selectedId: timers.some((timer) => timer.id === saved.selectedId) ? saved.selectedId : (timers[0]?.id ?? ""),
			};
		}
		// Migrate the original single-timer format without losing a running countdown.
		if (saved && "durationSeconds" in saved) {
			const old = saved as Partial<TimerEntry> & { mode?: TimerMode; endAt?: number | null };
			const remainingSeconds =
				old.running && old.endAt
					? Math.max(0, Math.ceil((old.endAt - Date.now()) / 1000))
					: (old.remainingSeconds ?? old.durationSeconds ?? DEFAULT_DURATION);
			const timer = {
				...createTimer("Timer", old.durationSeconds ?? DEFAULT_DURATION, old.mode === "clock" ? "clock" : "countdown"),
				...old,
				id: "migrated-timer",
				remainingSeconds,
				running: Boolean(old.running && (old.mode === "stopwatch" || old.endAt)),
				completed: Boolean(old.completed),
				hasStarted: Boolean(
					old.running || old.completed || remainingSeconds !== (old.durationSeconds ?? DEFAULT_DURATION),
				),
			} as TimerEntry;
			return { timers: [timer], selectedId: timer.id };
		}
	} catch {
		/* use a fresh timer */
	}
	const timer = createTimer();
	return { timers: [timer], selectedId: timer.id };
}
let state = loadState();
const listeners = new Set<() => void>();
let soundContext: AudioContext | null = null;
let timerPreferences = {
	defaultDurationSeconds: DEFAULT_DURATION,
	soundEnabled: true,
	notificationEnabled: true,
	volume: 0.65,
	soundTone: "classic",
};
const pluginSdk = (
	globalThis as typeof globalThis & {
		__ISLAND_PLUGIN_SDK__?: { setPluginActivity: (id: string, value: Record<string, unknown> | null) => void };
	}
).__ISLAND_PLUGIN_SDK__;
function publish(persist = true) {
	if (persist)
		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
		} catch {
			/* in-memory timer remains available */
		}
	for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}
function useTimerState() {
	const [, refresh] = useState(0);
	useEffect(() => subscribe(() => refresh((value) => value + 1)), []);
	return state;
}
function formatTime(seconds: number) {
	const safe = Math.max(0, Math.floor(seconds));
	const hours = Math.floor(safe / 3600),
		minutes = Math.floor((safe % 3600) / 60),
		remainder = safe % 60;
	return hours > 0
		? `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`
		: `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}
function alarm(timer: TimerEntry) {
	const key = `island_timer_last_alarm_${timer.id}`;
	const deadline = String(timer.endAt);
	try {
		if (
			localStorage.getItem(key) === deadline ||
			localStorage.getItem(`island_timer_alarm_${timer.name}_${timer.endAt}`)
		)
			return;
		localStorage.setItem(key, deadline);
	} catch {
		/* alarm still runs without storage */
	}
	const volume = timerPreferences.volume * 0.28,
		soundEnabled = timerPreferences.soundEnabled,
		notificationsEnabled = timerPreferences.notificationEnabled;
	if (soundEnabled)
		try {
			const context = soundContext ?? new AudioContext();
			soundContext = context;
			void context.resume();
			for (let i = 0; i < 3; i++) {
				const oscillator = context.createOscillator(),
					gain = context.createGain(),
					at = context.currentTime + i * 0.42;
				const tone = timerPreferences.soundTone;
				oscillator.frequency.value =
					tone === "soft" ? (i === 1 ? 660 : 440) : tone === "bright" ? (i === 1 ? 1046 : 880) : i === 1 ? 880 : 660;
				gain.gain.setValueAtTime(0.0001, at);
				gain.gain.exponentialRampToValueAtTime(Math.max(0.005, Math.min(0.5, volume)), at + 0.025);
				gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
				oscillator.connect(gain);
				gain.connect(context.destination);
				oscillator.start(at);
				oscillator.stop(at + 0.32);
			}
		} catch {
			/* notifications still work if audio is unavailable */
		}
	if (notificationsEnabled && typeof Notification !== "undefined" && Notification.permission === "granted") {
		const t = translator(resolveLocale(getSetting?.(languageSetting) ?? languageSetting.default));
		try {
			new Notification(t("pluginQuality.timerDone"), {
				body: t("pluginQuality.timerDoneBody", { name: timer.name || t("marketplace.widgets.timer.countdownMode") }),
				tag: key,
			});
		} catch {
			/* The timer completes even if the operating system rejects the notification. */
		}
	}
}
function patchTimer(id: string, change: Partial<TimerEntry>) {
	state = { ...state, timers: state.timers.map((timer) => (timer.id === id ? { ...timer, ...change } : timer)) };
	publish();
}
function startTimer(timer: TimerEntry) {
	if (timer.running) return;
	if (timer.mode !== "stopwatch" && typeof Notification !== "undefined" && Notification.permission === "default")
		void Notification.requestPermission();
	if (typeof AudioContext !== "undefined") {
		try {
			soundContext ??= new AudioContext();
			void soundContext.resume();
		} catch {
			/* sound can remain disabled by the host */
		}
	}
	if (timer.mode === "stopwatch")
		patchTimer(timer.id, {
			running: true,
			completed: false,
			hasStarted: true,
			startedAt: Date.now() - timer.remainingSeconds * 1000,
		});
	else {
		const now = Date.now();
		const target =
			timer.mode === "clock"
				? !timer.hasStarted || timer.completed
					? timerClockTarget(timer.clockTime, now)
					: (timer.endAt ?? undefined)
				: undefined;
		const remainingSeconds = target
			? Math.max(0, Math.ceil((target - now) / 1000))
			: Math.max(1, timer.completed ? timer.durationSeconds : timer.remainingSeconds);
		patchTimer(timer.id, {
			endAt: target ?? now + remainingSeconds * 1000,
			durationSeconds: target ? remainingSeconds : timer.durationSeconds,
			clockTime: timer.clockTime,
			countdownSeconds: timer.mode === "countdown" ? timer.durationSeconds : timer.countdownSeconds,
			durationDraft: timer.mode === "countdown" ? undefined : timer.durationDraft,
			remainingSeconds,
			running: true,
			completed: false,
			hasStarted: true,
		});
	}
}
function pauseTimer(timer: TimerEntry) {
	const remainingSeconds =
		timer.mode === "stopwatch"
			? Math.floor((Date.now() - (timer.startedAt ?? Date.now())) / 1000)
			: timer.endAt
				? Math.max(0, Math.ceil((timer.endAt - Date.now()) / 1000))
				: timer.remainingSeconds;
	if (timer.mode === "clock") {
		// Keep the configured wall-clock deadline when resuming a paused clock timer.
		patchTimer(timer.id, { running: false, startedAt: null, remainingSeconds, hasStarted: true });
	} else patchTimer(timer.id, { running: false, startedAt: null, endAt: null, remainingSeconds, hasStarted: true });
}
function resetTimer(timer: TimerEntry) {
	patchTimer(timer.id, {
		remainingSeconds: timer.durationSeconds,
		startedAt: null,
		endAt: null,
		running: false,
		completed: false,
		hasStarted: false,
	});
}
function setDuration(id: string, seconds: number) {
	if (!Number.isFinite(seconds)) return;
	const durationSeconds = Math.max(1, Math.min(99 * 3600 + 59 * 60 + 59, Math.floor(seconds)));
	patchTimer(id, {
		mode: "countdown",
		durationDraft: undefined,
		countdownSeconds: durationSeconds,
		durationSeconds,
		remainingSeconds: durationSeconds,
		startedAt: null,
		endAt: null,
		running: false,
		completed: false,
		hasStarted: false,
	});
}
function adjustTimer(timer: TimerEntry, deltaSeconds: number) {
	if (timer.mode === "stopwatch") {
		const remainingSeconds = Math.max(0, timer.remainingSeconds + deltaSeconds);
		patchTimer(timer.id, {
			remainingSeconds,
			startedAt: timer.running ? Date.now() - remainingSeconds * 1000 : null,
		});
		return;
	}
	const remaining =
		timer.running && timer.endAt ? Math.max(0, Math.ceil((timer.endAt - Date.now()) / 1000)) : timer.remainingSeconds;
	const remainingSeconds = Math.max(0, Math.min(99 * 3600 + 59 * 60 + 59, remaining + deltaSeconds));
	if (!timer.hasStarted && timer.mode === "countdown") {
		setDuration(timer.id, remainingSeconds);
		return;
	}
	patchTimer(timer.id, {
		remainingSeconds,
		endAt:
			timer.running || (timer.mode === "clock" && timer.hasStarted)
				? (timer.endAt ?? Date.now() + remaining * 1000) + (remainingSeconds - remaining) * 1000
				: null,
		hasStarted: timer.hasStarted || timer.running,
	});
}
function defaultTimerSeconds(settings: Record<string, unknown>) {
	const value = Number(settings.defaultDurationMinutes ?? 10);
	return Number.isFinite(value) ? Math.min(359999, Math.max(1, Math.round(value * 60))) : DEFAULT_DURATION;
}
function setTargetClock(id: string, clockTime: string) {
	const now = Date.now();
	const target = timerClockTarget(clockTime, now);
	if (target === undefined) return;
	const durationSeconds = Math.ceil((target - now) / 1000);
	patchTimer(id, {
		clockTime,
		durationSeconds,
		remainingSeconds: durationSeconds,
		endAt: null,
		startedAt: null,
		running: false,
		completed: false,
		hasStarted: false,
	});
}
export function TimerBackground({ settings = {} }: { settings?: Record<string, unknown> }) {
	const snapshot = useTimerState();
	const t = useT();
	useEffect(() => {
		timerPreferences = {
			defaultDurationSeconds: defaultTimerSeconds(settings),
			soundEnabled: settings.soundEnabled !== false,
			notificationEnabled: settings.notificationEnabled !== false,
			volume: Math.max(0, Math.min(1, Number(settings.volume ?? 65) / 100)),
			soundTone: String(settings.soundTone ?? "classic"),
		};
	}, [settings]);
	useEffect(() => {
		const onStorage = (event: StorageEvent) => {
			if (event.key === STORAGE_KEY && event.newValue) {
				state = loadState();
				for (const listener of listeners) listener();
			}
		};
		window.addEventListener("storage", onStorage);
		const interval = window.setInterval(() => {
			let changed = false;
			let completed = false;
			const timers = state.timers.map((timer) => {
				if (!timer.running) return timer;
				const remainingSeconds =
					timer.mode === "stopwatch"
						? Math.floor((Date.now() - (timer.startedAt ?? Date.now())) / 1000)
						: Math.max(0, Math.ceil(((timer.endAt ?? 0) - Date.now()) / 1000));
				if (timer.mode !== "stopwatch" && remainingSeconds === 0) {
					changed = true;
					completed = true;
					alarm(timer);
					return {
						...timer,
						running: false,
						endAt: null,
						remainingSeconds: 0,
						completed: true,
						lastCompletedAt: timer.endAt ?? Date.now(),
					};
				}
				if (remainingSeconds !== timer.remainingSeconds) {
					changed = true;
					return { ...timer, remainingSeconds };
				}
				return timer;
			});
			if (changed) {
				state = { ...state, timers };
				publish(completed);
			}
		}, 250);
		return () => {
			window.clearInterval(interval);
			window.removeEventListener("storage", onStorage);
		};
	}, []);
	useEffect(() => {
		const selected = snapshot.timers.find((item) => item.id === snapshot.selectedId);
		const timer =
			(selected?.running ? selected : snapshot.timers.find((item) => item.running)) ??
			snapshot.timers.find((item) => item.completed) ??
			null;
		pluginSdk?.setPluginActivity(
			"com.island.timer",
			timer
				? {
						active: true,
						swipeActivityKey: timer.id,
						priority: 86,
						left: `${timer.name || t(timer.mode === "stopwatch" ? "marketplace.widgets.timer.stopwatch" : "marketplace.widgets.timer.countdownMode")}${!timer.running && timer.hasStarted && !timer.completed ? " · ⏸" : ""}`,
						right: formatTime(timer.remainingSeconds),
						progress:
							timer.mode === "stopwatch"
								? undefined
								: Math.min(
										100,
										Math.max(0, Math.round(100 * (1 - timer.remainingSeconds / Math.max(1, timer.durationSeconds)))),
									),
						accent: timer.completed ? "#FBBF24" : "#A78BFA",
						activityKey: timer.completed
							? `timer-finished:${timer.id}:${timer.lastCompletedAt ?? "done"}`
							: timer.mode === "stopwatch"
								? undefined
								: `timer:${timer.id}`,
					}
				: null,
		);
	}, [snapshot, t]);
	return null;
}

const inputClass = "w-12 rounded-lg border border-white/10 bg-white/8 px-1.5 py-1.5 text-center text-xs text-text";
export function TimerWidget({ settings = {} }: { settings?: Record<string, unknown> }) {
	const t = useT(),
		snapshot = useTimerState();
	const { collapse } = useIsland();
	const defaultDuration = defaultTimerSeconds(settings);
	const current = snapshot.timers.find((timer) => timer.id === snapshot.selectedId) ?? snapshot.timers[0];
	const savedDuration =
		current?.countdownSeconds ?? (current?.mode === "countdown" ? current.durationSeconds : defaultDuration);
	const hours = current?.durationDraft?.hours ?? String(Math.floor(savedDuration / 3600));
	const minutes = current?.durationDraft?.minutes ?? String(Math.floor((savedDuration % 3600) / 60));
	const seconds = current?.durationDraft?.seconds ?? String(savedDuration % 60);
	const clock = new Date(current?.mode === "clock" && current.endAt ? current.endAt : Date.now() + 10 * 60_000);
	const clockTime =
		current?.clockTime ?? `${String(clock.getHours()).padStart(2, "0")}:${String(clock.getMinutes()).padStart(2, "0")}`;
	const activeTimers = useMemo(() => snapshot.timers.filter((timer) => timer.running), [snapshot]);
	if (!current) return null;
	const running = current.running;
	const editingLocked = running || (current.hasStarted && !current.completed);
	function addTimer(duration = defaultDuration) {
		const timer = createTimer("", duration);
		state = { timers: [...state.timers, timer], selectedId: timer.id };
		publish();
	}
	return (
		<div className="flex min-h-full flex-col justify-between gap-2 px-4 py-3 text-text" data-no-drag>
			<div className="flex min-w-0 items-center justify-between gap-2">
				<div className="flex min-w-0 items-center gap-2 overflow-x-auto">
					{snapshot.timers.map((timer, index) => (
						<button
							key={timer.id}
							type="button"
							onClick={() => {
								state = { ...state, selectedId: timer.id };
								publish();
							}}
							className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] ${current.id === timer.id ? "bg-violet-400/20 text-violet-200" : "bg-white/6 text-text-dim"}`}
						>
							{timer.name || t("pluginQuality.timerNumber", { n: index + 1 })}
							{timer.running ? ` · ${formatTime(timer.remainingSeconds)}` : ""}
						</button>
					))}
				</div>
				<button
					type="button"
					onClick={() => addTimer()}
					className="shrink-0 rounded-full bg-white/8 px-2.5 py-1 text-[11px] text-text hover:bg-white/14"
				>
					+ {t("marketplace.widgets.timer.add")}
				</button>
			</div>
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex min-w-0 flex-col gap-2">
					<div className="flex flex-wrap items-center gap-1.5">
						<input
							aria-label={t("marketplace.widgets.timer.name")}
							value={current.name}
							disabled={editingLocked}
							onChange={(event) => patchTimer(current.id, { name: event.target.value })}
							className="w-36 rounded-lg border border-white/10 bg-white/8 px-2 py-1.5 text-xs text-text disabled:opacity-60"
						/>
						{(["countdown", "stopwatch", "clock"] as const).map((mode) => (
							<button
								key={mode}
								type="button"
								disabled={editingLocked}
								onClick={() => {
									if (mode === current.mode || editingLocked) return;
									patchTimer(current.id, {
										mode,
										completed: false,
										countdownSeconds: savedDuration || defaultDuration,
										remainingSeconds: mode === "stopwatch" ? 0 : savedDuration || defaultDuration,
										durationSeconds: mode === "stopwatch" ? 0 : savedDuration || defaultDuration,
										startedAt: null,
										endAt: null,
										running: false,
										hasStarted: false,
									});
								}}
								className={`rounded-full px-2 py-1 text-[10px] ${current.mode === mode ? "bg-violet-400/20 text-violet-200" : "bg-white/6 text-text-dim"}`}
							>
								{t(`marketplace.widgets.timer.${mode === "countdown" ? "countdownMode" : mode}`)}
							</button>
						))}
					</div>
					{current.mode === "clock" ? (
						<label className="flex items-center gap-2 text-[11px] text-text-dim">
							{t("marketplace.widgets.timer.endAt")}
							<input
								aria-label={t("marketplace.widgets.timer.endAt")}
								type="time"
								value={clockTime}
								disabled={editingLocked}
								onChange={(event) => patchTimer(current.id, { clockTime: event.target.value })}
								className="rounded-lg border border-white/10 bg-white/8 px-2 py-1.5 text-xs text-text"
							/>
							<button
								type="button"
								disabled={editingLocked}
								onClick={() => {
									setTargetClock(current.id, clockTime);
								}}
								className="rounded-lg bg-white/10 px-2 py-1.5 text-xs disabled:opacity-40"
							>
								{t("marketplace.widgets.timer.set")}
							</button>
						</label>
					) : current.mode === "countdown" ? (
						<div className="flex items-center gap-1 text-[10px] text-text-dim">
							{[
								{ field: "hours", value: hours, max: 99, label: t("marketplace.widgets.timer.hours") },
								{ field: "minutes", value: minutes, max: 59, label: t("marketplace.widgets.timer.minutes") },
								{ field: "seconds", value: seconds, max: 59, label: t("marketplace.widgets.timer.seconds") },
							].map(({ field, value, max, label }) => (
								<label key={field} className="flex items-center gap-1">
									{label}
									<input
										aria-label={String(label)}
										type="number"
										min="0"
										max={Number(max)}
										value={String(value)}
										disabled={editingLocked}
										className={inputClass}
										onChange={(event) =>
											patchTimer(current.id, {
												durationDraft: { ...current.durationDraft, [field]: event.target.value },
											})
										}
									/>
								</label>
							))}
							<button
								type="button"
								disabled={editingLocked}
								onClick={() => setDuration(current.id, Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds))}
								className="rounded-lg bg-white/10 px-2 py-1.5 text-xs disabled:opacity-40"
							>
								{t("marketplace.widgets.timer.set")}
							</button>
						</div>
					) : (
						<div className="text-[11px] text-text-faint">{t("marketplace.widgets.timer.stopwatch")}</div>
					)}
					<div className="flex gap-1.5">
						{(current.mode === "countdown" ? [15, 30, 60, 5 * 60, 10 * 60, 25 * 60] : []).map((preset) => (
							<button
								key={preset}
								type="button"
								disabled={editingLocked}
								onClick={() => setDuration(current.id, preset)}
								className="rounded-full bg-white/6 px-2 py-1 text-[10px] text-text-dim disabled:opacity-40"
							>
								{formatTime(preset)}
							</button>
						))}
					</div>
				</div>
				<div className="flex shrink-0 flex-col items-end gap-2">
					<div className="flex items-center gap-1.5">
						<button
							type="button"
							onClick={() => adjustTimer(current, -60)}
							disabled={current.completed}
							className="rounded-full bg-white/8 px-2 py-1 text-[10px] text-text-dim disabled:opacity-40"
						>
							−1m
						</button>
						<div
							className={`font-mono text-3xl font-semibold tabular-nums ${current.completed ? "text-amber-300" : "text-text"}`}
						>
							{formatTime(current.remainingSeconds)}
						</div>
						<button
							type="button"
							onClick={() => adjustTimer(current, 60)}
							disabled={current.completed}
							className="rounded-full bg-white/8 px-2 py-1 text-[10px] text-text-dim disabled:opacity-40"
						>
							+1m
						</button>
					</div>
					<div className="flex gap-1.5">
						<button
							type="button"
							onClick={() => {
								if (running) return pauseTimer(current);
								if (current.mode === "stopwatch") {
									startTimer(current);
									collapse();
									return;
								}
								if (current.mode === "clock" && (!current.hasStarted || current.completed)) {
									if (!timerClockTarget(clockTime, Date.now())) return;
									startTimer({ ...current, clockTime });
								} else if (current.mode === "countdown" && (!current.hasStarted || current.completed)) {
									const duration = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
									if (!Number.isFinite(duration)) return;
									const durationSeconds = Math.min(359999, Math.max(1, Math.floor(duration)));
									startTimer({ ...current, durationSeconds, remainingSeconds: durationSeconds });
								} else startTimer(current);
							}}
							className="rounded-full bg-violet-400/20 px-3 py-1.5 text-xs font-semibold text-violet-100"
						>
							{running
								? t("marketplace.widgets.timer.pause")
								: current.completed
									? t("marketplace.widgets.timer.restart")
									: t("marketplace.widgets.timer.start")}
						</button>
						<button
							type="button"
							onClick={() => resetTimer(current)}
							className="rounded-full bg-white/8 px-3 py-1.5 text-xs text-text-dim"
						>
							{t("marketplace.widgets.timer.reset")}
						</button>
						{snapshot.timers.length > 1 && (
							<button
								type="button"
								aria-label={t("marketplace.widgets.timer.remove")}
								onClick={() => {
									state = {
										timers: state.timers.filter((timer) => timer.id !== current.id),
										selectedId: state.timers.find((timer) => timer.id !== current.id)?.id ?? "",
									};
									publish();
								}}
								className="rounded-full bg-white/8 px-2.5 py-1.5 text-xs text-text-dim"
							>
								×
							</button>
						)}
					</div>
					<div className="text-[10px] text-text-faint">
						{activeTimers.length} {t("marketplace.widgets.timer.running")}
						{current.completed ? ` · ${t("marketplace.widgets.timer.finished")}` : ""}
					</div>
				</div>
			</div>
		</div>
	);
}
