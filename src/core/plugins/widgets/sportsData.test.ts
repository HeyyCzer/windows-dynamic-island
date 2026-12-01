import { describe, expect, it } from "bun:test";
import { compactTeamName, compactTeamPair, matchClockLabel, parseMatch, rows, stage } from "./sportsData";

function clockMatch(status: string, progress = "", kickoff = Date.UTC(2026, 0, 1), updatedAt = kickoff) {
	const match = parseMatch(
		{
			idEvent: "100",
			strEvent: "Clock test",
			strTimestamp: new Date(kickoff).toISOString(),
			strStatus: status,
			strProgress: progress,
			updated: new Date(updatedAt).toISOString(),
			strSport: "Soccer",
		},
		updatedAt,
	);
	if (!match) throw new Error("Clock test fixture did not parse");
	return match;
}

describe("TheSportsDB event normalization", () => {
	it("reads Zhejiang's documented completed result and UTC kickoff", () => {
		const match = parseMatch({
			idEvent: "2434534",
			strEvent: "Zhejiang Professional vs Dalian Yingbo",
			strTimestamp: "2026-07-26T12:00:00",
			strStatus: "FT",
			strHomeTeam: "Zhejiang Professional",
			strAwayTeam: "Dalian Yingbo",
			intHomeScore: "3",
			intAwayScore: "2",
		});
		expect(match?.time).toBe(Date.UTC(2026, 6, 26, 12));
		expect(match?.score).toBe("3–2");
		expect(match?.homeShort).toBe("ZHE");
		if (match) expect(stage(match)).toBe("finished");
	});

	it("prefers source abbreviations and short names for collapsed labels", () => {
		const abbreviated = parseMatch({
			idEvent: "42",
			strEvent: "Match",
			strHomeTeam: "Manchester United",
			strAwayTeam: "Arsenal",
			strHomeTeamAbbreviation: "MUN",
			homeShortName: "Man Utd",
		});
		const shortName = parseMatch({
			idEvent: "43",
			strEvent: "Match",
			strHomeTeam: "Manchester United",
			strAwayTeam: "Arsenal",
			homeShortName: "Man Utd",
		});
		expect(abbreviated?.homeShort).toBe("MUN");
		expect(shortName?.homeShort).toBe("Man Utd");
	});

	it("uses readable fallback abbreviations and distinguishes collisions", () => {
		expect(compactTeamName("Manchester City")).toBe("MAN");
		expect(compactTeamName("Liverpool FC")).toBe("LIV");
		expect(compactTeamPair("Real Madrid", "Real Mallorca")).toEqual({ home: "MAD", away: "MAL" });
		expect(compactTeamPair("Manchester City", "Manchester United")).toEqual({ home: "CIT", away: "UNI" });
	});

	it("leaves unavailable score and kickoff blank", () => {
		const match = parseMatch({ idEvent: 42, strEvent: "Fixture", dateEvent: "2026-11-30", strTime: "00:00:00" });
		expect(match?.score).toBe("");
		expect(match?.time).toBeNull();
	});

	it("rejects malformed rows and handles null inventories", () => {
		expect(parseMatch({ idEvent: "x", strEvent: "<data>" })).toBeNull();
		expect(rows(null)).toEqual([]);
		expect(() => rows("not JSON rows")).toThrow();
	});

	it("advances provider minute and stoppage progress from its update timestamp", () => {
		const updatedAt = Date.UTC(2026, 0, 1, 12);
		expect(matchClockLabel(clockMatch("2H", "67", updatedAt, updatedAt), updatedAt + 59_000)).toBe("67′");
		expect(matchClockLabel(clockMatch("2H", "67", updatedAt, updatedAt), updatedAt + 60_000)).toBe("68′");
		expect(matchClockLabel(clockMatch("2H", "90+5", updatedAt, updatedAt), updatedAt + 60_000)).toBe("90+6′");
		expect(matchClockLabel(clockMatch("1H", "45+3", updatedAt, updatedAt), updatedAt + 60_000)).toBe("45+4′");
	});

	it("derives normal soccer minutes from kick-off and stops at phase changes", () => {
		const kickoff = Date.UTC(2026, 0, 1, 12);
		expect(matchClockLabel(clockMatch("1H", "", kickoff), kickoff + 47 * 60_000)).toBe("45+2′");
		expect(matchClockLabel(clockMatch("2H", "", kickoff), kickoff + 81 * 60_000)).toBe("67′");
		expect(matchClockLabel(clockMatch("2H", "", kickoff), kickoff + 106 * 60_000)).toBe("90+2′");
		expect(matchClockLabel(clockMatch("HT", "45+2", kickoff), kickoff + 70 * 60_000)).toBe("HT");
		expect(matchClockLabel(clockMatch("FT", "90+4", kickoff), kickoff + 110 * 60_000)).toBe("FT");
		expect(matchClockLabel(clockMatch("P", "", kickoff), kickoff + 110 * 60_000)).toBe("PEN");
		expect(matchClockLabel(clockMatch("PEN", "", kickoff), kickoff + 110 * 60_000)).toBe("PEN");
		expect(matchClockLabel(clockMatch("Full Time", "", kickoff), kickoff + 110 * 60_000)).toBe("FT");
		expect(matchClockLabel(clockMatch("SUSP", "67", kickoff, kickoff), kickoff + 10 * 60_000)).toBe("SUSP");
	});

	it("does not invent a numeric minute when its required timestamp is missing", () => {
		const match = parseMatch({ idEvent: "101", strEvent: "No timestamp", strStatus: "ET", strSport: "Soccer" });
		expect(match && matchClockLabel(match, Date.now())).toBe("ET");
	});

	it("keeps extra-time and stoppage time tied to provider progress", () => {
		const kickoff = Date.UTC(2026, 0, 1, 12);
		expect(matchClockLabel(clockMatch("ET", "105+2", kickoff, kickoff), kickoff + 60_000)).toBe("105+3′");
		expect(matchClockLabel(clockMatch("ET", "120+1", kickoff, kickoff), kickoff + 60_000)).toBe("120+2′");
		expect(matchClockLabel(clockMatch("ET", "", kickoff), kickoff + 130 * 60_000)).toBe("ET");
	});

	it("stops progression for breaks, interruptions, and older cached events", () => {
		const kickoff = Date.UTC(2026, 0, 1, 12);
		expect(matchClockLabel(clockMatch("BT", "45+2", kickoff, kickoff), kickoff + 10 * 60_000)).toBe("BT");
		expect(matchClockLabel(clockMatch("INT", "67", kickoff, kickoff), kickoff + 10 * 60_000)).toBe("INT");
		expect(matchClockLabel({ status: "2H", sport: "Soccer", time: kickoff }, kickoff + 81 * 60_000)).toBe("67′");
	});

	it("supports provider period countdowns and caps extrapolation while offline", () => {
		const updatedAt = Date.UTC(2026, 0, 1, 12);
		const basketball = parseMatch(
			{
				idEvent: "102",
				strEvent: "Quarter",
				strStatus: "Q1",
				strProgress: "12:00 - 1st",
				updated: new Date(updatedAt).toISOString(),
				strSport: "Basketball",
			},
			updatedAt,
		);
		expect(basketball && matchClockLabel(basketball, updatedAt + 65_000)).toBe("10:55 · 1st");
		const soccer = clockMatch("2H", "67", updatedAt, updatedAt);
		expect(matchClockLabel(soccer, updatedAt + 10 * 60_000)).toBe("69′");
	});
});
