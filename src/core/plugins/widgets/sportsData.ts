import { command } from "../../bridge";

export { matchClockLabel, stage } from "./sportsClock";

type Raw = Record<string, unknown>;
export type FollowKind = "team" | "league" | "event";
export type Follow = { id: string; name: string; kind: FollowKind; alerts: boolean };
export type Match = {
	id: string;
	name: string;
	league: string;
	home: string;
	away: string;
	homeShort: string;
	awayShort: string;
	time: number | null;
	date: string;
	status: string;
	progress: string;
	progressAt: number | null;
	score: string;
	sport: string;
	homeBadge: string;
	awayBadge: string;
};
export const sportId = "com.island.live-sports";
export const presets: Follow[] = [
	{ id: "134647", name: "浙江职业足球俱乐部 · Zhejiang Professional", kind: "team", alerts: true },
	{ id: "4359", name: "中超 · Chinese Super League", kind: "league", alerts: true },
	...[
		["4328", "English Premier League"],
		["4335", "Spanish La Liga"],
		["4331", "German Bundesliga"],
		["4332", "Italian Serie A"],
		["4334", "French Ligue 1"],
		["4480", "UEFA Champions League"],
		["4387", "NBA"],
		["4370", "Formula 1"],
	].map(([id, name]): Follow => ({ id, name, kind: "league", alerts: true })),
];
const text = (row: Raw, key: string) =>
	typeof row[key] === "string" ? row[key].trim() : typeof row[key] === "number" ? String(row[key]) : "";
const firstText = (row: Raw, ...keys: string[]) => keys.map((key) => text(row, key)).find(Boolean) ?? "";
const isId = (value: string) => /^\d{1,12}$/.test(value);

const ignoredTeamWords = new Set(["afc", "ac", "cf", "fc", "fk", "sc", "club", "football", "basketball", "team"]);

/** Build a compact, readable label when an event has no official short-name field. */
export function compactTeamName(name: string) {
	const words =
		name
			.normalize("NFKD")
			.replace(/[\u0300-\u036f]/g, "")
			.match(/[\p{L}\p{N}]+/gu)
			?.filter((word) => !ignoredTeamWords.has(word.toLowerCase())) ?? [];
	if (!words.length) return name.trim().slice(0, 3).toUpperCase();
	if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
	if (words.length === 2) return words[0].slice(0, 3).toUpperCase();
	return words
		.slice(0, 3)
		.map((word) => word[0])
		.join("")
		.toUpperCase();
}

function sourceShortName(row: Raw, side: "Home" | "Away") {
	const lower = side.toLowerCase();
	const abbreviation = firstText(
		row,
		`str${side}TeamAbbreviation`,
		`str${side}TeamAbbr`,
		`${lower}TeamAbbreviation`,
		`${lower}Abbreviation`,
		`${lower}Abbr`,
	);
	if (abbreviation) {
		const compact = abbreviation.replace(/[^\p{L}\p{N}]/gu, "");
		if (compact.length >= 2 && compact.length <= 4) return compact.toUpperCase();
	}
	const shortName = firstText(
		row,
		`str${side}TeamShortName`,
		`str${side}TeamShort`,
		`${lower}TeamShortName`,
		`${lower}ShortName`,
	);
	if (!shortName) return "";
	return shortName.length <= 10 ? shortName : compactTeamName(shortName);
}

export function compactTeamPair(home: string, away: string, homeShort = "", awayShort = "") {
	let homeName = homeShort || compactTeamName(home);
	let awayName = awayShort || compactTeamName(away);
	if (homeName.toLocaleLowerCase() === awayName.toLocaleLowerCase() && home !== away) {
		const homeWords = home.match(/[\p{L}\p{N}]+/gu) ?? [];
		const awayWords = away.match(/[\p{L}\p{N}]+/gu) ?? [];
		const differingIndex = homeWords.findIndex((word, index) => word.toLowerCase() !== awayWords[index]?.toLowerCase());
		if (differingIndex >= 0) {
			homeName = homeWords[differingIndex].slice(0, 3).toUpperCase();
			awayName = (awayWords[differingIndex] ?? away).slice(0, 3).toUpperCase();
		} else {
			homeName = `${homeName} 1`;
			awayName = `${awayName} 2`;
		}
	}
	return { home: homeName, away: awayName };
}
export function rows(value: unknown): Raw[] {
	if (value === null) return [];
	if (!Array.isArray(value)) throw Error("Unexpected sports data response");
	return value.filter((row): row is Raw => !!row && typeof row === "object" && !Array.isArray(row));
}

export function parseMatch(row: Raw, receivedAt = Date.now()): Match | null {
	return parseMatchAt(row, receivedAt);
}

function parseMatchAt(row: Raw, receivedAt: number): Match | null {
	const id = text(row, "idEvent");
	const name = text(row, "strEvent");
	if (!isId(id) || !name) return null;
	const stamp = text(row, "strTimestamp");
	const date = text(row, "dateEvent");
	const time = text(row, "strTime");
	const timestamp = stamp || (date && time && time !== "00:00:00" ? `${date}T${time}` : "");
	const parsed = timestamp ? Date.parse(/(?:Z|[+-]\d\d:\d\d)$/i.test(timestamp) ? timestamp : `${timestamp}Z`) : NaN;
	const progress = firstText(row, "strProgress", "progress").slice(0, 32);
	const updated = firstText(row, "updated", "strUpdated", "dateUpdated");
	const progressAt = parseApiTimestamp(updated) ?? (progress ? receivedAt : null);
	const home = text(row, "intHomeScore");
	const away = text(row, "intAwayScore");
	const homeName = text(row, "strHomeTeam");
	const awayName = text(row, "strAwayTeam");
	return {
		id,
		name,
		league: text(row, "strLeague"),
		home: homeName,
		away: awayName,
		homeShort: sourceShortName(row, "Home") || compactTeamName(homeName),
		awayShort: sourceShortName(row, "Away") || compactTeamName(awayName),
		time: Number.isFinite(parsed) ? parsed : null,
		date,
		status: text(row, "strStatus"),
		progress,
		progressAt,
		score: /^\d+$/.test(home) && /^\d+$/.test(away) ? `${home}–${away}` : "",
		sport: text(row, "strSport"),
		homeBadge: safeImage(text(row, "strHomeTeamBadge")),
		awayBadge: safeImage(text(row, "strAwayTeamBadge")),
	};
}

function parseApiTimestamp(value: string) {
	if (!value) return null;
	const normalized = value.trim().replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2})?.*)$/, "$1T$2");
	const parsed = Date.parse(/(?:Z|[+-]\d\d:\d\d)$/i.test(normalized) ? normalized : `${normalized}Z`);
	return Number.isFinite(parsed) ? parsed : null;
}

function safeImage(value: string) {
	try {
		return new URL(value).protocol === "https:" ? value : "";
	} catch {
		return "";
	}
}

const pending = new Map<string, Promise<Raw[]>>();
const cache = new Map<string, { rows: Raw[]; at: number }>();
let retryAt = 0;
async function query(route: string, value: string, key: string, ttl: number, season?: string): Promise<Raw[]> {
	const requestKey = JSON.stringify([route, value, season]);
	const memo = cache.get(requestKey);
	if (memo && Date.now() - memo.at < ttl) return memo.rows;
	const running = pending.get(requestKey);
	if (running) return running;
	if (retryAt > Date.now()) throw Error("TheSportsDB is rate limiting requests. Try again in a minute.");
	const result = command<Record<string, unknown>>("sports_data", { route, value, season })
		.then((data) => {
			if (!data || !(key in data)) throw Error("TheSportsDB did not return this data");
			const value = rows(data[key]);
			if (cache.size >= 100) {
				const first = cache.keys().next().value;
				if (first) cache.delete(first);
			}
			cache.set(requestKey, { rows: value, at: Date.now() });
			return value;
		})
		.catch((error: unknown) => {
			if (/429|rate limited/.test(String(error))) retryAt = Date.now() + 60_000;
			throw error;
		})
		.finally(() => pending.delete(requestKey));
	pending.set(requestKey, result);
	return result;
}

export async function matches(follow: Follow, ttl = 60_000): Promise<Match[]> {
	const id = follow.id;
	const replies = await Promise.allSettled(
		follow.kind === "event"
			? [query("event", id, "events", ttl)]
			: follow.kind === "team"
				? [query("team_next", id, "events", ttl), query("team_last", id, "results", ttl)]
				: [query("league_next", id, "events", ttl), query("league_last", id, "events", ttl)],
	);
	const successful = replies.flatMap((reply) => (reply.status === "fulfilled" ? [reply.value] : []));
	if (!successful.length)
		throw Error(String(replies.find((reply) => reply.status === "rejected")?.reason ?? "Sports data unavailable"));
	return successful
		.flat()
		.map(parseMatch)
		.filter((match): match is Match => match !== null);
}

export async function searchSports(kind: FollowKind | "player", value: string) {
	const needle = value.trim();
	if (!needle) return [];
	if (kind === "league") {
		const leagues = await query("leagues", "", "leagues", 3_600_000);
		return [
			...presets.filter((item) => item.kind === "league"),
			...leagues.flatMap((item): Follow[] => {
				const id = text(item, "idLeague");
				const name = text(item, "strLeague");
				return isId(id) && name ? [{ id, name, kind, alerts: true }] : [];
			}),
		].filter(
			(item, i, all) =>
				all.findIndex((other) => other.id === item.id) === i && item.name.toLowerCase().includes(needle.toLowerCase()),
		);
	}
	const local =
		kind === "team"
			? presets.filter((item) => item.kind === "team" && item.name.toLowerCase().includes(needle.toLowerCase()))
			: [];
	if (local.length) return local;
	const config =
		kind === "team"
			? ["team_search", "teams", "idTeam", "strTeam"]
			: kind === "player"
				? ["player_search", "player", "idPlayer", "strPlayer"]
				: ["event_search", "event", "idEvent", "strEvent"];
	const [route, key, idKey, nameKey] = config;
	return (await query(route, needle, key, 120_000)).flatMap((row) => {
		const id = text(row, idKey);
		const name = text(row, nameKey);
		return isId(id) && name ? [{ id, name, kind, alerts: true }] : [];
	});
}

export async function standings(id: string, season: string) {
	return (await query("table", id, "table", 300_000, season)).map((row) => ({
		rank: text(row, "intRank"),
		name: text(row, "strTeam"),
		points: text(row, "intPoints"),
		played: text(row, "intPlayed"),
	}));
}
