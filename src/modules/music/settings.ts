import type { SettingDef } from "../../core/settings";

export const musicSettings = {
	autoExpand: {
		key: "music.autoExpand.label",
		label: "music.autoExpand.label",
		description: "music.autoExpand.desc",
		default: false,
	},
	visualizer: {
		key: "music.visualizer.label",
		label: "music.visualizer.label",
		description: "music.visualizer.desc",
		default: true,
	},
	// Off by default: it sends the track's title, artist and album to LRCLIB.
	lyrics: {
		key: "music.lyrics",
		label: "music.lyrics.label",
		description: "music.lyrics.desc",
		default: false,
	},
	// Read by the backend too (`smtc.rs`): off means no YouTube lookups at all.
	video: {
		key: "music.video.label",
		label: "music.video.label",
		description: "music.video.desc",
		default: false,
	},
} satisfies Record<string, SettingDef>;
