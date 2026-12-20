// Windows Dynamic Island
// Copyright (C) 2026 HeyyCzer <contato@rafaelpereira.me> and contributors
// Original by HeyyCzer - https://github.com/HeyyCzer
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses/>.
// Additional terms under GPLv3 section 7(b) apply: see the NOTICE file.

import { motion } from "motion/react";
import { useEffect, useMemo } from "react";
import { useAppearance } from "../core/appearance";
import { useTauriEvent } from "../core/bridge";
import { cn } from "../core/cn";
import { useSyncLocale } from "../core/i18n";
import { type IslandApi, IslandContext } from "../core/island";
import { setIslandControls } from "../core/plugins/host";
import { ALERT_SIZE } from "../core/types";
import { useDock } from "../core/useDock";
import { useGlass } from "../core/useGlass";
import { useHitRects } from "../core/useHitRects";
import { useIslandController } from "../core/useIslandController";
import { useIslandDrag } from "../core/useIslandDrag";
import { modules } from "../modules";
import { openAsk, useAskEnabled } from "../modules/ask/store";
import { requestFindFocus } from "../modules/find/store";
import { AmbientBubbles, SecondaryBubble } from "./island/Bubbles";
import { islandContent } from "./island/content";
import { GlassProbes } from "./island/GlassProbes";
import { ambientWidth, BUBBLE, BUBBLE_GAP, geometry, shiftY, variantOf } from "./island/geometry";
import { launcherSize } from "./island/Launcher";
import { Rim } from "./island/Rim";
import { Surface } from "./island/Surface";
import { useIslandFileDrop } from "./island/useIslandFileDrop";
import { PluginBackgrounds } from "./plugins/PluginBackgrounds";

/** Elements inside an alert that handle a click themselves. */
const INTERACTIVE = "button, a, input, textarea, select, [role=button]";

export function Island() {
	const ctl = useIslandController(modules);
	const { mode, primary, secondary, focused } = ctl;
	const look = useAppearance();
	const windows = look.style === "windows";
	const dock = useDock();
	const v = variantOf(look, dock);
	useHitRects();
	useGlass(look.glass);
	useSyncLocale();
	useIslandFileDrop(ctl);

	const bigSize = ctl.launcher
		? launcherSize(ctl.entries.length)
		: mode === "alert"
			? focused?.view.alert && { ...ALERT_SIZE, ...focused.view.alert }
			: focused?.view.expandedSize;
	const ambientCount = ctl.entries.filter((e) => e.view.ambient).length;
	// In the taskbar with nothing going on, the ambient bubbles stand on their own: no empty button beside them.
	const bare = v.docked && mode === "idle" && ambientCount > 0;
	const shape = geometry(v, look, mode, bigSize, primary);
	const g = bare ? { ...shape, width: 0 } : shape;
	const big = mode === "expanded" || mode === "peek";
	// Above the resting island: big panels and alerts get the raised shadow and the livelier spring.
	const raised = big || mode === "alert";
	const hidden = mode === "hidden";
	const swallowed = mode === "swallowed";
	const resting = mode === "compact" || mode === "idle";
	const showSecondary = mode === "compact" && secondary !== undefined;
	const transition = raised ? v.expandSpring : v.shellSpring;

	const drag = useIslandDrag({
		width: g.width,
		leftExtra: g.ear + (resting ? ambientWidth(ambientCount) : 0),
		rightExtra: g.ear + (showSecondary ? BUBBLE_GAP + BUBBLE : 0),
		canReturn: !raised,
		docked: v.docked,
		onDragChange: ctl.lockHover,
	});

	// Global shortcuts: the page opens and its input takes the keyboard ("Find": the controller opens it).
	const askEnabled = useAskEnabled();
	useTauriEvent("island://ask", () => askEnabled && openAsk(ctl));
	useTauriEvent("island://find", requestFindFocus);

	const api: IslandApi = useMemo(
		() => ({
			mode,
			tab: ctl.tab,
			expand: ctl.expand,
			setTab: ctl.setTab,
			collapse: ctl.collapse,
			keepOpen: ctl.keepOpen,
		}),
		[mode, ctl.tab, ctl.expand, ctl.setTab, ctl.collapse, ctl.keepOpen],
	);

	// What plugins may ask of the island (`island.expand` / `collapse`).
	useEffect(() => {
		setIslandControls({ expand: ctl.expand, collapse: ctl.collapse });
		return () => setIslandControls(null);
	}, [ctl.expand, ctl.collapse]);

	const content = islandContent(ctl, look, v);
	const rim = windows ? <Rim look={look} /> : null;
	// In the taskbar the resting island blends in like one of its buttons.
	const flat = v.docked && !raised;
	const bubble = { transition: v.shellSpring, rim, flat, onOpen: ctl.expand };

	return (
		<IslandContext.Provider value={api}>
			<PluginBackgrounds />
			{/* At the top it hangs from the edge, centered; in the taskbar it stands on the bottom, from the left. */}
			<div
				className={cn(
					"pointer-events-none fixed inset-0 flex",
					v.docked ? "items-end justify-start" : "items-start justify-center",
				)}
			>
				{/* The tray's black hole: the island spins into its own center and comes back out. */}
				<motion.div
					className="pointer-events-none relative flex origin-center justify-center"
					// Spinning away can't be followed by a rectangular cutout.
					{...(swallowed ? { "data-glass-off": true } : {})}
					initial={false}
					animate={swallowed ? { scale: 0, rotate: -200, opacity: 0 } : { scale: 1, rotate: 0, opacity: 1 }}
					transition={
						swallowed
							? { duration: 0.46, ease: [0.55, 0, 1, 0.45] }
							: { duration: 0.56, ease: [0.34, 1.4, 0.64, 1], opacity: { duration: 0.26 } }
					}
				>
					<motion.div
						className={cn(
							"pointer-events-auto relative touch-none",
							// Only while dragging: left on, Chromium stops snapping the layer to whole pixels and the text blurs.
							drag.dragging && "cursor-grabbing will-change-transform **:cursor-grabbing",
						)}
						{...(hidden || swallowed || bare ? {} : { "data-hit": true })}
						{...ctl.domHover}
						style={{ ...drag.style, [v.docked ? "marginBottom" : "marginTop"]: v.edge }}
						onPointerDown={drag.onPointerDown}
						onClickCapture={drag.onClickCapture}
						onUpdate={drag.onShellUpdate}
						onWheel={ctl.onWheel}
						initial={false}
						animate={{
							width: g.width,
							height: g.height,
							opacity: hidden ? 0 : 1,
							y: shiftY(v, g, mode),
						}}
						transition={transition}
						onClick={(e) => {
							if (resting || mode === "tucked") ctl.expand();
							// An alert's background opens its full panel; its own buttons do their job.
							else if (mode === "alert" && !(e.target as Element).closest(INTERACTIVE))
								ctl.expand(ctl.tab ?? undefined);
						}}
					>
						{/* Concave "ears" that blend the notch into the top edge of the screen. */}
						{!windows && (
							<>
								<motion.span
									data-glass="earLeft"
									className="pointer-events-none absolute top-0 right-full bg-[radial-gradient(circle_at_0_100%,transparent_70%,var(--island)_71%)]"
									initial={false}
									animate={{ width: g.ear, height: g.ear }}
									transition={v.shellSpring}
								>
									<GlassProbes />
								</motion.span>
								<motion.span
									data-glass="earRight"
									className="pointer-events-none absolute top-0 left-full bg-[radial-gradient(circle_at_100%_100%,transparent_70%,var(--island)_71%)]"
									initial={false}
									animate={{ width: g.ear, height: g.ear }}
									transition={v.shellSpring}
								>
									<GlassProbes />
								</motion.span>
							</>
						)}

						<Surface
							g={g}
							big={raised}
							flat={flat}
							look={look}
							transition={transition}
							contentKey={content.key}
							rim={rim}
						>
							{content.node}
						</Surface>

						<AmbientBubbles entries={ctl.entries} visible={resting} shrunk={mode === "idle" && !windows} {...bubble} />
						<SecondaryBubble entry={showSecondary ? secondary : undefined} {...bubble} />
					</motion.div>
				</motion.div>
			</div>
		</IslandContext.Provider>
	);
}
