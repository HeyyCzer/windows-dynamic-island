import { describe, expect, test } from "bun:test";
import { shouldShow } from "./auto";
import { parseInline, parseNote } from "./markdown";
import { MEDIA_BASE, toMedia } from "./media";

describe("toMedia", () => {
	test("resolves a relative path against the media base", () => {
		expect(toMedia("0.7.0/cover.webp")).toEqual({ kind: "image", src: `${MEDIA_BASE}0.7.0/cover.webp` });
	});

	test("picks video by extension", () => {
		expect(toMedia("https://example.com/clip.MP4")?.kind).toBe("video");
		expect(toMedia("https://example.com/anim.gif")?.kind).toBe("image");
	});

	test("recognizes YouTube links", () => {
		for (const url of [
			"https://www.youtube.com/watch?v=dQw4w9WgXcQ",
			"https://youtu.be/dQw4w9WgXcQ",
			"https://youtube.com/shorts/dQw4w9WgXcQ",
			"https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
		]) {
			expect(toMedia(url)).toEqual({
				kind: "youtube",
				id: "dQw4w9WgXcQ",
				url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
				thumbnail: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
			});
		}
	});

	test("rejects anything but https", () => {
		expect(toMedia("http://example.com/a.png")).toBeNull();
		expect(toMedia("javascript:alert(1)")).toBeNull();
	});
});

describe("parseNote", () => {
	test("reads the date, title, headings, lists and media", () => {
		const note = parseNote(
			[
				"<!-- date: 2026-12-20 -->",
				"",
				"# Big release",
				"",
				"![Cover](cover.webp)",
				"",
				"Intro text",
				"on two lines.",
				"",
				"## New",
				"- one",
				"- two",
				"  continued",
				"",
				"https://youtu.be/dQw4w9WgXcQ",
			].join("\r\n"),
		);
		expect(note.date).toBe("2026-12-20");
		expect(note.title).toBe("Big release");
		expect(note.blocks.map((b) => b.type)).toEqual(["media", "paragraph", "heading", "list", "media"]);
		expect(note.blocks[1]).toEqual({
			type: "paragraph",
			children: [{ type: "text", text: "Intro text on two lines." }],
		});
		expect(note.blocks[3]).toEqual({
			type: "list",
			items: [[{ type: "text", text: "one" }], [{ type: "text", text: "two continued" }]],
		});
	});

	test("keeps a bare non-YouTube URL as text", () => {
		expect(parseNote("https://example.com").blocks[0].type).toBe("paragraph");
	});
});

test("parseInline", () => {
	expect(parseInline("a **b** `c` [d](https://x.dev) *e*")).toEqual([
		{ type: "text", text: "a " },
		{ type: "bold", children: [{ type: "text", text: "b" }] },
		{ type: "text", text: " " },
		{ type: "code", text: "c" },
		{ type: "text", text: " " },
		{ type: "link", href: "https://x.dev", children: [{ type: "text", text: "d" }] },
		{ type: "text", text: " " },
		{ type: "italic", children: [{ type: "text", text: "e" }] },
	]);
});

describe("shouldShow", () => {
	const base = { current: "0.7.0", lastSeen: "0.6.4", ranBefore: true, enabled: true, hasNotes: true };

	test("after an update with notes", () => expect(shouldShow(base)).toBe(true));
	test("not on the same version", () => expect(shouldShow({ ...base, lastSeen: "0.7.0" })).toBe(false));
	test("not on a fresh install", () =>
		expect(shouldShow({ ...base, lastSeen: undefined, ranBefore: false })).toBe(false));
	test("upgrading from a version that didn't track it", () =>
		expect(shouldShow({ ...base, lastSeen: undefined })).toBe(true));
	test("not when turned off", () => expect(shouldShow({ ...base, enabled: false })).toBe(false));
	test("not without notes", () => expect(shouldShow({ ...base, hasNotes: false })).toBe(false));
});
