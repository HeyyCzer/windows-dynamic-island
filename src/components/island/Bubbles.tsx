import { AnimatePresence, motion, type Transition } from "motion/react";
import type { ReactNode } from "react";
import type { Appearance } from "../../core/appearance";
import { useT } from "../../core/i18n";
import type { ModuleEntry } from "../../core/types";
import { Marquee } from "../Marquee";

import { cornerRadius, fitSideIslandIcon, SIDE_ICON_BASE_SIZE, type sideIslandLayout } from "./geometry";
import { NotchEars } from "./NotchEars";
import { AttachedNotchRim, Rim } from "./Rim";

interface BubbleProps {
	transition: Transition;
	/** The rim drawn around each bubble (Windows Island style). */
	rim: ReactNode;
	onOpen: (moduleId: string) => void;
	hoverEnabled?: boolean;
}

/** Modules with an `ambient` glyph, as bubbles left of the island. */
export function AmbientBubbles({
	entries,
	visible,
	shrunk,
	size = 1,
	hoverEnabled = true,
	...bubble
}: BubbleProps & { entries: ModuleEntry[]; visible: boolean; shrunk: boolean; size?: number }) {
	const t = useT();
	return (
		<div
			data-island-ambient-bubbles
			className="pointer-events-none absolute top-0 right-[calc(100%+10px)] flex flex-row-reverse"
			style={{ gap: 8 * size, right: `calc(100% + ${10 * size}px)` }}
		>
			<AnimatePresence>
				{visible &&
					entries
						.filter((e) => e.view.ambient)
						.map(({ module, view }) => (
							<motion.button
								key={module.id}
								type="button"
								title={t(module.title)}
								aria-label={t(module.title)}
								data-no-drag
								data-hit
								className="pointer-events-auto relative grid flex-none origin-top cursor-pointer place-items-center rounded-full bg-black"
								style={{ width: 38 * size, height: 38 * size, boxShadow: bubbleShadow(size) }}
								initial={{ opacity: 0, scale: 0.3, x: 40 }}
								animate={{ opacity: 1, scale: shrunk ? 0.84 : 1, x: 0 }}
								exit={{ opacity: 0, scale: 0.3, x: 40 }}
								transition={bubble.transition}
								onPointerEnter={hoverEnabled ? () => bubble.onOpen(module.id) : undefined}
								onClick={(event) => {
									event.stopPropagation();
									bubble.onOpen(module.id);
								}}
							>
								{view.ambient}
								{bubble.rim}
							</motion.button>
						))}
			</AnimatePresence>
		</div>
	);
}

function bubbleShadow(scale: number, notch = false) {
	return `0 ${12 * scale}px ${28 * scale}px -${10 * scale}px rgba(0,0,0,.85)${notch ? "" : `, 0 0 0 ${scale}px rgba(255,255,255,.08)`}`;
}

/** The layout also feeds the overlay and native hit boxes. Coordinates are relative to the main island's right edge. */
export function SideBubbles({
	row,
	labeled,
	look,
	tint,
	status,
	statusId,
	statusLabel,
	swipeEnabled,
	hoverEnabled = true,
	transition,
	onOpen,
	preview = false,
}: Omit<BubbleProps, "rim"> & {
	row: ReturnType<typeof sideIslandLayout<ModuleEntry>>;
	labeled: boolean;
	look: Appearance;
	tint: string;
	status?: ReactNode;
	statusId?: string;
	statusLabel?: string;
	swipeEnabled?: boolean;
	hoverEnabled?: boolean;
	preview?: boolean;
}) {
	const t = useT();
	return (
		<div className="pointer-events-none absolute inset-y-0 left-full" data-island-side-bubbles>
			<AnimatePresence initial={false}>
				{row.rects.map((rect) => {
					const { item, role, shape, width, height, ear, earHeight, radius, radiusY } = rect;
					const id = role === "status" ? statusId : item?.module.id;
					const label =
						role === "status"
							? statusLabel
							: role === "overflow"
								? t("settings.mainTaskCount.overflow", { count: row.overflow })
								: rect.label;
					const hasLabel = labeled && role === "task";
					const secondaryContent = role === "task" ? item?.view.compact?.secondary : undefined;
					const notch = shape === "notch";
					const scale = Math.min(row.size.scale, height / 38);
					// Fit against the final capsule bounds on both axes, with an inner
					// safety inset. A percentage-derived icon size could still meet the
					// clip edge after the rendered capsule height was constrained.
					const iconWidth = Math.min(width * 0.52, 20 * row.size.scale);
					const iconHeight = height * 0.58;
					const iconFit = fitSideIslandIcon(
						iconWidth,
						iconHeight,
						SIDE_ICON_BASE_SIZE,
						Math.min(0.6, Math.min(iconWidth, iconHeight) * 0.035),
					);
					const secondaryScale = Math.min(1, width / 84, height / 38);
					return (
						<motion.button
							key={role === "task" ? id : role}
							type="button"
							aria-label={label}
							title={label}
							disabled={preview}
							tabIndex={preview ? -1 : undefined}
							data-no-drag
							data-hit={!preview || undefined}
							data-hit-module={preview ? undefined : id}
							data-hit-tight={!preview || undefined}
							data-island-secondary-bubble={!preview || undefined}
							data-swipe-task={swipeEnabled && role === "task" ? id : undefined}
							className="pointer-events-auto absolute isolate grid origin-top cursor-pointer select-none place-items-center"
							style={cornerRadius(
								{ width, height, ear, earHeight, radius: radius ?? 0, radiusY: radiusY ?? 0 },
								!notch,
							)}
							initial={{ opacity: 0, scale: 0.35, x: -20, left: rect.x, top: rect.y, width, height }}
							animate={{ opacity: 1, scale: 1, x: 0, left: rect.x, top: rect.y, width, height }}
							exit={{ opacity: 0, scale: 0.35, x: -20 }}
							transition={transition}
							whileTap={notch ? undefined : { scale: 0.94 }}
							onPointerEnter={!swipeEnabled && hoverEnabled && !preview && id ? () => onOpen(id) : undefined}
							onClick={(event) => {
								event.stopPropagation();
								if (id) onOpen(id);
							}}
						>
							{notch && <NotchEars ear={ear} earHeight={earHeight} tint={tint} transition={transition} />}
							<span
								className="pointer-events-none absolute inset-0 -z-1 rounded-[inherit]"
								style={{
									background: role === "status" ? "rgb(0 0 0 / 75%)" : tint,
									boxShadow: bubbleShadow(scale, notch),
								}}
							/>
							{notch ? (
								<AttachedNotchRim
									look={look}
									width={width}
									height={height}
									ear={ear}
									earHeight={earHeight}
									radius={radius ?? 0}
									radiusY={radiusY ?? 0}
									thicknessScale={scale}
								/>
							) : (
								<Rim look={look} thicknessScale={scale} />
							)}
							{role === "status" ? (
								status
							) : role === "overflow" ? (
								<span className="font-semibold" style={{ fontSize: 12 * scale }}>
									+{row.overflow}
								</span>
							) : (
								<span
									className={
										hasLabel || secondaryContent
											? "flex w-full min-w-0 items-center justify-center overflow-hidden"
											: "grid place-items-center"
									}
									style={{
										paddingInline: hasLabel && !secondaryContent ? 10 * row.size.widthScale : 0,
										gap: 7 * row.size.widthScale,
									}}
								>
									{secondaryContent ? (
										<span
											className="pointer-events-none relative grid shrink-0 place-items-center overflow-hidden"
											style={{ width, height }}
										>
											<span
												className="flex min-w-max items-center justify-center"
												style={{ transform: `scale(${secondaryScale})`, transformOrigin: "center" }}
											>
												{secondaryContent}
											</span>
										</span>
									) : (
										<span
											className="grid shrink-0 place-items-center overflow-hidden"
											style={{ width: iconFit.viewportSize, height: iconFit.viewportSize }}
										>
											<span
												className="pointer-events-none grid shrink-0 place-items-center [&_img]:size-full [&_svg]:size-full"
												style={{
													width: SIDE_ICON_BASE_SIZE,
													height: SIDE_ICON_BASE_SIZE,
													transform: `scale(${iconFit.scale})`,
													transformOrigin: "center",
												}}
											>
												{item?.view.compact?.icon ?? item?.view.icon}
											</span>
										</span>
									)}
									{hasLabel &&
										!secondaryContent &&
										(item?.module.id === "com.island.schedule-assistant" ? (
											<span className="min-w-0 flex-1" style={{ fontSize: 11 * scale }}>
												<Marquee text={label ?? ""} className="min-w-0 text-left leading-none" />
											</span>
										) : (
											<span className="min-w-0 truncate text-left leading-none" style={{ fontSize: 11 * scale }}>
												{label}
											</span>
										))}
								</span>
							)}
						</motion.button>
					);
				})}
			</AnimatePresence>
		</div>
	);
}
