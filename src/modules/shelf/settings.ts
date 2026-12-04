import type { SettingDef } from "../../core/settings";

export const shelfSettings = {
	// Read by the backend (`shelf.rs`), once the item is dropped somewhere.
	removeOnDrag: {
		key: "shelf.removeOnDrag.label",
		label: "shelf.removeOnDrag.label",
		description: "shelf.removeOnDrag.desc",
		default: false,
	},
} satisfies Record<string, SettingDef>;
