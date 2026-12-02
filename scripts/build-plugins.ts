import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { compile, optimize } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import type { BunPlugin } from "bun";
import * as React from "react";
import * as JSX from "react/jsx-runtime";
import { MARKETPLACE_CATALOG } from "../plugins/catalog.source";
import { PLUGIN_GUIDES } from "../plugins/guides";
import release from "../plugins/release.json";
import type { PluginManifest } from "../src/core/plugins/types";

const root = resolve(import.meta.dir, "..");
const generated = join(root, "plugins/.generated");
const output = join(root, "plugins/dist");
await mkdir(generated, { recursive: true });
await mkdir(output, { recursive: true });
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const normalize = (path: string) => path.replace(/\\/g, "/");
const styleSource = await readFile(join(root, "src/styles.css"), "utf8");
async function buildPluginCss(widget: string) {
	const scan = new Scanner({
		sources: [
			{ base: root, pattern: `src/core/plugins/widgets/${widget}.tsx`, negated: false },
			...(widget === "FestiveIslandWidget"
				? [{ base: root, pattern: "src/core/plugins/widgets/festive/**/*.tsx", negated: false }]
				: []),
			...(widget === "ScheduleAssistantWidget"
				? [{ base: root, pattern: "src/core/plugins/widgets/schedule/**/*.tsx", negated: false }]
				: []),
			{ base: root, pattern: "src/core/plugins/widgets/NeedsConfigCard.tsx", negated: false },
			{ base: root, pattern: "src/components/ui/**/*.{ts,tsx}", negated: false },
			{ base: root, pattern: "src/settings/components/Toggle.tsx", negated: false },
		],
	});
	const styles = await compile(styleSource, { base: join(root, "src"), onDependency: () => {} });
	let css = optimize(styles.build(scan.scan()), { minify: true }).code;
	if (widget === "NavoPathWidget")
		css += await readFile(join(root, "src/core/plugins/widgets/NavoPathWidget.css"), "utf8");
	if (widget === "FestiveIslandWidget")
		css += await readFile(join(root, "src/core/plugins/widgets/FestiveIslandWidget.css"), "utf8");
	return css;
}
const moduleExports = (scope: string, names: string[]) =>
	`const sdk=globalThis.__ISLAND_PLUGIN_SDK__; export const {${names.filter((n) => n !== "default" && n !== "__esModule").join(",")}}=sdk.${scope};`;
const virtual = new Map<string, string>();
virtual.set("react", `${moduleExports("React", Object.keys(React))}export default sdk.React;`);
virtual.set("react/jsx-runtime", moduleExports("JSX", Object.keys(JSX)));
virtual.set("react/jsx-dev-runtime", moduleExports("JSX", Object.keys(JSX)));
virtual.set("motion/react", moduleExports("Motion", ["motion", "AnimatePresence"]));
virtual.set("@tauri-apps/api/event", moduleExports("Events", ["listen", "emit"]));
const transpiler = new Bun.Transpiler({ loader: "tsx" });
const alias = async (path: string, scope: string) => {
	const full = resolve(root, path);
	const source = await readFile(full, "utf8");
	virtual.set(normalize(full).replace(/\.tsx?$/, ""), moduleExports(scope, transpiler.scan(source).exports));
};
await alias("src/core/bridge.ts", "Bridge");
await alias("src/core/island.ts", "Island");
await alias("src/core/i18n.ts", "I18n");
await alias("src/core/settings.ts", "Settings");
await alias("src/core/plugins/registry.tsx", "Registry");
await alias("src/core/plugins/activity.ts", "Activity");
for (const [file, scope] of [
	["button", "Buttons"],
	["card", "Cards"],
	["form", "Forms"],
	["text", "Text"],
])
	await alias(`src/components/ui/${file}.tsx`, `UI.${scope}`);
for (const [file, name] of [
	["src/settings/components/Toggle.tsx", "Toggle"],
	["src/modules/ai-agents/common/components/AgentCard.tsx", "AgentCard"],
	["src/modules/ai-agents/common/components/UsageChart.tsx", "UsageChart"],
])
	virtual.set(normalize(resolve(root, file)).replace(/\.tsx?$/, ""), moduleExports("UI", [name]));
for (const [file, name] of [
	["src/core/plugins/useNavoPath.ts", "useNavoPath"],
	["src/core/plugins/useNavoPathConnection.ts", "useNavoPathConnection"],
	["src/modules/ai-agents/claude/useClaude.ts", "useClaude"],
	["src/modules/ai-agents/codex/useCodex.ts", "useCodex"],
	["src/modules/ai-agents/gemini/useGemini.ts", "useGemini"],
])
	virtual.set(normalize(resolve(root, file)).replace(/\.tsx?$/, ""), moduleExports("hooks", [name]));
virtual.set(
	normalize(resolve(root, "src/core/plugins/catalog")),
	"export const MARKETPLACE_CATALOG=globalThis.__ISLAND_PLUGIN_SDK__.getCatalog();",
);
virtual.set(
	normalize(resolve(root, "src/assets/navopath.png")),
	"export default globalThis.__ISLAND_PLUGIN_SDK__.assets.navopath;",
);
const sdkPlugin: BunPlugin = {
	name: "island-shared-sdk",
	setup(build) {
		build.onResolve({ filter: /(?:\/vendor\/mini-games\/[^/]+|\.\/ports\/bridge\.js)\?raw$/ }, (args) => ({
			path: resolve(dirname(args.importer), args.path.slice(0, -4)),
			namespace: "island-game-source",
		}));
		build.onLoad({ filter: /.*/, namespace: "island-game-source" }, async ({ path }) => ({
			contents: await readFile(path, "utf8"),
			loader: "text",
		}));
		build.onResolve({ filter: /.*/ }, (args) => {
			const direct = virtual.has(args.path)
				? args.path
				: normalize(resolve(dirname(args.importer), args.path)).replace(/\.tsx?$/, "");
			if (virtual.has(direct)) return { path: direct, namespace: "island-sdk" };
			if (args.path.endsWith("NavoPathWidget.css")) return { path: "empty-css", namespace: "island-sdk" };
		});
		build.onLoad({ filter: /.*/, namespace: "island-sdk" }, (args) => ({
			contents: virtual.get(args.path) || "export {};",
			loader: "js",
		}));
	},
};
const entries: Record<string, string> = {
	"com.island.island-intelligence": "IslandIntelligenceWidget",
	"com.island.live-sports": "LiveSportsWidget",
	"com.island.uniscout": "UniScoutWidget",
	"com.island.status-ring": "StatusRingWidget",
	"com.island.smooth-tabs": "SmoothTabsWidget",
	"com.island.pomodoro": "PomodoroWidget",
	"com.island.timer": "TimerWidget",
	"com.island.schedule-assistant": "ScheduleAssistantWidget",
	"com.island.crypto-ticker": "CryptoTickerWidget",
	"com.island.work-countdown": "WorkCountdownWidget",
	"com.island.weather": "WeatherWidget",
	"com.island.quick-memo": "QuickMemoWidget",
	"com.island.steam-friends": "SteamFriendsWidget",
	"com.island.music-story": "MusicStoryWidget",
	"com.island.navopath": "NavoPathWidget",
	"com.island.everything": "EverythingWidget",
	"com.island.obsidian": "ObsidianWidget",
	"com.island.ai-hub": "AiHubWidget",
	"com.island.vpn": "VpnWidget",
	"com.island.im-notifications": "ImNotificationWidget",
	"com.island.desktop-glass": "DesktopGlassWidget",
	"com.island.mac-compact": "MacCompactWidget",
	"com.island.festive-island": "FestiveIslandWidget",
	"com.island.mini-games": "MiniGamesWidget",
};
const diagnosticNames: Record<string, string> = {
	"com.island.navopath": "diagnoseNavoPath",
	"com.island.vpn": "diagnoseVpn",
	"com.island.obsidian": "diagnoseObsidian",
	"com.island.everything": "diagnoseEverything",
};
const community = JSON.parse(await readFile(join(root, "plugins/community.json"), "utf8")) as PluginManifest[];
const communityIds = new Set(community.map((plugin) => plugin.id));
const selectedId = Bun.argv.find((arg) => arg.startsWith("--only="))?.slice("--only=".length);
if (selectedId && !MARKETPLACE_CATALOG.some((plugin) => plugin.id === selectedId))
	throw Error(`Unknown plugin ${selectedId}`);
const descriptors: PluginManifest[] = selectedId
	? JSON.parse(await readFile(join(root, "plugins/catalog.json"), "utf8")).plugins
	: [];
if (selectedId) {
	for (let index = descriptors.length - 1; index >= 0; index--)
		if (communityIds.has(descriptors[index].id)) descriptors.splice(index, 1);
}
for (const source of MARKETPLACE_CATALOG.filter((plugin) => !selectedId || plugin.id === selectedId)) {
	const widget = entries[source.id];
	if (!widget) throw Error(`Missing entry ${source.id}`);
	const css = await buildPluginCss(widget);
	const manifest = {
		...source,
		sdkVersion: source.sdkVersion ?? 1,
		guide: PLUGIN_GUIDES[source.id],
		permissions: source.permissions ?? ["在灵动岛窗口执行代码", "使用宿主提供的界面与系统接口"],
	};
	const diagnose = diagnosticNames[source.id];
	let background = "";
	if (source.id === "com.island.live-sports")
		background = "import {SportsBackground as Background} from '../../src/core/plugins/widgets/LiveSportsWidget';";
	if (source.id === "com.island.vpn")
		background = `import {useVpnMonitor} from '../../src/core/plugins/useVpn';import {useT} from '../../src/core/i18n';function Background({settings}){const value=useVpnMonitor(settings);const t=useT();const left=value.snapshot?.proxies[value.group]?.now||'VPN';const right=t(value.busy?'marketplace.widgets.vpn.testing':value.error?'marketplace.widgets.vpn.statusError':'marketplace.widgets.vpn.statusMonitoring');React.useEffect(()=>{sdk.setPluginActivity('${source.id}',{left,right});},[left,right]);return null;}`;
	if (source.id === "com.island.pomodoro")
		background = `import {useT} from '../../src/core/i18n';import {usePomodoroLive,startPomodoroBackground} from '../../src/core/plugins/pluginActivityStore';function Background({settings}){const value=usePomodoroLive();const t=useT();React.useEffect(()=>startPomodoroBackground(),[]);React.useEffect(()=>value.setDurations(Number(settings.workDuration??25),Number(settings.breakDuration??5),Number(settings.longBreakDuration??15),Number(settings.longBreakEvery??4),settings.autoStartBreak!==false,settings.soundEnabled!==false,settings.notificationEnabled!==false,Number(settings.volume??65),String(settings.soundTone??'classic')),[settings.workDuration,settings.breakDuration,settings.longBreakDuration,settings.longBreakEvery,settings.autoStartBreak,settings.soundEnabled,settings.notificationEnabled,settings.volume,settings.soundTone,value.setDurations]);React.useEffect(()=>{const stage=t(value.mode==='work'?'pluginQuality.focus':value.mode==='longBreak'?'pluginQuality.longBreak':'pluginQuality.shortBreak');sdk.setPluginActivity('${source.id}',{active:value.isRunning||value.hasStarted,priority:85,left:value.task?stage+' · '+value.task:stage,right:value.isRunning?value.formattedTime:'⏸ '+value.formattedTime,progress:value.progressPercent,accent:value.mode==='work'?'#f87171':'#34d399',activityKey:value.stageKey});},[value.isRunning,value.hasStarted,value.mode,value.task,value.formattedTime,value.progressPercent,value.stageKey,t]);return null;}`;
	if (source.id === "com.island.timer")
		background = "function Background({settings}){return React.createElement(TimerBackground,{settings});}";
	if (source.id === "com.island.mac-compact")
		background = "function Background(){return React.createElement(MacCompactBackground);}";
	if (source.id === "com.island.status-ring")
		background = "import {StatusRingBackground as Background} from '../../src/core/plugins/widgets/StatusRingWidget';";
	if (source.id === "com.island.smooth-tabs")
		background = "import {SmoothTabsBackground as Background} from '../../src/core/plugins/widgets/SmoothTabsWidget';";
	if (source.id === "com.island.schedule-assistant")
		background =
			"import {ScheduleAssistantBackground as Background,ScheduleAssistantConfigure} from '../../src/core/plugins/widgets/ScheduleAssistantWidget';";
	const widgetExports =
		source.id === "com.island.desktop-glass"
			? ",DesktopGlassBackground"
			: source.id === "com.island.mac-compact"
				? ",MacCompactBackground"
				: source.id === "com.island.timer"
					? ",TimerBackground"
					: source.id === "com.island.festive-island"
						? ",FestiveIslandAppearance,FestiveIslandConfigure"
						: "";
	const islandAppearance =
		source.id === "com.island.festive-island"
			? ",Appearance:FestiveIslandAppearance,Configure:FestiveIslandConfigure"
			: source.id === "com.island.schedule-assistant"
				? ",Configure:ScheduleAssistantConfigure"
				: source.id === "com.island.island-intelligence"
					? ",Configure:IslandIntelligenceConfigure,dispose:IslandIntelligenceDispose"
					: "";
	const intelligenceExports =
		source.id === "com.island.island-intelligence" ? ",IslandIntelligenceConfigure,IslandIntelligenceDispose" : "";
	const credentialPolicy = source.id === "com.island.island-intelligence" ? ",resolveCredentials:false" : "";
	const entry = `import * as React from 'react';import {${widget}${widgetExports}${intelligenceExports}} from '../../src/core/plugins/widgets/${widget}';${diagnose ? `import {${diagnose}} from '../diagnostics';` : ""}const sdk=globalThis.__ISLAND_PLUGIN_SDK__;${background}sdk.registerPlugin(${JSON.stringify(source.id)},${JSON.stringify(manifest.version)},{Panel:${widget}${source.id === "com.island.desktop-glass" ? ",Background:DesktopGlassBackground" : background ? ",Background" : ""}${islandAppearance}${credentialPolicy}${diagnose ? `,diagnose:${diagnose}` : ""}});`;
	const entryPath = join(generated, `${source.id}.tsx`);
	await writeFile(entryPath, entry);
	const result = await Bun.build({
		entrypoints: [entryPath],
		outdir: generated,
		target: "browser",
		format: "iife",
		minify: true,
		plugins: [sdkPlugin],
		define: { "process.env.NODE_ENV": '"production"' },
	});
	if (!result.success) throw new AggregateError(result.logs, `Plugin build failed ${source.id}`);
	const code = await result.outputs.find((file) => file.path.endsWith(".js"))?.text();
	if (!code) throw Error("No plugin script emitted");
	const content = JSON.stringify({ formatVersion: 1, manifest, code, css });
	const filename = ["com.island.vpn", "com.island.obsidian", "com.island.smooth-tabs"].includes(source.id)
		? `${source.id}-${manifest.version}.island-plugin.json`
		: `${source.id}.island-plugin.json`;
	await writeFile(join(output, filename), content);
	const descriptor = {
		...manifest,
		packageUrl: `https://github.com/shawn89890916/windows-dynamic-island/releases/download/plugins/${filename}`,
		sha256: sha(content),
		packageSize: Buffer.byteLength(content),
	};
	const previous = descriptors.findIndex((plugin) => plugin.id === source.id);
	if (previous === -1) descriptors.push(descriptor);
	else descriptors[previous] = descriptor;
	console.log(`${source.id}: code ${Buffer.byteLength(code)} B, shared styles ${Buffer.byteLength(css)} B`);
}
const publishedIds = new Set(descriptors.map((plugin) => plugin.id));
for (const plugin of community) {
	if (!plugin.id || !plugin.packageUrl || !plugin.sha256 || plugin.sdkVersion !== 1)
		throw Error(`Invalid community plugin catalogue entry: ${plugin.id || "unknown"}`);
	if (publishedIds.has(plugin.id)) throw Error(`Duplicate marketplace plugin id: ${plugin.id}`);
	publishedIds.add(plugin.id);
	descriptors.push(plugin);
}
const index = `${JSON.stringify({ formatVersion: 1, sdkVersion: 1, version: release.version, plugins: descriptors }, null, 2)}\n`;
await writeFile(join(root, "plugins/catalog.json"), index);
console.log(`Built ${selectedId ? 1 : descriptors.length} independent packages`);

