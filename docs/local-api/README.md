# Local API

The island runs a small HTTP server so any script, build tool or app on your machine can show notifications and live activities. It listens on `http://127.0.0.1:5199`, localhost only. Set `DYNAMIC_ISLAND_PORT` (or `WINDOWS_ISLAND_PORT`) before starting the island to change the port.

| Guide | What's in it |
|---|---|
| This page | Routes, fields, responses |
| [powershell.md](powershell.md) | PowerShell module + demo |
| [python.md](python.md) | Python client (standard library only) |
| [node.md](node.md) | Node client (built-in `fetch`) |

## Quickstart

```sh
curl -X POST http://127.0.0.1:5199/notify -H "Content-Type: application/json" \
  -d '{"title":"Deploy done","subtitle":"api v2.3 in production","icon":"check","color":"#30D158"}'
```

## Notifications and activities

- A **notification** (`POST /notify`) pops the island open and goes away on its own, after 5 seconds unless you set `duration`.
- An **activity** (`POST /activity`) stays until you remove it or its `duration` runs out. It doesn't expand the island unless you send `"expand": true`. Send the same `id` again to update it (progress bars, timers, build steps).

Both are the same object underneath: a notification is an activity with a default duration that expands. Either route can update something the other created, as long as the `id` matches.

## Routes

| Route | What it does | Answers |
| --- | --- | --- |
| `POST /notify` | Notification | `200 {"id": "..."}` |
| `POST /activity` | Creates or updates an activity | `200 {"id": "..."}` |
| `DELETE /activity/{id}` | Removes an activity (URL-encode the id) | `200 {"removed": "..."}`, or `404` |
| `GET /status` | Current activities and media | `200`, see below |
| `POST /claude/hook` | Raw Claude Code hook payload | `204` |

Invalid JSON, or a body with neither `title` nor `progress`, answers `400 {"error": "..."}`. Unknown routes answer `404` with the list of routes.

## Fields

All optional, but send `title` or `progress`. Send JSON as UTF-8 (`Content-Type: application/json; charset=utf-8`).

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Up to 64 characters. Generated if missing (returned in the answer) |
| `title` | string | Up to 120 characters |
| `subtitle` | string | Up to 300 characters |
| `icon` | string | A name from the list below, or one character (an emoji works) |
| `color` | string | `#RGB`, `#RRGGBB` or `#RRGGBBAA`. Anything else is ignored |
| `progress` | number | 0–1, clamped |
| `duration` | number | Seconds, up to 86400. `/notify` defaults to 5, `/activity` to forever |
| `priority` | integer | 0–99, default 50. Higher shows first |
| `action` | string | An `http://` or `https://` link opened on click. Other schemes are ignored |
| `style` | string | `"level"` for a level bar (like volume) instead of a progress bar |
| `expand` | boolean | Open the island when it arrives. Default `true` on `/notify`, `false` on `/activity` |
| `source` | string | Up to 40 characters, shown in `/status`. Default `"api"` |

Icons: `bell` `chat` `mail` `call` `download` `upload` `timer` `clock` `calendar` `check` `error` `warning` `info` `code` `sync` `heart` `star` `mic` `camera` `location` `wifi` `bluetooth` `music` `volume` `battery` `charging` `headphones` `folder`.

## `GET /status`

```json
{
  "name": "Island for Windows",
  "version": "0.6.4",
  "activities": [
    { "id": "build", "title": "Building", "subtitle": null, "icon": "code", "progress": 0.4, "priority": 50, "source": "api" }
  ],
  "media": { "title": "Song", "artist": "Artist", "isPlaying": true, "source": "Spotify" }
}
```

`media` is `null` when nothing is playing. Mirrored Windows notifications are never listed, since they can hold private messages.

## Examples

Progress bar from a shell loop, then a notification when it's done:

```sh
for i in $(seq 0 10); do
  curl -s -X POST http://127.0.0.1:5199/activity -H "Content-Type: application/json" \
    -d "{\"id\":\"build\",\"title\":\"Building\",\"icon\":\"code\",\"progress\":$(awk "BEGIN { print $i / 10 }")}" > /dev/null
  sleep 0.5
done
curl -s -X DELETE http://127.0.0.1:5199/activity/build > /dev/null
curl -s -X POST http://127.0.0.1:5199/notify -H "Content-Type: application/json" \
  -d '{"title":"Build ok","icon":"check","color":"#30D158"}' > /dev/null
```

For anything longer, use one of the clients: [PowerShell](powershell.md), [Python](python.md) or [Node](node.md).
