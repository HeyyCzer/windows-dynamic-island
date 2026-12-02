import { ActivityIcon, Maximize2Icon, MoonIcon, RotateCcwIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type FittedGeo, fitGeometry, geometry, variantOf } from "../../components/island/geometry";
import { NotchEars } from "../../components/island/NotchEars";
import { Surface, surfaceTint } from "../../components/island/Surface";
import { NumberField } from "../../components/ui/form";
import { useAppearance } from "../../core/appearance";
import { useT } from "../../core/i18n";
import {
	type IslandSizeMode,
	type IslandStyle,
	islandSizeSettings,
	type NumberSettingDef,
	readIslandSize,
	readNumberSetting,
	setSetting,
	topMarginSetting,
} from "../../core/settings";
import type { IslandMode } from "../../core/types";

type PreviewState = "idle" | "compact" | "expanded";
type SizeMode = Exclude<IslandSizeMode, "collapsed"> | "collapsed";

const states: { id: PreviewState; mode: SizeMode; icon: typeof MoonIcon }[] = [
	{ id: "idle", mode: "idle", icon: MoonIcon },
	{ id: "compact", mode: "collapsed", icon: ActivityIcon },
	{ id: "expanded", mode: "expanded", icon: Maximize2Icon },
];

const styles: { id: IslandStyle; label: "dynamicIsland" | "notch" }[] = [
	{ id: "windows", label: "dynamicIsland" },
	{ id: "dynamic", label: "notch" },
];

export function IslandSizeEditor({ values }: { values: Record<string, unknown> }) {
	const t = useT();
	const baseLook = useAppearance();
	const [style, setStyle] = useState<IslandStyle>(baseLook.style);
	const [previewState, setPreviewState] = useState<PreviewState>("compact");
	const currentState = states.find((item) => item.id === previewState) ?? states[1];
	const size = readIslandSize(values, style, currentState.mode);
	const look = { ...baseLook, style };
	const variant = variantOf(look);
	const screen = window.screen;
	const maxWidth = Math.max(1, (screen.availWidth || window.innerWidth) - 24);
	const maxHeight = Math.max(1, screen.availHeight || window.innerHeight);
	const topMargin = readNumberSetting(values, topMarginSetting(style));
	const effectiveTop = Math.min(variant.top + topMargin, Math.max(0, maxHeight - 64));

	const mode: IslandMode = currentState.id;
	const previewGeometry = fitGeometry(geometry(variant, look, mode, variant.expanded, undefined), {
		widthPercent: size.width,
		heightPercent: size.height,
		maxWidth,
		maxHeight: maxHeight - effectiveTop,
		attachedNotch: style === "dynamic",
	});

	const resetSize = (targetStyle: IslandStyle, targetMode: SizeMode) => {
		const target = islandSizeSettings(targetStyle, targetMode);
		setSetting(target.width, target.width.default);
		setSetting(target.height, target.height.default);
	};

	const resetAll = () => {
		for (const targetStyle of ["windows", "dynamic"] as const) {
			for (const state of states) resetSize(targetStyle, state.mode);
		}
	};

	return (
		<section className="rounded-2xl bg-[var(--settings-surface)] px-4.5 py-4 shadow-[inset_0_0_0_1px_var(--hairline)]">
			<div className="mb-3 flex flex-wrap items-start justify-between gap-3">
				<div className="min-w-0">
					<h2 className="text-[14px] font-semibold text-text">{t("settings.sizeEditor.title")}</h2>
					<p className="mt-1 text-[12px] text-text-dim">{t("settings.sizeEditor.description")}</p>
				</div>
				<button
					type="button"
					onClick={resetAll}
					className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--settings-control)] px-2.5 text-[11px] font-medium text-text-dim transition-colors hover:text-text"
				>
					<RotateCcwIcon size={13} />
					{t("settings.sizeEditor.restoreAll")}
				</button>
			</div>

			<div className="mb-3 flex flex-wrap items-center justify-between gap-2">
				<fieldset className="m-0 flex min-w-0 rounded-xl border-0 bg-[var(--settings-control)] p-1">
					<legend className="sr-only">{t("settings.sizeEditor.appearance")}</legend>
					{styles.map((option) => (
						<button
							key={option.id}
							type="button"
							aria-pressed={style === option.id}
							onClick={() => setStyle(option.id)}
							className={`rounded-lg px-3 py-1.5 text-[11px] font-medium transition-colors ${
								style === option.id
									? "bg-[var(--settings-surface-raised)] text-text shadow-sm"
									: "text-text-dim hover:text-text"
							}`}
						>
							{t(`settings.sizeEditor.${option.label}`)}
						</button>
					))}
				</fieldset>
				<fieldset className="m-0 flex min-w-0 rounded-xl border-0 bg-[var(--settings-control)] p-1">
					<legend className="sr-only">{t("settings.sizeEditor.previewState")}</legend>
					{states.map((state) => {
						const Icon = state.icon;
						return (
							<button
								key={state.id}
								type="button"
								aria-pressed={previewState === state.id}
								onClick={() => setPreviewState(state.id)}
								className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
									previewState === state.id
										? "bg-[var(--settings-surface-raised)] text-text shadow-sm"
										: "text-text-dim hover:text-text"
								}`}
							>
								<Icon size={13} />
								{t(`settings.sizeEditor.state.${state.id}`)}
							</button>
						);
					})}
				</fieldset>
			</div>

			<LiveIslandPreview geometry={previewGeometry} style={style} look={look} mode={previewState} />

			<div className="mt-4 grid grid-cols-1 gap-2.5 lg:grid-cols-3">
				{states.map((state) => {
					const stateDefs = islandSizeSettings(style, state.mode);
					const stateSize = readIslandSize(values, style, state.mode);
					const stateGeo = fitGeometry(geometry(variant, look, state.id, variant.expanded, undefined), {
						widthPercent: stateSize.width,
						heightPercent: stateSize.height,
						maxWidth,
						maxHeight: maxHeight - effectiveTop,
						attachedNotch: style === "dynamic",
					});
					return (
						<article
							key={state.id}
							className={`min-w-0 rounded-xl bg-[var(--settings-surface-raised)] p-3 transition-shadow ${
								previewState === state.id
									? "shadow-[inset_0_0_0_1px_var(--accent)]"
									: "shadow-[inset_0_0_0_1px_var(--hairline)]"
							}`}
						>
							<div className="mb-2 flex items-center justify-between gap-2">
								<div className="flex min-w-0 items-center gap-2">
									<div className="grid size-7 shrink-0 place-items-center rounded-lg bg-[var(--settings-control)] text-accent">
										<state.icon size={14} />
									</div>
									<div className="min-w-0">
										<h3 className="truncate text-[12px] font-semibold text-text">
											{t(`settings.sizeEditor.state.${state.id}`)}
										</h3>
										<p className="truncate text-[10px] text-text-dim">
											{t(`settings.sizeEditor.state.${state.id}Desc`)}
										</p>
									</div>
								</div>
								<button
									type="button"
									title={t("settings.sizeEditor.restoreOne")}
									aria-label={t("settings.sizeEditor.restoreOne")}
									onClick={() => {
										setPreviewState(state.id);
										resetSize(style, state.mode);
									}}
									className="grid size-7 shrink-0 place-items-center rounded-lg text-text-faint transition-colors hover:bg-[var(--settings-hover)] hover:text-text"
								>
									<RotateCcwIcon size={13} />
								</button>
							</div>

							<div className="mb-2 flex h-13 items-center justify-center overflow-hidden rounded-lg bg-[var(--settings-window)]">
								<IslandShape
									geometry={stateGeo}
									look={look}
									style={style}
									mode={state.id}
									scale={Math.min(0.19, 150 / stateGeo.width, 42 / stateGeo.height)}
								/>
							</div>

							<div className="space-y-2.5">
								<PercentControl
									def={stateDefs.width}
									value={stateSize.width}
									label={t("settings.sizeEditor.width")}
									onEdit={() => setPreviewState(state.id)}
								/>
								<PercentControl
									def={stateDefs.height}
									value={stateSize.height}
									label={t("settings.sizeEditor.height")}
									onEdit={() => setPreviewState(state.id)}
								/>
							</div>
						</article>
					);
				})}
			</div>
		</section>
	);
}

function LiveIslandPreview({
	geometry: fitted,
	style,
	look,
	mode,
}: {
	geometry: FittedGeo;
	style: IslandStyle;
	look: ReturnType<typeof useAppearance>;
	mode: PreviewState;
}) {
	const t = useT();
	const frame = useRef<HTMLDivElement>(null);
	const [frameSize, setFrameSize] = useState({ width: 560, height: 154 });
	const attachedNotch = style === "dynamic";
	useEffect(() => {
		const element = frame.current;
		if (!element) return;
		const update = () => setFrameSize({ width: element.clientWidth, height: element.clientHeight });
		update();
		const observer = new ResizeObserver(update);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);
	const scale = Math.max(
		0.001,
		Math.min(
			0.56,
			(frameSize.width - 28) / fitted.width,
			(frameSize.height - (attachedNotch ? 6 : 20)) / fitted.height,
		),
	);
	const width = fitted.width * scale;
	const height = fitted.height * scale;
	return (
		<div
			ref={frame}
			className="relative h-38 w-full overflow-hidden rounded-xl bg-[var(--settings-window)] shadow-[inset_0_0_0_1px_var(--settings-divider)]"
			role="img"
			aria-label={t("settings.sizeEditor.previewAlt", {
				state: t(`settings.sizeEditor.state.${mode}`),
				width: Math.round(fitted.width),
				height: Math.round(fitted.height),
			})}
		>
			<div
				className="absolute right-2 bottom-2 left-2 flex items-center justify-between text-[9px] text-text-faint"
				aria-hidden="true"
			>
				<span>{t(`settings.sizeEditor.state.${mode}`)}</span>
				<span className="font-mono tabular-nums">
					{Math.round(fitted.width)} × {Math.round(fitted.height)} px
				</span>
			</div>
			<IslandShape
				geometry={fitted}
				look={look}
				style={style}
				mode={mode}
				scale={scale}
				visualWidth={width}
				visualHeight={height}
			/>
		</div>
	);
}

function IslandShape({
	geometry: fitted,
	look,
	style,
	mode,
	scale,
	visualWidth = fitted.width * scale,
	visualHeight = fitted.height * scale,
}: {
	geometry: FittedGeo;
	look: ReturnType<typeof useAppearance>;
	style: IslandStyle;
	mode: PreviewState;
	scale: number;
	visualWidth?: number;
	visualHeight?: number;
}) {
	const attachedNotch = style === "dynamic";
	const big = mode === "expanded";
	const transition = { type: "spring" as const, stiffness: 380, damping: 32, mass: 0.9 };
	const shapeStyle = {
		width: fitted.width,
		height: fitted.height,
		top: attachedNotch ? 0 : "50%",
		left: "50%",
		transform: attachedNotch ? `translateX(-50%) scale(${scale})` : `translate(-50%, -50%) scale(${scale})`,
		transformOrigin: attachedNotch ? "top center" : "center",
	};
	return (
		<div className="relative mx-auto" style={{ width: visualWidth, height: visualHeight }} aria-hidden="true">
			<div className="absolute" style={shapeStyle}>
				{attachedNotch && <NotchEars {...fitted} tint={surfaceTint(look.blurEffect)} transition={transition} />}
				<Surface
					g={fitted}
					big={big}
					attachedNotch={attachedNotch}
					look={look}
					transition={transition}
					contentKey={`size-preview:${mode}`}
					rim={null}
				>
					{null}
				</Surface>
			</div>
		</div>
	);
}

function PercentControl({
	def,
	value,
	label,
	onEdit,
}: {
	def: NumberSettingDef;
	value: number;
	label: string;
	onEdit: () => void;
}) {
	const [draft, setDraft] = useState(String(value));
	useEffect(() => setDraft(String(value)), [value]);
	const step = def.step ?? 1;
	const sliderMax = Math.max(200, Math.ceil((value + 100) / 100) * 100);
	const change = (raw: string) => {
		setDraft(raw);
		const next = Number.parseFloat(raw);
		if (Number.isFinite(next) && next >= def.min && (def.max === undefined || next <= def.max)) setSetting(def, next);
	};
	const commit = () => {
		const next = Number.parseFloat(draft);
		if (!Number.isFinite(next) || next < def.min || (def.max !== undefined && next > def.max)) {
			setDraft(String(value));
			return;
		}
		const rounded = Number((Math.round(next / step) * step).toFixed(2));
		setDraft(String(rounded));
		if (rounded !== value) setSetting(def, rounded);
	};
	return (
		<div className="min-w-0">
			<div className="mb-1 flex items-center justify-between gap-2">
				<label className="truncate text-[10px] font-medium text-text-dim" htmlFor={def.key}>
					{label}
				</label>
				<NumberField
					id={def.key}
					unit="%"
					min={def.min}
					max={def.max}
					step={step}
					value={draft}
					onFocus={onEdit}
					onChange={(event) => change(event.target.value)}
					onBlur={commit}
					onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
				/>
			</div>
			<input
				type="range"
				min={def.min}
				max={sliderMax}
				step={step}
				value={Math.min(value, sliderMax)}
				aria-label={label}
				aria-valuetext={`${value}%`}
				onFocus={onEdit}
				onChange={(event) => {
					onEdit();
					setSetting(def, Number(event.target.value));
				}}
				className="h-1.5 w-full cursor-pointer accent-accent"
			/>
		</div>
	);
}
