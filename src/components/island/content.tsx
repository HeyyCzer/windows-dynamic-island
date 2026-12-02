import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import type { Appearance } from "../../core/appearance";
import { cn } from "../../core/cn";
import type { Translate } from "../../core/i18n";
import type { TabNavigationOptions } from "../../core/island";
import type { ModuleEntry } from "../../core/types";
import type { IslandController } from "../../core/useIslandController";
import { IdleClock } from "../IdleClock";
import type { Variant } from "./geometry";
import { Launcher } from "./Launcher";
import { Tabs } from "./Tabs";

/** 内容单独淡入，导航栏和共享滑块在切换时保持挂载。 */
function Panel({ children, duration }: { children: ReactNode; duration: number }) {
	const reducedMotion = useReducedMotion();
	return (
		<motion.div
			className="island-panel min-h-0 flex-1 overflow-y-auto no-scrollbar select-none"
			data-scroll
			initial={{ opacity: reducedMotion || !duration ? 1 : 0 }}
			animate={{ opacity: 1 }}
			transition={{ duration: duration / 1000 }}
		>
			{children}
		</motion.div>
	);
}

/** 展开状态共用外层 key，模块内容单独过渡，让导航栏保持连续。 */
export function islandContent(
	ctl: IslandController,
	look: Appearance,
	v: Variant,
	t: Translate,
	macCompact = false,
	navigation: TabNavigationOptions | null = null,
	status: ReactNode = null,
	secondaryTask?: IslandController["activeTasks"][number],
	expandedTasks: ModuleEntry[] = [],
	secondaryScale = 1,
	secondaryHeightScale = 1,
): { key: string; node: ReactNode } {
	const { mode, primary, focused } = ctl;
	const windows = look.style === "windows";

	if (mode === "compact" && primary?.view.compact) {
		return {
			key: `compact:${primary.module.id}`,
			node: (
				<div className={cn("flex h-full items-center justify-between", macCompact ? "gap-1 px-0" : "gap-1 pr-2 pl-2")}>
					<div className="flex min-w-0 flex-1 items-center justify-between gap-2">
						<div className={cn("flex min-w-0 flex-1 items-center", macCompact ? "gap-1" : "gap-2")}>
							{primary.view.compact.left}
						</div>
						<div className={cn("flex shrink-0 items-center justify-end", macCompact ? "gap-1" : "gap-2")}>
							{primary.view.compact.right}
						</div>
					</div>
					{secondaryTask && (
						<motion.button
							key={secondaryTask.module.id}
							type="button"
							aria-label={t(secondaryTask.module.title)}
							data-no-drag
							data-swipe-task={ctl.swipeEnabled ? secondaryTask.module.id : undefined}
							data-hit
							data-hit-module={secondaryTask.module.id}
							className="flex h-full shrink-0 items-center justify-center border-l border-white/15 pl-1.5 text-white/85"
							style={{ width: (secondaryTask.view.compact?.secondaryWidth ?? 32) * secondaryScale }}
							initial={{ opacity: 0, x: 5 }}
							animate={{ opacity: 1, x: 0 }}
							transition={{ duration: 0.2 }}
							onClick={(event) => {
								event.stopPropagation();
								ctl.expand(secondaryTask.module.id);
							}}
						>
							{secondaryTask.view.compact?.secondary ? (
								<span className="flex min-w-0 items-center justify-center">{secondaryTask.view.compact.secondary}</span>
							) : (
								<span
									className={cn(
										"grid shrink-0 place-items-center [&_img]:size-full [&_svg]:size-full",
										look.blurEffect !== "none" &&
											"rounded-full bg-black/60 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)]",
									)}
									style={{
										width: 20 * Math.min(secondaryScale, secondaryHeightScale),
										height: 20 * Math.min(secondaryScale, secondaryHeightScale),
									}}
								>
									{secondaryTask.view.compact?.icon ?? secondaryTask.view.icon}
								</span>
							)}
						</motion.button>
					)}
				</div>
			),
		};
	}

	if ((mode === "expanded" || mode === "peek") && (focused || ctl.launcher)) {
		const taskRow = expandedTasks.length > 1 && !ctl.launcher && (
			<section
				aria-label={t("settings.mainTaskCount.label")}
				className="mt-2 flex h-9 shrink-0 items-center justify-center gap-1.5 border-t border-white/8 pt-1"
			>
				{expandedTasks.map(({ module, view }) => {
					const selected = focused?.module.id === module.id;
					return (
						<button
							key={module.id}
							type="button"
							aria-label={t(module.title)}
							aria-pressed={selected}
							title={t(module.title)}
							data-no-drag
							data-hit
							data-hit-module={module.id}
							className={cn(
								"grid size-7 shrink-0 place-items-center rounded-full transition-colors [&_svg]:size-4",
								selected ? "bg-white/14 text-white" : "text-white/60 hover:bg-white/10 hover:text-white/90",
							)}
							onClick={(event) => {
								event.stopPropagation();
								ctl.expand(module.id);
							}}
						>
							{view.compact?.icon ?? view.icon}
						</button>
					);
				})}
			</section>
		);
		const tabs = (
			<Tabs
				entries={ctl.tabs}
				current={ctl.tab}
				onSelect={(id, fromHover) => {
					ctl.setTab(id);
					if (!fromHover) ctl.expand(id);
				}}
				onReorder={ctl.reorderTabs}
				onCollapse={ctl.collapse}
				iconsOnly={windows}
				bottom={v.tabsAtBottom}
				transition={v.shellSpring}
				navigation={navigation}
				extra={ctl.launcher ? undefined : focused?.view.tabBarExtra}
				status={status}
				restoreHidden={ctl.hiddenTaskCount ? ctl.restoreHiddenTasks : undefined}
				backdropBlurred={look.blurEffect !== "none"}
			/>
		);
		return {
			// Keep the toolbar mounted while the panel content changes underneath it.
			key: "big",
			node: (
				<div className={cn("flex h-full flex-col px-5 pt-3.5 pb-4.5 overflow-hidden", v.tabsAtBottom && "pb-2")}>
					{!v.tabsAtBottom && tabs}
					<Panel key={ctl.launcher ? "launcher" : focused?.module.id} duration={navigation?.fadeDurationMs ?? 0}>
						{ctl.launcher ? <Launcher entries={ctl.entries} onSelect={ctl.setTab} /> : focused?.view.expanded}
					</Panel>
					{taskRow}
					{v.tabsAtBottom && tabs}
				</div>
			),
		};
	}

	if (windows && look.idleClock && (mode === "idle" || mode === "swallowed")) {
		return { key: "clock", node: <IdleClock /> };
	}

	return { key: "idle", node: null };
}
