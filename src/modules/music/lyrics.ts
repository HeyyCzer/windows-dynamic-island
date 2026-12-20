/** Synced (LRC) lyrics: parsing and finding the line being sung. */

export interface LyricLine {
	/** When the line starts, from the start of the track (ms). */
	ms: number;
	text: string;
}

const STAMP = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

/**
 * Every timed line of an LRC text, in order. A line with several stamps
 * (a repeated chorus) appears once per stamp; tags like `[ar:…]` and empty
 * lines (instrumental breaks) are kept out, except that an empty line ends
 * the line before it.
 */
export function parseLrc(lrc: string): LyricLine[] {
	const lines: LyricLine[] = [];
	for (const raw of lrc.split(/\r?\n/)) {
		const stamps = [...raw.matchAll(STAMP)];
		if (!stamps.length) continue;
		const text = raw.replace(STAMP, "").trim();
		for (const [, m, s, frac = "0"] of stamps) {
			const ms = (Number(m) * 60 + Number(s)) * 1000 + Number(frac.padEnd(3, "0").slice(0, 3));
			lines.push({ ms, text });
		}
	}
	lines.sort((a, b) => a.ms - b.ms);
	return lines;
}

/** Index of the line being sung at `ms`, or -1 before the first one. */
export function lineAt(lines: LyricLine[], ms: number): number {
	let lo = 0;
	let hi = lines.length - 1;
	let found = -1;
	while (lo <= hi) {
		const mid = (lo + hi) >> 1;
		if (lines[mid].ms <= ms) {
			found = mid;
			lo = mid + 1;
		} else hi = mid - 1;
	}
	return found;
}
