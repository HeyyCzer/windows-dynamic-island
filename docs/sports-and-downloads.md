# Live Sports and Download Tracker

## Live Sports

Install and enable **Live Sports** in Marketplace. Open **Following** to add
Zhejiang Professional, the Chinese Super League, or another team, league, or
individual match. The plug-in uses its existing background lifecycle, activity
priority and per-module expanded display duration.

The provider is TheSportsDB v1 with its documented public development key.
MSN Sports documents account preferences in its consumer product, but no
third-party sports feed or account synchronization authorization was verified.
The desktop transport accepts only the listed routes at TheSportsDB and has
a shared limit of 24 requests per rolling minute. The plug-in caches repeated
requests and backs off on failures.

| Purpose | Endpoint below `https://www.thesportsdb.com/api/v1/json/123/` |
| --- | --- |
| Team, athlete, event search | `searchteams.php?t=`, `searchplayers.php?p=`, `searchevents.php?e=` |
| League search | `all_leagues.php`, supplemented with verified league IDs |
| Team schedule and result | `eventsnext.php?id=`, `eventslast.php?id=` |
| League schedule and results | `eventsnextleague.php?id=`, `eventspastleague.php?id=` |
| Specific event | `lookupevent.php?id=` |
| Standings | `lookuptable.php?l=&s=` (league and season) |

Actual responses verified for CSL, Zhejiang Professional, the Premier League,
La Liga, Bundesliga, Serie A, Ligue 1, Champions League, NBA and F1. CBA and ATP/WTA
coverage has not been verified. Limited public results can omit fixtures, away
matches and standings rows. Dedicated live feeds require a paid tier; the
plug-in shows only statuses and scores returned by the public endpoints. Free
player and other search routes may be restricted. Use **Details** on a match
to view the source website. Team artwork, full timelines and technical
statistics are not included. Check provider terms before app store distribution.

## Download Tracker

Open **Settings → Modules → Download Tracker**. The Windows BITS adapter uses
the current account's download jobs through the BITS COM interfaces. It reads
state, byte counts, available timestamps and a destination for single-file jobs.
Pausing, resuming and cancelling are available for active BITS jobs. Download
history is opt-in and clearing it does not delete files. A BITS job can disappear
between samples, so the tracker cannot promise to capture every short job.

For Chrome or Edge, choose **Set up connection** under **Browser connection**,
then load the prepared extension directory using the browser's **Load unpacked**
action. No port or token is needed. Vivaldi registration is included but its
native host discovery and browser identification need testing. Firefox, Steam,
Microsoft Store, Delivery Optimization, and Explorer copy/move are not currently
tracked. Browser controls and automatic browser extension store installation
are not included.

The browser uses its downloads API and Native Messaging. It sends download
status, local filename/path, times, and byte counts to the app on the same
computer. It does not request page or browsing-history permissions. Download
Tracker shows in-island alerts; Windows system toast delivery is not included.

## Changed files

- Sports provider: `src-tauri/src/sports.rs`, `src/core/plugins/widgets/sportsData.ts`
  and `sportsData.test.ts` in the same directory.
- Sports UI and packaging: `src/core/plugins/widgets/LiveSportsWidget.tsx`,
  `plugins/catalog.source.ts`, `plugins/catalog.json`, `scripts/build-plugins.ts`
  and `.github/workflows/release.yml`.
- Download provider and companion: `src-tauri/src/providers/downloads.rs`,
  `src-tauri/src/download_bridge.rs`, `extensions/download-tracker/manifest.json`
  and `extensions/download-tracker/worker.js`.
- Download UI: `src/modules/downloads/index.tsx`, the module registry,
  the Activities source mappings, and the English, Chinese, and Brazilian
  Portuguese locales and generated keys under `src/locales`.
- Native registration: `src-tauri/Cargo.toml`, `src-tauri/src/lib.rs`,
  `src-tauri/src/main.rs` and `src-tauri/src/providers/mod.rs`.
