/** Captured matches occupy the odd indices of the split. */
export function splitEverythingMatches(text: string, query: string): string[] {
	const trimmed = query.trim();
	if (!trimmed) return [text];
	const tokens = trimmed
		.split(/\s+/)
		.map((t) => t.replace(/^(ext|path|case|wholeword):[^\s]*/i, ""))
		.filter(Boolean);
	if (!tokens.length) return [text];

	try {
		const pattern = new RegExp(`(${tokens.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
		return text.split(pattern);
	} catch {
		return [text];
	}
}
