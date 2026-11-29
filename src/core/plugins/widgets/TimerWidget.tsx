import { useEffect, useMemo, useState } from "react";
import { useT } from "../../i18n";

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
}
interface TimerState {
	timers: TimerEntry[];
	selectedId: string;
}
const STORAGE_KEY = "island_timer_state";
const DEFAULT_DURATION = 10 * 60;
const createTimer = (
	name = "Timer",
	durationSeconds = DEFAULT_DURATION,
	mode: TimerMode = "countdown",
): TimerEntry => ({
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
			const timers = saved.timers.map((timer) => {
				if (!timer.running) return timer;
				if (timer.mode === "stopwatch")
					return {
						...timer,
						remainingSeconds: Math.max(0, Math.floor((Date.now() - (timer.startedAt ?? Date.now())) / 1000)),
					};
				const remainingSeconds = Math.max(0, Math.ceil(((timer.endAt ?? 0) - Date.now()) / 1000));
				return {
					...timer,
					remainingSeconds,
					running: remainingSeconds > 0,
					completed: remainingSeconds === 0,
					endAt: remainingSeconds > 0 ? timer.endAt : null,
				};
			});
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
				running: Boolean(old.running && remainingSeconds > 0),
				completed: Boolean(old.completed || (old.running && remainingSeconds === 0)),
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
function publish() {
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
function alarm(name: string, endAt: number | null) {
	const key = `island_timer_alarm_${name}_${endAt ?? "done"}`;
	try {
		if (localStorage.getItem(key)) return;
		localStorage.setItem(key, "1");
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
	if (notificationsEnabled && typeof Notification !== "undefined" && Notification.permission === "granted")
		new Notification("计时结束", { body: `${name} 已结束。` });
}
function patchTimer(id: string, change: Partial<TimerEntry>) {
	state = { ...state, timers: state.timers.map((timer) => (timer.id === id ? { ...timer, ...change } : timer)) };
	publish();
}
function startTimer(timer: TimerEntry) {
	if (typeof Notification !== "undefined" && Notification.permission === "default")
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
		const remainingSeconds = timer.completed ? timer.durationSeconds : timer.remainingSeconds;
		patchTimer(timer.id, {
			endAt: Date.now() + remainingSeconds * 1000,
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
	patchTimer(timer.id, { running: false, startedAt: null, endAt: null, remainingSeconds, hasStarted: true });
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
	const durationSeconds = Math.max(1, Math.min(99 * 3600 + 59 * 60 + 59, Math.floor(seconds)));
	patchTimer(id, {
		mode: "countdown",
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
	patchTimer(timer.id, {
		remainingSeconds,
		endAt: timer.running ? Date.now() + remainingSeconds * 1000 : null,
		hasStarted: timer.hasStarted || timer.running,
	});
}
function setTargetClock(id: string, hour: number, minute: number) {
	const target = new Date();
	target.setHours(hour, minute, 0, 0);
	if (target.getTime() <= Date.now()) target.setDate(target.getDate() + 1);
	const durationSeconds = Math.ceil((target.getTime() - Date.now()) / 1000);
	patchTimer(id, {
		mode: "clock",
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
	useEffect(() => {
		timerPreferences = {
			defaultDurationSeconds: Math.max(1, Number(settings.defaultDurationMinutes ?? 10)) * 60,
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
			const timers = state.timers.map((timer) => {
				if (!timer.running) return timer;
				const remainingSeconds =
					timer.mode === "stopwatch"
						? Math.floor((Date.now() - (timer.startedAt ?? Date.now())) / 1000)
						: Math.max(0, Math.ceil(((timer.endAt ?? 0) - Date.now()) / 1000));
				if (timer.mode !== "stopwatch" && remainingSeconds === 0) {
					changed = true;
					alarm(timer.name, timer.endAt);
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
				publish();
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
						priority: 86,
						left: `${timer.name || (timer.mode === "stopwatch" ? "正向计时" : "倒计时")}${!timer.running && timer.hasStarted && !timer.completed ? " · ⏸" : ""}`,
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
							: `timer:${timer.id}`,
					}
				: null,
		);
	}, [snapshot]);
	return null;
}

const inputClass = "w-12 rounded-lg border border-white/10 bg-white/8 px-1.5 py-1.5 text-center text-xs text-text";
export function TimerWidget({ settings = {} }: { settings?: Record<string, unknown> }) {
	const t = useT(),
		snapshot = useTimerState();
	const defaultDuration = Math.max(1, Number(settings.defaultDurationMinutes ?? 10)) * 60;
	const [hours, setHours] = useState(String(Math.floor(defaultDuration / 3600))),
		[minutes, setMinutes] = useState(String(Math.floor((defaultDuration % 3600) / 60))),
		[seconds, setSeconds] = useState(String(defaultDuration % 60));
	const [clockTime, setClockTime] = useState(() => {
		const date = new Date(Date.now() + 10 * 60 * 1000);
		return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
	});
	const current = snapshot.timers.find((timer) => timer.id === snapshot.selectedId) ?? snapshot.timers[0];
	const activeTimers = useMemo(() => snapshot.timers.filter((timer) => timer.running), [snapshot]);
	if (!current) return null;
	const running = current.running;
	function addTimer(duration = defaultDuration) {
		const timer = createTimer(`Timer ${snapshot.timers.length + 1}`, duration);
		state = { timers: [...state.timers, timer], selectedId: timer.id };
		publish();
		setHours(String(Math.floor(duration / 3600)));
		setMinutes(String(Math.floor((duration % 3600) / 60)));
		setSeconds(String(duration % 60));
	}
	return (
		<div className="flex h-full min-h-0 flex-col justify-between gap-2 px-4 py-3 text-text">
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
							{timer.name || `Timer ${index + 1}`}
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
			<div className="flex min-h-0 items-center justify-between gap-4">
				<div className="flex min-w-0 flex-col gap-2">
					<div className="flex items-center gap-1.5">
						<input
							aria-label={t("marketplace.widgets.timer.name")}
							value={current.name}
							disabled={running}
							onChange={(event) => patchTimer(current.id, { name: event.target.value })}
							className="w-36 rounded-lg border border-white/10 bg-white/8 px-2 py-1.5 text-xs text-text disabled:opacity-60"
						/>
						{(["countdown", "stopwatch", "clock"] as const).map((mode) => (
							<button
								key={mode}
								type="button"
								disabled={running}
								onClick={() =>
									patchTimer(current.id, {
										mode,
										completed: false,
										remainingSeconds: mode === "stopwatch" ? 0 : current.durationSeconds,
										durationSeconds: mode === "stopwatch" ? 0 : current.durationSeconds,
										startedAt: null,
										endAt: null,
										running: false,
										hasStarted: false,
									})
								}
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
								disabled={running}
								onChange={(event) => setClockTime(event.target.value)}
								className="rounded-lg border border-white/10 bg-white/8 px-2 py-1.5 text-xs text-text"
							/>
							<button
								type="button"
								disabled={running}
								onClick={() => {
									const [hour, minute] = clockTime.split(":").map(Number);
									setTargetClock(current.id, hour, minute);
								}}
								className="rounded-lg bg-white/10 px-2 py-1.5 text-xs disabled:opacity-40"
							>
								{t("marketplace.widgets.timer.set")}
							</button>
						</label>
					) : current.mode === "countdown" ? (
						<div className="flex items-center gap-1 text-[10px] text-text-dim">
							{[
								{ value: hours, setter: setHours, max: 99, label: t("marketplace.widgets.timer.hours") },
								{ value: minutes, setter: setMinutes, max: 59, label: t("marketplace.widgets.timer.minutes") },
								{ value: seconds, setter: setSeconds, max: 59, label: t("marketplace.widgets.timer.seconds") },
							].map(({ value, setter, max, label }) => (
								<label key={String(label)} className="flex items-center gap-1">
									{label}
									<input
										aria-label={String(label)}
										type="number"
										min="0"
										max={Number(max)}
										value={String(value)}
										disabled={running}
										className={inputClass}
										onChange={(event) => (setter as (value: string) => void)(event.target.value)}
									/>
								</label>
							))}
							<button
								type="button"
								disabled={running}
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
						{(current.mode === "countdown" ? [60, 5 * 60, 10 * 60, 25 * 60] : []).map((preset) => (
							<button
								key={preset}
								type="button"
								disabled={running}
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
							onClick={() => (running ? pauseTimer(current) : startTimer(current))}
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
