import { Pause, Play, RotateCcw, Settings2, Star, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../../components/ui/button";
import {
	accessProblem,
	defaultParental,
	type GameUsage,
	PARENTAL_KEY,
	type ParentalConfig,
	readUsage,
	recordGameSecond,
	recordGameStart,
} from "../../../modules/games/access";
import { GAME_LIST, type GameId } from "../../../modules/games/catalog";
import { command } from "../../bridge";
import { type Translate, useT } from "../../i18n";
import { useIsland } from "../../island";
import { useSettings } from "../../settings";
import { pluginActivities } from "../activity";
import { gameDocument } from "../games/ports";

type GameStatus = "ready" | "running" | "paused" | "over";

const SCORES_KEY = "island.games.highscores.v2";
const FAV_KEY = "island.games.favorites.v1";
const RECENT_KEY = "island.games.recent.v1";
const OPTIONS_KEY = "island.games.options.v1";
const KEYMAP_KEY = "island.games.keymap.v1";
function readScores(): Record<string, number> {
	try {
		return JSON.parse(localStorage.getItem(SCORES_KEY) ?? "{}") as Record<string, number>;
	} catch {
		return {};
	}
}
function readStored<T>(key: string, fallback: T): T {
	try {
		return (JSON.parse(localStorage.getItem(key) ?? "null") as T) ?? fallback;
	} catch {
		return fallback;
	}
}
function readOptions() {
	return readStored(OPTIONS_KEY, { sound: true, wallWrap: false });
}
function saveOptions(value: { sound: boolean; wallWrap: boolean }) {
	localStorage.setItem(OPTIONS_KEY, JSON.stringify(value));
}
function readConfig(value: unknown): ParentalConfig {
	if (!value || typeof value !== "object") return defaultParental;
	const config = value as Partial<ParentalConfig>;
	return {
		...defaultParental,
		...config,
		schedule: Array.isArray(config.schedule) ? config.schedule : defaultParental.schedule,
	};
}

const accessMessages = {
	"Games are blocked by parental controls.": "gameBlocked",
	"Games are unavailable during a focus session.": "gameFocus",
	"Games are outside the allowed schedule.": "gameSchedule",
	"Today's shared game time limit has been reached.": "gameDaily",
	"This session reached its time limit.": "gameSession",
} as const;
function gameMessage(t: Translate, message: string) {
	const key = accessMessages[message as keyof typeof accessMessages];
	return key ? t(`pluginQuality.${key}`) : message;
}
export function MiniGamesWidget() {
	const t = useT();
	const [selected, setSelected] = useState<GameId>("dino");
	const frame = useRef<HTMLIFrameElement>(null);
	const [frameReady, setFrameReady] = useState(false);
	const [frameRevision, setFrameRevision] = useState(0);
	const { keepOpen } = useIsland();
	const settings = useSettings();
	const activities = pluginActivities.use();
	const [status, setStatus] = useState<GameStatus>("ready");
	const statusRef = useRef<GameStatus>("ready");
	const running = status === "running";
	const [score, setScore] = useState(0);
	const [best, setBest] = useState(() => readScores().dino ?? 0);
	const [usage, setUsage] = useState<GameUsage>(readUsage);
	const [sessionSeconds, setSessionSeconds] = useState(0);
	const sessionRef = useRef(0);
	const remainingMs = useRef(0);
	const lastTick = useRef(0);
	const startRequest = useRef(0);
	const [error, setError] = useState("");
	const [twoPlayer, setTwoPlayer] = useState(false);
	const [settingsOpen, setSettingsOpen] = useState(false);
	const [sound, setSound] = useState(() => readOptions().sound);
	const [wallWrap, setWallWrap] = useState(() => readOptions().wallWrap);
	const [favorites, setFavorites] = useState<string[]>(() => readStored(FAV_KEY, []));
	const [recent, setRecent] = useState<string[]>(() => readStored(RECENT_KEY, []));
	const [keyMap, setKeyMap] = useState(() =>
		readStored(KEYMAP_KEY, { jump: "Space", up: "ArrowUp", down: "ArrowDown" }),
	);
	const [binding, setBinding] = useState<"jump" | "up" | "down" | "">("");
	const config = useMemo(() => readConfig(settings[PARENTAL_KEY]), [settings[PARENTAL_KEY]]);
	const focusActive = Object.entries(activities).some(
		([id, activity]) =>
			id.toLowerCase().includes("pomodoro") &&
			activity.active &&
			((activity.activityKey?.startsWith("work:") && activity.right?.startsWith("⏸") !== true) ||
				(activity.activityKey === "initial" && activity.right?.startsWith("⏸") !== true) ||
				(!activity.activityKey && /focus|专注/i.test(`${activity.left ?? ""} ${activity.right ?? ""}`))),
	);
	const current = GAME_LIST.find((game) => game.id === selected) ?? GAME_LIST[0];
	const accessError = accessProblem(config, usage, sessionSeconds, new Date(), focusActive);
	const latestAccess = useRef({ config, focusActive });
	latestAccess.current = { config, focusActive };
	const documentSource = useMemo(
		() => ({ revision: frameRevision, html: gameDocument(selected, readScores()[selected] ?? 0, wallWrap) }),
		[frameRevision, selected, wallWrap],
	);
	useEffect(() => {
		const game = GAME_LIST.find((item) => item.id === selected) ?? GAME_LIST[0];
		(
			globalThis as typeof globalThis & {
				__ISLAND_PLUGIN_SDK__?: { setPluginActivity: (id: string, value: unknown) => void };
			}
		).__ISLAND_PLUGIN_SDK__?.setPluginActivity(
			"com.island.mini-games",
			running
				? {
						active: true,
						priority: 32,
						left: t(`pluginQuality.miniGames.gameTitle.${game.id}`),
						right: t("pluginQuality.miniGames.playing"),
					}
				: null,
		);
	}, [selected, running, t]);
	useEffect(
		() => () => {
			startRequest.current += 1;
			keepOpen(false, "mini-games-running");
			(
				globalThis as typeof globalThis & {
					__ISLAND_PLUGIN_SDK__?: { setPluginActivity: (id: string, value: unknown) => void };
				}
			).__ISLAND_PLUGIN_SDK__?.setPluginActivity("com.island.mini-games", null);
		},
		[keepOpen],
	);

	const stop = useCallback(
		(next: GameStatus) => {
			statusRef.current = next;
			setStatus(next);
			keepOpen(false, "mini-games-running");
		},
		[keepOpen],
	);

	const pause = useCallback(() => {
		startRequest.current += 1;
		if (statusRef.current !== "running") return;
		frame.current?.contentWindow?.postMessage({ islandGame: "pause" }, "*");
		stop("paused");
	}, [stop]);

	useEffect(() => {
		const receive = (event: MessageEvent) => {
			if (event.source !== frame.current?.contentWindow || event.origin !== "null") return;
			const data = event.data;
			if (!data || typeof data !== "object") return;
			if (data.islandGame === "pause") {
				pause();
			} else if ((data.islandGame === "score" || data.islandGame === "over") && Number.isFinite(data.score)) {
				const next = Math.max(0, Math.trunc(data.score));
				setScore(next);
				const scores = readScores();
				if (next > (scores[selected] ?? 0)) {
					scores[selected] = next;
					localStorage.setItem(SCORES_KEY, JSON.stringify(scores));
					setBest(next);
				}
				if (data.islandGame === "over" && statusRef.current === "running") stop("over");
			}
		};
		window.addEventListener("message", receive);
		return () => window.removeEventListener("message", receive);
	}, [selected, pause, stop]);

	useEffect(() => {
		if (!running) return;
		let blurCheck = 0;
		const checkFocus = () => {
			window.clearTimeout(blurCheck);
			blurCheck = window.setTimeout(() => {
				if (document.hidden || !document.hasFocus()) pause();
			}, 0);
		};
		const interval = window.setInterval(() => {
			const now = performance.now();
			if (document.hidden || !document.hasFocus()) {
				pause();
				return;
			}
			remainingMs.current += Math.min(now - lastTick.current, 1000);
			lastTick.current = now;
			const { config: currentConfig, focusActive: currentFocus } = latestAccess.current;
			let nextUsage = readUsage();
			if (remainingMs.current >= 1000) {
				remainingMs.current -= 1000;
				recordGameSecond(selected);
				sessionRef.current += 1;
				nextUsage = readUsage();
				setUsage(nextUsage);
				setSessionSeconds(sessionRef.current);
			}
			const problem = accessProblem(currentConfig, nextUsage, sessionRef.current, new Date(), currentFocus);
			if (problem) {
				setError(problem);
				pause();
			}
		}, 200);
		window.addEventListener("blur", checkFocus);
		document.addEventListener("visibilitychange", checkFocus);
		return () => {
			window.clearTimeout(blurCheck);
			window.clearInterval(interval);
			window.removeEventListener("blur", checkFocus);
			document.removeEventListener("visibilitychange", checkFocus);
		};
	}, [running, selected, pause]);

	useEffect(() => {
		if (running && accessError) {
			setError(accessError);
			pause();
		}
	}, [running, accessError, pause]);

	const reset = (id: GameId) => {
		startRequest.current += 1;
		setFrameReady(false);
		setFrameRevision((previous) => previous + 1);
		setSelected(id);
		stop("ready");
		setScore(0);
		setBest(readScores()[id] ?? 0);
		setSessionSeconds(0);
		sessionRef.current = 0;
		setError("");
	};

	const play = async (restart = false) => {
		const target = frame.current;
		const child = target?.contentWindow;
		if (!target || !child || !frameReady) return;
		const isNewRun = statusRef.current !== "paused" || restart;
		const used = readUsage();
		const problem = accessProblem(config, used, sessionRef.current, new Date(), focusActive);
		if (problem) {
			setError(problem);
			return;
		}
		const request = ++startRequest.current;
		keepOpen(true, "mini-games-running");
		try {
			await command("focus_island");
		} catch {
			if (request === startRequest.current) {
				setError(t("pluginQuality.miniGames.focusError"));
				keepOpen(false, "mini-games-running");
			}
			return;
		}
		if (request !== startRequest.current || target !== frame.current) return;
		const latest = latestAccess.current;
		const problemAfterFocus = accessProblem(
			latest.config,
			readUsage(),
			sessionRef.current,
			new Date(),
			latest.focusActive,
		);
		if (problemAfterFocus) {
			setError(problemAfterFocus);
			pause();
			keepOpen(false, "mini-games-running");
			return;
		}
		if (restart) setScore(0);
		if (isNewRun) {
			recordGameStart(selected);
			const next = [selected, ...recent.filter((item) => item !== selected)].slice(0, GAME_LIST.length);
			setRecent(next);
			localStorage.setItem(RECENT_KEY, JSON.stringify(next));
		}
		setError("");
		setUsage(used);
		statusRef.current = "running";
		setStatus("running");
		lastTick.current = performance.now();
		target.focus({ preventScroll: true });
		child.postMessage({ islandGame: "play", restart: isNewRun, muted: !sound, wallWrap, twoPlayer, keyMap }, "*");
	};
	return (
		<section className="flex h-full min-h-0 flex-col gap-2.5 text-xs" data-no-drag>
			<header className="flex items-center justify-between gap-3">
				<div className="min-w-0">
					<div className="font-semibold">
						{t("games.title")}{" "}
						<span className="font-normal text-text-dim">· {t(`pluginQuality.miniGames.gameTitle.${current.id}`)}</span>
					</div>
					<div className="text-[11px] text-text-dim">{t(`pluginQuality.hints.${current.id}`)}</div>
				</div>
				<div className="flex shrink-0 items-center gap-1.5">
					<span className="text-text-dim">
						{t("pluginQuality.miniGames.score")} <b className="text-text tabular-nums">{score}</b>
					</span>
					<span className="text-text-dim">
						{t("pluginQuality.miniGames.best")} <b className="text-text tabular-nums">{best}</b>
					</span>
					{selected === "pong" && (
						<button
							type="button"
							className="rounded-md bg-white/8 px-2 py-1"
							aria-pressed={twoPlayer}
							disabled={running}
							onClick={() => setTwoPlayer((v) => !v)}
						>
							{twoPlayer ? t("pluginQuality.miniGames.twoPlayers") : t("pluginQuality.miniGames.vsCpu")}
						</button>
					)}
				</div>
			</header>
			<div className="flex items-center justify-between gap-2">
				<div className="flex gap-1 overflow-x-auto no-scrollbar">
					{GAME_LIST.map((game) => (
						<button
							key={game.id}
							type="button"
							aria-pressed={selected === game.id}
							title={`${t(`pluginQuality.miniGames.gameTitle.${game.id}`)} · ${t("pluginQuality.miniGames.best")} ${readScores()[game.id] ?? 0}`}
							onClick={() => {
								if (game.id !== selected) reset(game.id);
							}}
							className={`shrink-0 rounded-full px-2.5 py-1.5 transition-colors ${selected === game.id ? "bg-white/16 text-white" : "bg-white/5 text-text-dim hover:bg-white/10"}`}
						>
							<span className="mr-1 text-[10px]" style={{ color: game.color }}>
								●
							</span>
							{game.title}
							<span className="ml-1 text-[10px] opacity-60">{readScores()[game.id] ?? 0}</span>
						</button>
					))}
				</div>
				<button
					type="button"
					aria-label={t("pluginQuality.miniGames.settings")}
					aria-pressed={settingsOpen}
					onClick={() => setSettingsOpen((value) => !value)}
					className="grid size-7 shrink-0 place-items-center rounded-lg bg-white/6 text-text-dim hover:bg-white/10"
				>
					<Settings2 size={14} />
				</button>
			</div>
			{settingsOpen && (
				<div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-white/5 px-3 py-2 text-[11px]">
					<label className="flex items-center gap-1.5">
						<input
							type="checkbox"
							checked={sound}
							onChange={(event) => {
								setSound(event.target.checked);
								frame.current?.contentWindow?.postMessage({ islandGame: "mute", muted: !event.target.checked }, "*");
								saveOptions({ sound: event.target.checked, wallWrap });
							}}
						/>
						{t("pluginQuality.miniGames.sound")}
					</label>
					{selected === "snake" && (
						<label className="flex items-center gap-1.5">
							<input
								type="checkbox"
								checked={wallWrap}
								onChange={(event) => {
									reset(selected);
									setWallWrap(event.target.checked);
									saveOptions({ sound, wallWrap: event.target.checked });
								}}
							/>
							{t("pluginQuality.miniGames.wrap")}
						</label>
					)}
					<label className="flex items-center gap-1.5">
						<input
							type="checkbox"
							checked={favorites.includes(selected)}
							onChange={(event) => {
								const next = event.target.checked
									? [...favorites, selected]
									: favorites.filter((item) => item !== selected);
								setFavorites(next);
								localStorage.setItem(FAV_KEY, JSON.stringify(next));
							}}
						/>
						<Star size={12} /> {t("pluginQuality.miniGames.favorite")}
					</label>
					{(["jump", "up", "down"] as const).map((key) => (
						<button
							key={key}
							type="button"
							className="rounded-md bg-white/7 px-2 py-1"
							onKeyDown={(event) => {
								event.preventDefault();
								const value = event.code === "Space" ? "Space" : event.key;
								const next = { ...keyMap, [key]: value };
								setKeyMap(next);
								localStorage.setItem(KEYMAP_KEY, JSON.stringify(next));
								setBinding("");
							}}
							onClick={() => setBinding(key)}
						>
							{binding === key ? t("pluginQuality.miniGames.key") : `${key}: ${keyMap[key]}`}
						</button>
					))}
					{recent.length > 0 && (
						<span className="text-text-dim">
							{t("pluginQuality.miniGames.recent")}{" "}
							{recent
								.map((id) => GAME_LIST.find((game) => game.id === id)?.id)
								.map((id) => (id ? t(`pluginQuality.miniGames.gameTitle.${id}`) : ""))
								.filter(Boolean)
								.join(" · ")}
						</span>
					)}
				</div>
			)}
			{(config.mode === "limited" || config.limitsEnabled) && (
				<div className="text-[10px] text-text-dim">
					{t("pluginQuality.miniGames.left", {
						n: Math.max(
							0,
							([0, 6].includes(new Date().getDay()) ? config.weekendMinutes : config.weekdayMinutes) -
								Math.ceil(usage.totalSeconds / 60),
						),
					})}
				</div>
			)}

			<iframe
				key={documentSource.revision}
				ref={frame}
				title={t("pluginQuality.copy.gameCanvas", { name: t(`pluginQuality.miniGames.gameTitle.${current.id}`) })}
				sandbox="allow-scripts"
				srcDoc={documentSource.html}
				onLoad={() => setFrameReady(true)}
				tabIndex={running ? 0 : -1}
				className={`min-h-0 w-full flex-1 rounded-xl border border-white/8 bg-[#090a0d] outline-none focus-visible:ring-1 focus-visible:ring-white/25 ${running ? "" : "pointer-events-none"}`}
			/>
			<div className="flex items-center justify-between gap-2">
				<div className="min-w-0 truncate text-[11px] text-text-dim">
					{(error && gameMessage(t, error)) ||
						(config.mode === "limited"
							? t("pluginQuality.miniGames.today", {
									total: Math.floor(usage.totalSeconds / 60),
									session: Math.floor(sessionSeconds / 60),
								})
							: "")}
				</div>
				<div className="flex shrink-0 gap-1.5">
					{status === "running" ? (
						<Button onClick={pause}>
							<Pause size={13} /> {t("pluginQuality.miniGames.pause")}
						</Button>
					) : (
						<Button disabled={!frameReady || !!accessError} onClick={() => void play(status === "over")}>
							<Play size={13} />{" "}
							{status === "paused" ? t("pluginQuality.miniGames.resume") : t("pluginQuality.miniGames.start")}
						</Button>
					)}
					<Button
						aria-label={t("pluginQuality.miniGames.restart")}
						disabled={!frameReady || !!accessError}
						onClick={() => void play(true)}
					>
						<RotateCcw size={13} /> {t("pluginQuality.miniGames.restart")}
					</Button>
					{status !== "ready" && (
						<Button onClick={() => reset(selected)}>
							<X size={13} /> {t("pluginQuality.miniGames.exit")}
						</Button>
					)}
				</div>
			</div>
			{accessError && status !== "running" && (
				<p role="status" className="text-[11px] text-amber-200/80">
					{gameMessage(t, accessError)}
				</p>
			)}
		</section>
	);
}
