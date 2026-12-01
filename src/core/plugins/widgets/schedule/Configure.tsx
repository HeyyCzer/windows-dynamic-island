import { CalendarDaysIcon, DownloadIcon, PencilIcon, PlusIcon, Trash2Icon, UploadIcon } from "lucide-react";
import { cloneElement, type ReactElement, useId, useMemo, useState } from "react";
import { Button, IconButton } from "../../../../components/ui/button";
import { Row } from "../../../../components/ui/card";
import { Input, Segmented, Select } from "../../../../components/ui/form";
import { Toggle } from "../../../../settings/components/Toggle";
import { useLocale, useT } from "../../../i18n";
import { IMPORT_TEMPLATE, importScheduleFile, type ScheduleImport } from "./import";
import {
	DEFAULT_COLORS,
	draftEntry,
	entriesOn,
	ICONS,
	identityKey,
	KINDS,
	localDateKey,
	MULTITASK_KEY,
	ordered,
	parseLocalDate,
	readSchedule,
	readTeacherDirectory,
	SCHEDULE_KEY,
	type ScheduleData,
	type ScheduleEntry,
	SHOW_AVATAR_KEY,
	TEACHER_DIRECTORY_KEY,
	TEACHERS_KEY,
	USE_TEACHER_AVATAR_AS_ICON_KEY,
	validateEntry,
	WEEKDAYS,
	type Weekday,
	weekday,
} from "./model";
import { PortraitSettings } from "./PortraitSettings";

function downloadTemplate() {
	const url = URL.createObjectURL(new Blob([IMPORT_TEMPLATE], { type: "text/csv;charset=utf-8" }));
	const link = document.createElement("a");
	link.href = url;
	link.download = "schedule-template.csv";
	link.click();
	window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ScheduleAssistantConfigure({
	settings,
	onChange,
}: {
	settings: Record<string, unknown>;
	onChange: (key: string, value: unknown) => void;
}) {
	const t = useT();
	const locale = useLocale();
	const raw = settings[SCHEDULE_KEY];
	const teachers = settings[TEACHERS_KEY];
	const data = useMemo(() => readSchedule(raw, teachers), [raw, teachers]);
	const [scope, setScope] = useState<"weekly" | "override">("weekly");
	const [day, setDay] = useState(() => weekday(new Date()));
	const [dateKey, setDateKey] = useState(() => localDateKey(new Date()));
	const [draft, setDraft] = useState<ScheduleEntry | null>(null);
	const [preview, setPreview] = useState<ScheduleImport | null>(null);
	const [confirmLegacyTeachers, setConfirmLegacyTeachers] = useState(false);
	const [loading, setLoading] = useState(false);
	const [fileError, setFileError] = useState<"size" | "read" | null>(null);
	const teacherListId = useId();
	const date = parseLocalDate(dateKey);
	const isOverride = scope === "override";
	const overrideExists = isOverride && Boolean(date) && Object.hasOwn(data.overrides, dateKey);
	const entries = isOverride ? (date ? entriesOn(data, date) : []) : (data.week[day] ?? []);
	const today = useMemo(() => localDateKey(new Date()), []);
	const issue = draft ? validateEntry(draft, entries) : undefined;
	const dayFormat = useMemo(() => new Intl.DateTimeFormat(locale, { weekday: "long" }), [locale]);
	const teacherOptions = useMemo(
		() => readTeacherDirectory(settings[TEACHER_DIRECTORY_KEY], data).sort((a, b) => a.localeCompare(b, locale)),
		[data, locale, settings],
	);

	const save = (next: ScheduleData) => onChange(SCHEDULE_KEY, next);
	const replaceDay = (next: ScheduleEntry[]) => {
		if (isOverride && date) save({ ...data, overrides: { ...data.overrides, [dateKey]: ordered(next) } });
		if (!isOverride) save({ ...data, week: { ...data.week, [day]: ordered(next) } });
	};
	const revertOverride = () => {
		const overrides = { ...data.overrides };
		delete overrides[dateKey];
		save({ ...data, overrides });
		setDraft(null);
	};
	const changeDraft = (update: Partial<ScheduleEntry>) => setDraft((item) => (item ? { ...item, ...update } : item));

	const readImport = async (file: File) => {
		setLoading(true);
		setFileError(null);
		setPreview(null);
		setConfirmLegacyTeachers(false);
		try {
			setPreview(await importScheduleFile(file));
		} catch (error) {
			setFileError(error instanceof Error && error.message === "size" ? "size" : "read");
		} finally {
			setLoading(false);
		}
	};

	return (
		<section className="flex flex-col gap-4" aria-label={t("scheduleAssistant.title")}>
			<div className="border-b border-white/8">
				<Row as="label" label={t("scheduleAssistant.multiTask")} desc={t("scheduleAssistant.multiTaskDesc")}>
					<Toggle checked={settings[MULTITASK_KEY] !== false} onChange={(value) => onChange(MULTITASK_KEY, value)} />
				</Row>
				<Row as="label" label={t("scheduleAssistant.portraits.show")}>
					<Toggle checked={settings[SHOW_AVATAR_KEY] === true} onChange={(value) => onChange(SHOW_AVATAR_KEY, value)} />
				</Row>
				<Row
					as="label"
					label={t("scheduleAssistant.portraits.useAsScheduleIcon")}
					desc={t("scheduleAssistant.portraits.useAsScheduleIconDesc")}
				>
					<Toggle
						checked={settings[USE_TEACHER_AVATAR_AS_ICON_KEY] === true}
						onChange={(value) => onChange(USE_TEACHER_AVATAR_AS_ICON_KEY, value)}
					/>
				</Row>
			</div>
			<PortraitSettings data={data} settings={settings} onChange={onChange} />
			<div className="flex flex-wrap items-center justify-between gap-2">
				<Segmented
					value={scope}
					options={[
						{ value: "weekly", label: t("scheduleAssistant.weekly") },
						{ value: "override", label: t("scheduleAssistant.override") },
					]}
					onChange={(value) => {
						setScope(value);
						setDraft(null);
					}}
				/>
				{isOverride ? (
					<Input
						type="date"
						value={dateKey}
						aria-label={t("scheduleAssistant.date")}
						onChange={(e) => {
							setDateKey(e.currentTarget.value);
							setDraft(null);
						}}
					/>
				) : (
					<Select
						value={day}
						aria-label={t("scheduleAssistant.day")}
						onChange={(e) => {
							setDay(Number(e.currentTarget.value) as Weekday);
							setDraft(null);
						}}
					>
						{WEEKDAYS.map((weekday) => (
							<option key={weekday} value={weekday}>
								{dayFormat.format(new Date(2024, 0, weekday, 12))}
							</option>
						))}
					</Select>
				)}
			</div>
			{isOverride && (
				<div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-dim">
					<p className="min-w-0 flex-1">
						{overrideExists ? t("scheduleAssistant.overrideActive") : t("scheduleAssistant.overrideHint")}
					</p>
					{overrideExists && <Button onClick={revertOverride}>{t("scheduleAssistant.revertOverride")}</Button>}
					{date && !overrideExists && (
						<Button onClick={() => replaceDay([])}>{t("scheduleAssistant.cancelDay")}</Button>
					)}
				</div>
			)}
			{!entries.length ? (
				<p className="rounded-xl bg-white/4 px-3 py-2 text-xs text-text-dim">{t("scheduleAssistant.emptyDay")}</p>
			) : (
				<ul className="flex flex-col gap-1">
					{entries.map((entry) => (
						<li key={entry.id} className="flex min-w-0 items-center gap-2 rounded-xl bg-white/5 px-2.5 py-1.5">
							<span
								className="size-2 shrink-0 rounded-full"
								style={{ backgroundColor: entry.color || DEFAULT_COLORS[entry.kind] }}
							/>
							<span className="shrink-0 text-[11px] tabular-nums text-text-dim">
								{entry.start} – {entry.end}
							</span>
							<span
								className="min-w-0 flex-1 truncate text-xs"
								title={entry.name || t(`scheduleAssistant.kind.${entry.kind}`)}
							>
								{entry.name || t(`scheduleAssistant.kind.${entry.kind}`)}
							</span>
							{entry.teacher && (
								<span className="max-w-28 truncate text-[11px] text-text-dim" title={entry.teacher}>
									{entry.teacher}
								</span>
							)}
							{entry.room && (
								<span className="max-w-24 truncate text-[11px] text-text-dim" title={entry.room}>
									{entry.room}
								</span>
							)}
							<IconButton aria-label={t("scheduleAssistant.edit")} onClick={() => setDraft({ ...entry })}>
								<PencilIcon size={14} />
							</IconButton>
							<IconButton
								aria-label={t("scheduleAssistant.remove")}
								tone="danger"
								onClick={() => {
									if (draft?.id === entry.id) setDraft(null);
									replaceDay(entries.filter((item) => item.id !== entry.id));
								}}
							>
								<Trash2Icon size={14} />
							</IconButton>
						</li>
					))}
				</ul>
			)}
			{draft ? (
				<form
					className="flex flex-col gap-2 rounded-xl border border-white/8 bg-white/4 p-3"
					onSubmit={(event) => {
						event.preventDefault();
						if (issue || (isOverride && !date)) return;
						const selectedTeacher = draft.teacher?.trim();
						if (selectedTeacher) {
							const directory = readTeacherDirectory(settings[TEACHER_DIRECTORY_KEY], data);
							if (!directory.some((teacher) => identityKey(teacher) === identityKey(selectedTeacher))) {
								onChange(TEACHER_DIRECTORY_KEY, [...directory, selectedTeacher]);
							}
						}
						replaceDay([
							...entries.filter((item) => item.id !== draft.id),
							{
								...draft,
								name: draft.name.trim(),
								room: draft.room.trim(),
								teacher: draft.teacher?.trim() || undefined,
							},
						]);
						setDraft(null);
					}}
				>
					<div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
						<Field label={t("scheduleAssistant.name")}>
							<Input
								className="w-full"
								value={draft.name}
								maxLength={120}
								onChange={(e) => changeDraft({ name: e.currentTarget.value })}
							/>
						</Field>
						<Field label={t("scheduleAssistant.room")}>
							<Input
								className="w-full"
								value={draft.room}
								maxLength={80}
								onChange={(e) => changeDraft({ room: e.currentTarget.value })}
							/>
						</Field>
						<Field label={t("scheduleAssistant.teacher")}>
							<Input
								className="w-full"
								list={teacherListId}
								value={draft.teacher ?? ""}
								maxLength={80}
								onChange={(e) => changeDraft({ teacher: e.currentTarget.value })}
							/>
						</Field>
						<datalist id={teacherListId}>
							{teacherOptions.map((teacher) => (
								<option key={teacher} value={teacher} />
							))}
						</datalist>
						<Field label={t("scheduleAssistant.start")}>
							<Input
								className="w-full"
								type="time"
								value={draft.start}
								required
								onChange={(e) => changeDraft({ start: e.currentTarget.value })}
							/>
						</Field>
						<Field label={t("scheduleAssistant.end")}>
							<Input
								className="w-full"
								type="time"
								value={draft.end}
								required
								onChange={(e) => changeDraft({ end: e.currentTarget.value })}
							/>
						</Field>
						<Field label={t("scheduleAssistant.type")}>
							<Select
								value={draft.kind}
								onChange={(e) => changeDraft({ kind: e.currentTarget.value as ScheduleEntry["kind"] })}
							>
								{KINDS.map((kind) => (
									<option value={kind} key={kind}>
										{t(`scheduleAssistant.kind.${kind}`)}
									</option>
								))}
							</Select>
						</Field>
						<Field label={t("scheduleAssistant.iconLabel")}>
							<Select
								value={draft.icon}
								onChange={(e) => changeDraft({ icon: e.currentTarget.value as ScheduleEntry["icon"] })}
							>
								{ICONS.map((icon) => (
									<option value={icon} key={icon}>
										{t(`scheduleAssistant.icon.${icon}`)}
									</option>
								))}
							</Select>
						</Field>
					</div>
					<div className="flex flex-wrap items-end gap-2">
						<Field label={t("scheduleAssistant.color")}>
							<Input
								className="w-16 p-1"
								type="color"
								value={draft.color || DEFAULT_COLORS[draft.kind]}
								onChange={(e) => changeDraft({ color: e.currentTarget.value })}
							/>
						</Field>
						{draft.color && (
							<Button onClick={() => changeDraft({ color: "" })}>{t("scheduleAssistant.automatic")}</Button>
						)}
					</div>
					{issue && (
						<p className="text-xs text-warn" role="status">
							{t(`scheduleAssistant.error.${issue}`)}
						</p>
					)}
					<div className="flex justify-end gap-2">
						<Button onClick={() => setDraft(null)}>{t("scheduleAssistant.cancel")}</Button>
						<Button type="submit" variant="primary" disabled={Boolean(issue) || (isOverride && !date)}>
							{t("scheduleAssistant.save")}
						</Button>
					</div>
				</form>
			) : (
				<div className="flex flex-wrap gap-2">
					<Button disabled={isOverride && !date} onClick={() => setDraft(draftEntry(entries))}>
						<PlusIcon size={15} />
						{t("scheduleAssistant.add")}
					</Button>
					{isOverride && dateKey !== today && (
						<Button onClick={() => setDateKey(today)}>
							<CalendarDaysIcon size={15} />
							{t("scheduleAssistant.today")}
						</Button>
					)}
				</div>
			)}
			<div className="flex flex-col gap-2 border-t border-white/8 pt-3">
				<h3 className="text-xs font-semibold">{t("scheduleAssistant.import")}</h3>
				<p className="text-xs text-text-dim">{t("scheduleAssistant.importHint")}</p>
				<div className="flex flex-wrap gap-2">
					<label className="inline-flex min-h-8 cursor-pointer items-center gap-2 rounded-2xl bg-white/8 px-4 text-[13px] font-semibold focus-within:outline-2">
						<UploadIcon size={14} aria-hidden="true" />
						{t(loading ? "scheduleAssistant.importLoading" : "scheduleAssistant.chooseFile")}
						<input
							className="sr-only"
							type="file"
							accept=".csv,.xlsx"
							disabled={loading}
							onChange={(e) => {
								const file = e.currentTarget.files?.[0];
								e.currentTarget.value = "";
								if (file) void readImport(file);
							}}
						/>
					</label>
					<Button onClick={downloadTemplate}>
						<DownloadIcon size={14} />
						{t("scheduleAssistant.template")}
					</Button>
				</div>
				{fileError && (
					<p className="text-xs text-warn" role="alert">
						{t(`scheduleAssistant.error.${fileError}`)}
					</p>
				)}
				{preview && (
					<div className="flex flex-col gap-2 rounded-xl bg-white/5 p-3">
						<p className="text-xs text-text-dim">{t("scheduleAssistant.importSummary", { count: preview.count })}</p>
						{preview.errors.length > 0 && (
							<ul className="text-xs text-warn" aria-label={t("scheduleAssistant.importErrors")}>
								{preview.errors.map(({ row, reason }) => (
									<li key={row}>
										{t("scheduleAssistant.importRow", { row, problem: t(`scheduleAssistant.error.${reason}`) })}
									</li>
								))}
							</ul>
						)}
						<p className="text-xs text-text-dim">{t("scheduleAssistant.importReplaceHint")}</p>
						{preview.legacyTeacherSuggestions.length > 0 && (
							<div className="grid gap-1.5 rounded-lg bg-white/4 p-2.5">
								<label className="flex cursor-pointer items-start gap-2 text-xs text-text-dim">
									<input
										className="mt-0.5 accent-accent"
										type="checkbox"
										checked={confirmLegacyTeachers}
										onChange={(event) => setConfirmLegacyTeachers(event.currentTarget.checked)}
									/>
									<span>{t("scheduleAssistant.legacyTeacherConfirm")}</span>
								</label>
								<ul className="text-[11px] text-text-faint">
									{preview.legacyTeacherSuggestions.map(({ entryId, courseName, teacherName }) => (
										<li key={entryId}>
											{courseName} → {teacherName}
										</li>
									))}
								</ul>
							</div>
						)}
						<div className="flex flex-wrap gap-2">
							<Button onClick={() => setPreview(null)}>{t("scheduleAssistant.cancel")}</Button>
							<Button
								variant="primary"
								disabled={!preview.count || preview.errors.length > 0}
								onClick={() => {
									const week = { ...data.week };
									for (const weekday of WEEKDAYS) {
										const imported = preview.week[weekday];
										if (imported) {
											const suggestions = new Map(preview.legacyTeacherSuggestions.map((item) => [item.entryId, item]));
											week[weekday] = ordered(
												imported.map((item) => {
													const suggestion = confirmLegacyTeachers ? suggestions.get(item.id) : undefined;
													return suggestion
														? { ...item, name: suggestion.courseName, teacher: suggestion.teacherName }
														: item;
												}),
											);
										}
									}
									const directory = readTeacherDirectory(settings[TEACHER_DIRECTORY_KEY], data);
									const known = new Set(directory.map(identityKey));
									for (const entry of Object.values(week).flat()) {
										const teacher = entry.teacher?.trim();
										if (teacher && !known.has(identityKey(teacher))) {
											directory.push(teacher);
											known.add(identityKey(teacher));
										}
									}
									onChange(TEACHER_DIRECTORY_KEY, directory);
									save({ ...data, week });
									setDraft(null);
									setPreview(null);
								}}
							>
								{t("scheduleAssistant.applyImport")}
							</Button>
						</div>
					</div>
				)}
			</div>
		</section>
	);
}
function Field({ label, children }: { label: string; children: ReactElement<{ id?: string }> }) {
	const id = useId();
	return (
		<label htmlFor={id} className="flex min-w-0 flex-col gap-1 text-[11px] text-text-dim">
			<span>{label}</span>
			{cloneElement(children, { id })}
		</label>
	);
}
