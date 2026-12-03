import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const { chromium } = createRequire(path.join(process.env.ISLAND_QA_PLAYWRIGHT, "package.json"))("playwright-core");
const evidence = path.resolve("island-qa-evidence");
const exe = process.env.ISLAND_QA_EXE;
const port = 9229;
assert.ok(exe);
await mkdir(evidence, { recursive: true });
const catalog = JSON.parse(await readFile("plugins/catalog.json", "utf8"));
const manifest = catalog.plugins.find((plugin) => plugin.id === "com.island.pomodoro");
assert.ok(manifest);
const config = path.join(process.env.APPDATA, "com.heyyczer.dynamicisland");
await mkdir(config, { recursive: true });
await writeFile(
	path.join(config, "settings.json"),
	JSON.stringify({
		"app.language": "en",
		"app.automaticUpdates": false,
		"appearance.style": "dynamic",
		"island.taskCount": 3,
		"island.mainTaskCount": 1,
		"island.topMargin": 10,
		"island.swipeToHide": true,
		"island.hideInFullscreen": false,
		"island.expandOnHover": false,
		"island.switchPanelsOnHover": false,
		"island.pinnedAlways": ["hydration"],
		"module.hydration.enabled": false,
		"hydration.autoStart": true,
		"hydration.showBubble": true,
		"hydration.limitHours": true,
		"hydration.reminderStart": "07:30",
		"hydration.reminderEnd": "19:30",
		"hydration.intervalMinutes": 1,
		"clock.windowsTimer": true,
		"music.autoExpand.label": false,
		"plugins.installed": [{ manifest, enabled: false, source: "local", customSettings: {} }],
	}),
);
const env = {
	...process.env,
	WEBVIEW2_USER_DATA_FOLDER: path.join(process.env.RUNNER_TEMP, "island-qa-webview2-data"),
	WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1 --enable-logging`,
	CHROME_LOG_FILE: path.join(evidence, "webview2.log"),
	RUST_BACKTRACE: "1",
};
const log = [];
const failures = [];
async function until(probe, message, ms = 20000) {
	const end = Date.now() + ms;
	while (Date.now() < end) {
		try {
			const v = await probe();
			if (v) return v;
		} catch {
			// The window or render process can be between navigations.
		}
		await sleep(180);
	}
	throw new Error(message);
}
let app;
let appOutput = "";
let browser;
async function byLabel(label) {
	return until(async () => {
		for (const context of browser.contexts()) {
			for (const page of context.pages()) {
				const current = await page
					.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label)
					.catch(() => null);
				if (current === label) return page;
			}
		}
		return undefined;
	}, `No packaged Tauri window labeled ${label}`);
}
const invoke = (page, cmd, payload) =>
	page.evaluate(({ cmd, payload }) => window.__TAURI_INTERNALS__.invoke(cmd, payload), { cmd, payload });
const settingsValue = (page, key, value) => invoke(page, "set_setting", { key, value });
const emit = (page, event, payload) => invoke(page, "plugin:event|emit", { event, payload });
const caption = (page, name) => page.getByRole("button", { name, exact: true });
async function screenshot(page, name) {
	try {
		if (page) await page.screenshot({ path: path.join(evidence, `${name}.png`), timeout: 5000 });
	} catch (error) {
		log.push(`Screenshot unavailable (${name}): ${String(error)}`);
	}
}
async function check(name, operation, page) {
	try {
		const details = await operation();
		log.push(`PASS ${name}: ${JSON.stringify(details)}`);
	} catch (error) {
		failures.push(`${name}: ${String(error)}`);
		if (page) {
			const state = await invoke(page, "diagnostics_snapshot", {}).then(({ island }) => island).catch(String);
			const viewport = await page.evaluate(() => {
				const box = document.querySelector("[data-island-surface]")?.getBoundingClientRect();
				return { width: window.innerWidth, height: window.innerHeight, rect: box?.toJSON() };
			}).catch(String);
			log.push(`STATE ${name}: ${JSON.stringify({ state, viewport })}`);
			await screenshot(page, `failure-${name}`);
		}
	}
}
try {
	const prelaunch = spawnSync("pwsh", ["-NoProfile", "-NonInteractive", "-Command",
		'$ErrorActionPreference = "Stop"; $copies = @(Get-Process | Where-Object { $_.Path -eq $env:ISLAND_QA_EXE }); foreach ($copy in $copies) { Stop-Process -InputObject $copy -Force; if (!$copy.WaitForExit(5000)) { throw "Installed process did not exit" } }; exit 0'
	], { encoding: "utf8" });
	assert.equal(prelaunch.status, 0, prelaunch.error?.message || prelaunch.stderr || "Cannot stop an installer-started copy");
	app = spawn(exe, [], { env, cwd: path.dirname(exe), stdio: ["ignore", "pipe", "pipe"] });
	app.stdout.on("data", (chunk) => { appOutput += chunk; });
	app.stderr.on("data", (chunk) => { appOutput += chunk; });
	app.on("exit", (code, signal) => { appOutput += `\nApp exit: ${code} ${signal ?? ""}\n`; });
	app.on("error", (err) => failures.push(String(err)));
	await until(() => new Promise((resolve) => {
		if (app.exitCode !== null || app.signalCode !== null) return resolve(false);
		const request = http.get({ hostname: "127.0.0.1", port, path: "/json/version", timeout: 1000 }, (response) => {
			response.resume();
			resolve(response.statusCode === 200);
		});
		request.on("error", () => resolve(false));
		request.on("timeout", () => { request.destroy(); resolve(false); });
	}), "WebView2 CDP endpoint unavailable after isolated startup", 75000);
	browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 20000 });
	const island = await byLabel("island");
	await island.locator("[data-island-surface]").waitFor({ state: "visible" });
	assert.equal((await invoke(island, "get_settings", {}))["island.hideInFullscreen"], false);
	await until(async () => {
		const { island: state } = await invoke(island, "diagnostics_snapshot", {});
		return state && state.mode !== "hidden";
	}, "Fixture island did not leave fullscreen-hidden mode");
	await check("xia34-relaunch", async () => {
		await invoke(island, "open_settings", {});
		const page = await byLabel("settings");
		const openPomodoro = () =>
			page.evaluate(() => {
				localStorage.setItem("settings_navigate", "/plugins/com.island.pomodoro");
				window.dispatchEvent(new Event("storage"));
			});
		await page.getByRole("heading", { name: "General", exact: true }).first().waitFor({ state: "visible" });
		await openPomodoro();
		await page.getByRole("heading", { name: /pomodoro/i }).first().waitFor({ state: "visible" });
		await caption(page, "Minimize").click();
		await until(() => invoke(page, "plugin:window|is_minimized", { label: "settings" }), "Settings was not minimized");
		const second = spawn(exe, [], { env, stdio: "ignore" });
		await until(() => second.exitCode !== null, "Second launch did not exit as a single instance");
		await page.getByRole("heading", { name: "General", exact: true }).first().waitFor({ state: "visible" });
		assert.equal(await invoke(page, "plugin:window|is_minimized", { label: "settings" }), false);
		await screenshot(page, "xia34-general-after-relaunch");
		await openPomodoro();
		await page.getByRole("heading", { name: /pomodoro/i }).first().waitFor({ state: "visible" });
		await screenshot(page, "xia34-explicit-pomodoro");
		await caption(page, "Close").click();
		return { resetToGeneral: true, explicitNavigationStillWorks: true };
	}, island);
	await check("xia32-side-geometry", async () => {
		const update = (id, data) => emit(island, "provider://update", { id, data });
		const feed = () => Promise.all([
			update("windows-clock", { seconds: 600 }),
			update("music", {
				available: true, playing: true, title: "QA fixture", artist: "Test",
				album: "", appId: "fixture", appName: "Fixture", positionMs: 0, positionAt: Date.now(),
				durationMs: 120000, thumbnail: null, canNext: false, canPrevious: false, youtubeId: null,
				volume: null, appVolume: null, appIcon: null, appDevice: null,
			}),
		]);
		const side = '[data-island-secondary-bubble][data-hit-module="music"]';
		const summary = [];
		for (const style of ["dynamic", "windows"]) {
			for (const [width, height] of [[150, 75], [75, 150]]) {
				await settingsValue(island, "appearance.style", style);
				await settingsValue(island, `island.size.${style}.collapsed.widthPercent`, width);
				await settingsValue(island, `island.size.${style}.collapsed.heightPercent`, height);
				await feed();
				await island.locator(side).waitFor({ state: "visible", timeout: 12000 });
				await sleep(720);
				const got = await island.evaluate((selector) => {
					const m = document.querySelector("[data-island-surface]")?.getBoundingClientRect();
					const button = document.querySelector(selector);
					const s = button?.getBoundingClientRect();
					const icon = button?.querySelector("svg")?.getBoundingClientRect();
					if (!m || !s || !icon) return null;
					return {
						topDelta: Math.abs(m.top - s.top),
						heightDelta: Math.abs(m.height - s.height),
						iconFits: icon.width > 0 && icon.height > 0 && icon.left >= s.left && icon.right <= s.right &&
							icon.top >= s.top && icon.bottom <= s.bottom,
						hit: document.elementFromPoint(s.x + s.width / 2, s.y + s.height / 2)?.closest(selector) === button,
					};
				}, side);
				assert.ok(got && got.topDelta <= 1.5 && got.heightDelta <= 1.5 && got.iconFits && got.hit, JSON.stringify({ style, width, height, ...got }));
				await screenshot(island, `xia32-${style}-${width}x${height}`);
				summary.push({ style, width, height, ...got });
			}
		}
		const box = await island.locator(side).boundingBox();
		assert.ok(box);
		const origin = await invoke(island, "plugin:window|inner_position", { label: "island" });
		const dpr = await island.evaluate(() => window.devicePixelRatio);
		const x = Math.round(origin.x + (box.x + box.width / 2) * dpr);
		const y = Math.round(origin.y + (box.y + box.height / 2) * dpr);
		const click = spawnSync("pwsh", ["-NoProfile", "-File", ".github/qa/native-island-click.ps1", "-X", String(x), "-Y", String(y)], { encoding: "utf8" });
		assert.equal(click.status, 0, click.stderr || "Native pointer test failed");
		await island.getByRole("button", { name: "QA fixture", exact: true }).and(island.locator('[title="Fixture"]')).waitFor({ state: "visible", timeout: 7000 });
		await screenshot(island, "xia32-native-click-expanded");
		return { geometry: summary, nativeClick: { x, y } };
	}, island);
	await check("xia33-reminder-pause", async () => {
		// Reload the installed renderer to discard the synthetic media and clock
		// provider values, and exercise hydration from a fresh collapsed island.
		await island.reload({ waitUntil: "domcontentloaded" });
		await island.locator("[data-island-surface]").waitFor({ state: "visible" });
		await island.clock.install({ time: new Date(2026, 11, 3, 7, 19, 59) });
		await settingsValue(island, "module.hydration.enabled", true);
		await sleep(600);
		const bubble = island.locator("[data-island-ambient-bubbles]").getByRole("button", { name: "Hydration reminder", exact: true });
		if (await bubble.isVisible()) {
			await bubble.click({ timeout: 5000 });
		} else {
			// An already-open island has no ambient bubbles. Open Hydration via
			// the same event as its global shortcut, then exercise real buttons.
			await emit(island, "island://toggle-module", "hydration");
		}
		const pause = caption(island, "Pause");
		await pause.waitFor({ state: "visible" });
		await pause.click();
		await island.getByText("Reminder paused", { exact: true }).waitFor({ state: "visible" });
		const paused = island.getByRole("button", { name: "Resume", exact: true });
		const text = await paused.locator("xpath=../..").locator("strong").textContent();
		assert.match(text ?? "", /^(10:0[01]|9:5[5-9])$/, "Paused duration must retain the wait to the window");
		await screenshot(island, "xia33-paused-countdown");
		await island.clock.fastForward(5 * 60000);
		await paused.click();
		await island.clock.fastForward(5 * 60000);
		assert.equal(await island.getByText("Have some water", { exact: true }).isVisible(), false, "Reminder fired at 07:30 too early");
		await island.clock.fastForward(6 * 60000);
		await island.getByText("Have some water", { exact: true }).first().waitFor({ state: "visible" });
		await screenshot(island, "xia33-reminder-after-resume");
		return { pausedCountdown: text, respectsOpeningAndResumedDeadline: true };
	}, island);
} catch (error) {
	failures.push(String(error));
} finally {
	const status = spawnSync("pwsh", ["-NoProfile", "-Command", `Get-CimInstance Win32_Process | Where-Object { $_.Name -in @('dynamic-island.exe','msedgewebview2.exe') } | Select-Object Name,ProcessId,ParentProcessId,@{Name='HasExpectedPort';Expression={ $_.CommandLine -like '*--remote-debugging-port=${port}*' }} | Format-Table | Out-String`], { encoding: "utf8" });
	const diagnostics = `App PID: ${app?.pid}; exit: ${app?.exitCode}; signal: ${app?.signalCode}\n${appOutput}\n${status.stdout ?? ""}\n${status.stderr ?? ""}`;
	await writeFile(path.join(evidence, "startup-diagnostics.txt"), diagnostics);
	if (failures.length) console.log(diagnostics);
	await writeFile(path.join(evidence, "result.txt"), [...log, ...failures.map((f) => `FAIL ${f}`)].join("\n"));
	console.log([...log, ...failures].join("\n"));
	await browser?.close().catch(() => {});
	if (app?.exitCode === null) app.kill();
}
if (failures.length) process.exitCode = 1;
