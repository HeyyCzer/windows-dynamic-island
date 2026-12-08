import { AnimatePresence, motion, type Transition } from "motion/react";
import type { ReactNode } from "react";
import type { Appearance } from "../../core/appearance";
import { cn } from "../../core/cn";
import { GlassProbes } from "./GlassProbes";
import { cornerRadius, type Geo } from "./geometry";
import { glowStyle } from "./Rim";

/** The island's black body; its content blurs out and in whenever `contentKey` changes. */
export function Surface({
	g,
	big,
	look,
	transition,
	contentKey,
	rim,
	flat,
	children,
}: {
	g: Geo;
	big: boolean;
	/** In the taskbar at rest: no fill of its own, like the taskbar's buttons (a highlight on hover). */
	flat: boolean;
	look: Appearance;
	transition: Transition;
	contentKey: string;
	rim: ReactNode;
	children: ReactNode;
}) {
	const windows = look.style === "windows";
	return (
		<motion.div
			data-glass
			// The taskbar's own backdrop shows through: no glass of ours.
			{...(flat ? { "data-glass-off": true } : {})}
			className={cn(
				"absolute inset-0 overflow-hidden bg-island shadow-[0_14px_34px_-14px_rgba(0,0,0,0.7)] transition-shadow duration-400 ease-[ease]",
				big && "shadow-[0_26px_60px_-18px_rgba(0,0,0,0.85),inset_0_-1px_0_rgba(255,255,255,0.06)]",
				flat && "bg-transparent shadow-none transition-[background-color] duration-200 hover:bg-white/8",
			)}
			style={windows && !flat ? glowStyle(look) : undefined}
			initial={false}
			animate={cornerRadius(g, windows)}
			transition={transition}
		>
			<AnimatePresence mode="popLayout" initial={false}>
				<motion.div
					key={contentKey}
					className="absolute top-0 origin-top"
					// Centered with `left` instead of `translate(-50%)`: an odd width would put the
					// text on a half pixel and blur it. At rest the shell is as wide as this, so it's 0.
					style={{ width: g.width, height: g.height, left: `calc(50% - ${g.width / 2}px)` }}
					initial={{ opacity: 0, scale: 0.9, filter: "blur(10px)" }}
					animate={{
						opacity: 1,
						scale: 1,
						filter: "blur(0px)",
						transition: { duration: 0.32, delay: 0.06, ease: [0.2, 0.9, 0.3, 1] },
						// Motion stops at `blur(0px)` even when told `none`; a filter left on keeps the
						// text in its own layer, softer than the rest.
						transitionEnd: { filter: "none" },
					}}
					exit={{
						opacity: 0,
						scale: 0.94,
						filter: "blur(8px)",
						transition: { duration: 0.16, ease: "easeIn" },
					}}
				>
					{children}
				</motion.div>
			</AnimatePresence>
			{!flat && rim}
			<GlassProbes />
		</motion.div>
	);
}
