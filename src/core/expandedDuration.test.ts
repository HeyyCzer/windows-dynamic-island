import { describe, expect, it } from "bun:test";
import {
	collapseManualExpansion,
	expandedDuration,
	expandedDurationOverride,
	getExpandedDuration,
	neverAutoCollapse,
} from "./settings";

describe("expanded display duration", () => {
	it("defaults to three seconds and leaves manual auto collapse disabled", () => {
		expect(getExpandedDuration({}, "music")).toBe(3);
		expect(collapseManualExpansion.default).toBe(false);
	});
	it("inherits live global changes and honors a per-module override", () => {
		const music = expandedDurationOverride("music").key;
		const values = { [expandedDuration.key]: 12, [music]: 5 };
		expect(getExpandedDuration(values, "music")).toBe(5);
		expect(getExpandedDuration(values, "clipboard")).toBe(12);
		expect(getExpandedDuration({ ...values, [music]: 0 }, "music")).toBe(12);
	});
	it("honors Never at either level and bounds numeric duration", () => {
		const timer = expandedDurationOverride("com.island.timer").key;
		expect(getExpandedDuration({ [timer]: -1 }, "com.island.timer")).toBeNull();
		expect(getExpandedDuration({ [neverAutoCollapse.key]: true }, "com.island.timer")).toBeNull();
		expect(getExpandedDuration({ [neverAutoCollapse.key]: true, [timer]: 90 }, "com.island.timer")).toBe(30);
	});
});
