import { describe, expect, test } from "bun:test";
import type { Appearance } from "../../core/appearance";
import { geometry, MAX_HEIGHT, shiftY, variantOf } from "./geometry";

const look = { style: "dynamic" } as Appearance;
const v = variantOf(look);

describe("geometry", () => {
	test("expanded island keeps the module's size plus the tab bar", () => {
		expect(geometry(v, look, "expanded", { width: 620, height: 300 }, undefined).height).toBe(300 + v.tabBar);
	});

	test("a module taller than the window is clamped so its corners stay visible", () => {
		// AI Agents with several agents, the usage chart and four sessions asks for 464 + tab bar.
		const g = geometry(v, look, "expanded", { width: 620, height: 900 }, undefined);
		expect(g.height).toBe(MAX_HEIGHT);
	});

	test("page dots take a shorter row than the tab bar, always under the content", () => {
		const dots = variantOf({ style: "dynamic", pageDots: true } as Appearance);
		expect(dots.tabBar).toBeLessThan(v.tabBar);
		expect(dots.tabsAtBottom).toBe(true);
		expect(geometry(dots, look, "expanded", { width: 560, height: 200 }, undefined).height).toBe(200 + dots.tabBar);
	});

	test("peek has no tab bar and is clamped too", () => {
		expect(geometry(v, look, "peek", { width: 560, height: 200 }, undefined).height).toBe(200);
		expect(geometry(v, look, "peek", { width: 560, height: 900 }, undefined).height).toBe(MAX_HEIGHT);
	});
});

describe("placement", () => {
	const windows = { style: "windows", tabsPosition: "bottom", idleClock: true } as Appearance;
	const docked = variantOf(windows, { taskbar: true, band: 48 });

	test("at rest without the clock, the floating island is a line against the top edge", () => {
		const bare = { style: "windows", tabsPosition: "bottom", idleClock: false } as Appearance;
		const top = variantOf(bare);
		const g = geometry(top, bare, "idle", undefined, undefined);
		expect(g.height).toBeLessThanOrEqual(6);
		expect(top.edge + shiftY(top, g, "idle")).toBe(2);
		// With the clock it keeps its floating pill.
		const clock = geometry(top, windows, "idle", undefined, undefined);
		expect(shiftY(top, clock, "idle")).toBe(0);
	});

	test("in the taskbar the compact island is centered in the band", () => {
		expect(docked.docked).toBe(true);
		expect(docked.edge * 2 + docked.compact.height).toBe(48);
		const compact = geometry(docked, windows, "compact", undefined, undefined);
		expect(shiftY(docked, compact, "compact")).toBe(0);
	});

	test("a shorter resting pill stays centered in the band too", () => {
		const idle = geometry(docked, windows, "idle", undefined, undefined);
		const bottomGap = docked.edge - shiftY(docked, idle, "idle");
		expect(bottomGap * 2 + idle.height).toBe(48);
	});

	test("the open island grows upward from the band, not down off the screen", () => {
		const big = geometry(docked, windows, "expanded", { width: 560, height: 300 }, undefined);
		expect(shiftY(docked, big, "expanded")).toBe(0);
	});

	test("hiding slides toward the screen edge the island sits on", () => {
		const g = geometry(docked, windows, "hidden", undefined, undefined);
		expect(shiftY(docked, g, "hidden")).toBeGreaterThan(0);
		const top = variantOf(windows);
		expect(shiftY(top, geometry(top, windows, "hidden", undefined, undefined), "hidden")).toBeLessThan(0);
	});

	test("tucked, the island is a thin sliver hugging the top edge", () => {
		const top = variantOf(windows);
		const g = geometry(top, windows, "tucked", undefined, undefined);
		expect(g.height).toBeLessThan(10);
		expect(top.edge + shiftY(top, g, "tucked")).toBe(2);
		// The notch already hangs from the edge.
		expect(shiftY(v, geometry(v, look, "tucked", undefined, undefined), "tucked")).toBe(0);
	});
});

describe("alert", () => {
	test("an alert is a one-line pill of its own size, without the tab bar", () => {
		const g = geometry(v, look, "alert", { width: 430, height: 56 }, undefined);
		expect(g).toMatchObject({ width: 430, height: 56, radius: 28 });
	});

	test("an alert without a size uses the default", () => {
		const g = geometry(v, look, "alert", undefined, undefined);
		expect(g.width).toBe(420);
		expect(g.height).toBe(60);
	});

	test("in the taskbar an alert keeps the flyout's corners", () => {
		const windows = { style: "windows", tabsPosition: "bottom", idleClock: true } as Appearance;
		const docked = variantOf(windows, { taskbar: true, band: 48 });
		expect(geometry(docked, windows, "alert", { width: 420, height: 60 }, undefined).radius).toBe(
			docked.expanded.radius,
		);
	});
});
