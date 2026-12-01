export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export const KINDS = ["lesson", "break", "lunch", "study", "exam", "event"] as const;
export const ICONS = [
	"default",
	"book",
	"coffee",
	"lunch",
	"study",
	"exam",
	"event",
	"science",
	"palette",
	"sport",
] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export type Kind = (typeof KINDS)[number];
export type IconChoice = (typeof ICONS)[number];

export interface ScheduleEntry {
	id: string;
	name: string;
	teacher?: string;
	start: string;
	end: string;
	room: string;
	kind: Kind;
	color: string;
	icon: IconChoice;
}

export interface ScheduleData {
	week: Partial<Record<Weekday, ScheduleEntry[]>>;
	overrides: Record<string, ScheduleEntry[]>;
}

export function portraitCrop(width: number, height: number, zoom: number, x: number, y: number) {
	const size = Math.min(width, height) / zoom;
	return { size, left: ((width - size) * (x + 1)) / 2, top: ((height - size) * (y + 1)) / 2 };
}

export function isSupportedPortraitFile(file: { name: string; size: number }) {
	return /\.(png|jpe?g|webp)$/i.test(file.name) && file.size <= 12_000_000;
}

export function isSupportedPortraitDimensions(width: number, height: number) {
	return width > 0 && height > 0 && width <= 12_000 && height <= 12_000 && width * height <= 48_000_000;
}

export const SCHEDULE_ID = "com.island.schedule-assistant";
export const SCHEDULE_KEY = "schedule";
export const MULTITASK_KEY = "multiTaskDisplay";
export const SHOW_AVATAR_KEY = "showTeacherAvatar";
export const USE_TEACHER_AVATAR_AS_ICON_KEY = "useTeacherAvatarAsScheduleIcon";
export const AVATARS_KEY = "teacherAvatars";
export const LOGOS_KEY = "courseLogos";
export const TEACHERS_KEY = "courseTeachers";
export const TEACHER_DIRECTORY_KEY = "teacherDirectory";
export const EMPTY_SCHEDULE: ScheduleData = { week: {}, overrides: {} };
export const DEFAULT_ACCENT = "#A5B4FC";
export const DEFAULT_COLORS: Record<Kind, string> = {
	lesson: DEFAULT_ACCENT,
	break: "#94A3B8",
	lunch: "#FBBF24",
	study: "#BD9BFF",
	exam: "#FDA4AF",
	event: "#6EE7B7",
};

export function localDateKey(date: Date): string {
	return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
}

export function parseLocalDate(key: string): Date | undefined {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return;
	const date = new Date(`${key}T12:00:00`);
	return Number.isFinite(date.getTime()) && localDateKey(date) === key ? date : undefined;
}

export function weekday(date: Date): Weekday {
	return (date.getDay() || 7) as Weekday;
}

export function minutes(value: string): number {
	if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return NaN;
	const [h, m] = value.split(":").map(Number);
	return h * 60 + m;
}

export function ordered(entries: ScheduleEntry[]) {
	return [...entries].sort((a, b) => a.start.localeCompare(b.start));
}

export function courseIdentity(name: string, teacher?: string) {
	const cleanName = name.trim();
	const cleanTeacher = teacher?.trim();
	return cleanTeacher ? { name: cleanName, teacher: cleanTeacher } : { name: cleanName };
}

/** Suggest a split only for an explicitly reviewed legacy import. */
export function suggestLegacyTeacher(name: string) {
	const legacy = /^(.*?)\s*[-－–—]\s*([\p{L}][\p{L}\p{M} .·'’]{1,39})$/u.exec(name.trim());
	return legacy ? { name: legacy[1].trim(), teacher: legacy[2] } : undefined;
}

export function identityKey(value: string) {
	return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

export function readTeacherDirectory(value: unknown, schedule: ScheduleData): string[] {
	const names = Array.isArray(value) ? value.filter((name): name is string => typeof name === "string") : [];
	const scheduled = [...Object.values(schedule.week), ...Object.values(schedule.overrides)]
		.flat()
		.flatMap((entry) => (entry.teacher ? [entry.teacher] : []));
	const unique = new Map<string, string>();
	for (const name of [...names, ...scheduled]) {
		const trimmed = name.trim();
		const key = identityKey(trimmed);
		if (key && !unique.has(key)) unique.set(key, trimmed);
	}
	return [...unique.values()];
}

export function updateTeacherAssignments(schedule: ScheduleData, teacher: string, replacement?: string): ScheduleData {
	const matches = (value?: string) => value !== undefined && identityKey(value) === identityKey(teacher);
	const updateEntries = (entries: ScheduleEntry[]) =>
		entries.map((entry) =>
			matches(entry.teacher)
				? { ...entry, ...(replacement?.trim() ? { teacher: replacement.trim() } : { teacher: undefined }) }
				: entry,
		);
	return {
		week: Object.fromEntries(
			Object.entries(schedule.week).map(([day, entries]) => [day, updateEntries(entries ?? [])]),
		),
		overrides: Object.fromEntries(
			Object.entries(schedule.overrides).map(([date, entries]) => [date, updateEntries(entries)]),
		),
	};
}

export function courseKey(name: string) {
	return identityKey(name.replace(/\s*\d+\s*班$/u, ""));
}

export function imageFor(entry: ScheduleEntry, settings: Record<string, unknown>) {
	const lookup = (setting: string, key: string) => {
		const images = settings[setting] as Record<string, unknown> | undefined;
		const source = key && images && Object.hasOwn(images, key) ? images[key] : undefined;
		return typeof source === "string" && /^data:image\/webp;base64,[a-z\d+/=]+$/i.test(source) ? source : undefined;
	};
	return lookup(AVATARS_KEY, identityKey(entry.teacher ?? "")) ?? lookup(LOGOS_KEY, courseKey(entry.name));
}

export function scheduleIconImage(
	entry: ScheduleEntry | undefined,
	settings: Record<string, unknown>,
	enabled: boolean,
) {
	return enabled && entry ? imageFor(entry, settings) : undefined;
}

export function avatarEntry(status: ReturnType<typeof scheduleStatus>) {
	const current = status.current?.entry;
	return !current || current.kind === "break" || current.kind === "lunch"
		? status.next?.entry.kind === "break" || status.next?.entry.kind === "lunch"
			? status.following.find(({ entry }) => entry.kind !== "break" && entry.kind !== "lunch")?.entry
			: status.next?.entry
		: current;
}

export function validateEntry(entry: ScheduleEntry, entries: ScheduleEntry[]) {
	if (entry.kind === "lesson" && !entry.name.trim()) return "name" as const;
	if (!(minutes(entry.start) < minutes(entry.end))) return "time" as const;
	if (entries.some((other) => other.id !== entry.id && entry.start < other.end && entry.end > other.start))
		return "overlap" as const;
}

export function draftEntry(entries: ScheduleEntry[]): ScheduleEntry {
	const end = ordered(entries).at(-1)?.end;
	const start = end && minutes(end) < 22 * 60 ? end : "08:00";
	const last = minutes(start) + 45;
	return {
		id: crypto.randomUUID(),
		name: "",
		start,
		end: `${String(Math.floor(last / 60)).padStart(2, "0")}:${String(last % 60).padStart(2, "0")}`,
		room: "",
		kind: "lesson",
		color: "",
		icon: "default",
	};
}

export function readSchedule(value: unknown, teachers?: unknown): ScheduleData {
	if (!value || typeof value !== "object") return EMPTY_SCHEDULE;
	const candidate = value as Partial<ScheduleData>;
	const week: ScheduleData["week"] = {};
	for (const day of WEEKDAYS) {
		const entries = candidate.week?.[day];
		if (Array.isArray(entries)) week[day] = safeEntries(entries, teachers);
	}
	const overrides: ScheduleData["overrides"] = {};
	for (const [key, entries] of Object.entries(candidate.overrides ?? {})) {
		if (parseLocalDate(key) && Array.isArray(entries)) overrides[key] = safeEntries(entries, teachers);
	}
	return { week, overrides };
}

function safeEntries(entries: ScheduleEntry[], teachers: unknown) {
	return ordered(
		entries
			.filter(
				(entry) =>
					entry &&
					typeof entry.id === "string" &&
					typeof entry.name === "string" &&
					typeof entry.start === "string" &&
					typeof entry.end === "string" &&
					typeof entry.room === "string" &&
					KINDS.includes(entry.kind) &&
					ICONS.includes(entry.icon) &&
					typeof entry.color === "string" &&
					(entry.color === "" || /^#[0-9a-f]{6}$/i.test(entry.color)) &&
					!validateEntry(entry, []),
			)
			.map((entry) => {
				const identity = courseIdentity(entry.name, typeof entry.teacher === "string" ? entry.teacher : undefined);
				const key = identityKey(identity.name);
				const teacher =
					teachers && typeof teachers === "object" && Object.hasOwn(teachers, key)
						? (teachers as Record<string, unknown>)[key]
						: undefined;
				return {
					...entry,
					...identity,
					...(identity.teacher === undefined && typeof teacher === "string" && teacher.trim()
						? { teacher: teacher.trim() }
						: {}),
				};
			}),
	);
}

export function entriesOn(schedule: ScheduleData, date: Date): ScheduleEntry[] {
	return schedule.overrides[localDateKey(date)] ?? schedule.week[weekday(date)] ?? [];
}

function timeOn(date: Date, time: string) {
	const value = minutes(time);
	const day = new Date(date.getTime());
	day.setHours(Math.floor(value / 60), value % 60, 0, 0);
	return day.getTime();
}

export const NOTICE_MS = 5000;
export function courseBoundaries(schedule: ScheduleData, date: Date) {
	const courses = entriesOn(schedule, date).filter((entry) => entry.kind !== "break" && entry.kind !== "lunch");
	const notices = new Map<
		number,
		{ at: number; key: string; starting?: ScheduleEntry; ending?: ScheduleEntry; next?: ScheduleEntry }
	>();
	const add = (at: number) => {
		const notice = notices.get(at) ?? { at, key: `schedule:${localDateKey(date)}:${at}` };
		notices.set(at, notice);
		return notice;
	};
	courses.forEach((entry, index) => {
		add(timeOn(date, entry.start)).starting = entry;
		const end = add(timeOn(date, entry.end));
		end.ending = entry;
		end.next = courses[index + 1];
	});
	return [...notices.values()].sort((a, b) => a.at - b.at);
}

export function scheduleStatus(schedule: ScheduleData, now: Date) {
	const day = entriesOn(schedule, now).map((entry) => ({
		entry,
		start: timeOn(now, entry.start),
		end: timeOn(now, entry.end),
	}));
	const current = day.find((item) => item.start <= now.getTime() && now.getTime() < item.end);
	const following = day.filter((item) => now.getTime() < item.start);
	const next = following[0];
	if (current) {
		return {
			state: current.entry.kind === "break" ? ("between" as const) : ("running" as const),
			current,
			next,
			following,
			deadline: current.entry.kind === "break" && next ? next.start : current.end,
			progress: (now.getTime() - current.start) / Math.max(1, current.end - current.start),
		};
	}
	const last = day.filter((item) => item.end <= now.getTime()).at(-1);
	if (last && next) {
		return {
			state: "between" as const,
			current: undefined,
			next,
			following,
			deadline: next.start,
			progress: (now.getTime() - last.end) / Math.max(1, next.start - last.end),
		};
	}
	return {
		state: last ? ("dismissed" as const) : ("free" as const),
		current,
		next,
		following,
		deadline: next?.start,
		progress: 0,
	};
}

export function remaining(deadline: number, now: Date): string {
	const seconds = Math.max(0, Math.ceil((deadline - now.getTime()) / 1000));
	const remainder = String(seconds % 60).padStart(2, "0");
	const minute = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0");
	return seconds >= 3600 ? `${Math.floor(seconds / 3600)}:${minute}:${remainder}` : `${minute}:${remainder}`;
}

export function scheduleDisplayMode(multiTask: boolean, active: boolean, hasNotice: boolean) {
	if (hasNotice) return "reminder" as const;
	return multiTask && active ? ("activity" as const) : ("idle" as const);
}
