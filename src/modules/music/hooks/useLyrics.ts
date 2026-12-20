import { useEffect, useState } from "react";
import { providerAction } from "../../../core/bridge";
import { type LyricLine, parseLrc } from "../lyrics";
import { MUSIC_PROVIDER, type MusicState } from "./useMusic";

/**
 * The synced lyrics of the current track, looked up once per track by the
 * backend (LRCLIB) while `enabled`. `null` while loading, when off, or when
 * the track has none.
 */
export function useLyrics(music: MusicState | undefined, enabled: boolean): LyricLine[] | null {
	const seconds = Math.round((music?.durationMs ?? 0) / 1000);
	const key = enabled && music?.available && music.title ? `${music.title}\u001f${music.artist}\u001f${seconds}` : null;
	const [found, setFound] = useState<{ key: string; lines: LyricLine[] | null } | null>(null);

	// biome-ignore lint/correctness/useExhaustiveDependencies: one lookup per track; the key holds everything it depends on
	useEffect(() => {
		if (!key || !music) return;
		let live = true;
		const track = { title: music.title, artist: music.artist, album: music.album, durationMs: music.durationMs };
		providerAction<{ synced: string | null }>(MUSIC_PROVIDER, "lyrics", track)
			.then((r) => {
				const lines = r?.synced ? parseLrc(r.synced) : [];
				if (live) setFound({ key, lines: lines.length ? lines : null });
			})
			.catch(() => live && setFound({ key, lines: null }));
		return () => {
			live = false;
		};
	}, [key]);

	return found?.key === key ? found.lines : null;
}
