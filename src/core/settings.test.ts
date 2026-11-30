import { expect, test } from "bun:test";
import { readNumberSetting } from "./settings";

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
