import { Volume1Icon, Volume2Icon, VolumeIcon, VolumeXIcon } from "lucide-react";
import { useState } from "react";
import { cn } from "../../core/cn";
import { useT } from "../../core/i18n";
import { type SettingDef, setSetting, useSetting } from "../../core/settings";

const KEY_STEP = 5;

/** A sound's volume in percent (0–100), with the backend reading the same key. */
export const soundVolume = (key: string, label: SettingDef["label"]): SettingDef<number> => ({
	key,
	label,
	default: 100,
});

/**
 * A small volume slider for one of the app's sounds. Plays the sound at the new
 * level when let go, and when its speaker is clicked.
 */
export function SoundVolume({
	def,
	onPreview,
	className,
}: {
	def: SettingDef<number>;
	/** Plays the sound at `volume` percent. */
	onPreview: (volume: number) => void;
	className?: string;
}) {
	const t = useT();
	const saved = useSetting(def);
	// The level while dragging, saved once let go.
	const [dragging, setDragging] = useState<number | null>(null);
	const shown = dragging ?? saved;

	const clamp = (v: number) => Math.round(Math.min(100, Math.max(0, v)));
	const commit = (v: number) => {
		setDragging(null);
		if (v !== saved) setSetting(def, v);
		onPreview(v);
	};
	const fromPointer = (e: React.PointerEvent<HTMLDivElement>) => {
		const r = e.currentTarget.getBoundingClientRect();
		return clamp(((e.clientX - r.left) / r.width) * 100);
	};

	const Icon = shown === 0 ? VolumeXIcon : shown < 34 ? VolumeIcon : shown < 67 ? Volume1Icon : Volume2Icon;
	return (
		<div
			className={cn("flex h-6.5 flex-none items-center gap-1.5 rounded-[13px] bg-white/6 pr-2.5 pl-1", className)}
			onClick={(e) => e.preventDefault()}
		>
			<button
				type="button"
				className="grid size-4.5 place-items-center text-text-dim transition-[color,transform] duration-200 hover:text-text active:scale-88"
				title={t("claude.sound.test")}
				onClick={() => onPreview(shown)}
			>
				<Icon size={13} />
			</button>
			<div
				className="group/track flex h-full w-20 cursor-pointer touch-none items-center outline-none"
				role="slider"
				tabIndex={0}
				aria-label={t("settings.soundVolume")}
				aria-valuemin={0}
				aria-valuemax={100}
				aria-valuenow={shown}
				onPointerDown={(e) => {
					e.currentTarget.setPointerCapture(e.pointerId);
					setDragging(fromPointer(e));
				}}
				onPointerMove={(e) => {
					if (e.currentTarget.hasPointerCapture(e.pointerId)) setDragging(fromPointer(e));
				}}
				onPointerUp={(e) => commit(fromPointer(e))}
				onKeyDown={(e) => {
					const step = { ArrowRight: KEY_STEP, ArrowUp: KEY_STEP, ArrowLeft: -KEY_STEP, ArrowDown: -KEY_STEP }[e.key];
					if (step === undefined) return;
					e.preventDefault();
					setDragging(clamp(shown + step));
				}}
				onKeyUp={() => dragging !== null && commit(dragging)}
			>
				<div className="relative h-1 flex-1 overflow-hidden rounded-full bg-white/16 transition-[height] duration-200 ease-[ease] group-hover/track:h-1.5 group-focus-visible/track:h-1.5">
					<div
						className="absolute inset-0 origin-left rounded-[inherit] bg-white transition-transform duration-120 ease-out"
						style={{ transform: `scaleX(${shown / 100})` }}
					/>
				</div>
			</div>
			<span className="w-7.5 text-right text-[11.5px] text-text-dim tabular-nums">{shown}%</span>
		</div>
	);
}
