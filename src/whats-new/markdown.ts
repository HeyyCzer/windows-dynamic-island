/**
 * The small Markdown dialect of the release notes (`docs/whats-new/*.md`):
 *
 * - an optional release date: `<!-- date: 2026-12-20 -->` (a comment, so it
 *   doesn't show when GitHub renders the file)
 * - `# Title` (the release's headline, first one only), `##` / `###` headings
 * - paragraphs and `-` / `*` lists, with **bold**, *italic*, `code` and [links](https://…)
 * - media on a line of its own: `![alt](src)`, picked by `src` (see `media.ts`):
 *   an image or GIF, a short `.mp4` / `.webm` clip, or a YouTube link. A bare
 *   YouTube URL on its own line works too.
 *
 * Rendered as React elements (no HTML injection), so raw HTML in a note is
 * shown as text.
 */

import { type Media, toMedia } from "./media";

export type Inline =
	| { type: "text"; text: string }
	| { type: "bold" | "italic"; children: Inline[] }
	| { type: "code"; text: string }
	| { type: "link"; href: string; children: Inline[] };

export type Block =
	| { type: "heading"; level: 2 | 3; children: Inline[] }
	| { type: "paragraph"; children: Inline[] }
	| { type: "list"; items: Inline[][] }
	| { type: "media"; media: Media; alt: string };

export interface Note {
	title?: string;
	date?: string;
	blocks: Block[];
}

const MEDIA_LINE = /^!\[([^\]]*)\]\(\s*([^)\s]+)\s*\)$/;
const BARE_URL = /^https:\/\/\S+$/;
const DATE_LINE = /^<!--\s*date:\s*(\S+)\s*-->$/;
const LIST_ITEM = /^[-*]\s+(.*)$/;

export function parseNote(source: string): Note {
	const lines = source.replace(/\r\n?/g, "\n").split("\n");
	const note: Note = { blocks: [] };

	let paragraph: string[] = [];
	let list: string[] | null = null;
	const flush = () => {
		if (paragraph.length) note.blocks.push({ type: "paragraph", children: parseInline(paragraph.join(" ")) });
		if (list) note.blocks.push({ type: "list", items: list.map(parseInline) });
		paragraph = [];
		list = null;
	};

	for (const raw of lines) {
		const line = raw.trim();
		if (!line) {
			flush();
			continue;
		}
		const date = line.match(DATE_LINE);
		if (date) {
			flush();
			note.date = date[1];
			continue;
		}
		const heading = line.match(/^(#{1,3})\s+(.*)$/);
		if (heading) {
			flush();
			const level = heading[1].length;
			if (level === 1 && note.title === undefined && !note.blocks.length) note.title = heading[2];
			else note.blocks.push({ type: "heading", level: level === 3 ? 3 : 2, children: parseInline(heading[2]) });
			continue;
		}
		const mediaLine = line.match(MEDIA_LINE);
		const bare = !mediaLine && BARE_URL.test(line) ? toMedia(line) : null;
		if (mediaLine || bare?.kind === "youtube") {
			flush();
			const media = bare ?? toMedia(mediaLine?.[2] ?? "");
			if (media) note.blocks.push({ type: "media", media, alt: mediaLine?.[1] ?? "" });
			continue;
		}
		const item = line.match(LIST_ITEM);
		if (item) {
			if (paragraph.length) flush();
			list ??= [];
			list.push(item[1]);
			continue;
		}
		if (list) {
			// A wrapped list item: continues the last one.
			list[list.length - 1] += ` ${line}`;
			continue;
		}
		paragraph.push(line);
	}
	flush();
	return note;
}

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/;

export function parseInline(text: string): Inline[] {
	const out: Inline[] = [];
	for (const part of text.split(INLINE)) {
		if (!part) continue;
		if (part.length > 4 && part.startsWith("**") && part.endsWith("**")) {
			out.push({ type: "bold", children: parseInline(part.slice(2, -2)) });
		} else if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) {
			out.push({ type: "code", text: part.slice(1, -1) });
		} else if (part.startsWith("[")) {
			const [, label, href] = part.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/) ?? [];
			if (label && href) out.push({ type: "link", href, children: parseInline(label) });
			else out.push({ type: "text", text: part });
		} else if (
			part.length > 2 &&
			((part.startsWith("*") && part.endsWith("*")) || (part.startsWith("_") && part.endsWith("_")))
		) {
			out.push({ type: "italic", children: parseInline(part.slice(1, -1)) });
		} else {
			out.push({ type: "text", text: part });
		}
	}
	return out;
}
