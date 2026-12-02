import { listen } from "@tauri-apps/api/event";
import {
	ActivityIcon,
	BookOpenIcon,
	CameraIcon,
	ClipboardCheckIcon,
	CloudSunIcon,
	CoffeeIcon,
	CompassIcon,
	DumbbellIcon,
	FlaskConicalIcon,
	Gamepad2Icon,
	GraduationCapIcon,
	MessageSquareIcon,
	MoonIcon,
	PaletteIcon,
	PuzzleIcon,
	SearchIcon,
	ShieldCheckIcon,
	SparklesIcon,
	StickyNoteIcon,
	TimerIcon,
	TrendingUpIcon,
	UtensilsIcon,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import navopathLogo from "../../assets/navopath.png";
import { ObsidianIconSvg } from "../../assets/ObsidianIcon";
import { Marquee } from "../../components/Marquee";
import { command, isTauri } from "../bridge";
import { languageSetting, type MessageKey, resolveLocale, type Translate, translator, useT } from "../i18n";
import { getSetting } from "../settings";
import type { IslandModule, ModuleEntry } from "../types";
import { pluginActivities } from "./activity";
import { isModulePlugin } from "./appearancePlugin";
import { ExternalPluginPanel, loadPlugin, unloadPlugin } from "./runtime";
import type { InstalledPlugin, LoadedPluginPackage, PluginManifest, PluginPackage } from "./types";
import { compactTeamPair } from "./widgets/sportsData";

const STORAGE_KEY = "island_installed_plugins";
const translate = () => translator(resolveLocale(getSetting(languageSetting)));
export const pluginCredentialReference = "island:credential";
export function isPluginCredentialReference(value: unknown): boolean {
	return (
		value === pluginCredentialReference || (typeof value === "string" && /^island:credential:[a-f\d]{32}$/i.test(value))
	);
}
export function pluginText(t: Translate, key: MessageKey | undefined, fallback: string) {
	if (!key) return fallback;
	const translated = t(key);
	return translated === key ? fallback : translated;
}

export function renderPluginIcon(iconName: string, size = 14, color?: string): ReactNode {
	if (/^data:image\/webp;base64,[a-z\d+/=]+$/i.test(iconName))
		return (
			<AnimatePresence initial={false} mode="wait">
				<motion.img
					key={iconName}
					src={iconName}
					alt=""
					draggable={false}
					initial={{ opacity: 0, scale: 0.88 }}
					animate={{ opacity: 1, scale: 1 }}
					exit={{ opacity: 0, scale: 0.88 }}
					transition={{ duration: 0.16 }}
					style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover" }}
				/>
			</AnimatePresence>
		);
	const props = { size, ...(color ? { color } : {}) };
	const icons = {
		Activity: ActivityIcon,
		Camera: CameraIcon,
		Timer: TimerIcon,
		CloudSun: CloudSunIcon,
		Coffee: CoffeeIcon,
		BookOpen: BookOpenIcon,
		ClipboardCheck: ClipboardCheckIcon,
		Dumbbell: DumbbellIcon,
		FlaskConical: FlaskConicalIcon,
		GraduationCap: GraduationCapIcon,
		Moon: MoonIcon,
		Palette: PaletteIcon,
		Utensils: UtensilsIcon,
		StickyNote: StickyNoteIcon,
		TrendingUp: TrendingUpIcon,
		Gamepad2: Gamepad2Icon,
		MessageSquare: MessageSquareIcon,
		Search: SearchIcon,
		ShieldCheck: ShieldCheckIcon,
		Compass: CompassIcon,
		Sparkles: SparklesIcon,
	};
	if (iconName === "Obsidian") return <ObsidianIconSvg size={size} className={color ? "" : "text-purple-400"} />;
	if (iconName === "NavoPath")
		return (
			<img
				src={navopathLogo}
				alt="NavoPath"
				style={{ width: size, height: size }}
				className="shrink-0 object-contain"
			/>
		);
	const Icon = icons[iconName as keyof typeof icons] || PuzzleIcon;
	return <Icon {...props} />;
}

function SportBadge({ name, image }: { name: string; image: string }) {
	return (
		<span className="grid size-5 shrink-0 place-items-center overflow-hidden rounded-full bg-white/10 text-[9px] font-semibold text-white/75">
			{image ? (
				<img
					src={image}
					alt=""
					loading="lazy"
					className="size-full object-contain"
					onError={(event) => {
						event.currentTarget.style.display = "none";
					}}
				/>
			) : (
				name.trim().slice(0, 1).toUpperCase()
			)}
		</span>
	);
}

function SportSecondaryMark({ name, shortName, image }: { name: string; shortName: string; image: string }) {
	const [failed, setFailed] = useState(false);
	return (
		<span className="grid size-4 shrink-0 place-items-center overflow-hidden text-[7px] font-bold leading-none text-white/80">
			{image && !failed ? (
				<img
					src={image}
					alt=""
					loading="lazy"
					className="max-h-full max-w-full object-contain"
					onError={() => setFailed(true)}
				/>
			) : (
				<span>{shortName || compactTeamPair(name, "").home}</span>
			)}
		</span>
	);
}
function readLocalRegistry(): InstalledPlugin[] {
	try {
		const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
		return Array.isArray(value) ? value.filter((p) => p?.manifest?.id) : [];
	} catch {
		return [];
	}
}
const memoryCredentials = new Map<string, Record<string, unknown>>();
let installedPlugins = isTauri ? [] : readLocalRegistry().map(withMemoryCredentials);
let signature = JSON.stringify(installedPlugins);
const listeners = new Set<() => void>();
function notify() {
	for (const listener of listeners) listener();
}
function accept(value: unknown) {
	if (Array.isArray(value)) {
		const next = JSON.stringify(value);
		if (signature === next) return;
		signature = next;
		installedPlugins = value as InstalledPlugin[];
		if (!isTauri) {
			try {
				localStorage.setItem(STORAGE_KEY, next);
			} catch {
				/* In-memory registry remains usable in the browser preview. */
			}
		}
		notify();
	}
}
let writeQueue = Promise.resolve();
function mutate(transform: (plugins: InstalledPlugin[]) => InstalledPlugin[]) {
	const task = writeQueue.then(async () => {
		if (isTauri) {
			for (let attempt = 0; attempt < 3; attempt++) {
				const expected = installedPlugins;
				try {
					const saved = await command<InstalledPlugin[]>("plugin_save_settings", {
						plugins: transform(expected),
						expected,
					});
					accept(saved);
					return;
				} catch (error) {
					if (error !== "pluginSettingsConflict" || attempt === 2) throw error;
					const current = await command<Record<string, unknown>>("get_settings");
					accept(current["plugins.installed"] ?? []);
				}
			}
		} else accept(transform(installedPlugins).map(withMemoryCredentials));
	});
	writeQueue = task.catch(() => {});
	return task;
}
function withMemoryCredentials(plugin: InstalledPlugin): InstalledPlugin {
	const customSettings = { ...plugin.customSettings };
	const secrets = memoryCredentials.get(plugin.manifest.id) ?? {};
	for (const [key, value] of Object.entries(customSettings)) {
		const password = plugin.manifest.settings?.some((field) => field.key === key && field.type === "password");
		if (!password && !/(?:apikey|token|secret|password|authorization)$/i.test(key.replace(/[^a-z\d]/gi, ""))) continue;
		if (typeof value === "string" && !isPluginCredentialReference(value)) {
			secrets[key] = value;
			if (value) customSettings[key] = pluginCredentialReference;
		}
	}
	memoryCredentials.set(plugin.manifest.id, secrets);
	return { ...plugin, customSettings };
}
export function useResolvedPluginSettings(plugin: InstalledPlugin | undefined, resolveCredentials = true) {
	const [resolved, setResolved] = useState<{ plugin: InstalledPlugin; settings: Record<string, unknown> }>();
	const needsResolution =
		resolveCredentials && !!plugin && Object.values(plugin.customSettings).some(isPluginCredentialReference);
	useEffect(() => {
		if (!plugin || !needsResolution) return;
		let current = true;
		void resolvePluginSettings(plugin)
			.then((settings) => {
				if (current) setResolved({ plugin, settings });
			})
			.catch(() => {});
		return () => {
			current = false;
		};
	}, [plugin, needsResolution]);
	return needsResolution
		? resolved?.plugin.manifest.id === plugin?.manifest.id
			? resolved?.settings
			: undefined
		: plugin?.customSettings;
}
export async function resolvePluginSettings(plugin: InstalledPlugin) {
	if (!Object.values(plugin.customSettings).some(isPluginCredentialReference)) return plugin.customSettings;
	if (isTauri)
		return (await command<Record<string, unknown>>("plugin_resolve_settings", { id: plugin.manifest.id })) ?? {};
	return Object.fromEntries(
		Object.entries(plugin.customSettings).map(([key, value]) => [
			key,
			isPluginCredentialReference(value) ? (memoryCredentials.get(plugin.manifest.id)?.[key] ?? "") : value,
		]),
	);
}
if (typeof window !== "undefined") {
	try {
		if (!isTauri) localStorage.setItem(STORAGE_KEY, signature);
	} catch {
		/* storage may be unavailable */
	}
	window.addEventListener("storage", (event) => {
		if (!isTauri && event.key === STORAGE_KEY && event.newValue) {
			try {
				accept(JSON.parse(event.newValue));
			} catch {
				/* Ignore malformed cross-window data. */
			}
		}
	});
	if (isTauri) {
		void listen<Record<string, unknown>>("settings://changed", (event) => accept(event.payload?.["plugins.installed"]));
		void command<Record<string, unknown>>("get_settings")
			.then(async (settings) => {
				if (Array.isArray(settings?.["plugins.installed"])) accept(settings["plugins.installed"]);
				else {
					const legacy = readLocalRegistry();
					if (!legacy.length) return;
					const saved = await command<InstalledPlugin[]>("plugin_save_settings", { plugins: legacy, expected: [] });
					accept(saved);
				}
				localStorage.removeItem(STORAGE_KEY);
			})
			.catch(() => {});
	}
}
export function getInstalledPlugins() {
	return installedPlugins;
}
export function useInstalledPlugins() {
	return useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		() => installedPlugins,
	);
}

export function getPluginUpdates(installed: InstalledPlugin[], catalog: PluginManifest[]) {
	const available = new Map(catalog.map((manifest) => [manifest.id, manifest]));
	return installed.flatMap((plugin) => {
		if (plugin.source !== "marketplace") return [];
		const manifest = available.get(plugin.manifest.id);
		if (!manifest?.packageUrl || !manifest.sha256 || manifest.sha256 === plugin.packageSha256) return [];
		if (manifest.version.localeCompare(plugin.manifest.version, "en", { numeric: true }) < 0) return [];
		return [{ plugin, manifest }];
	});
}

async function hash(content: string) {
	return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content)))]
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
}
export function inspectPluginPackage(content: string): PluginPackage {
	if (content.length > 8 * 1024 * 1024) throw Error("插件包超过大小限制");
	const pkg = JSON.parse(content) as PluginPackage;
	if (
		pkg.formatVersion !== 1 ||
		(pkg.manifest?.sdkVersion !== 1 && pkg.manifest?.sdkVersion !== 2) ||
		!pkg.manifest?.id ||
		!pkg.manifest?.version ||
		!pkg.code
	)
		throw Error("需要包含可执行代码的 .island-plugin.json 插件包，仅有清单不能安装");
	return pkg;
}
async function retainSettings(loaded: LoadedPluginPackage, source: InstalledPlugin["source"]) {
	return mutate((plugins) => {
		const old = plugins.find((p) => p.manifest.id === loaded.manifest.id);
		const defaults = Object.fromEntries((loaded.manifest.settings || []).map((s) => [s.key, s.default]));
		const customSettings = { ...old?.customSettings };
		// The first Smooth Tabs release saved its default as a custom value on install.
		if (
			loaded.manifest.id === "com.island.smooth-tabs" &&
			old?.manifest.version === "1.0.0" &&
			loaded.manifest.version !== "1.0.0" &&
			customSettings.hoverDelayMs === 60
		) {
			delete customSettings.hoverDelayMs;
		}
		const next: InstalledPlugin = {
			manifest: loaded.manifest,
			installedAt: old?.installedAt || Date.now(),
			enabled: old?.enabled ?? true,
			customSettings: { ...defaults, ...customSettings },
			source,
			packageSha256: loaded.sha256,
			settingsRevision: old?.settingsRevision,
		};
		return old ? plugins.map((p) => (p === old ? next : p)) : [...plugins, next];
	}).then(() => {
		const saved = installedPlugins.find((p) => p.manifest.id === loaded.manifest.id);
		if (!saved) throw Error("pluginUpdateFailed");
		return saved;
	});
}
async function downloadPluginPackage(manifest: PluginManifest): Promise<LoadedPluginPackage> {
	if (!manifest.packageUrl || !manifest.sha256) throw Error("插件目录中没有独立安装包，请刷新市场");
	let loaded: LoadedPluginPackage;
	if (isTauri) loaded = await command<LoadedPluginPackage>("plugin_download", { descriptor: manifest });
	else {
		const response = await fetch(manifest.packageUrl, { signal: AbortSignal.timeout(30000) });
		if (!response.ok) throw Error(`插件下载 HTTP ${response.status}`);
		const content = await response.text();
		const pkg = inspectPluginPackage(content);
		const sha256 = await hash(content);
		if (sha256 !== manifest.sha256 || pkg.manifest.id !== manifest.id || pkg.manifest.version !== manifest.version)
			throw Error("插件包校验失败，原版本未更改");
		loaded = { ...pkg, sha256 };
		localStorage.setItem(`island_plugin_package_${manifest.id}`, JSON.stringify(loaded));
	}
	return loaded;
}
export async function installPlugin(manifest: PluginManifest, source: InstalledPlugin["source"] = "marketplace") {
	if (updatingPlugins.has(manifest.id)) throw Error("pluginUpdateFailed");
	if (
		!window.confirm(
			translate()("pluginQuality.installConfirm", { name: pluginText(translate(), manifest.titleKey, manifest.name) }),
		)
	)
		throw Error("pluginInstallCancelled");
	return retainSettings(await downloadPluginPackage(manifest), source);
}
const updatingPlugins = new Set<string>();
export async function updatePlugin(manifest: PluginManifest) {
	const id = manifest.id;
	const installed = installedPlugins.find((plugin) => plugin.manifest.id === id);
	if (installed?.source !== "marketplace" || updatingPlugins.has(id)) throw Error("pluginUpdateFailed");
	if (manifest.version.localeCompare(installed.manifest.version, "en", { numeric: true }) < 0)
		throw Error("pluginUpdateFailed");
	if (installed.packageSha256 === manifest.sha256) return installed;
	const storageKey = `island_plugin_package_${id}`;
	const previous = isTauri ? null : localStorage.getItem(storageKey);
	updatingPlugins.add(id);
	let replaced = false;
	try {
		const loaded = await downloadPluginPackage(manifest);
		replaced = true;
		// Load the entry before announcing the new package to the Island window.
		await loadPlugin({ ...installed, manifest: loaded.manifest, packageSha256: loaded.sha256 });
		return await retainSettings(loaded, installed.source);
	} catch (error) {
		if (replaced) {
			unloadPlugin(id);
			if (isTauri && installed.packageSha256) await command("plugin_rollback", { id, sha256: installed.packageSha256 });
			else if (previous) localStorage.setItem(storageKey, previous);
			else if (!isTauri) localStorage.removeItem(storageKey);
		}
		throw error;
	} finally {
		updatingPlugins.delete(id);
	}
}
export async function installLocalPlugin(content: string) {
	const pkg = inspectPluginPackage(content);
	if (updatingPlugins.has(pkg.manifest.id)) throw Error("pluginUpdateFailed");
	if (
		!window.confirm(
			translate()("pluginQuality.importConfirm", {
				name: pluginText(translate(), pkg.manifest.titleKey, pkg.manifest.name),
			}),
		)
	)
		throw Error("pluginInstallCancelled");
	const loaded = isTauri
		? await command<LoadedPluginPackage>("plugin_import", { content })
		: { ...pkg, sha256: await hash(content) };
	if (!isTauri) localStorage.setItem(`island_plugin_package_${pkg.manifest.id}`, JSON.stringify(loaded));
	return retainSettings(loaded, "local");
}
export async function uninstallPlugin(id: string) {
	if (updatingPlugins.has(id)) throw Error("pluginUpdateFailed");
	if (isTauri) await command("plugin_remove", { id });
	else localStorage.removeItem(`island_plugin_package_${id}`);
	unloadPlugin(id);
	memoryCredentials.delete(id);
	await mutate((plugins) => plugins.filter((p) => p.manifest.id !== id));
}
export function togglePlugin(id: string, enabled?: boolean) {
	void mutate((plugins) =>
		plugins.map((p) => (p.manifest.id === id ? { ...p, enabled: enabled ?? !p.enabled } : p)),
	).catch(() => {});
}
export async function updatePluginSettings(id: string, settings: Record<string, unknown>) {
	await mutate((plugins) =>
		plugins.map((p) =>
			p.manifest.id === id
				? {
						...p,
						customSettings: { ...p.customSettings, ...settings },
						settingsRevision: (p.settingsRevision ?? 0) + 1,
					}
				: p,
		),
	);
}

export function createPluginModuleEntry(plugin: InstalledPlugin, t: Translate): ModuleEntry {
	const { manifest } = plugin;
	const activity = pluginActivities.get()[manifest.id];
	const title = pluginText(t, manifest.titleKey, manifest.name);
	const activityIcon = activity?.icon ? renderPluginIcon(activity.icon, 14, activity.accent) : undefined;
	const dynamicScheduleIcon =
		manifest.id === "com.island.schedule-assistant" && activity?.useActivityIconInTabs ? activityIcon : undefined;
	const staticIcon = renderPluginIcon(manifest.icon, 14, manifest.accentColor);
	const sports = manifest.id === "com.island.live-sports" ? activity?.sports : undefined;
	const shortTeams = sports ? compactTeamPair(sports.home, sports.away, sports.homeShort, sports.awayShort) : undefined;
	const secondaryScore = sports ? (sports.state === "scheduled" ? "VS" : sports.score || "—") : "";
	const sportsClockColor =
		sports?.state === "live" || sports?.state === "penalties" ? "text-emerald-400" : "text-white/55";
	const view = {
		active: Boolean(plugin.packageSha256 && activity?.active),
		defaultTab: manifest.id !== "com.island.pomodoro",
		priority: Math.max(0, Math.min(100, activity?.priority ?? 10)),
		activityKey: activity?.activityKey,
		peekDuration: activity?.peekDuration,
		swipeActivityKey: activity?.swipeActivityKey,
		icon: dynamicScheduleIcon ?? staticIcon,
		accent: activity?.accent || manifest.accentColor || "#a9a49b",
		compact: {
			icon: activityIcon,
			sideLabel: activity?.sideLabel,
			secondary: sports ? (
				<span className="flex min-w-0 flex-col items-center justify-center gap-1 leading-none">
					<span className="flex min-w-0 items-center justify-center gap-1.5">
						<SportSecondaryMark
							key={`${sports.home}:${sports.homeBadge}`}
							name={sports.home}
							shortName={shortTeams?.home ?? ""}
							image={sports.homeBadge}
						/>
						<span className="shrink-0 font-mono text-[9px] font-semibold tabular-nums text-white/90">
							{secondaryScore}
						</span>
						<SportSecondaryMark
							key={`${sports.away}:${sports.awayBadge}`}
							name={sports.away}
							shortName={shortTeams?.away ?? ""}
							image={sports.awayBadge}
						/>
					</span>
					<span className={`whitespace-nowrap font-mono text-[8px] font-medium tabular-nums ${sportsClockColor}`}>
						{sports.clock}
					</span>
				</span>
			) : undefined,
			secondaryWidth: sports ? 84 : undefined,
			secondaryShape: sports ? ("pill" as const) : undefined,
			left: sports ? (
				<div className="flex min-w-0 w-full items-center justify-between gap-1.5 text-[11px]">
					<span className="flex min-w-0 flex-1 items-center gap-1">
						<SportBadge name={sports.home} image={sports.homeBadge} />
						<span className="whitespace-nowrap text-[10px] font-semibold tracking-wide">{shortTeams?.home}</span>
					</span>
					<span className="flex min-w-10 shrink-0 flex-col items-center justify-center gap-0.5 leading-none">
						<span className="whitespace-nowrap font-mono text-[13px] font-semibold tabular-nums text-white">
							{sports.score || sports.clock || "—"}
						</span>
						{sports.state !== "scheduled" && sports.clock && (
							<span className={`whitespace-nowrap font-mono text-[8px] font-semibold tabular-nums ${sportsClockColor}`}>
								{sports.clock}
							</span>
						)}
					</span>
					<span className="flex min-w-0 flex-1 items-center justify-end gap-1">
						<span className="whitespace-nowrap text-right text-[10px] font-semibold tracking-wide">
							{shortTeams?.away}
						</span>
						<SportBadge name={sports.away} image={sports.awayBadge} />
					</span>
				</div>
			) : (
				<span className="flex min-w-0 items-center gap-2 text-xs">
					{manifest.id === "com.island.schedule-assistant" ? (
						<span className="grid size-4 shrink-0 place-items-center overflow-visible [&_img]:shrink-0 [&_svg]:shrink-0">
							{activityIcon ?? renderPluginIcon(manifest.icon, 14)}
						</span>
					) : (
						(activityIcon ?? renderPluginIcon(manifest.icon, 14))
					)}
					{manifest.id === "com.island.schedule-assistant" ? (
						<Marquee text={activity?.left || title} className="min-w-0 max-w-44 flex-1 text-xs" />
					) : (
						<span className="max-w-44 truncate">{activity?.left || title}</span>
					)}
				</span>
			),
			right: sports ? (
				sports.state === "scheduled" || sports.state === "live" ? (
					<span
						className={`max-w-20 truncate text-[10px] ${sports.state === "live" ? "text-emerald-400" : "text-text-dim"}`}
					>
						{sports.phase || sports.clock}
					</span>
				) : null
			) : (
				<span className="text-[11px] text-text-dim tabular-nums">
					{activity?.right || t(!plugin.packageSha256 ? "pluginQuality.downloadRequired" : "pluginQuality.pluginReady")}
				</span>
			),
			width: sports
				? Math.max(270, Math.min(310, 258 + (shortTeams?.home.length ?? 0) + (shortTeams?.away.length ?? 0)))
				: 280,
		},
		expanded: <ExternalPluginPanel plugin={plugin} />,
		expandedSize: manifest.expandedSize || { width: 580, height: 210 },
	};
	const module: IslandModule = {
		id: manifest.id,
		title: (manifest.titleKey || manifest.name) as MessageKey,
		settingsIcon: dynamicScheduleIcon ?? renderPluginIcon(manifest.icon, 14),
		enabledByDefault: true,
		useView: () => view,
	};
	return { module, view };
}
export function usePluginModuleEntries() {
	const plugins = useInstalledPlugins();
	pluginActivities.use();
	const t = useT();
	return plugins.filter(isModulePlugin).map((p) => createPluginModuleEntry(p, t));
}
export function createPluginModule(plugin: InstalledPlugin): IslandModule {
	return {
		id: plugin.manifest.id,
		title: (plugin.manifest.titleKey || plugin.manifest.name) as MessageKey,
		useView() {
			return createPluginModuleEntry(plugin, useT()).view;
		},
	};
}

