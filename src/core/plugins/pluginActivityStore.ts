import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useState } from "react";
import { command, isTauri } from "../bridge";
import { languageSetting, resolveLocale, translator } from "../i18n";
import { getSetting } from "../settings";

export type PomodoroMode = "work" | "break" | "longBreak";
export interface PomodoroHistoryEntry {
	startedAt: number;
	durationSeconds: number;
	task: string;
	rounds: number;
}
export interface PomodoroStoreState {
	mode: PomodoroMode;
	timeLeft: number;
	isRunning: boolean;
	hasStarted: boolean;
	workDuration: number;
	breakDuration: number;
	longBreakDuration: number;
	longBreakEvery: number;
	completedRounds: number;
	task: string;
	autoStartNext: boolean;
	soundEnabled: boolean;
	notificationEnabled: boolean;
	volume: number;
	soundTone: string;
	stageKey: string;
	targetEndTime: number | null;
	focusStartedAt: number | null;
	focusAccumulatedSeconds: number;
	history: PomodoroHistoryEntry[];
}

const DEFAULT_POMODORO: PomodoroStoreState = {
	mode: "work",
	timeLeft: 25 * 60,
	isRunning: false,
	hasStarted: false,
	workDuration: 25,
	breakDuration: 5,
	longBreakDuration: 15,
	longBreakEvery: 4,
	completedRounds: 0,
	task: "",
	autoStartNext: true,
	soundEnabled: true,
	notificationEnabled: true,
	volume: 65,
	soundTone: "classic",
	stageKey: "initial",
	targetEndTime: null,
	focusStartedAt: null,
	focusAccumulatedSeconds: 0,
	history: [],
};
const STORAGE_KEY = "island_pomodoro_state";
let revision = 0;
let pomodoroState = loadPomodoro();
const pomodoroListeners = new Set<() => void>();

function normalizePomodoro(value: Partial<PomodoroStoreState> & { stageStateVersion?: number }): PomodoroStoreState {
	const merged = { ...DEFAULT_POMODORO, ...value };
	if (merged.mode !== "work" && merged.mode !== "break" && merged.mode !== "longBreak") merged.mode = "work";
	merged.workDuration = clampMinutes(merged.workDuration, 25);
	merged.breakDuration = clampMinutes(merged.breakDuration, 5);
	merged.longBreakDuration = clampMinutes(merged.longBreakDuration, 15);
	merged.longBreakEvery = Math.max(1, Math.min(12, Math.floor(Number(merged.longBreakEvery) || 4)));
	merged.completedRounds = Math.max(0, Math.floor(Number(merged.completedRounds) || 0));
	merged.volume = Math.max(0, Math.min(100, Math.floor(Number(merged.volume ?? 65))));
	merged.focusAccumulatedSeconds = Math.max(0, Number(merged.focusAccumulatedSeconds) || 0);
	merged.history = Array.isArray(merged.history) ? merged.history.slice(-500) : [];
	// Older versions saved an unstarted next stage as a paused stage at its full duration.
	if (
		value.stageStateVersion !== 2 &&
		!merged.isRunning &&
		merged.timeLeft === durationFor(merged) &&
		merged.focusAccumulatedSeconds === 0
	) {
		merged.hasStarted = false;
	}
	return merged;
}
function clampMinutes(value: number, fallback: number) {
	return Math.max(1, Math.min(180, Math.floor(Number(value) || fallback)));
}
function durationFor(state: PomodoroStoreState, mode = state.mode) {
	return (
		(mode === "work" ? state.workDuration : mode === "longBreak" ? state.longBreakDuration : state.breakDuration) * 60
	);
}
function loadPomodoro(): PomodoroStoreState {
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (raw) {
			const saved = JSON.parse(raw);
			revision = Number(saved.revision) || 0;
			return normalizePomodoro(saved);
		}
	} catch {
		/* initialize a clean session */
	}
	return DEFAULT_POMODORO;
}
let lastObserved: number | undefined;
function savePomodoro() {
	revision = Math.max(Date.now(), revision + 1);
	const value = { ...pomodoroState, revision, stageStateVersion: 2 };
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
	} catch {
		/* keep current session in memory */
	}
	for (const cb of pomodoroListeners) cb();
	if (isTauri) {
		void command("set_setting", { key: "pomodoro.state", value }).catch(() => {});
	}
}
let pomodoroAudio: AudioContext | null = null;
function announceStage(mode: PomodoroMode, preferences = pomodoroState) {
	const noticeKey = "island_pomodoro_last_notice";
	try {
		if (
			localStorage.getItem(noticeKey) === preferences.stageKey ||
			localStorage.getItem(`island_pomodoro_notice_${preferences.stageKey}`)
		)
			return;
		localStorage.setItem(noticeKey, preferences.stageKey);
	} catch {
		/* in-memory guard below still protects this window */
	}
	if (preferences.soundEnabled && typeof AudioContext !== "undefined")
		try {
			const context = pomodoroAudio ?? new AudioContext();
			pomodoroAudio = context;
			void context.resume();
			const oscillator = context.createOscillator(),
				gain = context.createGain();
			const tone = preferences.soundTone;
			oscillator.frequency.value =
				tone === "soft"
					? mode === "work"
						? 620
						: 440
					: tone === "bright"
						? mode === "work"
							? 980
							: 760
						: mode === "work"
							? 760
							: 540;
			gain.gain.setValueAtTime(0.0001, context.currentTime);
			gain.gain.exponentialRampToValueAtTime(
				Math.max(0.005, Math.min(0.5, (preferences.volume / 100) * 0.28)),
				context.currentTime + 0.03,
			);
			gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.55);
			oscillator.connect(gain);
			gain.connect(context.destination);
			oscillator.start();
			oscillator.stop(context.currentTime + 0.6);
		} catch {
			/* notification can still be shown */
		}
	if (preferences.notificationEnabled && typeof Notification !== "undefined" && Notification.permission === "granted") {
		const t = translator(resolveLocale(getSetting?.(languageSetting) ?? languageSetting.default));
		const title = t(
			mode === "work"
				? "pluginQuality.focus"
				: mode === "longBreak"
					? "pluginQuality.longBreak"
					: "pluginQuality.shortBreak",
		);
		try {
			new Notification(title, {
				body: t(mode === "work" ? "pluginQuality.breakFinished" : "pluginQuality.focusFinished"),
				tag: noticeKey,
			});
		} catch {
			/* A notification failure does not undo the stage transition. */
		}
	}
}
function advanceStage(
	source: PomodoroStoreState,
	autoStart = source.autoStartNext,
	now = Date.now(),
	countRound = true,
): PomodoroStoreState {
	let mode: PomodoroMode,
		completedRounds = source.completedRounds,
		history = source.history;
	if (source.mode === "work") {
		if (countRound) completedRounds += 1;
		mode = countRound && completedRounds % source.longBreakEvery === 0 ? "longBreak" : "break";
		const elapsed =
			source.focusAccumulatedSeconds +
			(source.focusStartedAt ? Math.max(0, Math.floor((now - source.focusStartedAt) / 1000)) : 0);
		const durationSeconds = Math.min(source.workDuration * 60, elapsed);
		const startedAt = now - durationSeconds * 1000;
		if (durationSeconds > 0) {
			history = [...history, { startedAt, durationSeconds, task: source.task, rounds: completedRounds }].slice(-500);
		}
	} else mode = "work";
	const timeLeft = durationFor({ ...source, completedRounds }, mode);
	return {
		...source,
		mode,
		completedRounds,
		history,
		timeLeft,
		isRunning: autoStart,
		hasStarted: autoStart,
		targetEndTime: autoStart ? now + timeLeft * 1000 : null,
		focusStartedAt: autoStart && mode === "work" ? now : null,
		focusAccumulatedSeconds: 0,
		stageKey: `${mode}:${completedRounds}:${now}`,
	};
}

function acceptPomodoro(value: unknown) {
	if (!value || typeof value !== "object") return;
	const saved = value as Partial<PomodoroStoreState> & { revision?: number };
	if ((saved.revision ?? 0) <= revision && revision) return;
	revision = saved.revision ?? 0;
	pomodoroState = normalizePomodoro(saved);
	for (const listener of pomodoroListeners) listener();
}
let owners = 0;
let stopBackground: (() => void) | undefined;
export function startPomodoroBackground() {
	if (++owners === 1) {
		let active = true;
		let ready = !isTauri;
		const onStorage = (event: StorageEvent) => {
			if (event.key === STORAGE_KEY && event.newValue) {
				try {
					acceptPomodoro(JSON.parse(event.newValue));
				} catch {
					/* ignore invalid snapshots */
				}
			}
		};
		window.addEventListener("storage", onStorage);
		const tick = () => {
			if (!ready || !pomodoroState.isRunning || !pomodoroState.targetEndTime) return;
			const now = Date.now();
			const remaining = Math.max(0, Math.ceil((pomodoroState.targetEndTime - now) / 1000));
			if (!remaining) {
				const completedAt = pomodoroState.targetEndTime;
				pomodoroState = advanceStage(pomodoroState, pomodoroState.autoStartNext, completedAt);
				if (pomodoroState.targetEndTime !== null && completedAt < now - 1000) {
					const restDuration = durationFor(pomodoroState);
					pomodoroState = {
						...pomodoroState,
						targetEndTime: now + restDuration * 1000,
						focusStartedAt: pomodoroState.mode === "work" ? now : null,
					};
				}
				savePomodoro();
				announceStage(pomodoroState.mode);
			} else if (remaining !== lastObserved) {
				lastObserved = remaining;
				for (const listener of pomodoroListeners) listener();
			}
		};
		const timer = window.setInterval(tick, 500);
		const subscription = isTauri
			? listen<Record<string, unknown>>("settings://changed", (event) => {
					if (active) acceptPomodoro(event.payload?.["pomodoro.state"]);
				}).catch(() => undefined)
			: undefined;
		if (isTauri)
			void command<Record<string, unknown>>("get_settings")
				.then((settings) => {
					if (active) acceptPomodoro(settings?.["pomodoro.state"]);
				})
				.catch(() => {})
				.finally(() => {
					if (active) {
						ready = true;
						tick();
					}
				});
		else tick();
		stopBackground = () => {
			active = false;
			window.clearInterval(timer);
			window.removeEventListener("storage", onStorage);
			void subscription?.then((stop) => stop?.());
		};
	}
	return () => {
		if (--owners === 0) stopBackground?.();
	};
}

export function usePomodoroLive() {
	const [state, setState] = useState<PomodoroStoreState>(pomodoroState);
	useEffect(() => {
		const update = () => setState({ ...pomodoroState });
		pomodoroListeners.add(update);
		return () => {
			pomodoroListeners.delete(update);
		};
	}, []);
	const start = useCallback(() => {
		if (pomodoroState.isRunning) return;
		if (typeof Notification !== "undefined" && Notification.permission === "default")
			void Notification.requestPermission();
		const now = Date.now(),
			targetEndTime = now + pomodoroState.timeLeft * 1000;
		pomodoroState = {
			...pomodoroState,
			isRunning: true,
			hasStarted: true,
			targetEndTime,
			focusStartedAt: pomodoroState.mode === "work" ? now : null,
			stageKey:
				pomodoroState.stageKey === "initial" || !pomodoroState.stageKey.startsWith(`${pomodoroState.mode}:`)
					? `${pomodoroState.mode}:${pomodoroState.completedRounds}:${now}`
					: pomodoroState.stageKey,
		};
		savePomodoro();
	}, []);
	const pause = useCallback(() => {
		if (!pomodoroState.isRunning) return;
		const remaining = pomodoroState.targetEndTime
			? Math.max(0, Math.ceil((pomodoroState.targetEndTime - Date.now()) / 1000))
			: pomodoroState.timeLeft;
		const elapsed =
			pomodoroState.mode === "work"
				? Math.max(0, pomodoroState.workDuration * 60 - remaining - pomodoroState.focusAccumulatedSeconds)
				: 0;
		pomodoroState = {
			...pomodoroState,
			isRunning: false,
			timeLeft: remaining,
			targetEndTime: null,
			focusStartedAt: null,
			focusAccumulatedSeconds: pomodoroState.focusAccumulatedSeconds + elapsed,
		};
		savePomodoro();
	}, []);
	const reset = useCallback(() => {
		pomodoroState = {
			...pomodoroState,
			timeLeft: durationFor(pomodoroState),
			isRunning: false,
			hasStarted: false,
			targetEndTime: null,
			focusStartedAt: null,
			focusAccumulatedSeconds: 0,
		};
		savePomodoro();
	}, []);
	const switchMode = useCallback((mode: PomodoroMode) => {
		pomodoroState = {
			...pomodoroState,
			mode,
			timeLeft: durationFor(pomodoroState, mode),
			isRunning: false,
			hasStarted: false,
			targetEndTime: null,
			focusStartedAt: null,
			focusAccumulatedSeconds: 0,
		};
		savePomodoro();
	}, []);
	const setDurations = useCallback(
		(
			workMins: number,
			breakMins: number,
			longBreakMins = pomodoroState.longBreakDuration,
			longBreakEvery = pomodoroState.longBreakEvery,
			autoStartNext = pomodoroState.autoStartNext,
			soundEnabled = pomodoroState.soundEnabled,
			notificationEnabled = pomodoroState.notificationEnabled,
			volume = pomodoroState.volume,
			soundTone = pomodoroState.soundTone,
		) => {
			const workDuration = clampMinutes(workMins, 25),
				breakDuration = clampMinutes(breakMins, 5),
				longBreakDuration = clampMinutes(longBreakMins, 15),
				rounds = Math.max(1, Math.min(12, Math.floor(Number(longBreakEvery) || 4)));
			const reminderVolume = Math.max(0, Math.min(100, Math.floor(Number(volume) || 0)));
			if (
				pomodoroState.workDuration === workDuration &&
				pomodoroState.breakDuration === breakDuration &&
				pomodoroState.longBreakDuration === longBreakDuration &&
				pomodoroState.longBreakEvery === rounds &&
				pomodoroState.autoStartNext === autoStartNext &&
				pomodoroState.soundEnabled === soundEnabled &&
				pomodoroState.notificationEnabled === notificationEnabled &&
				pomodoroState.volume === reminderVolume &&
				pomodoroState.soundTone === soundTone
			)
				return;
			pomodoroState = {
				...pomodoroState,
				workDuration,
				breakDuration,
				longBreakDuration,
				longBreakEvery: rounds,
				autoStartNext,
				soundEnabled,
				notificationEnabled,
				volume: reminderVolume,
				soundTone,
				timeLeft: pomodoroState.hasStarted
					? pomodoroState.timeLeft
					: durationFor({ ...pomodoroState, workDuration, breakDuration, longBreakDuration }),
			};
			savePomodoro();
		},
		[],
	);
	const setTask = useCallback((task: string) => {
		if (pomodoroState.task === task) return;
		pomodoroState = { ...pomodoroState, task: task.slice(0, 100) };
		savePomodoro();
	}, []);
	const skip = useCallback(() => {
		const previousMode = pomodoroState.mode;
		pomodoroState = advanceStage(
			{
				...pomodoroState,
				timeLeft:
					pomodoroState.isRunning && pomodoroState.targetEndTime
						? Math.max(0, Math.ceil((pomodoroState.targetEndTime - Date.now()) / 1000))
						: pomodoroState.timeLeft,
			},
			false,
			Date.now(),
			false,
		);
		savePomodoro();
		announceStage(previousMode === "work" ? pomodoroState.mode : "work");
	}, []);
	const adjustTime = useCallback((seconds: number) => {
		const current =
			pomodoroState.isRunning && pomodoroState.targetEndTime
				? Math.max(0, Math.ceil((pomodoroState.targetEndTime - Date.now()) / 1000))
				: pomodoroState.timeLeft;
		const timeLeft = Math.max(60, Math.min(180 * 60, current + Math.round(seconds)));
		pomodoroState = {
			...pomodoroState,
			timeLeft,
			targetEndTime: pomodoroState.isRunning ? Date.now() + timeLeft * 1000 : null,
		};
		savePomodoro();
	}, []);
	const now = Date.now();
	const timeLeft =
		state.isRunning && state.targetEndTime
			? Math.max(0, Math.ceil((state.targetEndTime - now) / 1000))
			: state.timeLeft;
	const total = durationFor(state),
		progressPercent = total > 0 ? Math.min(100, Math.max(0, Math.round(((total - timeLeft) / total) * 100))) : 0;
	const formattedTime = `${String(Math.floor(timeLeft / 60)).padStart(2, "0")}:${String(timeLeft % 60).padStart(2, "0")}`;
	const today = new Date();
	today.setHours(0, 0, 0, 0);
	const weekStart = new Date(today);
	weekStart.setDate(today.getDate() - ((today.getDay() + 6) % 7));
	const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
	const totals = { day: 0, week: 0, month: 0 };
	for (const entry of state.history) {
		if (entry.startedAt >= today.getTime()) totals.day += entry.durationSeconds;
		if (entry.startedAt >= weekStart.getTime()) totals.week += entry.durationSeconds;
		if (entry.startedAt >= monthStart.getTime()) totals.month += entry.durationSeconds;
	}
	return {
		...state,
		timeLeft,
		formattedTime,
		progressPercent,
		start,
		pause,
		reset,
		switchMode,
		setDurations,
		setTask,
		skip,
		adjustTime,
		totals,
	};
}

export function getPomodoroSnapshot(): PomodoroStoreState {
	return pomodoroState;
}
