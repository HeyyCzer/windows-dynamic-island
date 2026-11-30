import { describe, expect, it } from "bun:test";
import { parseMatch, rows, stage } from "./sportsData";

describe("TheSportsDB event normalization", () => {
	it("reads Zhejiang's documented completed result and UTC kickoff", () => {
		const match = parseMatch({
			idEvent: "2434534",
			strEvent: "Zhejiang Professional vs Dalian Yingbo",
			strTimestamp: "2026-07-26T12:00:00",
			strStatus: "FT",
			intHomeScore: "3",
			intAwayScore: "2",
		});
		expect(match?.time).toBe(Date.UTC(2026, 6, 26, 12));
		expect(match?.score).toBe("3–2");
		if (match) expect(stage(match)).toBe("finished");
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
});
