import { RimRing } from "../../components/island/Rim";
import { Block, Card, Desc, Row } from "../../components/ui/card";
import { Segmented } from "../../components/ui/form";
import {
	BORDER_PRESETS,
	borderColors,
	PALETTE,
	rimBackground,
	swatchBackground,
	THICKNESSES,
} from "../../core/appearance";
import { cn } from "../../core/cn";
import { useT } from "../../core/i18n";
import { macAppearanceEnabled } from "../../core/plugins/appearancePlugin";
import { useInstalledPlugins } from "../../core/plugins/registry";
import {
	appearanceSettings,
	ISLAND_HIDDEN_KEY,
	type IslandStyle,
	readSetting,
	type SettingsInterfaceStyle,
	type SettingsTheme,
	setSetting,
} from "../../core/settings";
import { Title } from "../components/Heading";
import { Toggle, ToggleRow } from "../components/Toggle";

const STYLES: {
	id: IslandStyle;
	name: "appearance.style.dynamic" | "appearance.style.windows";
	desc: "appearance.style.dynamicDesc" | "appearance.style.windowsDesc";
}[] = [
	{ id: "dynamic", name: "appearance.style.dynamic", desc: "appearance.style.dynamicDesc" },
	{ id: "windows", name: "appearance.style.windows", desc: "appearance.style.windowsDesc" },
];

/** Look of the island: the visual style and, for Windows Island, its rim. */
export function AppearancePage({ values }: { values: Record<string, unknown> }) {
	const t = useT();
	const style = readSetting(values, appearanceSettings.style);
	const border = readSetting(values, appearanceSettings.border);
	const custom = readSetting(values, appearanceSettings.customColors);
	const thickness = readSetting(values, appearanceSettings.thickness);
	const rim = borderColors(border, custom);
	const windows = style === "windows";
	const macCompact = macAppearanceEnabled(useInstalledPlugins());
	const hidden = values[ISLAND_HIDDEN_KEY] === true;
	const interfaceStyle = readSetting(values, appearanceSettings.settingsInterface);
	const settingsTheme = readSetting(values, appearanceSettings.settingsTheme);

	return (
		<>
			<Title>{t("appearance.title")}</Title>
			<Card collapsible={false}>
				<Block>
					<Row label={t("appearance.settingsInterface.label")} desc={t("appearance.settingsInterface.desc")} />
					{interfaceStyle === "modern" ? (
						<div className="grid grid-cols-2 gap-2.5">
							<SettingsStyleChoice
								value="classic"
								selected={false}
								label={t("appearance.settingsInterface.classic")}
								onClick={() => setSetting(appearanceSettings.settingsInterface, "classic")}
							/>
							<SettingsStyleChoice
								value="modern"
								selected={interfaceStyle === "modern"}
								label={t("appearance.settingsInterface.modern")}
								onClick={() => setSetting(appearanceSettings.settingsInterface, "modern")}
							/>
						</div>
					) : (
						<Segmented
							value={interfaceStyle}
							options={[
								{ value: "classic", label: t("appearance.settingsInterface.classic") },
								{ value: "modern", label: t("appearance.settingsInterface.modern") },
							]}
							onChange={(value) => setSetting(appearanceSettings.settingsInterface, value as SettingsInterfaceStyle)}
						/>
					)}
				</Block>
				<Row label={t("appearance.settingsTheme.label")} desc={t("appearance.settingsTheme.desc")}>
					{interfaceStyle === "modern" ? (
						<div className="grid grid-cols-2 gap-2.5">
							<ThemeChoice
								value="dark"
								selected={settingsTheme === "dark"}
								label={t("appearance.settingsTheme.dark")}
								onClick={() => setSetting(appearanceSettings.settingsTheme, "dark")}
							/>
							<ThemeChoice
								value="light"
								selected={settingsTheme === "light"}
								label={t("appearance.settingsTheme.light")}
								onClick={() => setSetting(appearanceSettings.settingsTheme, "light")}
							/>
						</div>
					) : (
						<Segmented
							value={settingsTheme}
							options={[
								{ value: "dark", label: t("appearance.settingsTheme.dark") },
								{ value: "light", label: t("appearance.settingsTheme.light") },
							]}
							onChange={(value) => setSetting(appearanceSettings.settingsTheme, value as SettingsTheme)}
						/>
					)}
				</Row>
			</Card>

			<Card heading={t("appearance.style.label")} collapsible>
				<Block>
					<Row label={t("appearance.style.label")} desc={t("appearance.style.desc")} />
					<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
						{STYLES.map((s) => (
							<button
								type="button"
								key={s.id}
								className={cn(
									"flex w-full min-w-0 flex-col gap-1 whitespace-normal rounded-xl bg-white/3 px-2.5 pt-2.5 pb-3 text-left shadow-[inset_0_0_0_1px_var(--hairline)] transition-[box-shadow,background] duration-200 hover:bg-white/5",
									style === s.id && "shadow-[inset_0_0_0_2px_var(--accent)]",
								)}
								onClick={() => setSetting(appearanceSettings.style, s.id)}
							>
								<StylePreview style={s.id} rim={rim} />
								<span className="mt-1.5 w-full min-w-0 text-[13.5px] font-[650]">{t(s.name)}</span>
								<Desc className="block w-full min-w-0 whitespace-normal break-words">{t(s.desc)}</Desc>
							</button>
						))}
					</div>
				</Block>
			</Card>

			<Card heading={t("appearance.border.label")} collapsible>
				<Block>
					<Row label={t("appearance.border.label")} desc={t("appearance.border.desc")}>
						<span className="text-[13px] text-text-dim">
							{border === "custom"
								? t("appearance.preset.custom")
								: t(BORDER_PRESETS.find((p) => p.id === border)?.name ?? "appearance.preset.none")}
						</span>
					</Row>
					<div className="flex flex-wrap gap-1.5">
						{BORDER_PRESETS.map((p) => (
							<Swatch
								key={p.id}
								fill={swatchBackground(p.colors)}
								outlined={!p.colors.length}
								title={t(p.name)}
								selected={border === p.id}
								onPick={() => setSetting(appearanceSettings.border, p.id)}
							/>
						))}
						<Swatch
							fill={swatchBackground(custom)}
							title={t("appearance.preset.custom")}
							selected={border === "custom"}
							onPick={() => setSetting(appearanceSettings.border, "custom")}
							edit
						/>
					</div>
					{border === "custom" &&
						[0, 1].map((index) => (
							<div key={index} className="flex flex-col gap-1">
								<Desc>{t(index ? "appearance.custom.end" : "appearance.custom.start")}</Desc>
								<div className="flex flex-wrap gap-1.5">
									{PALETTE.map((color) => (
										<Swatch
											key={color}
											small
											fill={color}
											title={color}
											selected={custom[index]?.toLowerCase() === color.toLowerCase()}
											onPick={() => {
												const next = [custom[0] ?? PALETTE[7], custom[1] ?? PALETTE[4]];
												next[index] = color;
												setSetting(appearanceSettings.customColors, next);
											}}
										/>
									))}
									<input
										type="color"
										aria-label={t(index ? "appearance.custom.end" : "appearance.custom.start")}
										value={custom[index] ?? (index ? PALETTE[4] : PALETTE[7])}
										title={t(index ? "appearance.custom.end" : "appearance.custom.start")}
										className="size-8 cursor-pointer rounded-full border border-white/10 bg-transparent p-0.5"
										onChange={(event) => {
											const next = [custom[0] ?? PALETTE[7], custom[1] ?? PALETTE[4]];
											next[index] = event.target.value;
											setSetting(appearanceSettings.customColors, next);
										}}
									/>
								</div>
							</div>
						))}
				</Block>

				<Row
					label={t("appearance.thickness.label")}
					disabled={!rim.length}
					className="flex-wrap gap-x-4 gap-y-2 [&>span:first-child]:flex-[1_1_16rem]"
				>
					<Segmented
						className="max-w-full flex-wrap"
						options={THICKNESSES.map((n) => ({ value: n, label: t(`appearance.thickness.${n}`) }))}
						value={thickness}
						disabled={!rim.length}
						onChange={(n) => setSetting(appearanceSettings.thickness, n)}
					/>
				</Row>
				<ToggleRow def={appearanceSettings.animate} value={readSetting(values, appearanceSettings.animate)} />
				<ToggleRow def={appearanceSettings.glow} value={readSetting(values, appearanceSettings.glow)} />
				<ToggleRow def={appearanceSettings.idleClock} value={readSetting(values, appearanceSettings.idleClock)} />
				<Row
					label={t("appearance.tabsPosition.label")}
					desc={windows || macCompact ? t("appearance.tabsPosition.desc") : t("appearance.windowsOnly")}
					className="flex-wrap gap-x-4 gap-y-2 [&>span:first-child]:flex-[1_1_16rem]"
				>
					<Segmented
						className="max-w-full flex-wrap"
						options={[
							{ value: "top", label: t("appearance.tabsPosition.top") },
							{ value: "bottom", label: t("appearance.tabsPosition.bottom") },
						]}
						value={readSetting(values, appearanceSettings.tabsPosition)}
						disabled={!windows && !macCompact}
						onChange={(value) => setSetting(appearanceSettings.tabsPosition, value)}
					/>
				</Row>
			</Card>

			<Card heading={t("appearance.hide.label")} collapsible>
				<Row as="label" label={t("appearance.hide.label")} desc={t("appearance.hide.desc")}>
					<Toggle checked={hidden} onChange={(v) => setSetting(ISLAND_HIDDEN_KEY, v)} />
				</Row>
			</Card>
		</>
	);
}

function SettingsStyleChoice({
	value,
	selected,
	label,
	onClick,
}: {
	value: SettingsInterfaceStyle;
	selected: boolean;
	label: string;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			aria-pressed={selected}
			onClick={onClick}
			className={cn(
				"rounded-xl border p-2 text-left transition",
				selected ? "border-accent bg-accent/10" : "border-hairline bg-card hover:bg-card/80",
			)}
		>
			<div
				className={cn(
					"mb-2 flex h-14 gap-1.5 overflow-hidden rounded-lg p-1.5",
					value === "modern" ? "bg-[#f3f4f7]" : "bg-[#121217]",
				)}
			>
				<div className={cn("w-1/4 rounded-md", value === "modern" ? "bg-[#eaeaf0]" : "bg-[#0c0c10]")} />
				<div className="flex flex-1 flex-col gap-1.5 p-1">
					<div className={cn("h-2 w-1/2 rounded-full", value === "modern" ? "bg-[#b6b8c2]" : "bg-white/20")} />
					<div className={cn("flex-1 rounded-md", value === "modern" ? "bg-white" : "bg-white/6")} />
				</div>
			</div>
			<span className="text-[12px] font-semibold">{label}</span>
		</button>
	);
}

function ThemeChoice({
	value,
	selected,
	label,
	onClick,
}: {
	value: SettingsTheme;
	selected: boolean;
	label: string;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			aria-pressed={selected}
			onClick={onClick}
			className={cn(
				"rounded-xl border p-2 text-left transition",
				selected ? "border-accent bg-accent/10" : "border-hairline bg-card hover:bg-card/80",
			)}
		>
			<div
				className={cn(
					"mb-2 flex h-14 flex-col gap-1.5 overflow-hidden rounded-lg p-2",
					value === "dark" ? "bg-[#111216]" : "bg-[#f3f4f7]",
				)}
			>
				<div className={cn("h-2 w-2/5 rounded-full", value === "dark" ? "bg-white/60" : "bg-[#717582]/60")} />
				<div className={cn("flex-1 rounded-md", value === "dark" ? "bg-[#1e1f24]" : "bg-white")} />
			</div>
			<span className="text-[12px] font-semibold">{label}</span>
		</button>
	);
}

/** A miniature of each look. */
function StylePreview({ style, rim }: { style: IslandStyle; rim: string[] }) {
	const background = rimBackground(rim);
	return (
		<div className="relative h-18.5 overflow-hidden rounded-lg bg-[radial-gradient(120%_120%_at_80%_100%,#3b3a6b_0%,#16162a_60%,#0d0d17_100%)]">
			<div
				className={cn(
					"absolute left-1/2 grid h-5.5 -translate-x-1/2 place-items-center bg-black",
					style === "dynamic"
						? "top-0 w-23 rounded-b-xl before:absolute before:top-0 before:right-full before:size-2 before:bg-[radial-gradient(circle_at_0_100%,transparent_70%,#000_71%)] after:absolute after:top-0 after:left-full after:size-2 after:bg-[radial-gradient(circle_at_100%_100%,transparent_70%,#000_71%)]"
						: "top-2 w-20 rounded-[11px]",
				)}
			>
				<RimRing background={background} width={1.5} openTop={style === "dynamic"} />
				{style === "windows" && <span className="text-[9.5px] font-[650] text-white">9:41</span>}
			</div>
		</div>
	);
}

function Swatch({
	fill,
	title,
	selected,
	onPick,
	outlined,
	small,
	edit,
}: {
	fill: string;
	title: string;
	selected: boolean;
	onPick: () => void;
	outlined?: boolean;
	small?: boolean;
	edit?: boolean;
}) {
	return (
		<button
			type="button"
			className={cn(
				"grid size-8 place-items-center rounded-full shadow-[inset_0_0_0_2px_transparent] transition-shadow duration-150 hover:shadow-[inset_0_0_0_2px_rgba(255,255,255,0.35)]",
				small && "size-6",
				selected && "shadow-[inset_0_0_0_2px_#fff] hover:shadow-[inset_0_0_0_2px_#fff]",
			)}
			title={title}
			aria-pressed={selected}
			onClick={onPick}
		>
			<span
				className={cn(
					"grid size-[calc(100%-8px)] place-items-center rounded-full text-[11px] text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]",
					outlined && "shadow-[inset_0_0_0_1px_rgba(255,255,255,0.35)]",
				)}
				style={{ background: fill }}
			>
				{edit && "✎"}
			</span>
		</button>
	);
}
