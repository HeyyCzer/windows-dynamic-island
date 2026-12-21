/** Module tabs shown at once until the bar is measured (see `fitCount`); the rest slide in as the selection nears an edge. */
export const MAX_VISIBLE_TABS = 6;

/**
 * How many tabs fit in `room` px: the widest (the open one, with its name)
 * plus the rest at `tab` px, `gap` apart. When some must hide, `peek` px of
 * the next one shows past each edge.
 */
export function fitCount(room: number, widest: number, tab: number, gap: number, peek: number, total: number): number {
	const width = (n: number) => widest + (n - 1) * (tab + gap);
	if (width(total) <= room) return total;
	const n = Math.floor((room - 2 * peek - widest) / (tab + gap)) + 1;
	return Math.min(Math.max(n, 1), total);
}
/** Tabs kept visible past the selected one, on each side, while more are hidden. */
const MARGIN = 2;

/**
 * First visible tab index after selecting `selected` (-1: none of the module
 * tabs, e.g. the launcher). The window only moves as far as needed to keep
 * `MARGIN` tabs beside the selection, so reaching the second-to-last visible
 * tab slides everything one step and reveals the next ones.
 */
export function tabWindow(start: number, total: number, selected: number, size = MAX_VISIBLE_TABS): number {
	const maxStart = Math.max(0, total - size);
	let first = Math.min(Math.max(start, 0), maxStart);
	if (selected < 0 || total <= size) return first;
	const margin = Math.min(MARGIN, Math.floor((size - 1) / 2));
	if (selected > first + size - 1 - margin) first = selected - (size - 1 - margin);
	if (selected < first + margin) first = selected - margin;
	return Math.min(Math.max(first, 0), maxStart);
}
