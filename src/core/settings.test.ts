import { expect, test } from "bun:test";
import { appearanceSettings, readIslandSize, readNumberSetting, readSetting } from "./settings";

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

test("settings interface style defaults to Classic and persists Modern", () => {
	expect(readSetting({}, appearanceSettings.settingsInterface)).toBe("classic");
	expect(
		readSetting({ [appearanceSettings.settingsInterface.key]: "modern" }, appearanceSettings.settingsInterface),
	).toBe("modern");
});

test("settings theme defaults to Dark and stores Light independently of interface style", () => {
	const values = {
		[appearanceSettings.settingsInterface.key]: "classic",
		[appearanceSettings.settingsTheme.key]: "light",
	};
	expect(readSetting({}, appearanceSettings.settingsTheme)).toBe("dark");
	expect(readSetting(values, appearanceSettings.settingsTheme)).toBe("light");
	expect(readSetting(values, appearanceSettings.settingsInterface)).toBe("classic");
});
