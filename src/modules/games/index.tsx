import { Gamepad2, Pause, Play, RotateCcw, Settings2, Star, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { useIsland } from "../../core/island";
import { pluginActivities } from "../../core/plugins/activity";
import { useSettings } from "../../core/settings";
import type { IslandModule, ModuleView } from "../../core/types";
import {
	accessProblem,
	defaultParental,
	type GameUsage,
	PARENTAL_KEY,
	type ParentalConfig,
	readUsage,
	recordGameSecond,
	recordGameStart,
} from "./access";
import {
	createWorld,
	drawWorld,
	GAME_LIST,
	type GameId,
	handleKey,
	pauseWorld,
	releaseKey,
	startWorld,
	stepWorld,
	type World,
} from "./engine";

const SCORES_KEY = "island.games.highscores.v1";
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
function gameTone(frequency: number) {
	try {
		const context = new AudioContext(),
			oscillator = context.createOscillator(),
			gain = context.createGain();
		gain.gain.value = 0.025;
		oscillator.frequency.value = frequency;
		oscillator.connect(gain).connect(context.destination);
		oscillator.onended = () => {
			void context.close();
		};
		oscillator.start();
		oscillator.stop(context.currentTime + 0.055);
	} catch {
		/* Audio may be unavailable or blocked by the system. */
	}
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

export const miniGamesModule: IslandModule = {
	id: "mini-games",
	title: "games.title",
	settingsIcon: <Gamepad2 size={14} />,
	enabledByDefault: false,
	useView(): ModuleView {
		const { active, selected, setSelected, setRunning, best } = useGameState();
		const game = GAME_LIST.find((item) => item.id === selected) ?? GAME_LIST[0];
		return {
			active,
			priority: active ? 32 : 0,
			forceExpanded: active,
			icon: <Gamepad2 size={15} />,
			compact: active
				? {
						left: (
							<span className="flex min-w-0 items-center gap-2 text-xs">
								<Gamepad2 size={14} />
								<span className="truncate">{game.title}</span>
							</span>
						),
						right: <span className="text-[11px] tabular-nums text-emerald-200">Playing</span>,
						width: 230,
					}
				: undefined,
			expanded: (
				<MiniGamesWidget selected={selected} setSelected={setSelected} setRunning={setRunning} currentBest={best} />
			),
			expandedSize: { width: 640, height: 330 },
		};
	},
};

function useGameState() {
	const [selected, setSelected] = useState<GameId>("dino");
	const [active, setIsActive] = useState(false);
	const [best, setBest] = useState(() => readScores().dino ?? 0);
	const changeGame = (id: GameId) => {
		setSelected(id);
		setBest(readScores()[id] ?? 0);
		setIsActive(false);
	};
	return { active, selected, setSelected: changeGame, setRunning: setIsActive, best };
}

function MiniGamesWidget({
	selected,
	setSelected,
	setRunning,
	currentBest,
}: {
	selected: GameId;
	setSelected: (id: GameId) => void;
	setRunning: (value: boolean) => void;
	currentBest: number;
}) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const world = useRef<World>(createWorld(selected, currentBest));
	const { keepOpen } = useIsland();
	const settings = useSettings();
	const activities = pluginActivities.use();
	const [status, setStatus] = useState<World["status"]>("ready");
	const [score, setScore] = useState(0);
	const [best, setBest] = useState(currentBest);
	const [usage, setUsage] = useState<GameUsage>(readUsage);
	const [sessionSeconds, setSessionSeconds] = useState(0);
	const sessionRef = useRef(0);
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
			/focus|专注/i.test(`${activity.left ?? ""} ${activity.right ?? ""}`),
	);
	const current = GAME_LIST.find((game) => game.id === selected) ?? GAME_LIST[0];
	const accessError = accessProblem(config, usage, sessionSeconds, new Date(), focusActive);

	useEffect(() => {
		world.current = createWorld(selected, readScores()[selected] ?? 0);
		setStatus("ready");
		setScore(0);
		setBest(readScores()[selected] ?? 0);
		setSessionSeconds(0);
		sessionRef.current = 0;
		setError("");
	}, [selected]);
	useEffect(() => {
		const element = canvas.current;
		if (!element) return;
		const ctx = element.getContext("2d");
		if (!ctx) return;
		let frame = 0,
			previous = performance.now(),
			lastPaint = 0;
		const resize = () => {
			const rect = element.getBoundingClientRect(),
				ratio = window.devicePixelRatio || 1;
			element.width = Math.max(1, Math.round(rect.width * ratio));
			element.height = Math.max(1, Math.round(rect.height * ratio));
			ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
		};
		resize();
		const observer = new ResizeObserver(resize);
		observer.observe(element);
		const loop = (time: number) => {
			const rect = element.getBoundingClientRect();
			stepWorld(world.current, (time - previous) / 1000, rect.width, rect.height, twoPlayer, wallWrap);
			previous = time;
			if (world.current.status === "over" && status !== "over") {
				const scores = readScores();
				scores[selected] = Math.max(scores[selected] ?? 0, world.current.score);
				localStorage.setItem(SCORES_KEY, JSON.stringify(scores));
				setBest(scores[selected]);
				setStatus("over");
				setRunning(false);
				keepOpen(false, "mini-games-running");
			}
			if (world.current.score > (readScores()[selected] ?? 0)) {
				const scores = readScores();
				scores[selected] = world.current.score;
				localStorage.setItem(SCORES_KEY, JSON.stringify(scores));
				setBest(scores[selected]);
			}
			drawWorld(ctx, world.current, rect.width, rect.height, twoPlayer);
			if (time - lastPaint > 250) {
				lastPaint = time;
				setScore(world.current.score);
			}
			if (world.current.status === "running") frame = requestAnimationFrame(loop);
		};
		frame = requestAnimationFrame(loop);
		return () => {
			cancelAnimationFrame(frame);
			observer.disconnect();
		};
	}, [selected, status, twoPlayer, wallWrap, keepOpen, setRunning]);

	useEffect(() => {
		if (status !== "running") return;
		const onBlur = () => {
			pauseWorld(world.current);
			setStatus("paused");
			setRunning(false);
			keepOpen(false, "mini-games-running");
		};
		window.addEventListener("blur", onBlur);
		const interval = window.setInterval(() => {
			const next = recordGameSecond(selected);
			sessionRef.current += 1;
			setUsage(next);
			setSessionSeconds(sessionRef.current);
			const problem = accessProblem(config, next, sessionRef.current, new Date(), focusActive);
			if (problem) {
				pauseWorld(world.current);
				setStatus("paused");
				setRunning(false);
				setError(problem);
				keepOpen(false, "mini-games-running");
			}
		}, 1000);
		return () => {
			window.clearInterval(interval);
			window.removeEventListener("blur", onBlur);
		};
	}, [status, selected, config, focusActive, keepOpen, setRunning]);

	const start = () => {
		if (accessError) return setError(accessError);
		setError("");
		if (status !== "paused") {
			recordGameStart(selected);
			const next = [selected, ...recent.filter((item) => item !== selected)].slice(0, GAME_LIST.length);
			setRecent(next);
			localStorage.setItem(RECENT_KEY, JSON.stringify(next));
		}
		startWorld(world.current);
		setStatus("running");
		setRunning(true);
		keepOpen(true, "mini-games-running");
		if (sound) gameTone(640);
	};
	const pause = () => {
		pauseWorld(world.current);
		setStatus("paused");
		setRunning(false);
		keepOpen(false, "mini-games-running");
	};
	const exit = () => {
		if (status === "running") pauseWorld(world.current);
		setStatus("ready");
		setRunning(false);
		keepOpen(false, "mini-games-running");
	};
	const restart = () => {
		world.current = createWorld(selected, best);
		setStatus("ready");
		setRunning(false);
		setScore(0);
		setSessionSeconds(0);
		sessionRef.current = 0;
		setError("");
		keepOpen(false, "mini-games-running");
	};
	const keyDown = (event: React.KeyboardEvent<HTMLCanvasElement>) => {
		if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(event.key)) event.preventDefault();
		const code = event.code === "Space" ? "Space" : event.key;
		const mapped =
			code === keyMap.jump || event.key === keyMap.jump
				? " "
				: event.key === keyMap.up
					? "ArrowUp"
					: event.key === keyMap.down
						? "ArrowDown"
						: event.key;
		handleKey(world.current, mapped, twoPlayer);
		if (sound && mapped !== event.key) gameTone(420);
	};
	return (
		<section className="flex h-full min-h-0 flex-col gap-2.5 text-xs" data-no-drag>
			<header className="flex items-center justify-between gap-3">
				<div className="min-w-0">
					<div className="font-semibold">
						Mini Games <span className="font-normal text-text-dim">· {current.title}</span>
					</div>
					<div className="text-[11px] text-text-dim">{current.hint}</div>
				</div>
				<div className="flex shrink-0 items-center gap-1.5">
					<span className="text-text-dim">
						Score <b className="text-text tabular-nums">{score}</b>
					</span>
					<span className="text-text-dim">
						Best <b className="text-text tabular-nums">{best}</b>
					</span>
					{selected === "pong" && (
						<button
							type="button"
							className="rounded-md bg-white/8 px-2 py-1"
							aria-pressed={twoPlayer}
							onClick={() => setTwoPlayer((v) => !v)}
						>
							{twoPlayer ? "2 Players" : "vs CPU"}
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
							title={`${game.title} · best ${readScores()[game.id] ?? 0}`}
							onClick={() => {
								if (status === "running") {
									pauseWorld(world.current);
									setStatus("paused");
									setRunning(false);
									keepOpen(false, "mini-games-running");
								}
								setSelected(game.id);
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
					aria-label="Game settings"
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
								saveOptions({ sound: event.target.checked, wallWrap });
							}}
						/>
						Sound
					</label>
					{selected === "snake" && (
						<label className="flex items-center gap-1.5">
							<input
								type="checkbox"
								checked={wallWrap}
								onChange={(event) => {
									setWallWrap(event.target.checked);
									saveOptions({ sound, wallWrap: event.target.checked });
								}}
							/>
							Wrap at edges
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
						<Star size={12} /> Favorite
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
							{binding === key ? "Press a key…" : `${key}: ${keyMap[key]}`}
						</button>
					))}
					{recent.length > 0 && (
						<span className="text-text-dim">
							Recent:{" "}
							{recent
								.map((id) => GAME_LIST.find((game) => game.id === id)?.title)
								.filter(Boolean)
								.join(" · ")}
						</span>
					)}
				</div>
			)}
			{(config.mode === "limited" || config.limitsEnabled) && (
				<div className="text-[10px] text-text-dim">
					Time left today:{" "}
					{Math.max(
						0,
						(new Date().getDay() === 0 || new Date().getDay() === 6 ? config.weekendMinutes : config.weekdayMinutes) -
							Math.ceil(usage.totalSeconds / 60),
					)}{" "}
					min
				</div>
			)}
			<canvas
				ref={canvas}
				tabIndex={0}
				aria-label={`${current.title} game canvas`}
				onKeyDown={keyDown}
				onKeyUp={(event) => releaseKey(world.current, event.key)}
				onPointerDown={() => {
					canvas.current?.focus();
					if (selected === "flappy" && world.current.status === "running") handleKey(world.current, " ");
				}}
				className="min-h-24 w-full flex-1 rounded-xl border border-white/8 bg-[#090a0d] outline-none focus-visible:ring-1 focus-visible:ring-white/25"
			/>
			<div className="flex items-center justify-between gap-2">
				<div className="min-w-0 truncate text-[11px] text-text-dim">
					{error ||
						(config.mode === "limited"
							? `Today ${Math.floor(usage.totalSeconds / 60)} min · session ${Math.floor(sessionSeconds / 60)} min`
							: "")}
				</div>
				<div className="flex shrink-0 gap-1.5">
					{status === "running" ? (
						<Button onClick={pause}>
							<Pause size={13} /> Pause
						</Button>
					) : (
						<Button disabled={!!accessError || status === "over"} onClick={start}>
							<Play size={13} /> {status === "paused" ? "Resume" : "Start"}
						</Button>
					)}
					<Button aria-label="Restart game" onClick={restart}>
						<RotateCcw size={13} /> Restart
					</Button>
					{status !== "ready" && (
						<Button onClick={exit}>
							<X size={13} /> Exit
						</Button>
					)}
				</div>
			</div>
			{accessError && status !== "running" && (
				<p role="status" className="text-[11px] text-amber-200/80">
					{accessError}
				</p>
			)}
		</section>
	);
}
