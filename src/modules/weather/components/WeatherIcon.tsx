import { type ReactNode, useId } from "react";
import { type Sky, skyOf } from "../sky";

/**
 * Filled weather glyphs: clouds in a white to cool grey gradient, a warm sun,
 * a pale moon, blue drops. Drawn on a 64×64 grid.
 */

/** The cloud every glyph shares: three lobes on a flat base. */
const CLOUD = "M19 48A11 11 0 0 1 17.8 26.1A15 15 0 0 1 46.2 22.4A13 13 0 0 1 46 48Z";
const MOON = "M38 10A21 21 0 1 0 54 42A17 17 0 1 1 38 10Z";
/** A raindrop with its tip at the origin. */
const DROP = "M0 0C2.6 3.6 4 6 4 7.8A4 4 0 0 1-4 7.8C-4 6-2.6 3.6 0 0Z";
const BOLT = "M35 41L26 54H32.5L29 63L41 48.5H34.5L38 41Z";

function Sun({ fill, cx, cy, r }: { fill: string; cx: number; cy: number; r: number }) {
	const rays = Array.from({ length: 8 }, (_, i) => i * 45);
	return (
		<g>
			{rays.map((a) => (
				<rect
					key={a}
					x={cx - r * 0.13}
					y={cy - r * 1.75}
					width={r * 0.26}
					height={r * 0.5}
					rx={r * 0.13}
					fill={fill}
					transform={`rotate(${a} ${cx} ${cy})`}
				/>
			))}
			<circle cx={cx} cy={cy} r={r} fill={fill} />
		</g>
	);
}

/** The sky for a WMO code; sun or moon by the time of day. */
export function WeatherIcon({ code, isDay, size = 16 }: { code: number; isDay: boolean; size?: number }) {
	const id = useId().replace(/:/g, "");
	const g = {
		cloud: `${id}c`,
		back: `${id}b`,
		sun: `${id}s`,
		moon: `${id}m`,
		drop: `${id}d`,
		bolt: `${id}l`,
	};
	const sky = skyOf(code);
	return (
		<svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className="flex-none overflow-visible">
			<defs>
				<linearGradient id={g.cloud} x1="0" y1="0" x2="0" y2="1">
					<stop offset="0" stopColor="#ffffff" />
					<stop offset="1" stopColor="#c3ccd8" />
				</linearGradient>
				<linearGradient id={g.back} x1="0" y1="0" x2="0" y2="1">
					<stop offset="0" stopColor="#d9dfe8" />
					<stop offset="1" stopColor="#8f9aab" />
				</linearGradient>
				<radialGradient id={g.sun} cx="0.35" cy="0.3" r="0.8">
					<stop offset="0" stopColor="#ffe48a" />
					<stop offset="1" stopColor="#ffa41b" />
				</radialGradient>
				<linearGradient id={g.moon} x1="0" y1="0" x2="1" y2="1">
					<stop offset="0" stopColor="#f5f3ff" />
					<stop offset="1" stopColor="#b9b4e6" />
				</linearGradient>
				<linearGradient id={g.drop} x1="0" y1="0" x2="0" y2="1">
					<stop offset="0" stopColor="#9bdcff" />
					<stop offset="1" stopColor="#3b8cf6" />
				</linearGradient>
				<linearGradient id={g.bolt} x1="0" y1="0" x2="0" y2="1">
					<stop offset="0" stopColor="#ffe066" />
					<stop offset="1" stopColor="#ffab00" />
				</linearGradient>
			</defs>
			{glyph(sky, isDay, g)}
		</svg>
	);
}

type Fills = Record<"cloud" | "back" | "sun" | "moon" | "drop" | "bolt", string>;

function glyph(sky: Sky, isDay: boolean, g: Fills): ReactNode {
	const url = (k: keyof Fills) => `url(#${g[k]})`;
	const cloud = (transform?: string) => <path d={CLOUD} fill={url("cloud")} transform={transform} />;
	/** Raised a little, to leave room under it for rain, snow or fog. */
	const high = "translate(0 -7)";
	switch (sky) {
		case "clear":
			return isDay ? <Sun fill={url("sun")} cx={32} cy={32} r={13} /> : <path d={MOON} fill={url("moon")} />;
		case "partly":
			return (
				<>
					{isDay ? (
						<Sun fill={url("sun")} cx={23} cy={22} r={9.5} />
					) : (
						<path d={MOON} fill={url("moon")} transform="translate(2 1) scale(0.62)" />
					)}
					{cloud("translate(10 12) scale(0.84)")}
				</>
			);
		case "cloudy":
			return (
				<>
					<path d={CLOUD} fill={url("back")} transform="translate(17 2) scale(0.72)" />
					{cloud("translate(-2 6)")}
				</>
			);
		case "fog":
			return (
				<>
					{cloud(high)}
					<rect x="12" y="47" width="40" height="4.5" rx="2.25" fill="#cfd6e0" />
					<rect x="18" y="55" width="30" height="4.5" rx="2.25" fill="#a9b3c1" />
				</>
			);
		case "drizzle":
			return (
				<>
					{cloud(high)}
					{[24, 40].map((x) => (
						<path key={x} d={DROP} fill={url("drop")} transform={`translate(${x} 47) scale(0.8)`} />
					))}
				</>
			);
		case "rain":
			return (
				<>
					{cloud(high)}
					{[
						[21, 46],
						[32, 51],
						[43, 46],
					].map(([x, y]) => (
						<path key={x} d={DROP} fill={url("drop")} transform={`translate(${x} ${y})`} />
					))}
				</>
			);
		case "snow":
			return (
				<>
					{cloud(high)}
					{[
						[21, 50],
						[32, 56],
						[43, 50],
					].map(([x, y]) => (
						<circle key={x} cx={x} cy={y} r="3.6" fill="#f1f6ff" />
					))}
				</>
			);
		case "storm":
			return (
				<>
					{cloud(high)}
					<path d={BOLT} fill={url("bolt")} />
				</>
			);
	}
}

/** Soft color behind the big icon in the panel, by the kind of sky. */
export function skyGlow(code: number, isDay: boolean): string {
	switch (skyOf(code)) {
		case "clear":
		case "partly":
			return isDay ? "rgba(255,176,32,0.22)" : "rgba(150,140,255,0.2)";
		case "drizzle":
		case "rain":
			return "rgba(59,140,246,0.24)";
		case "storm":
			return "rgba(160,120,255,0.24)";
		case "snow":
			return "rgba(200,225,255,0.18)";
		default:
			return "rgba(180,192,210,0.16)";
	}
}

/** A whole-degree temperature: "24°". */
export const degrees = (t: number) => `${Math.round(t)}°`;
