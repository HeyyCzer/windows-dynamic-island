# What's new: release notes

The app shows a "What's new" window once after it updates (and on demand, from
the tray menu or Settings → About). Its notes are the Markdown files in this
folder, bundled with the app; their media sits next to them.

## Writing a note

One Markdown file per version in this folder, named after `package.json`'s
version, in English: `0.7.0.md`.

Translations are optional: `0.7.0.pt-BR.md`, `0.7.0.zh-CN.md`, … Any language
without its own file shows the English one.

A version without a note doesn't open the window after the update. Release
builds only list notes up to the running version; dev builds list all of them,
so a note can be previewed before the release (`bun run dev`, then open
`http://localhost:1420/#whats-new`).

```md
<!-- date: 2026-12-20 -->

# The headline of the release

![Optional cover: the first media, if the note starts with one](0.7.0/cover.webp)

Some text with **bold**, *italic*, `code` and [links](https://example.com).

## ✨ New

- One item
- Another item

![A short clip](0.7.0/feature.mp4)

https://www.youtube.com/watch?v=VIDEO_ID
```

## Media

A media is a `![alt](src)` on a line of its own. What it shows depends on `src`:

| `src` | Shown as |
| --- | --- |
| `.png`, `.jpg`, `.webp`, `.gif`, … | Image (GIFs animate) |
| `.mp4`, `.webm`, `.mov` | Muted looping clip, playing while on screen |
| a YouTube link (`watch?v=`, `youtu.be/`, `/shorts/`) | Thumbnail; a click opens the video in the browser |

A bare YouTube URL on its own line works too.

Media isn't bundled with the app. A relative `src` is a file in this folder
(keep one subfolder per version, e.g. `0.7.0/cover.webp`), which the website
publishes (everything here but the `.md` files) at `https://island.heyyczer.com/whats-new/`. Push
it to `main` before tagging the release, so the website workflow has published
it by the time users update. An absolute `https://` URL is used as is.

Prefer a short `.mp4`/`.webm` over a GIF: same loop, a fraction of the size.
Media that fails to load (offline) is left out.

Images and clips show at 16:9 and are cropped to fill it, so make them 16:9
(e.g. 1280×720): a wide strip gets zoomed in and cut off.

## Before tagging

`bun run v` / `bun run beta` warn (without stopping) when the new version has no
note, no pt-BR translation, or a note pointing at a media file that isn't in
this folder. Run the same check any time with `bun scripts/check-whats-new.ts`.
