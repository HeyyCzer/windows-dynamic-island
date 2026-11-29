# UniScout for Island for Windows

UniScout is an independent Marketplace package. Install it, enable it, open the
UniScout panel and select **Connect to UniScout**. The connection uses anonymous
public course access. Island does not access or store UniScout login credentials.

## Verified endpoints

| Endpoint | Request | Response |
| --- | --- | --- |
| https://uniscout.uk/api/courses/by-institution | GET, no arguments | `institutions` with `id`, `name`, `count` |
| https://uniscout.uk/api/courses | GET with `q`, optional `institution`, `limit`, `offset` | `total`, `limit`, `offset`, `courses` with course and institution IDs, display title, UCAS code and available entry requirements |
| https://uniscout.uk/mcp | JSON-RPC POST, accepts JSON and SSE | `get_filter_options`, `search_courses`, `get_course`. Verified by initialization and tool discovery. |

The plugin uses the first two endpoints through a fixed host desktop transport.
It sends only search parameters and fetches 20 courses per page. Searches are
manual, repeated requests are cached in memory, and a 429 response triggers a
local cooldown. UniScout did not disclose a numeric rate limit in the public
responses checked. The REST text query was verified for course terms, but it
did not return the known course when queried by its UCAS code alone.

## Watchlist and Offer Tracker

The watchlist is local and stores only selected course or university references
and the chosen entry year. The entry year labels watchlist items. It does not
filter the current public course catalogue by year.

**Offer Tracker** opens the official site. Sign in there to see record details,
manage UCAS Choices and enable Offer Alerts. UniScout sends alerts at most
once every four hours. The verified MCP tools are for courses, and no authorized
third-party interface was found for decisions or account imports. The plugin
does not ingest email or account sessions. In-app decision feeds, analytics and
notifications require a permitted data source.

- [UniScout terms](https://uniscout.uk/terms)
- [Course Finder](https://uniscout.uk/find-courses)
- [Offer Tracker and alert details](https://uniscout.uk/offer-tracker)
