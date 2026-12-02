import { ActivityIcon, ClipboardIcon, DownloadIcon, RefreshCwIcon, Trash2Icon } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "../../components/ui/button";
import { Card, Desc, RowText } from "../../components/ui/card";
import { command, isTauri } from "../../core/bridge";
import { useT } from "../../core/i18n";
import { readSetting, type SettingDef, setSetting } from "../../core/settings";
import type { MessageKey } from "../../locales/keys.gen";
import { Title } from "../components/Heading";
import { Toggle } from "../components/Toggle";

type Sample = {
	timestamp: number;
	cpuPercent: number | null;
	memoryBytes: number | null;
	gdiObjects: number | null;
	userObjects: number | null;
	handleCount: number | null;
};
type WindowInfo = {
	label: string;
	handle: string | null;
	x: number | null;
	y: number | null;
	width: number | null;
	height: number | null;
	visible: boolean;
	layeredStyle: boolean | null;
	compositionEnabled: boolean | null;
	monitor: string | null;
	dpiScale: number | null;
	oversized: boolean;
};
type LogEntry = { timestamp: string; level: string; category: string; message: string };
type IslandRegion = { label: string; x: number; y: number; width: number; height: number; visible: boolean };
type Snapshot = {
	uptimeSeconds: number;
	cpuPercent: number | null;
	memoryBytes: number | null;
	gpuPercent: number | null;
	gpuMemoryBytes: number | null;
	gdiObjects: number | null;
	userObjects: number | null;
	handleCount: number | null;
	threadCount: number | null;
	activeWindows: number;
	activeActivities: number;
	renderingErrors: number;
	islandIntelligence: {
		installed: boolean;
		enabled: boolean;
		provider: string;
		credentialConfigured: boolean;
		connectionState: string;
		lastLatencyMs: number | null;
		activeRequests: number;
		renderingState: string;
		overlayWindows: number;
		animationFps: number | null;
		memoryUsageBytes: number | null;
		audioCapture: boolean;
		apiErrors: number;
		renderingErrors: number;
	};
	windows: WindowInfo[];
	island: {
		mode: string;
		style: string;
		layout: string;
		animation: string;
		activeTasks: number;
		maxTasks: number;
		widthPercent: number | null;
		heightPercent: number | null;
		regions: IslandRegion[];
	};
	history: Sample[];
	sampledAt: string;
};

const aiConnectionKeys: Record<string, MessageKey> = {
	connected: "diagnostics.ai.connection.connected",
	error: "diagnostics.ai.connection.error",
	"not-tested": "diagnostics.ai.connection.not-tested",
	inactive: "diagnostics.ai.connection.inactive",
};
const aiRenderingKeys: Record<string, MessageKey> = {
	active: "diagnostics.ai.rendering.active",
	idle: "diagnostics.ai.rendering.idle",
};

const detailedLogging: SettingDef<boolean> = {
	key: "diagnostics.detailedLogging",
	label: "diagnostics.detailedLogging",
	default: false,
};

export function DiagnosticsPage({ values }: { values: Record<string, unknown> }) {
	const t = useT();
	const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
	const [logs, setLogs] = useState<LogEntry[]>([]);
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const refresh = useCallback(async (withLogs = false) => {
		if (!isTauri) return;
		try {
			const [next, entries] = await Promise.all([
				command<Snapshot>("diagnostics_snapshot"),
				withLogs ? command<LogEntry[]>("diagnostics_logs") : Promise.resolve(null),
			]);
			if (next) setSnapshot(next);
			if (entries) setLogs(entries);
			setError("");
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : String(cause));
		}
	}, []);
	useEffect(() => {
		if (!isTauri) return;
		void command("diagnostics_set_page_open", { open: true }).catch(() => {});
		void refresh(true);
		const timer = window.setInterval(() => void refresh(), 3000);
		return () => {
			window.clearInterval(timer);
			void command("diagnostics_set_page_open", { open: false }).catch(() => {});
		};
	}, [refresh]);

	const sampleTime = snapshot?.sampledAt ? new Date(snapshot.sampledAt).toLocaleTimeString() : "—";
	const detailed = readSetting(values, detailedLogging);
	const metrics = useMemo(
		() =>
			snapshot
				? ([
						["uptime", formatDuration(snapshot.uptimeSeconds)],
						["cpu", formatPercent(snapshot.cpuPercent)],
						["memory", formatBytes(snapshot.memoryBytes)],
						["gpu", formatPercent(snapshot.gpuPercent)],
						["gpuMemory", formatBytes(snapshot.gpuMemoryBytes)],
						["gdi", formatCount(snapshot.gdiObjects)],
						["user", formatCount(snapshot.userObjects)],
						["handles", formatCount(snapshot.handleCount)],
						["threads", formatCount(snapshot.threadCount)],
						["windows", formatCount(snapshot.activeWindows)],
						["activities", formatCount(snapshot.activeActivities)],
						["renderErrors", formatCount(snapshot.renderingErrors)],
					] as const)
				: [],
		[snapshot],
	);

	async function loadLogs() {
		setBusy(true);
		await refresh(true);
		setBusy(false);
	}
	async function copyDiagnostics() {
		try {
			const [latestSnapshot, latestLogs] = await Promise.all([
				command<Snapshot>("diagnostics_snapshot"),
				command<LogEntry[]>("diagnostics_logs"),
			]);
			if (latestSnapshot) setSnapshot(latestSnapshot);
			if (latestLogs) setLogs(latestLogs);
			const text = JSON.stringify({ snapshot: latestSnapshot ?? snapshot, logs: latestLogs ?? logs }, null, 2);
			await navigator.clipboard.writeText(text);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : t("diagnostics.copyFailed"));
		}
	}
	async function exportLogs() {
		const latestLogs = await command<LogEntry[]>("diagnostics_logs").catch(() => logs);
		setLogs(latestLogs);
		const content = latestLogs.map((entry) => JSON.stringify(entry)).join("\n");
		const url = URL.createObjectURL(new Blob([content], { type: "application/x-ndjson" }));
		const anchor = document.createElement("a");
		anchor.href = url;
		anchor.download = `island-diagnostics-${new Date().toISOString().replaceAll(":", "-")}.jsonl`;
		anchor.click();
		URL.revokeObjectURL(url);
	}
	async function clearLogs() {
		await command("diagnostics_clear_logs");
		setLogs([]);
		void refresh();
	}

	return (
		<>
			<Title icon={<ActivityIcon size={17} />}>{t("diagnostics.title")}</Title>
			{!isTauri && (
				<Card>
					<RowText label={t("diagnostics.unavailableTitle")} desc={t("diagnostics.desktopOnly")} />
				</Card>
			)}
			{error && (
				<Card>
					<Desc tone="error">{t("diagnostics.error", { error })}</Desc>
				</Card>
			)}
			<Card>
				<div className="flex items-center justify-between gap-3 py-3" data-block>
					<div className="min-w-0">
						<RowText label={t("diagnostics.liveStatus")} desc={t("diagnostics.sampledAt", { time: sampleTime })} />
					</div>
					<button
						type="button"
						onClick={() => void refresh(true)}
						title={t("diagnostics.refresh")}
						className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--settings-control)] text-text-dim transition hover:bg-[var(--settings-hover)] hover:text-text"
					>
						<RefreshCwIcon size={15} />
					</button>
				</div>
				<div className="grid grid-cols-2 gap-2 pb-3 sm:grid-cols-3">
					{metrics.map(([key, value]) => (
						<Metric key={key} label={t(`diagnostics.metric.${key}`)} value={value} />
					))}
				</div>
				<div data-row className="flex flex-wrap items-center justify-between gap-2 py-3 text-[12px] text-text-dim">
					<span>
						{t("diagnostics.islandState", {
							mode: snapshot?.island.mode ?? "—",
							style: snapshot?.island.style ?? "—",
							layout: snapshot?.island.layout ?? "—",
							animation: snapshot?.island.animation ?? "—",
							tasks: snapshot?.island.activeTasks ?? 0,
						})}
					</span>
					<span>
						{t("diagnostics.islandScale", {
							width: snapshot?.island.widthPercent ?? "—",
							height: snapshot?.island.heightPercent ?? "—",
						})}
					</span>
				</div>
			</Card>

			<Card collapsible heading={t("diagnostics.aiTitle")}>
				<div className="grid grid-cols-2 gap-2 py-3 sm:grid-cols-3">
					{(
						[
							[
								"aiInstalled",
								snapshot?.islandIntelligence.installed
									? t("diagnostics.ai.installed")
									: t("diagnostics.ai.notInstalled"),
							],
							["aiProvider", snapshot?.islandIntelligence.provider ?? "N/A"],
							[
								"aiConnection",
								snapshot
									? t(
											aiConnectionKeys[snapshot.islandIntelligence.connectionState] ??
												"diagnostics.ai.connection.inactive",
										)
									: "N/A",
							],
							[
								"aiKey",
								snapshot?.islandIntelligence.credentialConfigured
									? t("diagnostics.ai.configured")
									: t("diagnostics.ai.notConfigured"),
							],
							[
								"aiLatency",
								snapshot?.islandIntelligence.lastLatencyMs == null
									? "N/A"
									: `${snapshot.islandIntelligence.lastLatencyMs} ms`,
							],
							["aiRequests", formatCount(snapshot?.islandIntelligence.activeRequests ?? null)],
							[
								"aiRendering",
								snapshot
									? t(aiRenderingKeys[snapshot.islandIntelligence.renderingState] ?? "diagnostics.ai.rendering.idle")
									: "N/A",
							],
							["aiOverlays", formatCount(snapshot?.islandIntelligence.overlayWindows ?? null)],
							[
								"aiFps",
								snapshot?.islandIntelligence.animationFps == null
									? "N/A"
									: `${snapshot.islandIntelligence.animationFps} FPS`,
							],
							["aiMemory", formatBytes(snapshot?.islandIntelligence.memoryUsageBytes ?? null)],
							[
								"aiAudio",
								snapshot
									? snapshot.islandIntelligence.audioCapture
										? t("diagnostics.ai.active")
										: t("diagnostics.ai.inactive")
									: "N/A",
							],
							["aiErrors", formatCount(snapshot?.islandIntelligence.apiErrors ?? null)],
							["aiRenderErrors", formatCount(snapshot?.islandIntelligence.renderingErrors ?? null)],
						] as const
					).map(([key, value]) => (
						<Metric key={key} label={t(`diagnostics.ai.${key}`)} value={value} />
					))}
				</div>
				<Desc>{t("diagnostics.aiPrivacy")}</Desc>
			</Card>

			<Card collapsible defaultOpen heading={t("diagnostics.windowTitle")}>
				<div className="flex flex-col gap-2 py-3">
					{snapshot?.island.regions.length ? (
						<div className="mb-1 rounded-lg bg-[var(--settings-surface-raised)] px-3 py-2.5">
							<div className="mb-2 text-[11px] font-medium text-text-dim">{t("diagnostics.visualRegions")}</div>
							{snapshot.island.regions.map((region) => (
								<div key={region.label} className="flex flex-wrap justify-between gap-2 py-1 text-[10px]">
									<span className="text-text">
										{region.label === "main-island"
											? t("diagnostics.mainIslandRegion")
											: t("diagnostics.sideIslandRegion", { index: Number(region.label.match(/\d+$/)?.[0]) || 1 })}
									</span>
									<span className="text-text-dim">
										{region.visible ? t("diagnostics.visible") : t("diagnostics.hidden")} · {Math.round(region.x)},{" "}
										{Math.round(region.y)} · {Math.round(region.width)} × {Math.round(region.height)} CSS px
									</span>
								</div>
							))}
						</div>
					) : null}
					{snapshot?.windows.length ? (
						snapshot.windows.map((win) => <WindowRow key={win.handle ?? win.label} window={win} />)
					) : (
						<Desc>{snapshot ? t("diagnostics.noWindows") : t("diagnostics.loading")}</Desc>
					)}
				</div>
			</Card>

			<Card collapsible heading={t("diagnostics.historyTitle")}>
				<div className="grid gap-3 py-3">
					{(
						[
							["cpu", "cpuPercent"],
							["memory", "memoryBytes"],
							["gdi", "gdiObjects"],
							["handles", "handleCount"],
						] as const
					).map(([label, field]) => (
						<div key={label} className="rounded-lg bg-[var(--settings-surface-raised)] px-3 py-2">
							<div className="mb-1 flex justify-between text-[11px] text-text-dim">
								<span>{t(`diagnostics.history.${label}`)}</span>
								<span>{snapshot?.history.length ?? 0} / 180</span>
							</div>
							<Sparkline samples={snapshot?.history ?? []} field={field} />
						</div>
					))}
					<Desc>{t("diagnostics.historyHint")}</Desc>
				</div>
			</Card>

			<Card collapsible heading={t("diagnostics.logsTitle")}>
				<div className="flex flex-wrap gap-2 py-3">
					<ActionButton icon={<ActivityIcon size={14} />} onClick={() => void loadLogs()}>
						{t("diagnostics.viewLogs")}
					</ActionButton>
					<ActionButton icon={<DownloadIcon size={14} />} onClick={() => void exportLogs()}>
						{t("diagnostics.exportLogs")}
					</ActionButton>
					<ActionButton icon={<ClipboardIcon size={14} />} onClick={() => void copyDiagnostics()}>
						{t("diagnostics.copyDiagnostics")}
					</ActionButton>
					<ActionButton icon={<Trash2Icon size={14} />} onClick={() => void clearLogs()}>
						{t("diagnostics.clearLogs")}
					</ActionButton>
				</div>
				<div data-row className="flex items-center justify-between gap-4 py-3">
					<RowText label={t("diagnostics.detailedLogging")} desc={t("diagnostics.detailedLoggingHint")} />
					<Toggle checked={detailed} onChange={(value) => setSetting(detailedLogging, value)} />
				</div>
				<div className="max-h-64 overflow-y-auto py-2">
					{busy && <Desc>{t("diagnostics.loading")}</Desc>}
					{!busy && logs.length === 0 && <Desc>{t("diagnostics.noLogs")}</Desc>}
					{logs
						.slice()
						.reverse()
						.map((log) => (
							<div
								key={`${log.timestamp}-${log.category}-${log.message}`}
								className="grid grid-cols-[auto_1fr] gap-x-2 border-t border-hairline py-2 text-[11px]"
							>
								<span className={log.level === "error" || log.level === "warning" ? "text-warn" : "text-text-faint"}>
									{log.level.toUpperCase()}
								</span>
								<span className="min-w-0 break-words text-text">{log.message}</span>
								<span className="col-span-2 text-text-faint">
									{new Date(log.timestamp).toLocaleString()} · {log.category}
								</span>
							</div>
						))}
				</div>
			</Card>
		</>
	);
}

function Metric({ label, value }: { label: string; value: string }) {
	return (
		<div className="min-w-0 rounded-lg bg-[var(--settings-surface-raised)] px-3 py-2.5">
			<div className="truncate text-[11px] text-text-dim">{label}</div>
			<div className="mt-1 truncate text-[16px] font-semibold tabular-nums text-text">{value}</div>
		</div>
	);
}

function WindowRow({ window }: { window: WindowInfo }) {
	const t = useT();
	const bounds = window.x === null ? "—" : `${window.x}, ${window.y} · ${window.width} × ${window.height}`;
	const details = [
		window.visible ? t("diagnostics.visible") : t("diagnostics.hidden"),
		window.dpiScale === null ? "DPI —" : `DPI ${Math.round(window.dpiScale * 100)}%`,
		window.compositionEnabled === null ? "DWM —" : `DWM ${window.compositionEnabled ? "On" : "Off"}`,
		window.layeredStyle === null ? "Layered —" : `Layered ${window.layeredStyle ? "On" : "Off"}`,
	].join(" · ");
	return (
		<div
			className={`rounded-lg bg-[var(--settings-surface-raised)] px-3 py-2.5 ${window.oversized ? "ring-1 ring-warn" : ""}`}
		>
			<div className="flex items-center justify-between gap-2">
				<span className="min-w-0 truncate text-[12px] font-medium text-text">{window.label}</span>
				{window.oversized && <span className="shrink-0 text-[10px] text-warn">{t("diagnostics.oversized")}</span>}
			</div>
			<div className="mt-1 break-words text-[10px] leading-relaxed text-text-dim">
				{bounds}
				<br />
				{details}
				<br />
				{window.monitor ?? t("diagnostics.monitorUnknown")}
			</div>
		</div>
	);
}

function Sparkline({ samples, field }: { samples: Sample[]; field: keyof Sample }) {
	const values = samples
		.map((sample) => sample[field])
		.filter((value): value is number => typeof value === "number" && Number.isFinite(value));
	if (values.length < 2) return <div className="h-10 text-[10px] leading-10 text-text-faint">—</div>;
	const max = Math.max(...values, 1);
	const min = Math.min(...values);
	const range = Math.max(max - min, 1);
	const points = values
		.map((value, i) => `${(i / (values.length - 1)) * 100},${36 - ((value - min) / range) * 32}`)
		.join(" ");
	return (
		<svg
			viewBox="0 0 100 40"
			preserveAspectRatio="none"
			className="h-10 w-full overflow-visible"
			role="img"
			aria-label="Performance history"
		>
			<polyline
				points={points}
				fill="none"
				stroke="currentColor"
				strokeWidth="1.5"
				vectorEffect="non-scaling-stroke"
				className="text-accent"
			/>
		</svg>
	);
}

function ActionButton({ icon, onClick, children }: { icon: ReactNode; onClick: () => void; children: ReactNode }) {
	return (
		<Button variant="soft" onClick={onClick} className="h-8 gap-1.5 px-3">
			{icon}
			{children}
		</Button>
	);
}

function formatDuration(seconds: number | null | undefined) {
	if (seconds == null) return "N/A";
	const d = Math.floor(seconds / 86400);
	const h = Math.floor((seconds % 86400) / 3600);
	const m = Math.floor((seconds % 3600) / 60);
	const s = seconds % 60;
	return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m ${s}s`;
}
function formatPercent(value: number | null) {
	return value == null ? "N/A" : `${value.toFixed(1)}%`;
}
function formatBytes(value: number | null) {
	return value == null
		? "N/A"
		: value >= 1024 ** 3
			? `${(value / 1024 ** 3).toFixed(1)} GB`
			: `${(value / 1024 ** 2).toFixed(0)} MB`;
}
function formatCount(value: number | null) {
	return value == null ? "N/A" : value.toLocaleString();
}

