import { DownloadIcon, FileIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, TextButton } from "../../components/ui/button";
import { Row } from "../../components/ui/card";
import { Input, Select } from "../../components/ui/form";
import { command, providerAction, useProvider } from "../../core/bridge";
import { useIsland } from "../../core/island";
import { readSetting, type SettingDef, useSettings } from "../../core/settings";
import type { IslandModule } from "../../core/types";

const id = "downloads";
const statusNames = ["pending", "downloading", "paused", "completed", "failed", "cancelled"] as const;
type Status = (typeof statusNames)[number];
type Task = {
	id: string;
	name: string;
	source: string;
	status: Status;
	bytes: number;
	total: number | null;
	speed: number | null;
	path: string | null;
	startedAt: number | null;
	completedAt: number | null;
};
type Snapshot = { tasks: Task[]; history: Task[]; activityKey?: string; notice?: string; sourceError?: string };
const setting = (key: string, label: SettingDef["label"], value: boolean): SettingDef => ({
	key: `downloads.${key}`,
	label,
	default: value,
});
const bits = setting("bits", "downloads.bits", true);
const speed = setting("speed", "downloads.speed", true);
const history = setting("history", "downloads.history", false);
const active = (task: Task) => ["pending", "downloading", "paused"].includes(task.status);
const percent = (task: Task) => (task.total ? Math.min(100, Math.floor((100 * task.bytes) / task.total)) : null);
const formatBytes = (bytes: number): string => {
	const unit = Math.min(4, Math.floor(Math.log(Math.max(bytes, 1)) / Math.log(1024)));
	return `${(bytes / 1024 ** unit).toLocaleString(undefined, { maximumFractionDigits: 1 })} ${["B", "KiB", "MiB", "GiB", "TiB"][unit]}`;
};

function ProgressIcon({ value }: { value: number | null }) {
	return (
		<span className="relative grid size-6 shrink-0 place-items-center">
			{value !== null && (
				<svg aria-hidden="true" viewBox="0 0 24 24" className="absolute inset-0 -rotate-90 text-sky-400">
					<circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" opacity=".22" />
					<circle
						cx="12"
						cy="12"
						r="10"
						fill="none"
						stroke="currentColor"
						strokeWidth="1.8"
						pathLength="100"
						strokeDasharray={`${value} 100`}
					/>
				</svg>
			)}
			<DownloadIcon size={12} />
		</span>
	);
}

function DownloadPanel({ state, showSpeed }: { state?: Snapshot; showSpeed: boolean }) {
	const [query, setQuery] = useState("");
	const [filter, setFilter] = useState("");
	const [error, setError] = useState("");
	const [confirm, setConfirm] = useState(false);
	const [cancelId, setCancelId] = useState<string>();
	const { keepOpen } = useIsland();
	const call = async (action: string, task?: Task) => {
		setError("");
		try {
			await providerAction(id, action, task && { id: task.id });
		} catch (error) {
			setError(String(error));
		}
	};
	const visible = (state?.tasks ?? []).filter(active);
	const recent = (state?.history ?? []).filter(
		(task) => (!filter || task.status === filter) && task.name.toLowerCase().includes(query.trim().toLowerCase()),
	);
	return (
		<section data-no-drag className="flex h-full min-h-0 flex-col gap-2 text-xs">
			<header className="flex items-center justify-between gap-2">
				<h2 className="font-semibold">Download Tracker</h2>
				<span className="text-text-dim">Windows BITS</span>
			</header>
			{(error || state?.sourceError) && (
				<p role="alert" className="text-danger">
					{error || state?.sourceError}
				</p>
			)}
			{state?.notice && <p className="truncate text-text-dim">{state.notice}</p>}
			<form className="flex items-center gap-2" onSubmit={(event) => event.preventDefault()}>
				<Input
					placeholder="Search download history"
					aria-label="Search download history"
					value={query}
					onChange={(event) => setQuery(event.target.value)}
					onPointerDown={(event) => {
						const field = event.currentTarget;
						void command("focus_island")
							.then(() => field.isConnected && field.focus())
							.catch(() => {});
					}}
					onFocus={() => keepOpen(true, "download-search")}
					onBlur={() => keepOpen(false, "download-search")}
				/>
				<Select aria-label="History status" value={filter} onChange={(event) => setFilter(event.target.value)}>
					<option value="">All statuses</option>
					{statusNames.map((status) => (
						<option key={status}>{status}</option>
					))}
				</Select>
				{!!state?.history.length && (
					<TextButton
						onClick={() => {
							if (!confirm) return setConfirm(true);
							setConfirm(false);
							void call("clear_all");
						}}
					>
						{confirm ? "Confirm clear history" : "Clear history"}
					</TextButton>
				)}
			</form>
			<div data-scroll className="min-h-0 flex-1 space-y-2 overflow-auto">
				{visible.length === 0 && recent.length === 0 && (
					<p className="mt-4 text-center text-text-dim">No matching downloads</p>
				)}
				{[...visible, ...recent].map((task) => (
					<article key={task.id} className="space-y-1.5 rounded-xl bg-white/6 p-2">
						<div className="flex items-center gap-2">
							<FileIcon size={15} className="shrink-0 text-sky-400" />
							<span className="min-w-0 flex-1 truncate font-medium" title={task.path ?? task.name}>
								{task.name}
							</span>
							<span className="text-text-dim">{task.status}</span>
						</div>
						{task.total != null && task.total > 0 && (
							<progress
								aria-label={task.name}
								value={Math.min(task.bytes, task.total)}
								max={task.total}
								className="h-1.5 w-full accent-sky-400"
							/>
						)}
						<div className="flex flex-wrap items-center gap-2 text-text-dim">
							<span>{task.source}</span>
							<span>
								{formatBytes(task.bytes)}
								{task.total != null ? ` / ${formatBytes(task.total)}` : ""}
							</span>
							{showSpeed && task.speed != null && <span>{formatBytes(task.speed)}/s</span>}
							{showSpeed && !!task.speed && task.total != null && task.total > task.bytes && (
								<span>{Math.ceil((task.total - task.bytes) / task.speed)} s left</span>
							)}
							{task.completedAt && <time>{new Date(task.completedAt).toLocaleString()}</time>}
						</div>
						<div className="flex flex-wrap gap-1">
							{active(task) && task.source === "Windows BITS" && (
								<>
									<TextButton onClick={() => void call(task.status === "paused" ? "resume" : "pause", task)}>
										{task.status === "paused" ? "Resume" : "Pause"}
									</TextButton>
									<TextButton
										onClick={() => {
											if (cancelId !== task.id) return setCancelId(task.id);
											setCancelId(undefined);
											void call("cancel", task);
										}}
									>
										{cancelId === task.id ? "Confirm cancel" : "Cancel"}
									</TextButton>
								</>
							)}
							{task.status === "completed" && task.path && (
								<>
									<TextButton onClick={() => void call("folder", task)}>Open folder</TextButton>
									<TextButton
										onClick={() => {
											if (task.path)
												void navigator.clipboard
													.writeText(task.path)
													.catch((error: unknown) => setError(String(error)));
										}}
									>
										Copy path
									</TextButton>
								</>
							)}
							{!active(task) && <TextButton onClick={() => void call("clear", task)}>Remove record</TextButton>}
						</div>
					</article>
				))}
			</div>
		</section>
	);
}

function ConnectionSettings() {
	const state = useProvider<Snapshot>(id);
	const [connection, setConnection] = useState<{
		enabled: boolean;
		browsers: { name: string; installed: boolean }[];
		connected: string[];
	}>();
	const [folder, setFolder] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	useEffect(() => {
		let active = true;
		const read = () =>
			void command<NonNullable<typeof connection>>("download_connections")
				.then((data) => {
					if (active && data) setConnection(data);
				})
				.catch(() => {});
		read();
		const timer = window.setInterval(read, 2500);
		return () => {
			active = false;
			window.clearInterval(timer);
		};
	}, []);
	const configure = async (enabled: boolean) => {
		setBusy(true);
		setError("");
		try {
			setFolder(await command<string>("configure_download_connection", { enabled }));
			setConnection(await command<NonNullable<typeof connection>>("download_connections"));
		} catch (error) {
			setError(String(error));
		} finally {
			setBusy(false);
		}
	};
	return (
		<>
			<Row
				label="Download sources"
				desc={state?.sourceError || "Tracks Windows BITS jobs owned by your Windows account."}
			/>
			<Row
				label="Browser connection"
				desc="Shares download metadata with Island on this device. Chrome and Edge use the unpacked extension below. Vivaldi support depends on its Chromium configuration."
			>
				<Button disabled={busy} onClick={() => void configure(true)}>
					{connection?.enabled ? "Show extension folder" : "Set up connection"}
				</Button>
				{connection?.enabled && (
					<Button disabled={busy} onClick={() => void configure(false)}>
						Disconnect
					</Button>
				)}
			</Row>
			{connection?.browsers.map((browser) => (
				<Row key={browser.name} label={browser.name} desc={browser.installed ? "Detected" : "Not detected"} />
			))}
			{connection?.enabled && (
				<Row
					label="Reporting downloads"
					desc={[...new Set(connection.connected)].join(", ") || "Waiting for the browser extension"}
				/>
			)}
			{folder && (
				<Row
					label="Install the extension"
					desc={`Open your browser’s Extensions page, enable Developer mode, choose Load unpacked, and select ${folder}`}
				>
					<Button
						onClick={() =>
							void navigator.clipboard.writeText(folder).catch((error: unknown) => setError(String(error)))
						}
					>
						Copy path
					</Button>
				</Row>
			)}
			{error && (
				<p role="alert" className="px-4 py-2 text-xs text-danger">
					{error}
				</p>
			)}
		</>
	);
}

export const downloadsModule: IslandModule = {
	id,
	title: "downloads.title",
	settingsIcon: <DownloadIcon size={14} />,
	settings: [
		bits,
		speed,
		history,
		setting("notify.start", "downloads.notifyStart", false),
		setting("notify.complete", "downloads.notifyComplete", true),
		setting("notify.failed", "downloads.notifyFailed", true),
		setting("autoExpand", "downloads.autoExpand", true),
		setting("compactAlerts", "downloads.compactAlerts", true),
	],
	SettingsSection: ConnectionSettings,
	useView() {
		const state = useProvider<Snapshot>(id);
		const showSpeed = readSetting(useSettings(), speed);
		const tasks = state?.tasks.filter(active) ?? [];
		const current = tasks.find((task) => task.status === "downloading") ?? tasks[0];
		const progress = current ? percent(current) : null;
		return {
			active: !!current,
			swipeActivityKey: current?.id,
			priority: 44,
			activityKey: state?.activityKey,
			icon: <DownloadIcon size={14} />,
			compact: current && {
				left: (
					<span className="flex min-w-0 items-center gap-1.5">
						<ProgressIcon value={progress} />
						<span className="truncate">{current.name}</span>
					</span>
				),
				right: (
					<span className="shrink-0 text-xs tabular-nums">
						{[
							progress === null ? current.status : `${progress}%`,
							showSpeed && current.speed != null ? `${formatBytes(current.speed)}/s` : "",
							tasks.length > 1 ? `+${tasks.length - 1}` : "",
						]
							.filter(Boolean)
							.join(" · ")}
					</span>
				),
				sideLabel: current.name,
				width: 320,
			},
			expanded: <DownloadPanel state={state} showSpeed={showSpeed} />,
			expandedSize: { width: 560, height: 330 },
		};
	},
};
