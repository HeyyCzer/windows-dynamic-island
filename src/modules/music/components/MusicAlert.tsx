import { Marquee } from "../../../components/Marquee";
import type { MusicState } from "../hooks/useMusic";
import { Artwork } from "./Artwork";
import { Visualizer } from "./Visualizer";

/** A new track, as a one-line alert: artwork, title and artist, the visualizer. */
export function MusicAlert({
	music,
	accent,
	showVisualizer,
}: {
	music: MusicState;
	accent: string;
	showVisualizer: boolean;
}) {
	return (
		<>
			<Artwork src={music.thumbnail} size={38} radius={10} trackKey={music.title} />
			<span className="flex min-w-0 flex-1 flex-col">
				<Marquee text={music.title} className="text-[14px]/[1.25] font-[650] text-text" />
				<Marquee text={music.artist || music.appName} className="text-[12px]/[1.3] text-text-dim" />
			</span>
			{showVisualizer && <Visualizer playing={music.playing} color={accent} />}
		</>
	);
}
