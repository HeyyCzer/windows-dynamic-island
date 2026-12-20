import { MusicIcon } from "lucide-react";
/**
 * Music module — Spotify and any other player exposed through the Windows
 * media controls (browsers, Apple Music, VLC…). Everything music-related lives
 * in this folder; its backend counterpart is `src-tauri/src/providers/music/`.
 */
import { useSetting } from "../../core/settings";
import type { IslandModule, ModuleView } from "../../core/types";
import { Artwork } from "./components/Artwork";
import { MusicAlert } from "./components/MusicAlert";
import { MusicCompactLeft, MusicCompactRight } from "./components/MusicCompact";
import { MusicPanel } from "./components/MusicPanel";
import { SpotifySettings } from "./components/SpotifySettings";
import { useAccentColor } from "./hooks/useAccentColor";
import { useLyrics } from "./hooks/useLyrics";
import { useMusic } from "./hooks/useMusic";
import { musicSettings } from "./settings";

export const musicModule: IslandModule = {
	id: "music",
	title: "music.title",
	settingsIcon: <MusicIcon size={15} />,
	settings: Object.values(musicSettings),
	SettingsSection: SpotifySettings,
	useView(): ModuleView {
		const { music, active } = useMusic();
		const accent = useAccentColor(music?.thumbnail);
		const autoExpand = useSetting(musicSettings.autoExpand);
		const showVisualizer = useSetting(musicSettings.visualizer);
		const lines = useLyrics(music, useSetting(musicSettings.lyrics));

		return {
			active,
			priority: music?.playing ? 50 : 10,
			icon: <Artwork src={music?.thumbnail} size={22} radius={11} />,
			compact: music && {
				left: <MusicCompactLeft music={music} lines={lines} />,
				right: <MusicCompactRight music={music} accent={accent} showVisualizer={showVisualizer} />,
				width: 340,
			},
			// A new track peeks as a one-line alert; hovering the island still opens the full player.
			alert: music?.available
				? {
						content: <MusicAlert music={music} accent={accent} showVisualizer={showVisualizer} />,
						width: 360,
						height: 58,
						opensOnHover: true,
					}
				: undefined,
			expanded: <MusicPanel music={music} accent={accent} showVisualizer={showVisualizer} lines={lines} />,
			expandedSize: { width: 560, height: 176 },
			activityKey: autoExpand && music?.playing ? `${music.title}|${music.artist}` : undefined,
		};
	},
};
