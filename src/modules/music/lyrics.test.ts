import { describe, expect, test } from "bun:test";
import { lineAt, parseLrc } from "./lyrics";

const LRC = `[ar:Someone]
[ti:A song]
[00:12.50]First line
[00:15.00][01:15.00]Chorus
[00:18.2]  Third line
[00:21.00]
[00:25.000]After the break`;

describe("parseLrc", () => {
	test("reads timed lines in order and skips tags", () => {
		const lines = parseLrc(LRC);
		expect(lines.map((l) => l.ms)).toEqual([12500, 15000, 18200, 21000, 25000, 75000]);
		expect(lines[0].text).toBe("First line");
		expect(lines[2].text).toBe("Third line");
	});

	test("a repeated chorus appears at each of its times", () => {
		expect(
			parseLrc(LRC)
				.filter((l) => l.text === "Chorus")
				.map((l) => l.ms),
		).toEqual([15000, 75000]);
	});

	test("an empty timed line marks a break", () => {
		expect(parseLrc(LRC)[3]).toEqual({ ms: 21000, text: "" });
	});

	test("Windows line endings work too", () => {
		expect(parseLrc("[00:01.00]a\r\n[00:02.00]b").map((l) => l.text)).toEqual(["a", "b"]);
	});
});

describe("lineAt", () => {
	const lines = parseLrc(LRC);
	test("nothing before the first line", () => {
		expect(lineAt(lines, 1000)).toBe(-1);
	});
	test("the line that started last", () => {
		expect(lineAt(lines, 12500)).toBe(0);
		expect(lineAt(lines, 17999)).toBe(1);
		expect(lineAt(lines, 22000)).toBe(3);
		expect(lineAt(lines, 999999)).toBe(lines.length - 1);
	});
});
