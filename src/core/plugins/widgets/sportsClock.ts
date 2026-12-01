export type SportsClockMatch = {
	status: string;
	progress?: string;
	progressAt?: number | null;
	sport: string;
	time: number | null;
};

type ParsedProgress =
	| { kind: "minute"; minute: number; boundary: number | null }
	| { kind: "period"; seconds: number; label: string };

const PROGRESS_EXTRAPOLATION_LIMIT_MS = 120_000;
const MINUTE_MS = 60_000;

function parseProgress(value: string): ParsedProgress | null {
	const text = value.trim();
	const minute = text.match(/^(\d{1,3})(?:\s*\+\s*(\d{1,2}))?\s*['’′]?$/);
	if (minute) {
		const base = Number(minute[1]);
		const added = Number(minute[2] ?? 0);
		if (!Number.isFinite(base) || base < 0 || !Number.isFinite(added)) return null;
		return { kind: "minute", minute: base + added, boundary: added > 0 ? base : null };
	}
	const period = text.match(/^(\d{1,2}):([0-5]\d)\s*-\s*(\d+)(st|nd|rd|th)$/i);
	if (period) {
		const minutes = Number(period[1]);
		const seconds = Number(period[2]);
		return { kind: "period", seconds: minutes * 60 + seconds, label: `${period[3]}${period[4]}` };
	}
	return null;
}

export function stage(match: SportsClockMatch) {
	const status = (match.status ?? "").trim().toLowerCase();
	const progress = typeof match.progress === "string" ? match.progress.trim().toLowerCase() : "";
	const isFinished = /^(ft|full time|fulltime|aet|finished|match finished|after penalties|race finished)$/.test(status);
	if (isFinished || progress === "final") return "finished";
	if (/^(ht|half[ -]?time|halftime)$/.test(status)) return "half";
	if (/^(p|pen|penalties|penalty shootout|penalty in progress)$/.test(status)) return "penalties";
	if (/^(bt|break time|susp|suspended|match suspended|int|interrupted|match interrupted)$/.test(status))
		return "paused";
	if (/^(1h|2h|et|live|in play|in progress|first half|second half|q[1-4]|period [1-4])$/.test(status)) return "live";
	if (!status && parseProgress(progress)) return "live";
	if (/^(pst|canc|abd|postponed|cancelled|canceled|abandoned)$/.test(status)) return "stopped";
	return "scheduled";
}

function minuteBoundary(status: string, minute: number, sourceBoundary: number | null) {
	if (sourceBoundary !== null) return sourceBoundary;
	if (/^(1h|first half)$/.test(status)) return 45;
	if (/^(2h|second half)$/.test(status)) return 90;
	if (/^et$/.test(status)) return minute >= 120 ? 120 : 105;
	return minute >= 120 ? 120 : minute >= 105 ? 105 : minute >= 90 ? 90 : 45;
}

function formatMinute(minute: number, status: string, sourceBoundary: number | null = null) {
	const safeMinute = Math.max(1, Math.floor(minute));
	const boundary = minuteBoundary(status, safeMinute, sourceBoundary);
	return safeMinute > boundary ? `${boundary}+${safeMinute - boundary}′` : `${safeMinute}′`;
}

/** Show source-provided progress when available, with a short bounded local advance between syncs. */
export function matchClockLabel(match: SportsClockMatch, now = Date.now()) {
	const status = (match.status ?? "").trim().toLowerCase();
	const currentStage = stage(match);
	if (currentStage === "half") return "HT";
	if (currentStage === "finished") return "FT";
	if (currentStage === "penalties") return "PEN";
	if (currentStage === "paused" || currentStage === "stopped") return match.status?.trim() || "INT";
	if (currentStage !== "live") return "";

	const progress = typeof match.progress === "string" ? match.progress : "";
	const sourceProgress = parseProgress(progress);
	if (sourceProgress) {
		const anchor = match.progressAt ?? now;
		const age = Math.max(0, now - anchor);
		if (sourceProgress.kind === "period") {
			const elapsedSeconds = Math.floor(Math.min(age, PROGRESS_EXTRAPOLATION_LIMIT_MS) / 1000);
			const seconds = Math.max(0, sourceProgress.seconds - elapsedSeconds);
			const countdown = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
			return `${countdown} · ${sourceProgress.label}`;
		}
		const elapsedMinutes = Math.floor(Math.min(age, PROGRESS_EXTRAPOLATION_LIMIT_MS) / MINUTE_MS);
		return formatMinute(sourceProgress.minute + elapsedMinutes, status, sourceProgress.boundary);
	}

	if (!/soccer|football/i.test(match.sport) || match.time === null) return match.status?.trim() || "";
	const elapsed = Math.max(0, Math.floor((now - match.time) / MINUTE_MS));
	if (/^(1h|first half)$/.test(status)) return formatMinute(Math.max(1, elapsed), status);
	if (/^(2h|second half)$/.test(status)) {
		// Kick-off plus the regulation half-time interval gives a practical local anchor.
		const secondHalfElapsed = Math.max(0, Math.floor((now - match.time - 60 * MINUTE_MS) / MINUTE_MS));
		return formatMinute(46 + secondHalfElapsed, status);
	}
	// ET's current minute and added time require a provider progress value; never guess them.
	return match.status?.trim() || "ET";
}
