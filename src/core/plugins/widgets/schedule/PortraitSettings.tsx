import { ImageIcon, PlusIcon, SaveIcon, Trash2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../../../components/ui/button";
import { Input, Select } from "../../../../components/ui/form";
import { useT } from "../../../i18n";
import {
	AVATARS_KEY,
	courseKey,
	identityKey,
	isSupportedPortraitDimensions,
	isSupportedPortraitFile,
	LOGOS_KEY,
	portraitCrop,
	readTeacherDirectory,
	SCHEDULE_KEY,
	type ScheduleData,
	TEACHER_DIRECTORY_KEY,
	TEACHERS_KEY,
	updateTeacherAssignments,
} from "./model";

const outputSize = 160;

export function PortraitSettings({
	data,
	settings,
	onChange,
}: {
	data: ScheduleData;
	settings: Record<string, unknown>;
	onChange: (key: string, value: unknown) => void;
}) {
	const t = useT();
	const entries = [...Object.values(data.week), ...Object.values(data.overrides)].flat();
	const directory = readTeacherDirectory(settings[TEACHER_DIRECTORY_KEY], data);
	const teachers = new Map(directory.map((name) => [identityKey(name), name] as const));
	const courses = new Map(
		entries.flatMap(({ kind, name }) =>
			name && kind !== "break" && kind !== "lunch" ? [[courseKey(name), name] as const] : [],
		),
	);
	const addTeacher = (name: string) => {
		const trimmed = name.trim();
		if (!trimmed) return;
		const next = readTeacherDirectory(settings[TEACHER_DIRECTORY_KEY], data);
		if (!next.some((item) => identityKey(item) === identityKey(trimmed))) {
			onChange(TEACHER_DIRECTORY_KEY, [...next, trimmed]);
		}
	};
	const renameTeacher = (current: string, replacement: string) => {
		const name = replacement.trim();
		if (!name || name === current) return;
		const next = readTeacherDirectory(settings[TEACHER_DIRECTORY_KEY], data).filter(
			(item) => identityKey(item) !== identityKey(current) && identityKey(item) !== identityKey(name),
		);
		onChange(TEACHER_DIRECTORY_KEY, [...next, name]);
		onChange(SCHEDULE_KEY, updateTeacherAssignments(data, current, name));
		const avatars = { ...((settings[AVATARS_KEY] ?? {}) as Record<string, string>) };
		const oldKey = identityKey(current);
		const newKey = identityKey(name);
		if (oldKey !== newKey) {
			if (avatars[oldKey] && !avatars[newKey]) avatars[newKey] = avatars[oldKey];
			delete avatars[oldKey];
		}
		onChange(AVATARS_KEY, avatars);
		const legacy = { ...((settings[TEACHERS_KEY] ?? {}) as Record<string, string>) };
		for (const [course, teacher] of Object.entries(legacy)) {
			if (identityKey(teacher) === oldKey) legacy[course] = name;
		}
		onChange(TEACHERS_KEY, legacy);
	};
	const deleteTeacher = (name: string) => {
		onChange(
			TEACHER_DIRECTORY_KEY,
			readTeacherDirectory(settings[TEACHER_DIRECTORY_KEY], data).filter(
				(item) => identityKey(item) !== identityKey(name),
			),
		);
		onChange(SCHEDULE_KEY, updateTeacherAssignments(data, name));
		const avatars = { ...((settings[AVATARS_KEY] ?? {}) as Record<string, string>) };
		delete avatars[identityKey(name)];
		onChange(AVATARS_KEY, avatars);
		const legacy = { ...((settings[TEACHERS_KEY] ?? {}) as Record<string, string>) };
		for (const [course, teacher] of Object.entries(legacy)) {
			if (identityKey(teacher) === identityKey(name)) delete legacy[course];
		}
		onChange(TEACHERS_KEY, legacy);
	};
	return (
		<div className="grid gap-3">
			<PortraitGroup
				title={t("scheduleAssistant.portraits.teachers")}
				labels={teachers}
				imageKey={AVATARS_KEY}
				settings={settings}
				onChange={onChange}
				teacherManagement={{ add: addTeacher, rename: renameTeacher, remove: deleteTeacher }}
			/>
			<PortraitGroup
				title={t("scheduleAssistant.portraits.courses")}
				labels={courses}
				imageKey={LOGOS_KEY}
				settings={settings}
				onChange={onChange}
			/>
		</div>
	);
}

function PortraitGroup({
	title,
	labels,
	imageKey,
	settings,
	onChange,
	teacherManagement,
}: {
	title: string;
	labels: Map<string, string>;
	imageKey: string;
	settings: Record<string, unknown>;
	onChange: (key: string, value: unknown) => void;
	teacherManagement?: {
		add: (name: string) => void;
		rename: (current: string, replacement: string) => void;
		remove: (name: string) => void;
	};
}) {
	const t = useT();
	const [selected, setSelected] = useState("");
	const [newTeacher, setNewTeacher] = useState("");
	const [editedName, setEditedName] = useState("");
	const key = labels.has(selected) ? selected : (labels.keys().next().value ?? "");
	const label = labels.get(key) ?? "";
	const saved = (settings[imageKey] ?? {}) as Record<string, string>;
	const current = key && Object.hasOwn(saved, key) ? saved[key] : undefined;
	useEffect(() => setEditedName(label), [label]);
	return (
		<details className="rounded-xl bg-white/4 px-3 py-2">
			<summary className="cursor-pointer text-xs font-semibold">{title}</summary>
			<div className="mt-3 grid gap-2">
				{teacherManagement && (
					<div className="flex min-w-0 flex-wrap gap-2">
						<Input
							className="min-w-0 flex-1"
							value={newTeacher}
							maxLength={80}
							aria-label={t("scheduleAssistant.portraits.addTeacher")}
							placeholder={t("scheduleAssistant.portraits.addTeacher")}
							onChange={(event) => setNewTeacher(event.currentTarget.value)}
						/>
						<Button
							disabled={!newTeacher.trim()}
							onClick={() => {
								teacherManagement.add(newTeacher);
								setSelected(identityKey(newTeacher));
								setEditedName(newTeacher.trim());
								setNewTeacher("");
							}}
						>
							<PlusIcon size={14} />
							{t("scheduleAssistant.portraits.add")}
						</Button>
					</div>
				)}
				{key ? (
					<>
						<Select aria-label={title} value={key} onChange={(event) => setSelected(event.currentTarget.value)}>
							{[...labels].map(([id, name]) => (
								<option key={id} value={id}>
									{name}
								</option>
							))}
						</Select>
						{teacherManagement && (
							<div className="flex min-w-0 flex-wrap gap-2">
								<Input
									className="min-w-0 flex-1"
									value={editedName}
									maxLength={80}
									aria-label={t("scheduleAssistant.portraits.renameTeacher")}
									onChange={(event) => setEditedName(event.currentTarget.value)}
								/>
								<Button
									disabled={!editedName.trim() || editedName.trim() === label}
									onClick={() => {
										teacherManagement.rename(label, editedName);
										setSelected(identityKey(editedName));
									}}
								>
									<SaveIcon size={14} />
									{t("scheduleAssistant.portraits.rename")}
								</Button>
								<Button onClick={() => teacherManagement.remove(label)}>
									<Trash2Icon size={14} />
									{t("scheduleAssistant.portraits.deleteTeacher")}
								</Button>
							</div>
						)}
						<PortraitEditor
							key={key}
							current={current}
							onSave={(source) => {
								const next = { ...saved };
								if (source) Object.defineProperty(next, key, { value: source, enumerable: true, configurable: true });
								else delete next[key];
								onChange(imageKey, next);
							}}
						/>
					</>
				) : (
					<p className="text-xs text-text-dim">{t("scheduleAssistant.portraits.empty")}</p>
				)}
			</div>
		</details>
	);
}

function PortraitEditor({ current, onSave }: { current?: string; onSave: (source?: string) => void }) {
	const t = useT();
	const canvas = useRef<HTMLCanvasElement>(null);
	const dialog = useRef<HTMLDialogElement>(null);
	const fileInput = useRef<HTMLInputElement>(null);
	const request = useRef(0);
	const [image, setImage] = useState<ImageBitmap>();
	const [zoom, setZoom] = useState(1);
	const [x, setX] = useState(0);
	const [y, setY] = useState(0);
	const [failed, setFailed] = useState(false);
	const [loading, setLoading] = useState(false);
	useEffect(
		() => () => {
			request.current++;
		},
		[],
	);
	useEffect(() => () => image?.close(), [image]);
	useEffect(() => {
		const element = dialog.current;
		if (!element) return;
		if (image && !element.open) element.showModal();
		else if (!image && element.open) element.close();
	}, [image]);
	useEffect(() => {
		if (!image) return;
		const ctx = canvas.current?.getContext("2d");
		if (!ctx) return;
		const { size, left, top } = portraitCrop(image.width, image.height, zoom, x, y);
		ctx.clearRect(0, 0, outputSize, outputSize);
		ctx.drawImage(image, left, top, size, size, 0, 0, outputSize, outputSize);
	}, [image, zoom, x, y]);
	const load = async (file?: File) => {
		if (!file) return;
		const id = ++request.current;
		setFailed(false);
		setLoading(true);
		try {
			if (!isSupportedPortraitFile(file)) throw Error("image");
			const bitmap = await createImageBitmap(file);
			if (request.current !== id) return bitmap.close();
			if (!isSupportedPortraitDimensions(bitmap.width, bitmap.height)) {
				bitmap.close();
				throw Error("dimensions");
			}
			setImage(bitmap);
			setZoom(1);
			setX(0);
			setY(0);
		} catch {
			if (request.current === id) setFailed(true);
		} finally {
			if (request.current === id) setLoading(false);
		}
	};
	return (
		<div
			className="grid gap-2"
			onDragOver={(event) => event.preventDefault()}
			onDrop={(event) => {
				event.preventDefault();
				void load(event.dataTransfer.files[0]);
			}}
		>
			<div className="flex min-h-19 flex-wrap items-center gap-3">
				<div
					className="grid size-19 shrink-0 place-items-center overflow-hidden rounded-full bg-white/5 text-text-faint"
					role="img"
					aria-label={t("scheduleAssistant.portraits.preview")}
				>
					{current ? (
						<img src={current} className="size-full object-cover" alt="" draggable={false} />
					) : (
						<ImageIcon size={21} strokeWidth={1.5} aria-hidden="true" />
					)}
				</div>
				<Button className="w-36 justify-center" disabled={loading} onClick={() => fileInput.current?.click()}>
					{t(loading ? "scheduleAssistant.importLoading" : "scheduleAssistant.portraits.choose")}
				</Button>
				<input
					ref={fileInput}
					tabIndex={-1}
					className="hidden"
					type="file"
					accept=".png,.jpg,.jpeg,.webp"
					aria-label={t("scheduleAssistant.portraits.choose")}
					disabled={loading}
					onChange={(event) => {
						void load(event.currentTarget.files?.[0]);
						event.currentTarget.value = "";
					}}
				/>
				{current && (
					<Button
						onClick={() => {
							setImage(undefined);
							onSave();
						}}
					>
						{t("scheduleAssistant.portraits.reset")}
					</Button>
				)}
			</div>
			<dialog
				ref={dialog}
				aria-label={t("scheduleAssistant.portraits.crop")}
				className="m-auto max-h-[calc(100vh-24px)] w-[min(420px,calc(100vw-24px))] max-w-none overflow-y-auto rounded-2xl border border-hairline bg-card p-4 text-text shadow-2xl backdrop:bg-black/60"
				onCancel={() => setImage(undefined)}
			>
				{image && (
					<div className="grid gap-3">
						<h3 className="text-sm font-semibold">{t("scheduleAssistant.portraits.crop")}</h3>
						<canvas
							ref={canvas}
							width={outputSize}
							height={outputSize}
							className="mx-auto size-40 rounded-full"
							aria-label={t("scheduleAssistant.portraits.preview")}
						/>
						<div className="grid gap-1.5">
							{(
								[
									["zoom", 1, 4, zoom, setZoom],
									["horizontal", -1, 1, x, setX],
									["vertical", -1, 1, y, setY],
								] as const
							).map(([name, min, max, value, set]) => (
								<label key={name} className="grid grid-cols-[7rem_1fr] items-center gap-2 text-xs">
									{t(`scheduleAssistant.portraits.${name}`)}
									<input
										type="range"
										min={min}
										max={max}
										step={0.025}
										value={value}
										onChange={(event) => set(event.currentTarget.valueAsNumber)}
									/>
								</label>
							))}
						</div>
						<div className="flex justify-end gap-2">
							<Button onClick={() => setImage(undefined)}>{t("scheduleAssistant.cancel")}</Button>
							<Button
								variant="primary"
								onClick={() => {
									const source = canvas.current?.toDataURL("image/webp", 0.84);
									if (source?.startsWith("data:image/webp;base64,")) {
										onSave(source);
										setFailed(false);
										setImage(undefined);
									} else setFailed(true);
								}}
							>
								{t("scheduleAssistant.save")}
							</Button>
						</div>
					</div>
				)}
			</dialog>
			<p className="min-h-4 text-xs text-warn" role={failed ? "alert" : undefined}>
				{failed ? t("scheduleAssistant.portraits.error") : ""}
			</p>
		</div>
	);
}
