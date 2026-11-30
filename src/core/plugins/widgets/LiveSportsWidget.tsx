import { RadioIcon, TrophyIcon } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button, TextButton } from "../../../components/ui/button";
import { Input, Select } from "../../../components/ui/form";
import { command, openExternal } from "../../bridge";
import { useIsland } from "../../island";
import {
	type Follow,
	type FollowKind,
	type Match,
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
	notice?: { key: string; text: string };
};
let state: State = {
	follows: read("follows", []),
	events: read("events", []),
	selected: 0,
	busy: false,
	error: "",
	at: 0,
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
			["live", "half"].includes(stage(match)) ||
			(stage(match) === "scheduled" && match.time !== null && match.time > now && match.time - now < 15 * 60_000),
	);
function timeLabel(match: Match, now: number) {
	if (match.score || stage(match) !== "scheduled") return [match.score, match.status].filter(Boolean).join(" · ");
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

let refresh = () => {};
export function SportsBackground({ settings }: { settings: Record<string, unknown> }) {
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
						messages.set(item.id, `${note}: ${item.name}${item.score ? ` · ${item.score}` : ""}`);
					}
				}
				const errors = replies.filter((reply) => reply.status === "rejected");
				const success = errors.length < replies.length;
				failures = success ? 0 : failures + 1;
				const events = new Map<string, Match>();
				for (const items of snapshots.values()) for (const item of items) events.set(item.id, item);
				const list =
					events.size || success ? [...events.values()].sort((a, b) => (a.time ?? 0) - (b.time ?? 0)) : state.events;
				const firstError = errors[0];
				update({
					events: list,
					at: success ? now : state.at,
					busy: false,
					error: firstError ? String(firstError.reason) : "",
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
		const id = window.setInterval(() => update({ selected: state.selected + 1 }), 12_000);
		return () => window.clearInterval(id);
	}, [settings.rotate, live.length]);
	const right = current ? timeLabel(current, now) : "";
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
		});
	}, [current, right, settings.expand, snap.notice?.key]);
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
	const snap = useSyncExternalStore(subscribe, getState);
	const { keepOpen } = useIsland();
	const [page, setPage] = useState("matches");
	const [view, setView] = useState("upcoming");
	const [kind, setKind] = useState<FollowKind | "player">("team");
	const [query, setQuery] = useState("");
	const [hits, setHits] = useState<Awaited<ReturnType<typeof searchSports>>>([]);
	const [localError, setLocalError] = useState("");
	const [busy, setBusy] = useState(false);
	const [table, setTable] = useState<Awaited<ReturnType<typeof standings>>>([]);
	const [season, setSeason] = useState(String(new Date().getFullYear()));
	const [league, setLeague] = useState("4359");
	const panelTime = Date.now();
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
	return (
		<section className="flex h-full min-h-0 flex-col gap-2 text-xs" data-no-drag>
			<header className="flex items-center justify-between gap-2">
				<span className="flex items-center gap-2 font-semibold">
					<TrophyIcon size={16} />
					Live Sports
				</span>
				<span className="text-text-dim">
					{snap.at ? `TheSportsDB · ${new Date(snap.at).toLocaleTimeString()}` : "TheSportsDB"}
				</span>
				<TextButton onClick={() => refresh()} disabled={snap.busy || !snap.follows.length}>
					{snap.busy ? "Refreshing…" : "Refresh"}
				</TextButton>
			</header>
			<nav className="flex gap-1">
				{[
					["matches", "Matches"],
					["follow", "Following"],
					["table", "Standings"],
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
					{localError || snap.error}
				</p>
			)}
			{snap.notice && <p className="truncate text-sky-300">{snap.notice.text}</p>}
			<div className="min-h-0 flex-1 space-y-2 overflow-auto" data-scroll>
				{page === "matches" && (
					<>
						{current && (
							<div className="flex items-center justify-between rounded-xl bg-sky-400/10 p-2">
								<span className="flex items-center gap-1">
									<RadioIcon size={13} />
									{current.name} · {timeLabel(current, panelTime)}
								</span>
								{live.length > 1 && (
									<TextButton onClick={() => update({ selected: snap.selected + 1 })}>Next match</TextButton>
								)}
							</div>
						)}
						<Select value={view} aria-label="Match date range" onChange={(e) => setView(e.target.value)}>
							<option value="upcoming">Upcoming / live</option>
							<option value="today">Today</option>
							<option value="results">Recent results</option>
						</Select>
						{!list.length && (
							<p className="text-text-dim">No matches from the data source. Follow a team or league to start.</p>
						)}
						{(view === "results" ? [...list].reverse() : list).map((item) => (
							<div className="flex items-center justify-between gap-2 rounded-xl bg-white/6 p-2" key={item.id}>
								<div className="min-w-0">
									<div className="truncate font-semibold">
										{item.home && item.away ? `${item.home} vs ${item.away}` : item.name}
									</div>
									<div className="text-text-dim">
										{item.league} · {item.time !== null ? new Date(item.time).toLocaleString() : item.date}
									</div>
								</div>
								<span className="shrink-0">{timeLabel(item, panelTime)}</span>
								<TextButton onClick={() => add({ id: item.id, name: item.name, kind: "event", alerts: true })}>
									Follow
								</TextButton>
								<TextButton onClick={() => void openExternal(`https://www.thesportsdb.com/event/${item.id}`)}>
									Details
								</TextButton>
							</div>
						))}
					</>
				)}
				{page === "follow" && (
					<>
						<form
							className="flex items-center gap-2"
							onSubmit={(e) => {
								e.preventDefault();
								setBusy(true);
								setLocalError("");
								setHits([]);
								void searchSports(kind, query)
									.then(setHits)
									.catch((e: unknown) => setLocalError(String(e)))
									.finally(() => setBusy(false));
							}}
						>
							<Select
								aria-label="Sports search type"
								value={kind}
								onChange={(e) => setKind(e.target.value as typeof kind)}
							>
								<option value="team">Teams</option>
								<option value="league">Leagues</option>
								<option value="event">Matches</option>
								<option value="player">Athletes</option>
							</Select>
							<Input
								className="min-w-0 flex-1"
								aria-label="Sports search"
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
								Search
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
											Profile
										</TextButton>
									) : (
										<TextButton
											disabled={snap.follows.some((item) => item.id === hit.id && item.kind === hit.kind)}
											onClick={() => {
												if (hit.kind !== "player") add({ ...hit, kind: hit.kind });
											}}
										>
											Follow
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
									{item.alerts ? "Alerts on" : "Alerts off"}
								</TextButton>
								<TextButton aria-label="Move up" disabled={i === 0} onClick={() => order(item, -1)}>
									↑
								</TextButton>
								<TextButton
									aria-label="Move down"
									disabled={i === snap.follows.length - 1}
									onClick={() => order(item, 1)}
								>
									↓
								</TextButton>
								<TextButton onClick={() => follows(snap.follows.filter((row) => !same(row, item)))}>Remove</TextButton>
							</div>
						))}
					</>
				)}
				{page === "table" && (
					<>
						<div className="flex gap-2">
							<Select
								aria-label="League"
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
								aria-label="Season"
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
								Load
							</Button>
						</div>
						<p className="text-text-dim">Free API results may include only part of the standings.</p>
						{table.map((row) => (
							<div key={`${row.rank}:${row.name}`} className="flex justify-between rounded-lg bg-white/6 p-2">
								<span>
									{row.rank} · {row.name}
								</span>
								<span>
									{row.played} played · {row.points} pts
								</span>
							</div>
						))}
					</>
				)}
			</div>
		</section>
	);
}
