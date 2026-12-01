import { ChevronLeftIcon, ChevronRightIcon, TrophyIcon } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button, TextButton } from "../../../components/ui/button";
import { Input, Select } from "../../../components/ui/form";
import { command, openExternal } from "../../bridge";
import { type Translate, useT } from "../../i18n";
import { useIsland } from "../../island";
import {
	type Follow,
	type FollowKind,
	type Match,
	matchClockLabel,
	matches,
	presets,
	searchSports,
	sportId,
	stage,
	standings,
} from "./sportsData";

const storage = "island.live-sports";
const same = (a: Follow, b: Follow) => a.id === b.id && a.kind === b.kind;
function read<T>(key: string, fallback: T): T {
	try {
		return JSON.parse(localStorage.getItem(`${storage}.${key}`) ?? "null") ?? fallback;
	} catch {
		return fallback;
	}
}
type State = {
	follows: Follow[];
	events: Match[];
	selected: number;
	busy: boolean;
	error: string;
	at: number;
	manualUntil: number;
	notice?: { key: string; text: string };
};
let state: State = {
	follows: read("follows", []),
	events: read("events", []),
	selected: 0,
	busy: false,
	error: "",
	at: 0,
	manualUntil: 0,
};
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
	listeners.add(fn);
	return () => {
		listeners.delete(fn);
	};
};
const getState = () => state;
const update = (patch: Partial<State>) => {
	state = { ...state, ...patch };
	for (const listener of listeners) listener();
};
function save(key: string, value: unknown) {
	try {
		localStorage.setItem(`${storage}.${key}`, JSON.stringify(value));
	} catch {
		update({ error: "Unable to save Live Sports data on this device" });
	}
}
const follows = (list: Follow[]) => {
	save("follows", list);
	update({ follows: list, selected: 0 });
};
const available = (events: Match[], now: number) =>
	events.filter(
		(match) =>
			["live", "half", "penalties", "paused"].includes(stage(match)) ||
			(stage(match) === "scheduled" && match.time !== null && match.time > now && match.time - now < 15 * 60_000),
	);
function timeLabel(match: Match, now: number) {
	if (match.score || stage(match) !== "scheduled")
		return [match.score, matchClockLabel(match, now)].filter(Boolean).join(" · ");
	if (match.time === null || match.time <= now) return match.date || match.status || "Time TBD";
	if (match.time - now < 15 * 60_000) return `${Math.ceil((match.time - now) / 60_000)} min`;
	return new Date(match.time).toLocaleString();
}
function alertText(previous: Match | undefined, next: Match, now: number) {
	const nextStage = stage(next);
	if (previous && previous.status !== next.status) {
		if (nextStage === "finished") return "Final result";
		if (nextStage === "half") return "Half time";
		if (nextStage === "stopped") return next.status;
		if (nextStage === "live" && stage(previous) === "scheduled") return "Match started";
	}
	if (previous && previous.score !== next.score && next.score && nextStage === "live") return "Score changed";
	if (nextStage === "scheduled" && next.time !== null && next.time > now && next.time - now <= 10 * 60_000)
		return "Starts soon";
	return "";
}

function stageLabel(t: Translate, match: Match) {
	const value = stage(match);
	if (value === "half") return t("pluginQuality.copy.halfTime");
	if (value === "finished") return t("pluginQuality.copy.fullTime");
	if (value === "penalties") return "PEN";
	if (value === "paused") return matchClockLabel(match);
	if (value === "stopped")
		return /postponed/i.test(match.status)
			? t("pluginQuality.copy.postponed")
			: /cancel/i.test(match.status)
				? t("pluginQuality.copy.cancelled")
				: match.status || t("pluginQuality.copy.stopped");
	if (value === "live") return match.status || t("pluginQuality.copy.live");
	return match.time !== null
		? new Date(match.time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
		: match.date || t("pluginQuality.copy.timeTbd");
}

function clockTone(match: Match) {
	return ["live", "penalties"].includes(stage(match)) ? "text-emerald-400" : "text-text-dim";
}

function TeamBadge({ name, image, large = false }: { name: string; image: string; large?: boolean }) {
	return (
		<span
			className={`grid shrink-0 place-items-center overflow-hidden rounded-full bg-white/8 font-semibold text-white/70 ${large ? "size-12 text-sm" : "size-7 text-[10px]"}`}
		>
			{image ? (
				<img
					src={image}
					alt=""
					className="size-full object-contain"
					onError={(event) => {
						event.currentTarget.style.display = "none";
					}}
				/>
			) : (
				name.trim().slice(0, 1).toUpperCase()
			)}
		</span>
	);
}

function sportLabel(t: Translate, value: string) {
	const sport = value.toLowerCase();
	if (sport.includes("basket")) return t("pluginQuality.copy.basketball");
	if (sport.includes("tennis")) return t("pluginQuality.copy.tennis");
	if (sport.includes("motorsport") || sport.includes("motor racing")) return t("pluginQuality.copy.motorsport");
	return value || t("pluginQuality.copy.sportMatch");
}

let refresh = () => {};
export function SportsBackground({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const translate = useRef(t);
	translate.current = t;
	const snap = useSyncExternalStore(subscribe, getState);
	const preferences = useRef(settings);
	preferences.current = settings;
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const followed = snap.follows;
		let enabled = true;
		let polling = false;
		let timer: number | undefined;
		let failures = 0;
		let offset = 0;
		const seen = new Set<string>(read("seen", []));
		const snapshots = new Map<string, Match[]>();
		const run = async () => {
			if (!enabled || polling) return;
			window.clearTimeout(timer);
			polling = true;
			const group = followed.slice(offset, offset + 5);
			offset = offset + 5 >= followed.length ? 0 : offset + 5;
			if (group.length) {
				update({ busy: true });
				const replies = await Promise.allSettled(group.map((item) => matches(item)));
				if (!enabled) return;
				const now = Date.now();
				const last = new Map(state.events.map((event) => [event.id, event]));
				const messages = new Map<string, string>();
				let priorityEvent: string | undefined;
				for (const [index, reply] of replies.entries()) {
					if (reply.status !== "fulfilled") continue;
					const follow = group[index];
					snapshots.set(`${follow.kind}:${follow.id}`, reply.value);
					if (!follow.alerts || preferences.current.alerts === false) continue;
					for (const item of reply.value) {
						const note = alertText(last.get(item.id), item, now);
						const key = `${item.id}:${note}:${note === "Score changed" ? item.score : note === "Starts soon" ? item.time : item.status}`;
						if (!note || seen.has(key)) continue;
						seen.add(key);
						if (note === "Score changed") priorityEvent = item.id;
						const localeKeys = {
							"Final result": "finalResult",
							"Half time": "halfTime",
							"Match started": "matchStarted",
							"Score changed": "scoreChanged",
							"Starts soon": "startsSoon",
						} as const;
						const label = localeKeys[note as keyof typeof localeKeys];
						messages.set(
							item.id,
							`${label ? translate.current(`pluginQuality.copy.${label}`) : note} · ${item.name}${item.score ? ` · ${item.score}` : ""}`,
						);
					}
				}
				const errors = replies.filter((reply) => reply.status === "rejected");
				const success = errors.length < replies.length;
				failures = success ? 0 : failures + 1;
				const events = new Map<string, Match>();
				for (const items of snapshots.values()) for (const item of items) events.set(item.id, item);
				const list =
					events.size || success ? [...events.values()].sort((a, b) => (a.time ?? 0) - (b.time ?? 0)) : state.events;
				const priorityIndex = priorityEvent
					? available(list, now).findIndex((event) => event.id === priorityEvent)
					: -1;
				const firstError = errors[0];
				update({
					events: list,
					at: success ? now : state.at,
					busy: false,
					error: firstError ? String(firstError.reason) : "",
					...(priorityIndex >= 0 ? { selected: priorityIndex } : {}),
				});
				save("events", list);
				save("seen", [...seen].slice(-400));
				if (seen.size > 500) for (const key of [...seen].slice(0, seen.size - 400)) seen.delete(key);
				if (messages.size && preferences.current.quiet !== true) {
					const text = messages.size === 1 ? [...messages.values()][0] : `${messages.size} followed match updates`;
					update({ notice: { key: String(now), text } });
					if (preferences.current.sound === true) playAlert();
				}
			} else if (!followed.length) {
				if (state.events.length) save("events", []);
				update({ events: [], busy: false, notice: undefined, error: "" });
			}
			polling = false;
			const minutes = Number(preferences.current.refreshMinutes);
			const idle = Number.isFinite(minutes) ? Math.min(60, Math.max(2, minutes)) * 60_000 : 300_000;
			const delay = failures
				? Math.min(900_000, 120_000 * 2 ** Math.min(failures - 1, 3))
				: available(state.events, Date.now()).length
					? 60_000
					: idle;
			if (followed.length) timer = window.setTimeout(() => void run(), delay);
		};
		const manual = () => {
			void run();
		};
		refresh = manual;
		window.addEventListener("online", manual);
		manual();
		return () => {
			enabled = false;
			window.clearTimeout(timer);
			window.removeEventListener("online", manual);
			refresh = () => {};
		};
	}, [snap.follows]);
	useEffect(() => {
		const id = window.setInterval(() => setNow(Date.now()), 15_000);
		return () => window.clearInterval(id);
	}, []);
	const live = available(snap.events, now);
	const current = live[snap.selected % Math.max(1, live.length)];
	useEffect(() => {
		if (settings.rotate === false || live.length <= 1) return;
		const id = window.setInterval(() => {
			if (Date.now() >= state.manualUntil) update({ selected: state.selected + 1 });
		}, 12_000);
		return () => window.clearInterval(id);
	}, [settings.rotate, live.length]);
	const right = current ? timeLabel(current, now) : "";
	const currentStage = current ? stage(current) : "scheduled";
	const clock = current
		? currentStage === "scheduled" && current.time !== null
			? `${Math.max(1, Math.ceil((current.time - now) / 60_000))}m`
			: matchClockLabel(current, now)
		: "";
	useEffect(() => {
		(
			globalThis as typeof globalThis & {
				__ISLAND_PLUGIN_SDK__?: { setPluginActivity: (id: string, value: unknown) => void };
			}
		).__ISLAND_PLUGIN_SDK__?.setPluginActivity(sportId, {
			active: !!current,
			priority: 48,
			left: current?.name,
			right,
			activityKey: settings.expand !== false ? snap.notice?.key : undefined,
			sports: current
				? {
						home: current.home || current.name,
						away: current.away || "",
						homeShort: current.homeShort,
						awayShort: current.awayShort,
						state: stage(current),
						score: current.score,
						clock,
						phase: stageLabel(t, current),
						sport: current.sport,
						homeBadge: current.homeBadge,
						awayBadge: current.awayBadge,
					}
				: undefined,
		});
	}, [current, clock, right, settings.expand, snap.notice?.key, t]);
	return null;
}

function playAlert() {
	try {
		const ctx = new AudioContext();
		const tone = ctx.createOscillator();
		const gain = ctx.createGain();
		gain.gain.value = 0.045;
		tone.frequency.value = 523;
		tone.connect(gain).connect(ctx.destination);
		tone.onended = () => {
			void ctx.close();
		};
		tone.start();
		tone.stop(ctx.currentTime + 0.18);
	} catch {
		/* Visual updates still work with unavailable audio. */
	}
}

export function LiveSportsWidget() {
	const t = useT();
	const snap = useSyncExternalStore(subscribe, getState);
	const { keepOpen } = useIsland();
	const [page, setPage] = useState("matches");
	const [view, setView] = useState("upcoming");
	const [expandedMatchId, setExpandedMatchId] = useState<string | null>(null);
	const [kind, setKind] = useState<FollowKind | "player">("team");
	const [query, setQuery] = useState("");
	const [hits, setHits] = useState<Awaited<ReturnType<typeof searchSports>>>([]);
	const [localError, setLocalError] = useState("");
	const [busy, setBusy] = useState(false);
	const [table, setTable] = useState<Awaited<ReturnType<typeof standings>>>([]);
	const [season, setSeason] = useState(String(new Date().getFullYear()));
	const [league, setLeague] = useState("4359");
	const [panelTime, setPanelTime] = useState(Date.now);
	useEffect(() => {
		const id = window.setInterval(() => setPanelTime(Date.now()), 15_000);
		return () => window.clearInterval(id);
	}, []);
	const live = available(snap.events, panelTime);
	const current = live[snap.selected % Math.max(1, live.length)];
	const order = (item: Follow, delta: number) => {
		const list = [...snap.follows];
		const i = list.findIndex((row) => same(row, item));
		if (i + delta < 0 || i + delta >= list.length) return;
		[list[i], list[i + delta]] = [list[i + delta], list[i]];
		follows(list);
	};
	const add = (item: Follow) => {
		if (snap.follows.some((row) => same(row, item))) return;
		if (snap.follows.length >= 20) return setLocalError("Limit: 20 followed items.");
		follows([...snap.follows, item]);
	};
	useEffect(() => () => keepOpen(false, "sports-search"), [keepOpen]);
	const list = snap.events.filter((match) => {
		const stageName = stage(match);
		if (view === "today")
			return match.time !== null
				? new Date(match.time).toDateString() === new Date(panelTime).toDateString()
				: match.date === new Date(panelTime).toLocaleDateString("en-CA");
		return view === "results"
			? ["finished", "stopped"].includes(stageName)
			: !["finished", "stopped"].includes(stageName);
	});
	const orderedList = view === "results" ? [...list].reverse() : list;
	const featured = orderedList.find((match) => match.id === expandedMatchId) ?? current ?? orderedList[0];
	const featuredSingle = Boolean(
		featured && !featured.away && /formula|motor|race/i.test(`${featured.sport} ${featured.name}`),
	);
	const moveMatch = (delta: number) => {
		if (orderedList.length < 2 || !featured) return;
		const index = orderedList.findIndex((match) => match.id === featured.id);
		setExpandedMatchId(orderedList[(index + delta + orderedList.length) % orderedList.length].id);
		update({ manualUntil: Date.now() + 30_000 });
	};
	useEffect(() => {
		if (!expandedMatchId) return;
		const timeout = window.setTimeout(
			() => setExpandedMatchId(null),
			Math.max(0, snap.manualUntil - Date.now()) + 12_100,
		);
		return () => window.clearTimeout(timeout);
	}, [expandedMatchId, snap.manualUntil]);
	return (
		<section
			className="flex h-full min-h-0 flex-col gap-2 text-xs"
			data-no-drag
			onPointerDownCapture={() => keepOpen(true, "sports-interaction")}
			onPointerUpCapture={(event) => {
				const root = event.currentTarget;
				window.setTimeout(() => {
					if (!root.contains(document.activeElement)) keepOpen(false, "sports-interaction");
				}, 0);
			}}
			onFocusCapture={() => keepOpen(true, "sports-interaction")}
			onBlurCapture={(event) =>
				(() => {
					const root = event.currentTarget;
					window.setTimeout(() => {
						if (!root.contains(document.activeElement)) keepOpen(false, "sports-interaction");
					}, 0);
				})()
			}
		>
			<header className="flex items-center justify-between gap-2">
				<span className="flex items-center gap-2 font-semibold">
					<TrophyIcon size={16} />
					{t("pluginQuality.copy.liveSports")}
				</span>
				<span className="text-text-dim">
					{snap.at ? `TheSportsDB · ${new Date(snap.at).toLocaleTimeString()}` : "TheSportsDB"}
				</span>
				<TextButton onClick={() => refresh()} disabled={snap.busy || !snap.follows.length}>
					{snap.busy ? t("pluginQuality.copy.refreshing") : t("pluginQuality.copy.refresh")}
				</TextButton>
			</header>
			<nav className="flex gap-1">
				{[
					["matches", t("pluginQuality.copy.matches")],
					["follow", t("pluginQuality.copy.following")],
					["table", t("pluginQuality.copy.standings")],
				].map(([id, title]) => (
					<TextButton
						key={id}
						aria-pressed={page === id}
						onClick={() => {
							setPage(id);
							setLocalError("");
						}}
					>
						{title}
					</TextButton>
				))}
			</nav>
			{(localError || snap.error) && (
				<p role="alert" className="text-danger">
					{snap.error === "Unable to save Live Sports data on this device"
						? t("pluginQuality.settingsFailed")
						: t("pluginQuality.copy.sportsError")}
				</p>
			)}
			{snap.notice && <p className="truncate text-sky-300">{snap.notice.text}</p>}
			<div className="min-h-0 flex-1 space-y-2 overflow-auto" data-scroll>
				{page === "matches" && (
					<>
						<div className="flex items-center justify-between gap-2">
							<Select
								value={view}
								aria-label={t("pluginQuality.copy.matchDateRange")}
								onChange={(e) => {
									setView(e.target.value);
									setExpandedMatchId(null);
								}}
							>
								<option value="upcoming">{t("pluginQuality.copy.upcomingAndLive")}</option>
								<option value="today">{t("pluginQuality.copy.today")}</option>
								<option value="results">{t("pluginQuality.copy.recentResults")}</option>
							</Select>
							<span className="text-[10px] text-text-dim">
								{t("pluginQuality.copy.matchesCount", { n: list.length })}
							</span>
						</div>
						{featured && view !== "results" && (
							<article className="space-y-2 rounded-2xl bg-white/5 p-3 ring-1 ring-white/6">
								<div className="flex items-center justify-between gap-2 text-[10px] text-text-dim">
									<span className="truncate">{featured.league || sportLabel(t, featured.sport)}</span>
									<span className="shrink-0">{stageLabel(t, featured)}</span>
								</div>
								{featuredSingle ? (
									<div className="flex items-center justify-center gap-4 py-3 text-center">
										<TrophyIcon size={30} className="shrink-0 text-amber-200/75" />
										<div className="min-w-0">
											<div className="truncate font-semibold">{featured.name}</div>
											<div className="font-mono text-2xl font-semibold tabular-nums">
												{featured.score || stageLabel(t, featured)}
											</div>
											{["live", "half", "penalties", "paused"].includes(stage(featured)) && (
												<div className={`font-mono text-[11px] font-semibold tabular-nums ${clockTone(featured)}`}>
													{matchClockLabel(featured, panelTime)}
												</div>
											)}
											<div className="truncate text-[10px] text-text-dim">
												{featured.status || (featured.time ? new Date(featured.time).toLocaleString() : featured.date)}
											</div>
										</div>
									</div>
								) : (
									<div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
										<div className="flex min-w-0 flex-col items-center gap-1.5 text-center">
											<TeamBadge name={featured.home || featured.name} image={featured.homeBadge} large />
											<span className="max-w-full truncate font-medium">{featured.home || featured.name}</span>
										</div>
										<div className="min-w-16 text-center">
											<div className="font-mono text-3xl font-semibold tracking-tight tabular-nums">
												{featured.score || "–"}
											</div>
											{["live", "half", "penalties", "paused"].includes(stage(featured)) && (
												<div className={`font-mono text-[11px] font-semibold tabular-nums ${clockTone(featured)}`}>
													{matchClockLabel(featured, panelTime)}
												</div>
											)}
											<div className="max-w-36 truncate text-[10px] text-text-dim">
												{featured.status || (featured.time ? new Date(featured.time).toLocaleString() : featured.date)}
											</div>
										</div>
										<div className="flex min-w-0 flex-col items-center gap-1.5 text-center">
											<TeamBadge name={featured.away || featured.name} image={featured.awayBadge} large />
											<span className="max-w-full truncate font-medium">{featured.away || "—"}</span>
										</div>
									</div>
								)}
								<div className="flex items-center justify-between border-t border-white/8 pt-1.5">
									<span className="text-[10px] text-text-dim">
										{sportLabel(t, featured.sport)} · {timeLabel(featured, panelTime)}
									</span>
									{orderedList.length > 1 && (
										<div className="flex items-center gap-1">
											<button
												type="button"
												className="rounded-full p-1 hover:bg-white/10"
												aria-label={t("pluginQuality.copy.previousMatch")}
												onClick={() => moveMatch(-1)}
											>
												<ChevronLeftIcon size={14} />
											</button>
											<span className="min-w-8 text-center text-[10px] tabular-nums text-text-dim">
												{orderedList.findIndex((match) => match.id === featured.id) + 1} / {orderedList.length}
											</span>
											<button
												type="button"
												className="rounded-full p-1 hover:bg-white/10"
												aria-label={t("pluginQuality.copy.nextMatch")}
												onClick={() => moveMatch(1)}
											>
												<ChevronRightIcon size={14} />
											</button>
										</div>
									)}
								</div>
							</article>
						)}
						{!list.length && (
							<p className="rounded-xl bg-white/4 p-3 text-text-dim">{t("pluginQuality.copy.emptyMatches")}</p>
						)}
						<div className="space-y-1.5">
							{orderedList.map((item) => (
								<div
									className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl bg-white/[0.035] p-2"
									key={item.id}
								>
									<div className="flex min-w-0 items-center gap-2">
										<TeamBadge name={item.home || item.name} image={item.homeBadge} />
										<button
											type="button"
											className="min-w-0 text-left"
											onClick={() => {
												setExpandedMatchId(item.id);
												update({ manualUntil: Date.now() + 30_000 });
											}}
										>
											<div className="truncate font-medium">
												{item.home && item.away ? `${item.home} · ${item.away}` : item.name}
											</div>
											<div className="truncate text-[10px] text-text-dim">
												{item.league || sportLabel(t, item.sport)} ·{" "}
												{item.time !== null ? new Date(item.time).toLocaleString() : item.date}
											</div>
										</button>
									</div>
									<div className="flex shrink-0 items-center gap-1.5">
										<span className="min-w-12 text-right font-mono font-semibold tabular-nums">
											{item.score || stageLabel(t, item)}
										</span>
										<TextButton onClick={() => add({ id: item.id, name: item.name, kind: "event", alerts: true })}>
											{t("pluginQuality.copy.follow")}
										</TextButton>
										<TextButton onClick={() => void openExternal(`https://www.thesportsdb.com/event/${item.id}`)}>
											{t("pluginQuality.copy.details")}
										</TextButton>
									</div>
								</div>
							))}
						</div>
					</>
				)}
				{page === "follow" && (
					<>
						<form
							className="flex items-center gap-2"
							onSubmit={(e) => {
								e.preventDefault();
								setBusy(true);
								keepOpen(true, "sports-search-request");
								setLocalError("");
								setHits([]);
								void searchSports(kind, query)
									.then(setHits)
									.catch((e: unknown) => setLocalError(String(e)))
									.finally(() => {
										setBusy(false);
										keepOpen(false, "sports-search-request");
									});
							}}
						>
							<Select
								aria-label={t("pluginQuality.copy.sportsSearchType")}
								value={kind}
								onChange={(e) => setKind(e.target.value as typeof kind)}
							>
								<option value="team">{t("pluginQuality.copy.teams")}</option>
								<option value="league">{t("pluginQuality.copy.leagues")}</option>
								<option value="event">{t("pluginQuality.copy.matches")}</option>
								<option value="player">{t("pluginQuality.copy.athletes")}</option>
							</Select>
							<Input
								className="min-w-0 flex-1"
								aria-label={t("pluginQuality.copy.sportsSearch")}
								maxLength={48}
								value={query}
								onChange={(e) => setQuery(e.target.value)}
								onPointerDown={(e) => {
									const field = e.currentTarget;
									void command("focus_island")
										.then(() => field.isConnected && field.focus())
										.catch(() => {});
								}}
								onFocus={() => keepOpen(true, "sports-search")}
								onBlur={() => keepOpen(false, "sports-search")}
							/>
							<Button type="submit" disabled={!query.trim() || busy}>
								{t("pluginQuality.copy.search")}
							</Button>
						</form>
						{[...presets.slice(0, 2), ...hits]
							.filter(
								(hit, index, all) => all.findIndex((item) => item.id === hit.id && item.kind === hit.kind) === index,
							)
							.map((hit) => (
								<div key={`${hit.kind}:${hit.id}`} className="flex items-center justify-between gap-2 p-1">
									<span>{hit.name}</span>
									{hit.kind === "player" ? (
										<TextButton onClick={() => void openExternal(`https://www.thesportsdb.com/player/${hit.id}`)}>
											{t("pluginQuality.copy.profile")}
										</TextButton>
									) : (
										<TextButton
											disabled={snap.follows.some((item) => item.id === hit.id && item.kind === hit.kind)}
											onClick={() => {
												if (hit.kind !== "player") add({ ...hit, kind: hit.kind });
											}}
										>
											{t("pluginQuality.copy.follow")}
										</TextButton>
									)}
								</div>
							))}
						{snap.follows.map((item, i) => (
							<div key={`${item.kind}:${item.id}`} className="flex items-center gap-1 rounded-lg bg-white/6 p-2">
								<span className="min-w-0 flex-1 truncate">{item.name}</span>
								<TextButton
									aria-pressed={item.alerts}
									onClick={() =>
										follows(snap.follows.map((row) => (same(row, item) ? { ...row, alerts: !row.alerts } : row)))
									}
								>
									{item.alerts ? t("pluginQuality.copy.alertsOn") : t("pluginQuality.copy.alertsOff")}
								</TextButton>
								<TextButton
									aria-label={t("pluginQuality.copy.moveUp")}
									disabled={i === 0}
									onClick={() => order(item, -1)}
								>
									↑
								</TextButton>
								<TextButton
									aria-label={t("pluginQuality.copy.moveDown")}
									disabled={i === snap.follows.length - 1}
									onClick={() => order(item, 1)}
								>
									↓
								</TextButton>
								<TextButton onClick={() => follows(snap.follows.filter((row) => !same(row, item)))}>
									{t("pluginQuality.copy.remove")}
								</TextButton>
							</div>
						))}
					</>
				)}
				{page === "table" && (
					<>
						<div className="flex gap-2">
							<Select
								aria-label={t("pluginQuality.copy.league")}
								value={league}
								onChange={(e) => {
									setLeague(e.target.value);
									setTable([]);
								}}
							>
								{[...presets, ...snap.follows]
									.filter(
										(item, index, all) => item.kind === "league" && all.findIndex((row) => same(row, item)) === index,
									)
									.map((item) => (
										<option key={item.id} value={item.id}>
											{item.name}
										</option>
									))}
							</Select>
							<Select
								aria-label={t("pluginQuality.copy.season")}
								value={season}
								onChange={(e) => {
									setSeason(e.target.value);
									setTable([]);
								}}
							>
								{[new Date().getFullYear(), new Date().getFullYear() - 1, new Date().getFullYear() - 2]
									.flatMap((year) => [String(year), `${year}-${year + 1}`])
									.map((item) => (
										<option key={item}>{item}</option>
									))}
							</Select>
							<Button
								disabled={busy}
								onClick={() => {
									setBusy(true);
									setLocalError("");
									setTable([]);
									void standings(league, season)
										.then(setTable)
										.catch((e: unknown) => setLocalError(String(e)))
										.finally(() => setBusy(false));
								}}
							>
								{t("pluginQuality.copy.load")}
							</Button>
						</div>
						<p className="text-text-dim">{t("pluginQuality.copy.freeAPIResultsMayIncludeOnlyPartOfTheStandings")}</p>
						{table.map((row) => (
							<div key={`${row.rank}:${row.name}`} className="flex justify-between rounded-lg bg-white/6 p-2">
								<span>
									{row.rank} · {row.name}
								</span>
								<span>{t("pluginQuality.copy.standingsRow", { played: row.played, points: row.points })}</span>
							</div>
						))}
					</>
				)}
			</div>
		</section>
	);
}
