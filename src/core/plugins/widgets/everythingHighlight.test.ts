import { expect, test } from "bun:test";
import { splitEverythingMatches } from "./everythingHighlight";

test("highlights successive, repeated, and case-insensitive matches", () => {
	expect(splitEverythingMatches("fooFOO foo", "foo").filter((_, index) => index % 2)).toEqual(["foo", "FOO", "foo"]);
});
test("highlights Chinese input and treats regex punctuation literally", () => {
	expect(splitEverythingMatches("报告[1] 报告[2].pdf", "ext:pdf 报告 [1]").filter((_, index) => index % 2)).toEqual([
		"报告",
		"[1]",
		"报告",
	]);
});
