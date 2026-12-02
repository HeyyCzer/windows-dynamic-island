import { describe, expect, it } from "bun:test";
import { isPointerOpeningIntent, shouldRetainOpenHold } from "./useIslandHover";

describe("pointer hover intent", () => {
	it("does not open when the first native sample finds a stationary cursor over the island", () => {
		expect(isPointerOpeningIntent(true, false)).toBe(false);
	});

	it("opens on an actual pointer movement into or across the island", () => {
		expect(isPointerOpeningIntent(true, true)).toBe(true);
	});

	it("does not treat leaving the island as an opening gesture", () => {
		expect(isPointerOpeningIntent(false, true)).toBe(false);
	});
});

describe("persistent hover holds", () => {
	it("does not retain the shortcut reason after opening a module", () => {
		expect(shouldRetainOpenHold("shortcut")).toBe(false);
	});

	it("keeps explicit interaction holds intact", () => {
		expect(shouldRetainOpenHold("typing")).toBe(true);
		expect(shouldRetainOpenHold("file-drag")).toBe(true);
	});
});
