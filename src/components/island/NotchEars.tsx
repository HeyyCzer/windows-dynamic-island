import { motion, type Transition } from "motion/react";

export function NotchEars({
	ear,
	earHeight,
	tint,
	transition,
	hit = false,
}: {
	ear: number;
	earHeight: number;
	tint: string;
	transition: Transition;
	hit?: boolean;
}) {
	return (
		<>
			<motion.span
				data-notch-ear={hit || undefined}
				className="pointer-events-none absolute top-0 right-full"
				style={{ background: `radial-gradient(ellipse farthest-side at 0 100%, transparent 99%, ${tint} 100%)` }}
				initial={false}
				animate={{ width: ear, height: earHeight }}
				transition={transition}
			/>
			<motion.span
				className="pointer-events-none absolute top-0 left-full"
				style={{ background: `radial-gradient(ellipse farthest-side at 100% 100%, transparent 99%, ${tint} 100%)` }}
				initial={false}
				animate={{ width: ear, height: earHeight }}
				transition={transition}
			/>
		</>
	);
}
