# Live Sports

## Live Sports

Install and enable **Live Sports** in Marketplace. Open **Following** to add
Zhejiang Professional, the Chinese Super League, or another team, league, or
individual match. The plug-in uses its existing background lifecycle, activity
priority and notification previews.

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

## Changed files

- Sports provider: `src-tauri/src/sports.rs`, `src/core/plugins/widgets/sportsData.ts`
  and `sportsData.test.ts` in the same directory.
- Sports UI and packaging: `src/core/plugins/widgets/LiveSportsWidget.tsx`,
  `plugins/catalog.source.ts`, `plugins/catalog.json`, `scripts/build-plugins.ts`
  and `.github/workflows/release.yml`.
