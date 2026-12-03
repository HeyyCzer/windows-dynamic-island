# Windows 灵动岛下载站

Public hostname: https://island.navopath.com. This standalone landing page intentionally lives on the `site/island-navopath` branch, separate from Windows application release workflows.

The site serves static HTML, CSS and SVG with no client scripts or build dependencies. The interactive preview uses a native radio group and CSS. All three download buttons point at the same verified GitHub release in this repository. When promoting a later Windows version to the website, verify the release is public and all three asset URLs exist, then update the version badge and all download links together in `worker.mjs`. Preview with Wrangler, then deploy with Wrangler from this directory using `npx wrangler deploy` in the site owner's Cloudflare account.

The Windows application is a fork of [HeyyCzer/windows-dynamic-island](https://github.com/HeyyCzer/windows-dynamic-island), licensed under GPL-3.0. This site uses an original layout and illustrative interface, not the upstream site's assets.
