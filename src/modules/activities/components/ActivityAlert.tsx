import { Badge } from "../../../components/Glyph";
import { AlertText } from "../../../components/island/alert";
import type { Activity } from "../types";

/** An alert (a notification, the CPU maxed out, low battery…) as one line: badge, title, its first detail. */
export function ActivityAlert({ activity: a }: { activity: Activity }) {
	return (
		<>
			<Badge icon={a.icon} image={a.image} color={a.color ?? "#ffffff"} size={36} radius={11} glyphSize={17} />
			<AlertText title={a.title || " "} subtitle={a.subtitle ?? a.caption} />
			{a.progress != null && (
				<span className="flex-none pr-1 text-[12.5px] font-semibold text-text-dim tabular-nums">
					{Math.round(a.progress * 100)}%
				</span>
			)}
		</>
	);
}
