import {
	ICONS,
	type IconChoice,
	KINDS,
	type Kind,
	type ScheduleData,
	type ScheduleEntry,
	suggestLegacyTeacher,
	validateEntry,
	WEEKDAYS,
	type Weekday,
} from "./model";

type Cell = unknown;
const HEADERS = {
	day: ["day", "weekday", "星期", "周几"],
	name: ["name", "course", "subject", "课程", "科目", "名称"],
	start: ["start", "starttime", "开始", "开始时间"],
	end: ["end", "endtime", "结束", "结束时间"],
	room: ["room", "classroom", "教室", "地点"],
	teacher: ["teacher", "instructor", "教师", "老师", "任课教师"],
	kind: ["kind", "type", "类型", "类别"],
	color: ["color", "colour", "颜色"],
	icon: ["icon", "图标"],
};
const DAY_NAMES = [
	["monday", "mon", "一"],
	["tuesday", "tue", "二"],
	["wednesday", "wed", "三"],
	["thursday", "thu", "四"],
	["friday", "fri", "五"],
	["saturday", "sat", "六"],
	["sunday", "sun", "日", "天"],
];
const KIND_NAMES: Record<Kind, string[]> = {
	lesson: ["class", "course", "课程", "上课"],
	break: ["recess", "课间", "大课间"],
	lunch: ["lunchbreak", "午休", "午餐"],
	study: ["eveningstudy", "晚自习", "自习"],
	exam: ["考试"],
	event: ["activity", "活动", "特殊活动"],
};

export const IMPORT_TEMPLATE =
	"\uFEFFDay,Name,Teacher,Start,End\r\n1,Mathematics,Ms. Li,08:00,08:45\r\n1,Lunch,,12:00,13:00\r\n";
const MAX_FILE_BYTES = 3_000_000;

export interface ScheduleImportError {
	row: number;
	reason: "headers" | "day" | "name" | "time" | "overlap" | "kind" | "color" | "icon";
}
export interface ScheduleImport {
	week: ScheduleData["week"];
	count: number;
	errors: ScheduleImportError[];
	legacyTeacherSuggestions: { entryId: string; courseName: string; teacherName: string }[];
}
function normalized(cell: Cell): string {
	return String(cell ?? "")
		.replace(/[\s_\uFEFF-]+/g, "")
		.toLowerCase();
}
function parseDay(cell: Cell): Weekday | undefined {
	const value = normalized(cell).replace(/^(星期|周|礼拜)/, "");
	const numeric = Number(value);
	if (WEEKDAYS.includes(numeric as Weekday)) return numeric as Weekday;
	const index = DAY_NAMES.findIndex((aliases) => aliases.includes(value));
	return WEEKDAYS[index];
}
function parseTime(cell: Cell): string {
	if (cell instanceof Date && Number.isFinite(cell.getTime())) {
		return `${String(cell.getUTCHours()).padStart(2, "0")}:${String(cell.getUTCMinutes()).padStart(2, "0")}`;
	}
	if (typeof cell === "number" && cell >= 0 && cell < 1) {
		const minute = Math.min(1439, Math.round(cell * 1440));
		return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
	}
	const value = String(cell ?? "")
		.trim()
		.replace("：", ":");
	const raw = /^(\d{1,2}):(\d{2})(?::00)?$/.exec(value);
	return raw ? `${raw[1].padStart(2, "0")}:${raw[2]}` : "";
}
function parseKind(cell: Cell): Kind | undefined {
	const value = normalized(cell);
	return !value ? "lesson" : KINDS.find((kind) => kind === value || KIND_NAMES[kind].includes(value));
}

export function importRows(table: Cell[][]): ScheduleImport {
	const week: ScheduleData["week"] = {};
	const errors: ScheduleImportError[] = [];
	const legacyTeacherSuggestions: ScheduleImport["legacyTeacherSuggestions"] = [];
	const headerIndex = table.findIndex((row) => row.some((cell) => String(cell ?? "").trim()));
	const headers = table[headerIndex]?.map(normalized) ?? [];
	const indexes = Object.fromEntries(
		Object.entries(HEADERS).map(([key, names]) => [key, headers.findIndex((header) => names.includes(header))]),
	);
	if (["day", "name", "start", "end"].some((key) => indexes[key] < 0)) {
		return {
			week,
			count: 0,
			errors: [{ row: Math.max(1, headerIndex + 1), reason: "headers" }],
			legacyTeacherSuggestions,
		};
	}
	let count = 0;
	for (const [index, row] of table.entries()) {
		if (index <= headerIndex || !row.some((cell) => String(cell ?? "").trim())) continue;
		const cell = (key: keyof typeof HEADERS) => row[indexes[key]];
		const day = parseDay(cell("day"));
		const kind = parseKind(cell("kind"));
		const color = String(cell("color") ?? "").trim();
		const icon = (normalized(cell("icon")) || "default") as IconChoice;
		const rowNumber = index + 1;
		if (!day || !kind || (color && !/^#[0-9a-f]{6}$/i.test(color)) || !ICONS.includes(icon)) {
			errors.push({ row: rowNumber, reason: !day ? "day" : !kind ? "kind" : !ICONS.includes(icon) ? "icon" : "color" });
			continue;
		}
		const id = crypto.randomUUID();
		const name = String(cell("name") ?? "")
			.trim()
			.slice(0, 120);
		const teacherName =
			indexes.teacher >= 0
				? String(cell("teacher") ?? "")
						.trim()
						.slice(0, 80)
				: "";
		const entry: ScheduleEntry = {
			id,
			name,
			...(teacherName ? { teacher: teacherName } : {}),
			start: parseTime(cell("start")),
			end: parseTime(cell("end")),
			room: String(cell("room") ?? "")
				.trim()
				.slice(0, 80),
			kind,
			color,
			icon,
		};
		const entries = week[day] ?? [];
		const reason = validateEntry(entry, entries);
		if (reason) errors.push({ row: rowNumber, reason });
		else {
			week[day] = [...entries, entry];
			if (indexes.teacher < 0) {
				const suggestion = suggestLegacyTeacher(name);
				if (suggestion)
					legacyTeacherSuggestions.push({ entryId: id, courseName: suggestion.name, teacherName: suggestion.teacher });
			}
			count++;
		}
	}
	return { week, count, errors, legacyTeacherSuggestions };
}

export async function importScheduleFile(file: File): Promise<ScheduleImport> {
	if (file.size > MAX_FILE_BYTES) throw Error("size");
	if (/\.xlsx$/i.test(file.name)) {
		const { readSheet } = await import("read-excel-file/browser");
		return importRows(await readSheet(file));
	}
	if (!/\.csv$/i.test(file.name)) throw Error("format");
	const { default: Papa } = await import("papaparse");
	const result = Papa.parse<string[]>(await file.text(), { delimitersToGuess: [",", ";", "\t"] });
	if (result.errors.some((error) => error.type === "Quotes")) throw Error("csv");
	return importRows(result.data);
}
