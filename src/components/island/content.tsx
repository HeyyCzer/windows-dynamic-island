import type { ReactNode } from "react";
import type { Appearance } from "../../core/appearance";
import { cn } from "../../core/cn";
import { type IslandController, LAUNCHER } from "../../core/useIslandController";
import { IdleClock } from "../IdleClock";
import type { Variant } from "./geometry";
import { Launcher } from "./Launcher";
import { PageDots } from "./PageDots";
import { Tabs } from "./Tabs";

/**
 * What fills the island in its current mode. `key` changes whenever the
 * content does, so the swap animates.
 */
export function islandContent(ctl: IslandController, look: Appearance, v: Variant): { key: string; node: ReactNode } {
	const { mode, primary, focused } = ctl;
	const windows = look.style === "windows";

	if (mode === "compact" && primary?.view.compact) {
		return {
			key: `compact:${primary.module.id}`,
			node: (
				<div className="flex h-full items-center justify-between pr-3 pl-2">
					<div className="flex min-w-0 items-center gap-2">{primary.view.compact.left}</div>
					<div className="flex min-w-0 items-center justify-end gap-2">{primary.view.compact.right}</div>
				</div>
			),
		};
	}

	if (mode === "alert" && focused?.view.alert) {
		return {
			key: `alert:${focused.module.id}`,
			node: <div className="flex h-full items-center gap-3 px-3">{focused.view.alert.content}</div>,
		};
	}

	if ((mode === "expanded" || mode === "peek") && (focused || ctl.launcher)) {
		const tabs =
			mode === "expanded" &&
			(look.pageDots ? (
				<PageDots entries={ctl.tabs} current={ctl.barTab} onSelect={ctl.setTab} transition={v.shellSpring} />
			) : (
				<Tabs
					entries={ctl.tabs}
					current={ctl.barTab}
					onSelect={ctl.setTab}
					iconsOnly={windows}
					bottom={v.tabsAtBottom}
					transition={v.shellSpring}
					extra={ctl.launcher ? undefined : focused?.view.tabBarExtra}
					pinned={ctl.pinned}
					onPin={ctl.setPinned}
				/>
			));
		return {
			key: ctl.launcher ? `big:${LAUNCHER}` : `big:${focused?.module.id}`,
			node: (
				<div
					className={cn(
						"flex h-full flex-col px-5 pt-3.5 pb-4.5",
						v.tabsAtBottom && "pb-2",
						look.pageDots && mode === "expanded" && "pb-1.5",
					)}
				>
					{!v.tabsAtBottom && tabs}
					<div className="min-h-0 flex-1">
						{ctl.launcher ? <Launcher entries={ctl.entries} onSelect={ctl.setTab} /> : focused?.view.expanded}
					</div>
					{v.tabsAtBottom && tabs}
				</div>
			),
		};
	}

	// The taskbar has its own clock: at rest the island is just its glyph, a tiny island.
	if (v.docked && (mode === "idle" || mode === "swallowed")) {
		return {
			key: "dock",
			node: (
				<div className="grid h-full place-items-center">
					<span className="h-2 w-5 rounded-full bg-white/80 shadow-[0_0_0_1px_rgba(255,255,255,0.12)]" />
				</div>
			),
		};
	}

	if (windows && look.idleClock && (mode === "idle" || mode === "swallowed")) {
		return { key: "clock", node: <IdleClock /> };
	}

	return { key: "idle", node: null };
}
