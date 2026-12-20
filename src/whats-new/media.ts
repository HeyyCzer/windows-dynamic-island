/**
 * Media in the release notes. Nothing is bundled with the app (every release
 * would make the installer bigger): a relative `src` is a file under
 * `docs/whats-new/` in the repository, which the website publishes at
 * `/whats-new/` (see `website/astro.config.mjs`). It's live once the website
 * workflow ran on main, before the release ships. Dev builds load them from
 * the dev server instead, so a note's media can be previewed before it's
 * published. An absolute `https://` URL is used as is.
 */

/** The dev server's origin in a dev build; `location` is missing outside a page (unit tests), where `DEV` may still be set. */
const DEV_ORIGIN = import.meta.env?.DEV && typeof location !== "undefined" ? location.origin : null;

export const MEDIA_BASE = DEV_ORIGIN ? `${DEV_ORIGIN}/docs/whats-new/` : "https://island.heyyczer.com/whats-new/";

export type Media =
	| { kind: "image"; src: string }
	| { kind: "video"; src: string }
	| { kind: "youtube"; id: string; url: string; thumbnail: string };

const VIDEO = /\.(mp4|webm|mov|m4v)$/i;
const YOUTUBE_ID = /^[\w-]{11}$/;

/** What a note's `![](src)` shows, or `null` for a link it can't load (not https). */
export function toMedia(src: string): Media | null {
	let url: URL;
	try {
		url = new URL(src, MEDIA_BASE);
	} catch {
		return null;
	}
	const devServer = url.origin === DEV_ORIGIN;
	if (url.protocol !== "https:" && !devServer) return null;

	const id = youtubeId(url);
	if (id) {
		return {
			kind: "youtube",
			id,
			url: `https://www.youtube.com/watch?v=${id}`,
			thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
		};
	}
	return { kind: VIDEO.test(url.pathname) ? "video" : "image", src: url.href };
}

function youtubeId(url: URL): string | null {
	const host = url.hostname.replace(/^(www|m)\./, "");
	let id: string | null = null;
	if (host === "youtu.be") id = url.pathname.slice(1);
	else if (host === "youtube.com" || host === "youtube-nocookie.com") {
		if (url.pathname === "/watch") id = url.searchParams.get("v");
		else id = url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1] ?? null;
	}
	return id && YOUTUBE_ID.test(id) ? id : null;
}
