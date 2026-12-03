import { describe, expect, it } from "bun:test";
import {
	fitGeometry,
	fitSeparatedCapsuleSize,
	fitSeparatedCapsules,
	fitSideIslandIcon,
	SEPARATED_NOTCH_WIDTH,
	SEPARATED_OVERFLOW_WIDTH,
	sideIslandLayout,
	splitIslandTasks,
} from "./geometry";

describe("separated capsule layout", () => {
	it("keeps two tasks and a status ring within the available row", () => {
		expect(fitSeparatedCapsules(2, 320, SEPARATED_NOTCH_WIDTH, 32)).toEqual({ visible: 2, overflow: 0 });
	});

	it("folds excess tasks into a compact overflow capsule", () => {
		expect(fitSeparatedCapsules(3, 214, SEPARATED_NOTCH_WIDTH)).toEqual({ visible: 1, overflow: 2 });
		expect(SEPARATED_OVERFLOW_WIDTH).toBeLessThan(SEPARATED_NOTCH_WIDTH);
	});

	it("uses only the overflow affordance when there is not enough room for a task capsule", () => {
		expect(fitSeparatedCapsules(3, 90, SEPARATED_NOTCH_WIDTH)).toEqual({ visible: 0, overflow: 3 });
	});

	it("scales separated capsules with the active island width and height preferences", () => {
		expect(fitSeparatedCapsuleSize(true, 150, 80)).toEqual({
			widthScale: 1.5,
			heightScale: 0.8,
			width: SEPARATED_NOTCH_WIDTH * 1.5,
			height: 38 * 0.8,
			overflowWidth: SEPARATED_OVERFLOW_WIDTH * 1.5,
			gap: 8 * 1.5,
		});
	});

	it("uses the scaled dimensions when folding side tasks to fit the screen", () => {
		expect(fitSeparatedCapsules(2, 280, 136 * 1.5, 0, 8 * 1.5, 38 * 1.5)).toEqual({
			visible: 1,
			overflow: 1,
		});
	});
});

describe("shared side-island layout", () => {
	const main = { width: 265, height: 38, radius: 19, radiusY: 19, ear: 10, earHeight: 10 };
	for (const notch of [false, true]) {
		for (const arrangement of [1, 2, 3]) {
			it(`fits 1–8 tasks for layout ${arrangement}, notch=${notch}`, () => {
				for (let count = 1; count <= 8; count++) {
					const tasks = Array.from({ length: count }, (_, i) => ({ item: i, label: `Task ${i}` }));
					const { main: inside, side, labeled } = splitIslandTasks(tasks, arrangement, 8, () => true);
					expect(inside.length).toBe(Math.min(count, arrangement === 2 ? 2 : 1));
					const result = sideIslandLayout({
						tasks: side,
						labeled,
						notch,
						widthPercent: 100,
						heightPercent: 100,
						main,
						space: 1600,
						status: false,
					});
					expect(result.rects.length).toBe(count - inside.length);
					for (const [i, rect] of result.rects.entries()) {
						expect(rect.item).toBe(inside.length + i);
						expect(rect.shape).toBe(notch ? "notch" : labeled ? "pill" : "circle");
						expect(rect.height).toBe(38);
						if (notch) expect(rect.y).toBe(0);
						if (!labeled && !notch) expect(rect.width).toBe(rect.height);
						if (i)
							expect(rect.x - rect.ear).toBeGreaterThan(
								result.rects[i - 1].x + result.rects[i - 1].width + result.rects[i - 1].ear,
							);
					}
				}
			});
		}
	}

	it("keeps icon-only capsule height aligned while scaling gaps and uses a compact overflow", () => {
		const tasks = Array.from({ length: 5 }, (_, item) => ({ item, label: "An example activity" }));
		const opts = { tasks, labeled: false, notch: false, heightPercent: 100, main, space: 999, status: false };
		const full = sideIslandLayout({ ...opts, widthPercent: 100 });
		const small = sideIslandLayout({ ...opts, widthPercent: 50 });
		expect(small.rects[0].height).toBe(full.rects[0].height);
		expect(small.rects[0].x).toBeLessThan(full.rects[0].x);
		const tight = sideIslandLayout({ ...opts, widthPercent: 100, space: 130 });
		expect(tight.overflow).toBeGreaterThan(0);
		expect(tight.rects.at(-1)?.role).toBe("overflow");
		expect(tight.rightExtra).toBeLessThanOrEqual(130);
	});

	it("aligns icon-only side-island height with the fitted main island at non-uniform sizes", () => {
		const base = { width: 265, height: 38, radius: 19, ear: 0 };
		for (const [widthPercent, heightPercent] of [
			[150, 75],
			[75, 150],
			[125, 125],
		] as const) {
			const fittedMain = fitGeometry(base, {
				widthPercent,
				heightPercent,
				maxWidth: 1000,
				maxHeight: 1000,
				attachedNotch: false,
			});
			const result = sideIslandLayout({
				tasks: [{ item: "task", label: "Task" }],
				labeled: false,
				notch: false,
				widthPercent,
				heightPercent,
				main: fittedMain,
				space: 1000,
				status: false,
			});
			const sideIsland = result.rects[0];
			expect(sideIsland?.height).toBe(fittedMain.height);
			expect(sideIsland?.y).toBe(0);
		}
	});

	it("fits custom sports scoreboard capsules in the configured multitask shapes", () => {
		const tasks = [{ item: "sports", label: "Live Sports", width: 84, shape: "pill" as const }];
		const dynamic = sideIslandLayout({
			tasks,
			labeled: false,
			notch: false,
			widthPercent: 100,
			heightPercent: 100,
			main,
			space: 500,
			status: false,
		});
		const notchResult = sideIslandLayout({
			tasks,
			labeled: true,
			notch: true,
			widthPercent: 100,
			heightPercent: 100,
			main,
			space: 500,
			status: false,
		});
		expect(dynamic.rects[0]?.shape).toBe("pill");
		expect(dynamic.rects[0]?.width).toBe(84);
		expect(notchResult.rects[0]?.shape).toBe("notch");
		expect(notchResult.rects[0]?.width).toBe(84);
	});
});

describe("scaled side-island icon fitting", () => {
	for (const percent of [50, 75, 100, 125, 150]) {
		it(`scales the complete intrinsic icon to ${percent}% without changing its aspect ratio`, () => {
			const viewportSize = (22 * percent) / 100;
			const fitted = fitSideIslandIcon(viewportSize);
			expect(fitted.baseSize * fitted.scale).toBeCloseTo(viewportSize);
			expect(fitted.scale).toBeCloseTo(percent / 100);
		});
	}

	it("fits to the shorter capsule axis and keeps an inner safety margin", () => {
		const fitted = fitSideIslandIcon(18, 12, 22, 0.5);
		expect(fitted.viewportSize).toBe(11);
		expect(fitted.baseSize * fitted.scale).toBeCloseTo(11);
	});
});
