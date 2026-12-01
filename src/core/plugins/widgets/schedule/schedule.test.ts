import { describe, expect, test } from "bun:test";
import { IMPORT_TEMPLATE, importRows, importScheduleFile } from "./import";
import {
	avatarEntry,
	courseBoundaries,
	courseIdentity,
	entriesOn,
	imageFor,
	isSupportedPortraitDimensions,
	isSupportedPortraitFile,
	type Kind,
	portraitCrop,
	readSchedule,
	readTeacherDirectory,
	remaining,
	type ScheduleData,
	type ScheduleEntry,
	scheduleDisplayMode,
	scheduleStatus,
	suggestLegacyTeacher,
	updateTeacherAssignments,
} from "./model";

function entry(name: string, start: string, end: string, kind: Kind = "lesson"): ScheduleEntry {
	return { id: name, name, start, end, kind, icon: "default", room: "A101", color: "" };
}

const math = entry("Mathematics", "08:00", "08:45");
const recess = entry("Recess", "08:45", "09:00", "break");
const physics = entry("Physics", "09:00", "09:45");
const lunch = entry("Lunch", "12:00", "13:00", "lunch");
const exam = entry("Exam", "14:00", "15:00", "exam");
const event = entry("Assembly", "15:00", "15:30", "event");
const study = entry("Study", "18:00", "19:00", "study");
const schedule: ScheduleData = { week: { 1: [math, recess, physics, lunch, exam, event, study] }, overrides: {} };

function monday(h: number, m: number, s = 0) {
	return new Date(2026, 10, 30, h, m, s);
}

describe("Schedule Assistant status", () => {
	test("starts and ends classes at their local boundaries", () => {
		expect(scheduleStatus(schedule, monday(7, 59, 59)).state).toBe("free");
		const beginning = scheduleStatus(schedule, monday(8, 0));
		expect(beginning.current?.entry).toEqual(math);
		expect(beginning.progress).toBe(0);
		expect(remaining(beginning.deadline ?? 0, monday(8, 0))).toBe("45:00");
		expect(scheduleStatus(schedule, monday(9, 0)).current?.entry).toEqual(physics);
	});
	test("counts to the next scheduled entry in recess and gaps", () => {
		const status = scheduleStatus(schedule, monday(8, 50));
		expect(status.state).toBe("between");
		expect(status.next?.entry).toEqual(physics);
		expect(remaining(status.deadline ?? 0, monday(8, 50))).toBe("10:00");
		const gap = scheduleStatus(schedule, monday(11, 59, 59));
		expect(gap.state).toBe("between");
		expect(gap.next?.entry).toEqual(lunch);
		expect(remaining(gap.deadline ?? 0, monday(11, 59, 59))).toBe("00:01");
	});
	test("runs special activities and stops exposing an active task after school", () => {
		for (const [hour, kind] of [
			[12, "lunch"],
			[14, "exam"],
			[15, "event"],
			[18, "study"],
		] as const) {
			expect(scheduleStatus(schedule, monday(hour, 5)).current?.entry.kind).toBe(kind);
		}
		expect(scheduleStatus(schedule, monday(19, 0)).state).toBe("dismissed");
		expect(scheduleStatus(schedule, new Date(2026, 11, 1, 8)).state).toBe("free");
	});
	test("date exceptions replace the weekly schedule for only that date and survive serialization", () => {
		const alternate = entry("Remote class", "10:00", "11:00");
		const revised = readSchedule(
			JSON.parse(
				JSON.stringify({
					...schedule,
					overrides: { "2026-11-30": [alternate], "2026-12-07": [] },
				}),
			),
		);
		expect(entriesOn(revised, monday(8, 15))).toEqual([alternate]);
		expect(entriesOn(revised, new Date(2026, 11, 7, 8))).toEqual([]);
		expect(entriesOn(revised, new Date(2026, 11, 14, 8))[0]).toEqual(math);
	});
});

describe("class reminders and portraits", () => {
	test("combines simultaneous boundaries and uses the current override", () => {
		const after = entry("Physics", "08:45", "09:30");
		const edited = { ...schedule, overrides: { "2026-11-30": [math, after] } };
		const boundaries = courseBoundaries(edited, monday(8, 0));
		expect(boundaries).toHaveLength(3);
		expect(boundaries[1]).toMatchObject({ at: monday(8, 45).getTime(), ending: math, starting: after, next: after });
		expect(boundaries[2].next).toBeUndefined();
		expect(courseBoundaries({ ...edited, overrides: { "2026-11-30": [] } }, monday(8, 0))).toEqual([]);
	});
	test("keeps course and teacher fields separate and previews legacy name splits", () => {
		expect(courseIdentity("商业理财 1班-章盛")).toEqual({ name: "商业理财 1班-章盛" });
		expect(suggestLegacyTeacher("商业理财 1班-章盛")).toEqual({ name: "商业理财 1班", teacher: "章盛" });
		expect(
			importRows([
				["Teacher", "End", "Day", "Start", "Name"],
				["Ms. Li", "08:45", 1, "08:00", "Physics"],
			]).week[1]?.[0],
		).toMatchObject({ teacher: "Ms. Li", name: "Physics" });
		const blankTeacher = importRows([
			["Day", "Name", "Teacher", "Start", "End"],
			[1, "Course-Teacher", "", "08:00", "08:45"],
		]);
		expect(blankTeacher.week[1]?.[0]?.name).toBe("Course-Teacher");
		expect(blankTeacher.week[1]?.[0]).not.toHaveProperty("teacher");
		expect(blankTeacher.legacyTeacherSuggestions).toEqual([]);
		const legacy = importRows([
			["Day", "Name", "Start", "End"],
			[1, "Commercial Finance 1班-章盛", "08:00", "08:45"],
		]);
		expect(legacy.week[1]?.[0]?.name).toBe("Commercial Finance 1班-章盛");
		expect(legacy.week[1]?.[0]).not.toHaveProperty("teacher");
		expect(legacy.legacyTeacherSuggestions).toHaveLength(1);
		expect(readSchedule(schedule, { mathematics: "Ms. Li" }).week[1]?.[0]?.teacher).toBe("Ms. Li");
	});
	test("keeps a teacher directory independent and updates or removes only associations", () => {
		const withTeacher = { ...math, teacher: "Cesar" };
		const data = { week: { 1: [withTeacher] }, overrides: { "2026-11-30": [withTeacher] } };
		expect(readTeacherDirectory(["Cesar", "Manual teacher"], data)).toEqual(["Cesar", "Manual teacher"]);
		const renamed = updateTeacherAssignments(data, "Cesar", "César");
		expect(renamed.week[1]?.[0]?.teacher).toBe("César");
		expect(renamed.overrides["2026-11-30"]?.[0]?.teacher).toBe("César");
		const deleted = updateTeacherAssignments(renamed, "César");
		expect(deleted.week[1]?.[0]?.name).toBe(math.name);
		expect(deleted.week[1]?.[0]?.teacher).toBeUndefined();
	});
	test("class reminders take precedence without disabling multi-task activities", () => {
		expect(scheduleDisplayMode(true, true, true)).toBe("reminder");
		expect(scheduleDisplayMode(false, true, false)).toBe("idle");
		expect(scheduleDisplayMode(true, true, false)).toBe("activity");
	});
	test("selects upcoming portraits in breaks and falls back to course logo when an avatar is deleted", () => {
		expect(avatarEntry(scheduleStatus(schedule, monday(8, 50)))).toEqual(physics);
		expect(avatarEntry(scheduleStatus(schedule, monday(12, 30)))).toEqual(exam);
		expect(avatarEntry(scheduleStatus(schedule, monday(20, 0)))).toBeUndefined();
		const teacher = "data:image/webp;base64,YQ==";
		const logo = "data:image/webp;base64,Yg==";
		const course = { ...math, teacher: "Ms. Li" };
		const settings = { teacherAvatars: { "ms. li": teacher }, courseLogos: { mathematics: logo } };
		expect(imageFor(course, settings)).toBe(teacher);
		expect(imageFor(course, { ...settings, teacherAvatars: {} })).toBe(logo);
		expect(imageFor(course, {})).toBeUndefined();
	});
	test("validates portrait file formats and decoded dimensions", () => {
		for (const name of ["teacher.png", "teacher.jpg", "teacher.jpeg", "teacher.webp"])
			expect(isSupportedPortraitFile({ name, size: 1024 })).toBe(true);
		expect(isSupportedPortraitFile({ name: "teacher.gif", size: 1024 })).toBe(false);
		expect(isSupportedPortraitFile({ name: "teacher.png", size: 12_000_001 })).toBe(false);
		expect(isSupportedPortraitDimensions(6000, 4000)).toBe(true);
		expect(isSupportedPortraitDimensions(12000, 5000)).toBe(false);
		expect(isSupportedPortraitDimensions(0, 640)).toBe(false);
	});
	test("keeps portrait crops within square, landscape, and portrait image bounds", () => {
		expect(portraitCrop(1000, 1000, 1, 0, 0)).toEqual({ size: 1000, left: 0, top: 0 });
		expect(portraitCrop(1600, 900, 1, 0, 0)).toEqual({ size: 900, left: 350, top: 0 });
		expect(portraitCrop(800, 1200, 1, 0, 0)).toEqual({ size: 800, left: 0, top: 200 });
		const crop = portraitCrop(1600, 900, 1.5, 1, -1);
		expect(crop.left + crop.size).toBe(1600);
		expect(crop.top).toBe(0);
	});
});

describe("Schedule Assistant import", () => {
	test("imports the downloadable CSV template and quoted room names", async () => {
		const template = await importScheduleFile(new File([IMPORT_TEMPLATE], "schedule.csv"));
		expect(template).toMatchObject({ count: 2, errors: [] });
		expect(IMPORT_TEMPLATE.split("\r\n")[0]).toBe("\uFEFFDay,Name,Teacher,Start,End");
		const quoted = await importScheduleFile(
			new File(['星期,名称,开始时间,结束时间,教室\n周三,语文,8:05,8:45,"教学楼,A区"'], "中文.csv"),
		);
		expect(quoted.week[3]?.[0]).toMatchObject({ name: "语文", start: "08:05", room: "教学楼,A区" });
	});
	test("maps Excel times, localized kinds and a custom icon and color", () => {
		const sheet = importRows([
			["Day", "Course", "Start time", "End time", "Type", "Color", "Icon"],
			[7, "排练", 0.5, new Date("1899-12-31T12:45:00Z"), "特殊活动", "#A1B2C3", "palette"],
		]);
		expect(sheet.week[7]?.[0]).toMatchObject({
			start: "12:00",
			end: "12:45",
			kind: "event",
			color: "#A1B2C3",
			icon: "palette",
		});
	});
	test("shows the row for ambiguous or overlapping entries before import", () => {
		const sheet = importRows([
			["Day", "Name", "Start", "End"],
			["Mon", "Class", "08:00", "09:00"],
			["星期一", "Overlap", "08:30", "09:15"],
			["44", "Invalid day", "08:30", "09:15"],
			["Sun", "Invalid time", "99:01", "99:59"],
		]);
		expect(sheet.errors).toEqual([
			{ row: 3, reason: "overlap" },
			{ row: 4, reason: "day" },
			{ row: 5, reason: "time" },
		]);
		expect(sheet.count).toBe(1);
	});
});
