import { motion, type Transition } from "motion/react";
import type { CSSProperties } from "react";
import { cn } from "../../core/cn";
import { useT } from "../../core/i18n";
import type { ModuleEntry } from "../../core/types";

/**
 * The clean alternative to the tab bar: one dot per tab, the open one
 * stretched into a pill in its module's color. The mouse wheel flips pages;
 * the dots can be clicked too.
 */
export function PageDots({
	entries,
	current,
	onSelect,
	transition,
}: {
	entries: ModuleEntry[];
	current: string | null;
	onSelect: (id: string) => void;
	transition: Transition;
}) {
	const t = useT();
	return (
		<div className="flex h-4.5 items-center justify-center gap-0.5">
			{entries.map(({ module, view }) => {
				const selected = module.id === current;
				return (
					<button
						type="button"
						key={module.id}
						title={t(module.title)}
						aria-label={t(module.title)}
						aria-current={selected ? "page" : undefined}
						className="group grid h-4.5 place-items-center px-0.75"
						onClick={(e) => {
							e.stopPropagation();
							onSelect(module.id);
						}}
					>
						<motion.span
							className={cn(
								"block h-1.5 rounded-full transition-colors duration-200",
								selected ? "bg-(--dot)" : "bg-white/30 group-hover:bg-white/60",
							)}
							style={{ "--dot": view.accent ?? "#fff" } as CSSProperties}
							initial={false}
							animate={{ width: selected ? 16 : 6 }}
							transition={transition}
						/>
					</button>
				);
			})}
		</div>
	);
}
