import { cp } from "node:fs/promises";
import { defineConfig } from "astro/config";

/**
 * Serves `docs/whats-new/` (the app's release-note media) at `/whats-new/`,
 * under stable paths: the app links to those files by name, so they can't go
 * through Astro's hashed assets.
 */
const whatsNewMedia = {
	name: "whats-new-media",
	hooks: {
		"astro:build:done": async ({ dir }) => {
			await cp(new URL("../docs/whats-new/", import.meta.url), new URL("whats-new/", dir), {
				recursive: true,
				filter: (src) => !src.endsWith(".md"),
			});
		},
	},
};

export default defineConfig({
	site: "https://island.heyyczer.com",
	integrations: [whatsNewMedia],
	trailingSlash: "ignore",
	i18n: {
		defaultLocale: "en",
		locales: ["en", "pt-br"],
		routing: { prefixDefaultLocale: false },
	},
	vite: {
		// Screenshots, the app icon and the privacy policy live in the repo root.
		server: { fs: { allow: [".."] } },
	},
});
