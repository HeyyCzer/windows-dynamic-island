import { useEffect, useRef, useState } from "react";
import { Button } from "../../../../components/ui/button";
import { Select } from "../../../../components/ui/form";
import { useT } from "../../../i18n";
import { AVATARS_KEY, courseKey, identityKey, LOGOS_KEY, type ScheduleData } from "./model";

const outputSize = 160;

export function portraitCrop(width: number, height: number, zoom: number, x: number, y: number) {
	const size = Math.min(width, height) / zoom;
	return { size, left: ((width - size) * (x + 1)) / 2, top: ((height - size) * (y + 1)) / 2 };
}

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
	const teachers = new Map(
		entries.flatMap(({ teacher }) => (teacher ? [[identityKey(teacher), teacher] as const] : [])),
	);
	const courses = new Map(
		entries.flatMap(({ kind, name }) =>
			name && kind !== "break" && kind !== "lunch" ? [[courseKey(name), name] as const] : [],
		),
	);
	return (
		<div className="grid gap-3">
			<PortraitGroup
				title={t("scheduleAssistant.portraits.teachers")}
				labels={teachers}
				imageKey={AVATARS_KEY}
				settings={settings}
				onChange={onChange}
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
}: {
	title: string;
	labels: Map<string, string>;
	imageKey: string;
	settings: Record<string, unknown>;
	onChange: (key: string, value: unknown) => void;
}) {
	const t = useT();
	const [selected, setSelected] = useState("");
	const key = labels.has(selected) ? selected : (labels.keys().next().value ?? "");
	const saved = (settings[imageKey] ?? {}) as Record<string, string>;
	const current = key && Object.hasOwn(saved, key) ? saved[key] : undefined;
	return (
		<details className="rounded-xl bg-white/4 px-3 py-2">
			<summary className="cursor-pointer text-xs font-semibold">{title}</summary>
			{key ? (
				<div className="mt-3 grid gap-2">
					<Select aria-label={title} value={key} onChange={(event) => setSelected(event.currentTarget.value)}>
						{[...labels].map(([id, name]) => (
							<option key={id} value={id}>
								{name}
							</option>
						))}
					</Select>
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
				</div>
			) : (
				<p className="mt-2 text-xs text-text-dim">{t("scheduleAssistant.portraits.empty")}</p>
			)}
		</details>
	);
}

function PortraitEditor({ current, onSave }: { current?: string; onSave: (source?: string) => void }) {
	const t = useT();
	const canvas = useRef<HTMLCanvasElement>(null);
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
			if (!/\.(png|jpe?g|webp)$/i.test(file.name) || file.size > 12_000_000) throw Error("image");
			const bitmap = await createImageBitmap(file);
			if (request.current !== id) return bitmap.close();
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
			<div className="flex flex-wrap items-center gap-3">
				{image ? (
					<canvas
						ref={canvas}
						width={outputSize}
						height={outputSize}
						className="size-19 rounded-full"
						aria-label={t("scheduleAssistant.portraits.preview")}
					/>
				) : (
					current && (
						<img
							src={current}
							className="size-19 rounded-full object-cover"
							alt={t("scheduleAssistant.portraits.preview")}
						/>
					)
				)}
				<label className="cursor-pointer rounded-lg bg-white/8 px-3 py-2 text-xs">
					{t(loading ? "scheduleAssistant.importLoading" : "scheduleAssistant.portraits.choose")}
					<input
						className="sr-only"
						type="file"
						accept=".png,.jpg,.jpeg,.webp"
						disabled={loading}
						onChange={(event) => {
							void load(event.currentTarget.files?.[0]);
							event.currentTarget.value = "";
						}}
					/>
				</label>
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
			{image && (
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
					<div className="flex gap-2">
						<Button onClick={() => setImage(undefined)}>{t("scheduleAssistant.cancel")}</Button>
						<Button
							variant="primary"
							onClick={() => {
								const source = canvas.current?.toDataURL("image/webp", 0.84);
								if (source?.startsWith("data:image/webp;base64,")) {
									onSave(source);
									setImage(undefined);
								} else setFailed(true);
							}}
						>
							{t("scheduleAssistant.save")}
						</Button>
					</div>
				</div>
			)}
			{failed && (
				<p className="text-xs text-warn" role="alert">
					{t("scheduleAssistant.portraits.error")}
				</p>
			)}
		</div>
	);
}
