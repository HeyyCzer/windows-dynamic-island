import { expect, test } from "bun:test";
import { resolveSettingsRoute } from "./navigation";

test("relaunching resets a previously opened Pomodoro settings page to home", () => {
	expect(resolveSettingsRoute("/plugins/com.island.pomodoro", null, true)).toBe("/");
});

test("explicit plugin navigation still opens the requested page", () => {
	expect(resolveSettingsRoute("/", "/plugins/com.island.pomodoro")).toBe("/plugins/com.island.pomodoro");
});
