import { ChevronUpIcon, EyeIcon, LayoutGridIcon, SettingsIcon } from "lucide-react";
import { LayoutGroup, motion, Reorder, type Transition, useReducedMotion } from "motion/react";
import { type CSSProperties, type PointerEvent, type ReactNode, useCallback, useEffect, useId, useRef } from "react";
import { tv } from "tailwind-variants";
import { command } from "../../core/bridge";
import { useT } from "../../core/i18n";
import type { TabNavigationOptions } from "../../core/island";
import { generalSettings, useSetting } from "../../core/settings";
import type { ModuleEntry } from "../../core/types";
import { LAUNCHER } from "../../core/useIslandController";

const tabs = tv({
	slots: {
		base: "mb-2.5 flex max-w-full shrink-0 items-center gap-1",
		scroll: "flex min-w-0 flex-1 items-center gap-1 overflow-x-auto overflow-y-hidden no-scrollbar",
		tab: "relative flex h-7.5 w-8 shrink-0 items-center justify-center rounded-[15px] text-text-dim transition-colors duration-200 hover:text-text",
		pill: "absolute inset-0 rounded-[inherit] bg-white/10",
		part: "relative flex shrink-0 items-center justify-center whitespace-nowrap",
		dot: "absolute top-0.75 right-0.75 size-1.25 rounded-full bg-ok",
		extra: "ml-auto flex shrink-0 items-center gap-1.5",
		gear: "grid size-7.5 shrink-0 place-items-center rounded-full text-text-faint transition-colors duration-200 hover:bg-white/8 hover:text-text",
	},
	variants: {
		active: { true: { tab: "text-text" } },
		/** The launcher's grid button, pushed right with the gear. */
		launcher: { true: { tab: "ml-auto w-7.5 shrink-0 justify-center p-0" } },
		/** Windows Island: round icon tabs, ringed in the module's color. */
		iconsOnly: {
			true: {
				tab: "w-8 shrink-0 justify-center rounded-full p-0 opacity-55 transition-opacity hover:opacity-100",
				pill: "shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--tab-accent)_70%,transparent)]",
				dot: "shadow-[0_0_0_1.5px_#000]",
			},
		},
		bottom: {
			true: { base: "m-0 mt-2", scroll: "justify-center-safe", extra: "ml-1.5", gear: "ml-1.5" },
		},
		glass: {
			true: { tab: "bg-black/55 opacity-80 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] hover:opacity-100" },
		},
	},
	compoundVariants: [
		{ iconsOnly: true, active: true, class: { tab: "opacity-100" } },
		{ iconsOnly: true, glass: true, active: true, class: { tab: "opacity-100" } },
		{ iconsOnly: true, launcher: true, class: { tab: "ml-1.5 w-8 [--tab-accent:#fff]" } },
	],
});

export function Tabs({
	entries,
	current,
	onSelect,
	onCollapse,
	onReorder,
	iconsOnly,
	bottom,
	transition,
	navigation,
	extra,
	status,
	restoreHidden,
	backdropBlurred,
}: {
	entries: ModuleEntry[];
	current: string | null;
	onSelect: (id: string, fromHover?: boolean) => void;
	onCollapse: () => void;
	onReorder?: (ids: string[]) => void;
	iconsOnly: boolean;
	/** Below the content (Windows Island): centered. */
	bottom: boolean;
	transition: Transition;
	navigation: TabNavigationOptions | null;
	/** The open module's `tabBarExtra`, shown next to the gear. */
	extra?: ReactNode;
	status?: ReactNode;
	restoreHidden?: () => void;
	backdropBlurred: boolean;
}) {
	const t = useT();
	const s = tabs({ iconsOnly, bottom, glass: backdropBlurred && iconsOnly });
	const groupId = useId();
	const reducedMotion = useReducedMotion();
	const hoverDelayMs = useSetting(generalSettings.switchPanelsOnHover) ? navigation?.hoverDelayMs : undefined;
	const timer = useRef<number | undefined>(undefined);
	const pending = useRef<string | null>(null);
	const dragging = useRef(false);
	const suppressClick = useRef(false);
	const latest = useRef({ current, entries, onSelect, hoverDelayMs });
	latest.current = { current, entries, onSelect, hoverDelayMs };
	const cancelHover = useCallback(() => {
		window.clearTimeout(timer.current);
		pending.current = null;
	}, []);
	useEffect(() => {
		if (hoverDelayMs !== undefined) return cancelHover;
	}, [hoverDelayMs, cancelHover]);
	const select = (id: string) => {
		cancelHover();
		if (dragging.current || suppressClick.current) return;
		onSelect(id);
	};
	// 只从实际指针移动开始计时，避免面板变宽时图标经过静止鼠标而连锁切换。
	const hover = (id: string, event: PointerEvent) => {
		// A mouse release outside the click-through window may never reach the WebView.
		if (
			hoverDelayMs === undefined ||
			event.pointerType !== "mouse" ||
			event.buttons ||
			dragging.current ||
			id === current
		) {
			return cancelHover();
		}
		if (pending.current === id) return;
		cancelHover();
		pending.current = id;
		timer.current = window.setTimeout(() => {
			pending.current = null;
			const next = latest.current;
			if (next.hoverDelayMs !== hoverDelayMs || dragging.current || next.current === id) return;
			if (id !== LAUNCHER && !next.entries.some((entry) => entry.module.id === id)) return;
			next.onSelect(id, true);
		}, hoverDelayMs);
	};
	const pill = (
		<motion.span
			layoutId="tab-pill"
			className={`${s.pill()} pointer-events-none`}
			transition={
				reducedMotion
					? { duration: 0 }
					: navigation
						? { type: "spring", visualDuration: navigation.slideDurationMs / 1000, bounce: 0.08 }
						: transition
			}
		/>
	);
	const renderTab = ({ module, view }: ModuleEntry, draggable = false) => {
		const selected = current === module.id;
		const className = `${s.tab({ active: selected, glass: backdropBlurred && iconsOnly })}${draggable ? " cursor-grab touch-none active:cursor-grabbing" : ""}`;
		return (
			<button
				type="button"
				key={module.id}
				className={className}
				title={t(module.title)}
				style={{ "--tab-accent": view.accent ?? "#fff" } as CSSProperties}
				onPointerMove={(event) => hover(module.id, event)}
				onPointerLeave={cancelHover}
				onClick={() => select(module.id)}
			>
				{selected && pill}
				<span
					className={s.part({
						class: backdropBlurred && iconsOnly ? "drop-shadow-[0_1px_1px_rgba(0,0,0,0.9)]" : undefined,
					})}
				>
					{view.icon}
				</span>
				{view.active && !selected && <span className={s.dot()} />}
			</button>
		);
	};
	return (
		<LayoutGroup id={groupId}>
			<div
				className={s.base()}
				data-no-drag
				data-hit
				onPointerLeave={cancelHover}
				onKeyDownCapture={(event) => {
					if (event.key === "Enter" || event.key === " ") {
						cancelHover();
						suppressClick.current = false;
					}
				}}
				onPointerDownCapture={() => {
					cancelHover();
					suppressClick.current = false;
				}}
			>
				<div className={s.scroll()}>
					{iconsOnly ? (
						<Reorder.Group
							as="div"
							axis="x"
							className="flex shrink-0 items-center gap-1"
							values={entries.map((entry) => entry.module.id)}
							onReorder={(ids) => onReorder?.(ids)}
						>
							{entries.map(({ module, view }) => (
								<Reorder.Item
									as="button"
									type="button"
									key={module.id}
									value={module.id}
									className={`${s.tab({ active: current === module.id, glass: backdropBlurred && iconsOnly })} cursor-grab touch-none active:cursor-grabbing`}
									title={`${t(module.title)} · ${t("layout.drag")}`}
									style={{ "--tab-accent": view.accent ?? "#fff" } as CSSProperties}
									whileDrag={{ scale: 1.12, zIndex: 1, boxShadow: "0 8px 18px -8px rgba(0,0,0,0.65)" }}
									onPointerMove={(event) => hover(module.id, event)}
									onPointerLeave={cancelHover}
									onDragStart={() => {
										cancelHover();
										dragging.current = true;
										suppressClick.current = true;
									}}
									onDragEnd={() => {
										dragging.current = false;
									}}
									onClick={() => select(module.id)}
								>
									{current === module.id && pill}
									<span
										className={s.part({
											class: backdropBlurred && iconsOnly ? "drop-shadow-[0_1px_1px_rgba(0,0,0,0.9)]" : undefined,
										})}
									>
										{view.icon}
									</span>
									{view.active && current !== module.id && <span className={s.dot()} />}
								</Reorder.Item>
							))}
						</Reorder.Group>
					) : (
						entries.map((entry) => renderTab(entry))
					)}
					<button
						type="button"
						className={s.tab({ active: current === LAUNCHER, launcher: true, glass: backdropBlurred && iconsOnly })}
						title={t("layout.launcher")}
						onPointerMove={(event) => hover(LAUNCHER, event)}
						onPointerLeave={cancelHover}
						onClick={(e) => {
							e.stopPropagation();
							select(LAUNCHER);
						}}
					>
						{current === LAUNCHER && pill}
						<span className={s.part()}>
							<LayoutGridIcon size={14} />
						</span>
					</button>
					{/* Sliders inside: pressing them must not drag the island. */}
					{extra && (
						<div className={s.extra()} data-no-drag>
							{extra}
						</div>
					)}
					{restoreHidden && (
						<button
							type="button"
							className={s.gear()}
							title={t("settings.swipeToHide.restore")}
							aria-label={t("settings.swipeToHide.restore")}
							onClick={restoreHidden}
						>
							<EyeIcon size={15} />
						</button>
					)}
					<motion.button
						className={s.gear()}
						title={t("island.settings")}
						whileHover={{ rotate: 45 }}
						whileTap={{ scale: 0.85 }}
						transition={{ type: "spring", stiffness: 300, damping: 15 }}
						onClick={(e) => {
							e.stopPropagation();
							command("open_settings");
						}}
					>
						<SettingsIcon size={16} />
					</motion.button>
					<button
						type="button"
						className={s.gear()}
						title={t("settings.collapseIsland")}
						aria-label={t("settings.collapseIsland")}
						onClick={onCollapse}
					>
						<ChevronUpIcon size={16} />
					</button>
				</div>
				{status && <div className="grid size-7.5 shrink-0 place-items-center">{status}</div>}
			</div>
		</LayoutGroup>
	);
}
