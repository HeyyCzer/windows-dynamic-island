import { DropletIcon } from "lucide-react";
/** Hydration timer, reminder panel and its optional persistent countdown bubble. */
import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../../core/i18n";
import { moduleEnabled, useSetting } from "../../core/settings";
import type { IslandModule, ModuleView } from "../../core/types";
import { HydrationBubble } from "./components/HydrationBubble";
import { HydrationPanel } from "./components/HydrationPanel";
import { HydrationSettings } from "./components/HydrationSettings";
import { getPausedReminderRemaining, getReminderSchedule } from "./reminderSchedule";
import {
	hydrationInterval,
	hydrationReminderEnd,
	hydrationReminderStart,
	hydrationSettings,
	hydrationSnooze,
} from "./settings";

const MINUTE = 60_000;
const noReminder = { deadline: null, due: false };

/**
 * Wakes at the next reminder or at the end of its window. Countdown text
 * ticks locally, avoiding an island-wide re-render every second.
 */
function useHydrationTimer(
	intervalMinutes: number,
	snoozeMinutes: number,
	autoStart: boolean,
	enabled: boolean,
	start: string | null,
	end: string | null,
) {
	const intervalMs = intervalMinutes * MINUTE;
	const snoozeMs = snoozeMinutes * MINUTE;
	const [earliest, setEarliest] = useState<number | null>(() =>
		autoStart && enabled ? Date.now() + intervalMs : null,
	);
	const [pausedRemaining, setPausedRemaining] = useState<number | null>(null);
	const [reminder, setReminder] = useState<{ deadline: number | null; due: boolean }>(noReminder);
	// Each pause/restart invalidates any timeout created for an older deadline.
	const generation = useRef(0);
	const config = `${intervalMinutes}:${autoStart}:${enabled}`;
	const previousConfig = useRef(config);

	// A configuration change intentionally starts a fresh interval, so a new
	// duration takes effect immediately and disabling the module stops its timer.
	useEffect(() => {
		if (previousConfig.current === config) return;
		previousConfig.current = config;
		generation.current += 1;
		setReminder(noReminder);
		setPausedRemaining(null);
		setEarliest(autoStart && enabled ? Date.now() + intervalMs : null);
	}, [autoStart, config, enabled, intervalMs]);

	useEffect(() => {
		if (!enabled || earliest === null || !Number.isFinite(earliest)) return;
		let timeout: number;
		const currentGeneration = generation.current;
		const refresh = () => {
			if (currentGeneration !== generation.current) return;
			const now = Date.now();
			const { deadline, due, wakeAt } = getReminderSchedule(earliest, now, start, end);
			setReminder({ deadline, due });
			if (wakeAt !== null) timeout = window.setTimeout(refresh, wakeAt - now);
		};
		refresh();
		return () => window.clearTimeout(timeout);
	}, [earliest, enabled, start, end]);

	const begin = useCallback(
		(duration = intervalMs) => {
			generation.current += 1;
			setReminder(noReminder);
			setPausedRemaining(null);
			setEarliest(Date.now() + duration);
		},
		[intervalMs],
	);

	return {
		...reminder,
		pausedRemaining,
		// `onClick` passes a MouseEvent as its first argument, so expose a
		// zero-argument action rather than handing `begin` to the button.
		start: () => begin(),
		confirm: () => begin(),
		snooze: () => begin(snoozeMs),
		resume: () => begin(pausedRemaining ?? intervalMs),
		pause: () => {
			generation.current += 1;
			setReminder(noReminder);
			setPausedRemaining(getPausedReminderRemaining(earliest, Date.now(), start, end));
			setEarliest(null);
		},
	};
}

export const hydrationModule: IslandModule = {
	id: "hydration",
	title: "hydration.title",
	settingsIcon: <DropletIcon size={15} />,
	enabledByDefault: false,
	settings: Object.values(hydrationSettings),
	SettingsSection: HydrationSettings,
	useView(): ModuleView {
		const t = useT();
		const enabled = useSetting(moduleEnabled(hydrationModule));
		const autoStart = useSetting(hydrationSettings.autoStart);
		const showBubble = useSetting(hydrationSettings.showBubble);
		const interval = useSetting(hydrationInterval);
		const snooze = useSetting(hydrationSnooze);
		const limitHours = useSetting(hydrationSettings.limitHours);
		const start = useSetting(hydrationReminderStart);
		const end = useSetting(hydrationReminderEnd);
		const timer = useHydrationTimer(
			interval,
			snooze,
			autoStart,
			enabled,
			limitHours ? start : null,
			limitHours ? end : null,
		);

		return {
			active: timer.due,
			sideEligible: false,
			priority: 65,
			accent: "#45c4e6",
			icon: <DropletIcon size={15} color="#45c4e6" />,
			compact: timer.due
				? {
						left: (
							<span className="flex items-center gap-2 text-[13px] font-[650]">
								<DropletIcon size={15} color="#45c4e6" />
								{t("hydration.titleDue")}
							</span>
						),
						right: <span className="text-[12px] font-bold text-[#82ddf3]">{t("hydration.reminder")}</span>,
						width: 265,
					}
				: undefined,
			ambient: showBubble && timer.deadline ? <HydrationBubble deadline={timer.deadline} due={timer.due} /> : undefined,
			expanded: (
				<HydrationPanel
					deadline={timer.deadline}
					pausedRemaining={timer.pausedRemaining}
					due={timer.due}
					onConfirm={timer.confirm}
					onSnooze={timer.snooze}
					onStart={timer.start}
					onResume={timer.resume}
					onPause={timer.pause}
				/>
			),
			expandedSize: { width: 560, height: 128 },
			// This changes exactly once per reminder and lets the shared controller
			// expand the module without changing any other island interaction.
			activityKey: timer.due ? `due:${timer.deadline}` : undefined,
			attention: timer.due,
			forceExpanded: timer.due,
		};
	},
};
