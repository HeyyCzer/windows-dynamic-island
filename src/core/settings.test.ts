import { expect, test } from "bun:test";
import { readIslandSize, readNumberSetting } from "./settings";

test("island scale settings accept values above the old percentage cap", () => {
	expect(
		readNumberSetting(
			{ "island.size.dynamic.collapsed.widthPercent": 240 },
			{
				key: "island.size.dynamic.collapsed.widthPercent",
				label: "settings.islandWidth.label",
				default: 100,
				min: 1,
			},
		),
	).toBe(240);
});

test("idle, active and expanded sizes are independent for both island styles", () => {
	const values = {
		"island.widthPercent": 120,
		"island.heightPercent": 95,
		"island.size.dynamic.idle.heightPercent": 75,
		"island.size.windows.collapsed.widthPercent": 160,
		"island.size.windows.expanded.widthPercent": 180,
	};
	expect(readIslandSize(values, "dynamic", "idle")).toEqual({ width: 100, height: 75 });
	expect(readIslandSize(values, "dynamic", "collapsed")).toEqual({ width: 120, height: 95 });
	expect(readIslandSize(values, "windows", "idle")).toEqual({ width: 100, height: 100 });
	expect(readIslandSize(values, "windows", "collapsed")).toEqual({ width: 160, height: 95 });
	expect(readIslandSize(values, "windows", "expanded")).toEqual({ width: 180, height: 100 });
});
