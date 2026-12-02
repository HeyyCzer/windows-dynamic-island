import { type ComponentType, useEffect } from "react";
import { Button } from "../../components/ui/button";
import { command, isTauri } from "../bridge";
import { languageSetting, resolveLocale, translator, useT } from "../i18n";
import { createStore } from "../island";
import { getSetting } from "../settings";
import { resolvePluginSettings, useResolvedPluginSettings } from "./registry";
import { ensurePluginSDK } from "./sdk";
import type { InstalledPlugin, IslandOverlayLayout, LoadedPluginPackage } from "./types";

export interface Diagnostic {
	status: "success" | "error" | "info";
	message: string;
	details?: string;
}
export interface PluginModule {
	Panel: ComponentType<{ settings: Record<string, unknown> }>;
	/** Keep Credential Manager values native-only for plugins that call protected commands. */
	resolveCredentials?: boolean;
	Background?: ComponentType<{ settings: Record<string, unknown> }>;
	Appearance?: ComponentType<{ settings: Record<string, unknown>; layout: IslandOverlayLayout }>;
	Configure?: ComponentType<{
		settings: Record<string, unknown>;
		onChange: (key: string, value: unknown) => void;
	}>;
	diagnose?: (settings: Record<string, unknown>) => Promise<Diagnostic>;
	dispose?: () => void;
}
interface RuntimeState {
	key: string;
	module?: PluginModule;
	error?: string;
}
const runtime = createStore<Record<string, RuntimeState>>({});
const pending = new Map<string, Promise<PluginModule>>();
const registrations = new Map<string, PluginModule>();
const resources = new Map<string, { script: HTMLScriptElement; css: string }>();
const styles = new Map<string, { element: HTMLStyleElement; users: number }>();
const generations = new Map<string, number>();

export function registerPlugin(id: string, version: string, module: PluginModule) {
	if (!module || typeof module.Panel !== "function") throw Error("插件没有导出有效的界面");
	registrations.set(`${id}@${version}`, module);
}
export function unloadPlugin(id: string) {
	generations.set(id, (generations.get(id) || 0) + 1);
	const state = runtime.get()[id];
	try {
		state?.module?.dispose?.();
	} catch (error) {
		reportPluginError(id, error);
		console.error("Plugin cleanup failed", id);
	}
	if (state) {
		registrations.delete(`${id}@${state.key.split(":")[0]}`);
	}
	const resource = resources.get(id);
	if (resource) {
		resource.script.remove();
		const shared = styles.get(resource.css);
		if (shared && --shared.users === 0) {
			shared.element.remove();
			styles.delete(resource.css);
		}
		resources.delete(id);
	}
	runtime.set((s) => {
		const next = { ...s };
		delete next[id];
		return next;
	});
}
async function readPackage(plugin: InstalledPlugin): Promise<LoadedPluginPackage> {
	if (isTauri)
		return command<LoadedPluginPackage>("plugin_load", {
			id: plugin.manifest.id,
			sha256: plugin.packageSha256,
		});
	const content = localStorage.getItem(`island_plugin_package_${plugin.manifest.id}`);
	if (!content) throw Error("插件文件尚未下载");
	return JSON.parse(content) as LoadedPluginPackage;
}
export function loadPlugin(plugin: InstalledPlugin): Promise<PluginModule> {
	const { id, version } = plugin.manifest;
	const key = `${version}:${plugin.packageSha256 || "missing"}`;
	const existing = runtime.get()[id];
	if (existing?.key === key && existing.module) return Promise.resolve(existing.module);
	const requestKey = `${id}:${key}`;
	const flight = pending.get(requestKey);
	if (flight) return flight;
	if (!plugin.packageSha256) return Promise.reject(Error("此插件需要下载独立插件包，现有配置已保留"));
	if (runtime.get()[id]) unloadPlugin(id);
	const generation = generations.get(id) || 0;
	const load = (async () => {
		const loaded = await readPackage(plugin);
		if ((generations.get(id) || 0) !== generation) throw Error("插件已停用或卸载");
		if (loaded.manifest.id !== id || loaded.manifest.version !== version || loaded.sha256 !== plugin.packageSha256)
			throw Error("插件文件与安装记录不一致，请重新安装");
		ensurePluginSDK();
		runtime.set((s) => ({ ...s, [id]: { key } }));
		let style = styles.get(loaded.css);
		if (!style) {
			const element = document.createElement("style");
			element.dataset.pluginStyle = "shared";
			element.textContent = loaded.css;
			document.head.append(element);
			style = { element, users: 0 };
			styles.set(loaded.css, style);
		}
		style.users++;
		const script = document.createElement("script");
		const url = URL.createObjectURL(new Blob([loaded.code], { type: "text/javascript" }));
		script.src = url;
		script.dataset.plugin = id;
		resources.set(id, { script, css: loaded.css });
		try {
			await new Promise<void>((resolve, reject) => {
				const timer = setTimeout(() => reject(Error("插件加载超时")), 10000);
				script.onload = () => {
					clearTimeout(timer);
					resolve();
				};
				script.onerror = () => {
					clearTimeout(timer);
					reject(Error("插件脚本加载失败"));
				};
				document.head.append(script);
			});
			const module = registrations.get(`${id}@${version}`);
			if (!module) throw Error("插件没有注册入口");
			if ((generations.get(id) || 0) !== generation || runtime.get()[id]?.key !== key)
				throw Error("插件版本在加载期间已变更");
			runtime.set((s) => ({ ...s, [id]: { key, module } }));
			return module;
		} finally {
			URL.revokeObjectURL(url);
		}
	})()
		.catch((err: unknown) => {
			const message = err instanceof Error ? err.message : String(err);
			reportPluginError(id, err);
			if ((generations.get(id) || 0) === generation) {
				const resource = resources.get(id);
				if (resource) {
					resource.script.remove();
					const shared = styles.get(resource.css);
					if (shared && --shared.users === 0) {
						shared.element.remove();
						styles.delete(resource.css);
					}
					resources.delete(id);
				}
				registrations.delete(`${id}@${version}`);
				runtime.set((s) => ({ ...s, [id]: { key, error: message } }));
			}
			throw err;
		})
		.finally(() => {
			if (pending.get(requestKey) === load) pending.delete(requestKey);
		});
	pending.set(requestKey, load);
	return load;
}

function reportPluginError(id: string, error: unknown) {
	if (!isTauri) return;
	const stack = error instanceof Error ? error.stack?.split("\n").slice(1, 7).join("\n") : "";
	if (stack) void command("diagnostics_frontend_error", { category: "plugin", message: `${id}\n${stack}` });
}

function useRuntime(plugin: InstalledPlugin) {
	const state = runtime.use()[plugin.manifest.id];
	useEffect(() => {
		if (plugin.packageSha256) void loadPlugin(plugin).catch(() => {});
	}, [plugin]);
	return state?.key === `${plugin.manifest.version}:${plugin.packageSha256}` ? state : undefined;
}
export function ExternalPluginPanel({ plugin }: { plugin: InstalledPlugin }) {
	const state = useRuntime(plugin);
	const t = useT();
	const settings = useResolvedPluginSettings(plugin, !!state?.module && state.module.resolveCredentials !== false);
	const Panel = state?.module?.Panel;
	if (Panel && settings) return <Panel key={state.key} settings={settings} />;
	return (
		<div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
			<p className="text-[13px] text-text-dim">
				{t(
					state?.error
						? "pluginQuality.loadFailed"
						: !plugin.packageSha256
							? "pluginQuality.downloadRequired"
							: "pluginQuality.loadingPlugin",
				)}
			</p>
			<Button
				onClick={() => {
					localStorage.setItem("settings_navigate", `/plugins/${plugin.manifest.id}`);
					void command("open_settings");
				}}
			>
				{t("marketplace.ui.configure")}
			</Button>
		</div>
	);
}

export function ExternalPluginAppearance({ plugin, layout }: { plugin: InstalledPlugin; layout: IslandOverlayLayout }) {
	const state = useRuntime(plugin);
	const Appearance = state?.module?.Appearance;
	const settings = useResolvedPluginSettings(plugin, !!state?.module && state.module.resolveCredentials !== false);
	return Appearance && settings ? <Appearance key={state.key} settings={settings} layout={layout} /> : null;
}

export function ExternalPluginConfigure({
	plugin,
	settings,
	onChange,
}: {
	plugin: InstalledPlugin;
	settings: Record<string, unknown>;
	onChange: (key: string, value: unknown) => void;
}) {
	const state = useRuntime(plugin);
	const t = useT();
	const Configure = state?.module?.Configure;
	if (Configure) return <Configure key={state.key} settings={settings} onChange={onChange} />;
	return (
		<div className="rounded-xl border border-white/6 bg-white/3 px-4 py-5 text-center text-xs text-text-dim">
			{t(state?.error ? "pluginQuality.loadFailed" : "pluginQuality.loadingConfigure")}
		</div>
	);
}

function Background({ plugin }: { plugin: InstalledPlugin }) {
	const state = useRuntime(plugin);
	const Owner = state?.module?.Background;
	const settings = useResolvedPluginSettings(plugin, !!state?.module && state.module.resolveCredentials !== false);
	return Owner && settings ? <Owner key={state.key} settings={settings} /> : null;
}
export function PluginBackgrounds({ plugins }: { plugins: InstalledPlugin[] }) {
	useEffect(() => {
		for (const id of Object.keys(runtime.get()))
			if (!plugins.some((p) => p.enabled && p.manifest.id === id)) unloadPlugin(id);
	}, [plugins]);
	return (
		<>
			{plugins
				.filter((p) => p.enabled)
				.map((p) => (
					<Background key={p.manifest.id} plugin={p} />
				))}
		</>
	);
}
export async function diagnosePlugin(plugin: InstalledPlugin, settings: Record<string, unknown>) {
	const module = await loadPlugin(plugin);
	if (!module.diagnose) {
		return {
			status: "info" as const,
			message: translator(resolveLocale(getSetting(languageSetting)))("pluginQuality.diagnosticsUnavailable"),
		};
	}
	const resolved = await resolvePluginSettings(plugin);
	const result = await module.diagnose({ ...settings, ...resolved });
	const secrets = Object.entries(resolved).flatMap(([key, value]) => {
		const stored = plugin.customSettings[key];
		return typeof stored === "string" && stored.startsWith("island:credential") && typeof value === "string" && value
			? [value]
			: [];
	});
	const redact = (value: string) => secrets.reduce((text, secret) => text.replaceAll(secret, "••••"), value);
	return { ...result, message: redact(result.message), details: result.details && redact(result.details) };
}

