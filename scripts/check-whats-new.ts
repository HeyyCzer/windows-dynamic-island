// Runs as part of the `version` lifecycle script of `bun pm version` (right
// before the version commit and tag): warns when the release has no What's new
// note (docs/whats-new/<version>.md and its pt-BR translation), or when the
// note points at a local media file that isn't there. Only warns: the tag is
// still created. Also runnable by hand: `bun scripts/check-whats-new.ts`.
import { existsSync, readFileSync } from "node:fs";
import pkg from "../package.json";

// Notes are per release: `0.8.0-beta.1` reads `0.8.0.md`.
const release = pkg.version.replace(/[-+].*$/, "");
const dir = "docs/whats-new";
const problems: string[] = [];

for (const file of [`${release}.md`, `${release}.pt-BR.md`]) {
	const path = `${dir}/${file}`;
	if (!existsSync(path)) {
		problems.push(`missing ${path}`);
		continue;
	}
	for (const [, src] of readFileSync(path, "utf8").matchAll(/^!\[[^\]]*\]\(([^)\s]+)\)\s*$/gm)) {
		if (!/^https?:\/\//.test(src) && !existsSync(`${dir}/${src}`)) problems.push(`${path}: media not found: ${src}`);
	}
}

if (problems.length) {
	const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;
	console.warn(yellow(`\n⚠ What's new for ${release} isn't ready (see ${dir}/README.md):`));
	for (const p of problems) console.warn(yellow(`  - ${p}`));
	console.warn(yellow("  The tag is created anyway; add the note before pushing it.\n"));
} else {
	console.log(`What's new for ${release}: ok`);
}
