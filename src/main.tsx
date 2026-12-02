import { getCurrentWindow } from "@tauri-apps/api/window";
import React, { lazy, Suspense, useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { Island } from "./components/Island";
import { StatusRingTaskbar } from "./components/island/StatusRingTaskbar";
import { isTauri, startBridge } from "./core/bridge";
import { startSettings } from "./core/settings";
import { PipApp } from "./pip/PipApp";
import { SettingsApp } from "./settings/SettingsApp";
import "./styles.css";

const initialLabel = isTauri ? getCurrentWindow().label : location.hash.slice(1) || "island";
const IntelligenceOverlay = lazy(() =>
	import("./modules/island-intelligence/IslandIntelligenceOverlay").then((module) => ({
		default: module.IslandIntelligenceOverlay,
	})),
);
const isIntelligenceOverlay = (label: string) => label.startsWith("island-intelligence-overlay-");
const initialization = Promise.allSettled([
	initialLabel !== "status-ring" && !isIntelligenceOverlay(initialLabel) ? startBridge() : Promise.resolve(),
	!isIntelligenceOverlay(initialLabel) ? startSettings() : Promise.resolve(),
]).then((results) => {
	for (const result of results) {
		if (result.status === "rejected") console.error("Island startup state could not be loaded:", result.reason);
	}
});

// No browser context menu (reload, inspect…) in release builds.
if (import.meta.env.PROD) document.addEventListener("contextmenu", (e) => e.preventDefault());

class IslandErrorBoundary extends React.Component<
	{ children: React.ReactNode },
	{ hasError: boolean; error: Error | null }
> {
	constructor(props: { children: React.ReactNode }) {
		super(props);
		this.state = { hasError: false, error: null };
	}

	static getDerivedStateFromError(error: Error) {
		return { hasError: true, error };
	}

	componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
		console.error("Island crash recovered by ErrorBoundary:", error, errorInfo);
	}

	render() {
		if (this.state.hasError) {
			// Auto-recover after a short delay so the island is never permanently lost
			setTimeout(() => this.setState({ hasError: false, error: null }), 600);
			return null;
		}
		return this.props.children;
	}
}

function RootApp() {
	const [label, setLabel] = useState(initialLabel);
	const [initialized, setInitialized] = useState(false);

	useEffect(() => {
		let mounted = true;
		void initialization.then(() => {
			if (mounted) setInitialized(true);
		});
		return () => {
			mounted = false;
		};
	}, []);

	useEffect(() => {
		if (isTauri) return;
		const update = () => {
			const current = location.hash.slice(1) || "island";
			setLabel(current);
			if (current === "island") {
				document.body.classList.add("preview");
			} else {
				document.body.classList.remove("preview");
			}
		};
		update();
		window.addEventListener("hashchange", update);
		return () => window.removeEventListener("hashchange", update);
	}, []);

	if (isIntelligenceOverlay(label))
		return (
			<Suspense fallback={null}>
				<IntelligenceOverlay />
			</Suspense>
		);

	// Keep the island visible in its default collapsed shape while persisted
	// settings and provider snapshots hydrate. Other windows can wait for them.
	if (!initialized && label !== "island") return null;

	return (
		<>
			{!isTauri && (
				<div className="fixed right-3 bottom-3 z-50 flex items-center gap-2 rounded-full border border-white/10 bg-black/80 px-3 py-1.5 text-xs text-white/80 shadow-lg backdrop-blur-md">
					<span className="text-white/40">预览模式:</span>
					<button
						type="button"
						onClick={() => {
							window.location.hash = label === "settings" ? "island" : "settings";
						}}
						className="cursor-pointer font-medium text-accent hover:underline"
					>
						{label === "settings" ? "切回灵动岛 (#island)" : "⚙️ 打开设置 (#settings)"}
					</button>
				</div>
			)}
			{label === "settings" ? (
				<SettingsApp />
			) : label === "pip" ? (
				<PipApp />
			) : label === "status-ring" ? (
				<StatusRingTaskbar />
			) : (
				<IslandErrorBoundary>
					<Island />
				</IslandErrorBoundary>
			)}
		</>
	);
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
	<React.StrictMode>
		<RootApp />
	</React.StrictMode>,
);

