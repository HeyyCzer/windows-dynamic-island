import { describe, expect, it } from "bun:test";
import { isPointerOpeningIntent } from "./useIslandHover";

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
