import { cn } from "../../../core/cn";
import { useLocale, useT } from "../../../core/i18n";
import { litersLeft } from "../cups";

/** One glass per step of the goal; more than 12 would not fit, so they shrink to dots. */
export function Cups({
	count,
	goal,
	onSet,
	size = "sm",
}: {
	count: number;
	goal: number;
	/** Clicking a glass sets the count to it (or one below, to undo the last). */
	onSet?: (count: number) => void;
	size?: "sm" | "md";
}) {
	const t = useT();
	const dots = goal > 12;
	return (
		<span className={cn("flex items-end", dots ? "gap-1" : size === "md" ? "gap-1.25" : "gap-0.75")}>
			{Array.from({ length: goal }, (_, i) => {
				const full = i < count;
				const glass = cn(
					"block border-[1.5px] transition-colors duration-200",
					dots
						? "size-1.75 rounded-full"
						: cn("rounded-b-[3px] border-t-0", size === "md" ? "h-4.5 w-3.5" : "h-3 w-2.25"),
					full ? "border-[#45c4e6] bg-[#45c4e6]" : "border-white/30",
				);
				const id = `glass-${i}`;
				if (!onSet) return <span key={id} className={glass} />;
				return (
					<button
						key={id}
						type="button"
						aria-label={t("hydration.glass", { n: i + 1 })}
						className="-m-0.5 rounded-[4px] p-0.5 hover:bg-white/8"
						onClick={() => onSet(i + 1 === count ? i : i + 1)}
					>
						<span className={glass} />
					</button>
				);
			})}
		</span>
	);
}

/** "3 of 8 glasses · 1.25 L to go", or that the goal is reached. */
export function useCupsLabel(count: number, goal: number, cupMl: number): string {
	const t = useT();
	const locale = useLocale();
	const glasses = t("hydration.cups", { n: count, goal });
	const left = litersLeft(count, goal, cupMl);
	if (left <= 0) return `${glasses} · ${t("hydration.goalDone")}`;
	const amount = `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(left)} L`;
	return `${glasses} · ${t("hydration.left", { amount })}`;
}
