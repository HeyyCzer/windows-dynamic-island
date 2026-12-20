import { DropletIcon } from "lucide-react";
import { useT } from "../../../core/i18n";
import { Cups } from "./Cups";

const button =
	"h-8 flex-none rounded-2xl px-3.25 text-[12px] font-bold transition-[filter,background] duration-150 hover:brightness-114";

/** The reminder as a one-line alert: what to do, today's glasses, Snooze and Drank. */
export function HydrationAlert({
	count,
	goal,
	onSnooze,
	onDrink,
}: {
	count: number;
	goal: number;
	onSnooze: () => void;
	onDrink: () => void;
}) {
	const t = useT();
	return (
		<>
			<span className="grid size-9 flex-none place-items-center rounded-xl bg-[#2ea9cc] text-white">
				<DropletIcon size={19} />
			</span>
			<span className="flex min-w-0 flex-1 flex-col gap-1">
				<strong className="truncate text-[14px]/[1.15] font-[650]">{t("hydration.titleDue")}</strong>
				<Cups count={count} goal={goal} />
			</span>
			<button type="button" className={`${button} bg-white/10 text-text-dim`} onClick={onSnooze}>
				{t("hydration.snooze.action")}
			</button>
			<button type="button" className={`${button} bg-[#2ea9cc] text-white`} onClick={onDrink}>
				{t("hydration.drink")}
			</button>
		</>
	);
}
