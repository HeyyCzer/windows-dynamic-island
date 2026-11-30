export type AccessMode = "allow" | "limited" | "scheduled" | "blocked";
export type ParentalConfig = {
	mode: AccessMode;
	limitsEnabled: boolean;
	scheduleEnabled: boolean;
	weekdayMinutes: number;
	weekendMinutes: number;
	sessionMinutes: number;
	blockDuringFocus: boolean;
	schedule: { start: string; end: string; enabled: boolean }[];
};
export type GameUsage = { day: string; totalSeconds: number; byGame: Record<string, number>; plays: number };
export const PARENTAL_KEY = "games.parental";
export const USAGE_KEY = "island.games.usage.v1";
export const HISTORY_KEY = "island.games.history.v1";
export const defaultParental: ParentalConfig = {
	mode: "allow",
	limitsEnabled: false,
	scheduleEnabled: false,
	weekdayMinutes: 60,
	weekendMinutes: 90,
	sessionMinutes: 30,
	blockDuringFocus: false,
	schedule: Array.from({ length: 7 }, () => ({ start: "08:00", end: "21:00", enabled: true })),
};

export function readUsage(): GameUsage {
	try {
		const value = JSON.parse(localStorage.getItem(USAGE_KEY) ?? "null") as GameUsage | null;
		if (value && value.day === new Date().toLocaleDateString("en-CA")) return value;
	} catch {
		/* start a clean daily counter */
	}
	return { day: new Date().toLocaleDateString("en-CA"), totalSeconds: 0, byGame: {}, plays: 0 };
}

export function recordGameSecond(game: string) {
	const usage = readUsage();
	usage.totalSeconds += 1;
	usage.byGame[game] = (usage.byGame[game] ?? 0) + 1;
	localStorage.setItem(USAGE_KEY, JSON.stringify(usage));
	try {
		const history = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "{}") as Record<
			string,
			{ seconds: number; byGame: Record<string, number>; plays: number }
		>;
		const day = history[usage.day] ?? { seconds: 0, byGame: {}, plays: 0 };
		day.seconds += 1;
		day.byGame[game] = (day.byGame[game] ?? 0) + 1;
		history[usage.day] = day;
		for (const key of Object.keys(history).sort().slice(0, -31)) delete history[key];
		localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
	} catch {
		/* live daily usage remains saved above */
	}
	return usage;
}

export function recordGameStart(game: string) {
	const usage = readUsage();
	usage.plays += 1;
	localStorage.setItem(USAGE_KEY, JSON.stringify(usage));
	try {
		const history = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "{}") as Record<
			string,
			{ seconds: number; byGame: Record<string, number>; plays: number }
		>;
		const day = history[usage.day] ?? { seconds: 0, byGame: {}, plays: 0 };
		day.plays += 1;
		history[usage.day] = day;
		localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
	} catch {
		/* the current session still runs */
	}
	void game;
}

export function scheduleAllows(config: ParentalConfig, now = new Date()) {
	const slot = config.schedule[now.getDay()];
	if (!slot?.enabled) return false;
	const minutes = now.getHours() * 60 + now.getMinutes();
	const [sh, sm] = slot.start.split(":").map(Number);
	const [eh, em] = slot.end.split(":").map(Number);
	const start = (sh || 0) * 60 + (sm || 0),
		end = (eh || 0) * 60 + (em || 0);
	return start <= end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

export function accessProblem(
	config: ParentalConfig,
	usage: GameUsage,
	sessionSeconds: number,
	now = new Date(),
	focus = false,
) {
	if (config.mode === "blocked") return "Games are blocked by parental controls.";
	if (focus && config.blockDuringFocus) return "Games are unavailable during a focus session.";
	if ((config.mode === "scheduled" || config.scheduleEnabled) && !scheduleAllows(config, now))
		return "Games are outside the allowed schedule.";
	if (config.mode === "limited" || config.limitsEnabled) {
		const cap = now.getDay() === 0 || now.getDay() === 6 ? config.weekendMinutes : config.weekdayMinutes;
		if (usage.totalSeconds >= cap * 60) return "Today's shared game time limit has been reached.";
	}
	if ((config.mode === "limited" || config.limitsEnabled) && sessionSeconds >= config.sessionMinutes * 60)
		return "This session reached its time limit.";
	return "";
}
