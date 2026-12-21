<div align="center">

<img src="src-tauri/icons/128x128@2x.png" width="112" alt="Dynamic Island icon" />

# Dynamic Island for Windows

An iPhone/macOS-style Dynamic Island for your Windows desktop, at the top of the screen or right in the taskbar. It shows what's playing, what your AI coding agents are doing, the weather, your notifications and more, and stays out of the way the rest of the time.

[**Download the latest release (free)**](https://github.com/HeyyCzer/windows-dynamic-island/releases/latest)

<a href="https://get.microsoft.com/installer/download/9nxff6h0lpdl?referrer=appbadge" target="_self">
	<img src="https://get.microsoft.com/images/en-us%20light.svg" width="200" alt="Get it from Microsoft" />
</a>

The GitHub release is free. The Microsoft Store version is paid: buy it if you want to support the project.

<img src="docs/demo.gif" width="760" alt="The island in use: a WhatsApp message arrives, the next song starts, Claude Code asks to run a command, the volume changes, then the music and notifications tabs" />

</div>

## Highlights

- 🤖 **Your AI agents, live.** Claude Code, Codex and Antigravity: which session is working, which one is waiting for your permission, and how much of your plan you've used, without switching windows.
- 🔔 **Quick alerts that don't get in the way.** A permission request, a finished agent, a new pull request, rain on the way: the island shows one short line instead of opening the whole panel.
- 🎵 **Music from any player.** Spotify, browsers, Apple Music: track, artwork, controls, a visualizer and synced lyrics. A YouTube video plays muted right in the island, and **Pin** pops it out into a small floating window.
- 🌦️ **Weather at a glance.** Today, the next hours and the next 7 days, plus a heads-up when rain is coming.
- 🔍 **Ctrl+F for the whole screen.** **Ctrl+Alt+F** finds any text on your monitors, even inside pictures, highlights every match and takes the mouse to each one.
- 💬 **Ask Claude from anywhere.** Press **Ctrl+Alt+Space** and type. It uses your Claude Code login, so no API key is needed, and it can attach a screenshot of the window you were in.
- 🧩 **As many modules as you want, without clutter.** The modules you pin sit in the tab bar and the rest are one click away in the launcher. Drag to reorder them, turn them off, or add more with [plugins](#plugins).
- 🎨 **Top of the screen or the taskbar, your style.** A black notch or a floating pill with a gradient rim and frosted glass. See [Make it yours](#make-it-yours).
- 🪶 **Stays out of the way.** It hides during fullscreen games and videos, keeps quiet during the hours you choose, expands on hover, and the mouse wheel flips through the tabs. Click the tray icon and it falls into a black hole until you call it back.

<p align="center">
  <img src="docs/screenshots/agents.png" width="620" alt="AI Agents panel: Claude, Codex and Antigravity tabs, plan limits, tokens today, 7-day chart and live sessions" />
</p>

## Make it yours

**Settings → Appearance** decides where the island lives and how it looks.

**Position**: hanging from the top of the screen, or sitting in the **taskbar** (from its left end) and opening upward. In the taskbar it's never in the way of the app in front, and you can drag it left or right on either one.

<p align="center">
  <img src="docs/screenshots/taskbar-closed.png" width="445" alt="The island closed in the taskbar, left of the Start button: weather and GitHub bubbles and a Claude Code session at work" />
  <img src="docs/screenshots/taskbar-open.png" width="445" alt="The island opened upward from the taskbar on the clock and calendar, with frosted glass over the wallpaper" />
  <br />
  <sub>In the taskbar, closed and open, with frosted glass</sub>
</p>

**Style**: not into the colorful look? You don't have to use it.

- **Notch** (default): a black notch hanging from the top edge, with named tabs. No color unless you want it.
- **Windows Island**: a floating pill that shows the time at rest and has icon tabs at the top or bottom. Its rim can be a subtle hairline, a single gray, a preset gradient (Apple Intelligence, Aurora, Sunset, Ocean, Claude, Neon, Mono) or two colors of your own. You can pick a thin, medium or thick rim, and turn the moving gradient and the glow on or off. With the clock at rest off, the resting island is just a thin line at the top of the screen.

<table align="center">
  <tr>
    <td align="center"><img src="docs/screenshots/look-dynamic.png" width="380" alt="Notch style" /><br /><sub>Notch</sub></td>
    <td align="center"><img src="docs/screenshots/look-windows-classic.png" width="380" alt="Windows Island with the classic hairline" /><br /><sub>Windows Island · classic</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/look-windows-mono.png" width="380" alt="Windows Island with a thin mono rim" /><br /><sub>Windows Island · thin mono</sub></td>
    <td align="center"><img src="docs/screenshots/look-windows-aurora.png" width="380" alt="Windows Island with the Aurora gradient and glow" /><br /><sub>Windows Island · Aurora + glow</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/windows.png" width="560" alt="Windows Island style, expanded on the music player with the Apple Intelligence rim" />
</p>

**And more**:

- **Frosted glass**: the island turns translucent and blurs the desktop behind it (off, subtle, moderate or strong).
- **Page dots**: swap the tab bar for small dots and switch modules with the mouse wheel.
- **Monitor**: follow the primary monitor or pick one, and optionally move to another monitor while a fullscreen app would hide the island.

<p align="center">
  <img src="docs/screenshots/dots.png" width="560" alt="Page dots instead of the tab bar, on the notifications module" />
  <br />
  <img src="docs/screenshots/settings-position.png" width="560" alt="Appearance settings: monitor, position (top of the screen or taskbar) and return to center" />
  <br />
  <img src="docs/screenshots/settings-appearance.png" width="560" alt="Appearance settings: glow, frosted glass, clock at rest, module switcher position and page dots" />
</p>

## Features

**Quick alerts**: when something needs your attention, the island shows one short line instead of opening the whole panel: permission requests, agents that finished, notifications, copied screenshots, new GitHub activity, rain and track changes. Click one, or hover the island, to open the full panel.

<table align="center">
  <tr>
    <td align="center"><img src="docs/screenshots/alert-github.png" width="440" alt="Quick alert: new pull request in HeyyCzer/windows-island" /></td>
    <td align="center"><img src="docs/screenshots/alert-rain.png" width="370" alt="Quick alert: rain at 4 PM in São Paulo, 85%" /></td>
  </tr>
</table>

**Music**: works with Spotify and anything that shows up in Windows' media controls (browsers, Apple Music, VLC…).

- Current track and artist right in the compact island
- Album art, title, artist and a live progress bar you can click to seek
- Play/pause, previous and next, plus the player's and the computer's volume (and, with your Spotify account connected, the volume of the device Spotify plays on elsewhere)
- Audio visualizer that follows the music
- **Synced lyrics**: the line being sung, in time with the music (from [LRCLIB](https://lrclib.net), turn it on in the module's settings)
- YouTube in a browser: the video itself plays in the island (muted, in sync with the tab), and **Pin** moves it to a small always-on-top window you can drag anywhere (it snaps to edges, scroll to resize)

<p align="center">
  <img src="docs/screenshots/compact-music.png" width="480" alt="Compact island showing the current track and artist" />
  <br />
  <img src="docs/screenshots/music.png" width="620" alt="Expanded music panel with a synced lyrics line under the title" />
</p>

**AI Agents**: live status of your [Claude Code](https://claude.com/claude-code), [Codex](https://openai.com/codex) and [Antigravity](https://antigravity.google) sessions, each in its own tab.

- What each session is doing right now (editing a file, running a command, waiting for permission…), with a turn timer
- Each session shows its last prompt, so two sessions in the same project are easy to tell apart
- Plan usage limits (5-hour session and weekly) with reset countdowns
- Tokens and responses today, plus a 7-day chart and the last 5 hours from the local transcripts
- Optionally pops open when an agent needs you, finishes (showing how its reply starts) or your limits reset, with a sound you can set the volume of
- **Answer Claude Code's permission requests right in the island**: see the command, file or URL, then Allow, Always allow (the rule Claude Code suggests) or Deny. Answering in the terminal or VS Code keeps working, and the island's request goes away
- Click a session to open its project in VS Code
- Codex needs nothing to install: the island reads its sessions (CLI, IDE extension and app). Antigravity shares its plan quota while it's open

**Ask Claude**: a conversation with Claude right in the AI Agents tab, using your Claude Code login (no API key). One button switches between your agents' summary and the chat.

- **Ctrl+Alt+Space** opens it from anywhere (Ctrl+Shift+Space if another app took it); **Esc** gives the keyboard back
- The answer streams in; if you leave, the island tells you when Claude answered
- 📷 attaches a screenshot of the window you were using; files dropped on it (or sent from the shelf) become attachments
- Runs `claude -p` headless with hooks off, so these chats don't show up as sessions. Read-only tools and web search work; for edits it suggests opening Claude Code

<p align="center">
  <img src="docs/screenshots/ask.png" width="620" alt="Ask Claude inside the AI Agents tab, with a streamed answer" />
</p>

**Weather**: today's temperature, the next hours and the next 7 days. Search for your city or use this PC's location (from [Open-Meteo](https://open-meteo.com), no account needed).

- A small bubble beside the island shows the sky and the temperature
- Warns you when rain is likely in the next two hours

<p align="center">
  <img src="docs/screenshots/weather.png" width="620" alt="Weather panel: 27° and partly cloudy in São Paulo, with the next hours" />
</p>

**Find on screen**: like a browser's Ctrl+F, for the whole screen. Press **Ctrl+Alt+F** anywhere (or open it from the launcher) and type.

- Reads everything on every monitor with Windows' own text recognition, so text inside pictures, videos and apps that don't let you search counts too
- Every match is highlighted, the current one in orange; **Enter** takes the mouse to the next one (**Shift+Enter** goes back), ready to click
- Ignores case and accents, and finds phrases across words. **↻** reads the screen again if it changed; **Esc** clears everything
- Runs offline. The screen is read when you start a search and is kept in memory only while the search is open

**Launcher and tabs**: the grid button in the tab bar opens every module as a tile, plugins included. In **Settings → Modules** you can drag modules to reorder the tabs, choose which ones sit in the tab bar and which stay in the launcher, and turn them on or off. A busy module shows up in the bar even when it isn't pinned, the bar shows as many tabs as fit, and the island reopens on the last tab you used if you come back within a few minutes. Every module can have its own keyboard shortcut (**Settings → Keyboard shortcuts**).

<p align="center">
  <img src="docs/screenshots/launcher.png" width="560" alt="Launcher with every module as a tile, plugins included" />
</p>

**Clock & calendar**: the time, a month calendar (scroll or use the arrows to change months), the week number, and how far away a day is when you click it. Connect Google Calendar or any iCal link (Outlook and iCloud work too) and the island shows your next event before it starts, with a button to join the call.

<p align="center">
  <img src="docs/screenshots/calendar.png" width="560" alt="Clock and month calendar" />
</p>

**GitHub**: issues, pull requests, commits and releases of the repositories you follow.

- A side bubble next to the island with the total, and a panel with each repo and its newest item
- Optionally alerts you about new issues, pull requests, commits or releases, with per-repo assignee, author and label filters
- Works anonymously for public repos; uses your GitHub CLI login automatically, or a token kept in the Windows Credential Manager for private repos

<p align="center">
  <img src="docs/screenshots/github.png" width="560" alt="GitHub panel on the pull requests tab" />
</p>

**Shelf**: drag files or folders onto the island and it keeps them (by reference) until you drag them out to another app. Double-click opens a file, and 💬 asks Claude about it.

<p align="center">
  <img src="docs/screenshots/shelf.png" width="560" alt="Shelf holding a PDF, a folder and a picture" />
</p>

**Clipboard**: what you copy (text, pictures, files) shows up in the island for a moment, and the last 20 items stay in a list.

- Screenshots (Win+Shift+S, Print Screen, ShareX, Greenshot…) open the island with the picture
- Click an item to copy it again; drag pictures and files out to any app; 💬 asks Claude about it; 📁 keeps it on the shelf (pictures are saved to *Pictures\Screenshots*, reusing the file Snipping Tool saved if there is one)
- Text is only kept in memory, and what password managers copy is never read

**Notifications**: WhatsApp, Teams, Outlook, Discord and other apps' notifications, mirrored from Windows. Each new one shows up with the app's icon, and the tab keeps the recent ones (click one to open its app). Windows only lets registered apps read notifications, so **Settings → Modules → Notifications → Enable** registers the island once as a sparse package and restarts it. This needs Windows Developer Mode, since the registration isn't signed.

**Hydration reminder**: a timer that reminds you to drink water, and counts the glasses you drink each day toward your goal (it starts over at midnight). Set the interval, the daily goal and the glass size in its settings.

<p align="center">
  <img src="docs/screenshots/hydration.png" width="560" alt="Hydration reminder: next reminder in 29 minutes, 5 of 8 glasses" />
</p>

**System monitor**: CPU, memory, GPU and network with a chart of the last minute, measured like Task Manager does.

- Optional side bubble with the CPU use and a memory dot
- Warns when the CPU or the memory stays maxed out for 30 seconds, naming the app behind it

**Live Activities**: short alerts and ongoing activities:

- Volume level bar, charger plugged in/out and low battery (laptops only), Bluetooth headphones connecting (with their battery) and running low
- Anything a script or app sends through the [local API](#local-api) (downloads, timers, builds…)

**Quiet hours**: pick the days and times when nothing opens the island by itself, like at night or during a meeting. What would have shown up waits, and the latest one shows when quiet hours end. Permission requests can still come through if you want (**Settings → Behavior → Quiet hours**).

<p align="center">
  <img src="docs/screenshots/settings-quiet-hours.png" width="560" alt="Quiet hours in Settings: every day from 22:00 to 08:00, letting permission requests through" />
</p>

**And also**

- Starts with Windows, lives in the tray (double-click it for the settings)
- Updates itself: choose between installing new versions automatically, downloading and offering them, only announcing them or not checking at all, and between the **Stable** and **Beta** channels (**Settings → About**)
- After each update, a **What's new** window shows what changed (open it again from the tray menu or **Settings → About**)
- English, Portuguese (Brazil), Turkish and Simplified Chinese, following your system language by default

<p align="center">
  <img src="docs/screenshots/settings.png" width="620" alt="Settings window, Modules page: reorder, tab bar or launcher, on/off" />
</p>

## Plugins

Plugins add modules to the island, with their own settings, keyboard shortcuts and translations. Install them from the marketplace in **Settings → Plugins**: it lists every plugin from the sources you added, starting with the official [windows-island-plugins](https://github.com/HeyyCzer/windows-island-plugins). Plugins run in a sandbox and can only do what you allowed, and they update themselves (an update that asks for new permissions waits for your approval).

<p align="center">
  <img src="docs/screenshots/plugins.png" width="620" alt="Plugins marketplace with the Counter, Pomodoro and Water examples" />
</p>

Want to write one? A plugin is a small website (HTML, JavaScript and CSS) plus a `plugin.json`, with an optional WebAssembly backend for background work. Start with [`docs/plugins`](docs/plugins/README.md) and the examples in [`examples/plugins`](examples/plugins).

## Install

1. Grab `Dynamic.Island_<version>_x64-setup.exe` from the [latest release](https://github.com/HeyyCzer/windows-dynamic-island/releases/latest).
2. Run it — it installs for your user only, no admin prompt.

Or get it from the [Microsoft Store](https://get.microsoft.com/installer/download/9nxff6h0lpdl?referrer=appbadge) (paid, to support the project; updates come through the Store).

Requires Windows 10 or 11 (WebView2 is installed automatically if missing).

### Claude Code integration

Open **Settings → Modules → AI Agents → Claude Code integration → Enable**. This adds HTTP hooks (live status) and a statusline bridge to `~/.claude/settings.json`; a backup is written before every change, and your existing statusline keeps working. Restart Claude Code sessions that were already open. Without it, the island still picks up sessions from Claude Code's transcripts, just with less detail.

The permission hook waits up to 10 minutes for your answer in the island (the other hooks give up after 3 seconds). If the integration was enabled by an older version, the AI Agents panel offers **Update integration**. Answering permission requests in the island can be turned off in the module's settings.

<p align="center">
  <img src="docs/screenshots/settings-agents.png" width="640" alt="AI Agents settings with the Claude Code integration enabled" />
</p>

**Plan limits** come from the statusline when you use the terminal CLI. Since the statusline doesn't run in the IDE extensions, the island also asks Anthropic directly, using the same endpoint as Claude Code's `/usage`. It authenticates with the OAuth token Claude Code keeps in `~/.claude/.credentials.json`, and that token is only ever sent to `api.anthropic.com`. Requests only happen while the panel is open (at most once a minute) or every few minutes while agents are active.

## Local API

The island listens on `http://127.0.0.1:5199` (localhost only; set `DYNAMIC_ISLAND_PORT` to change it).
| Route | What it does |
| --- | --- |
| `POST /notify` | Alert: pops open and goes away after 5 s (default) |
| `POST /activity` | Live activity: stays until removed or until `duration` runs out. Send the same `id` again to update it |
| `DELETE /activity/{id}` | Removes an activity |
| `GET /status` | Current activities and media (never the content of mirrored notifications) |
| `POST /claude/hook` | Raw Claude Code hook payload (answers `204`) |

JSON fields (all optional, but send `title` or `progress`): `id`, `title`, `subtitle`, `icon` (`bell` `chat` `mail` `call` `download` `upload` `timer` `clock` `calendar` `check` `error` `warning` `info` `code` `sync` `heart` `star` `mic` `camera` `location` `wifi` `bluetooth` `music` `volume` `battery` `charging` `headphones` `folder`, or one character), `color` (`#RRGGBB`), `progress` (0–1), `duration` (seconds), `priority` (0–99, default 50), `action` (an `http(s)` link opened on click), `style` (`"level"` for a level bar) and `expand` (default `true` on `/notify`).

```sh
curl -X POST http://127.0.0.1:5199/notify -H "Content-Type: application/json" \
  -d '{"title":"Deploy done","subtitle":"api v2.3 in production","icon":"check","color":"#30D158"}'
```

Full reference and ready-to-use clients for [PowerShell](docs/local-api/powershell.md), [Python](docs/local-api/python.md) and [Node](docs/local-api/node.md) are in [`docs/local-api/`](docs/local-api/README.md).

## Development

You need [Bun](https://bun.sh) and [Rust](https://rustup.rs) (the version is pinned in `src-tauri/rust-toolchain.toml`).

```sh
bun install
bun run app:dev      # the real app, with hot reload
bun run app:build    # installers in src-tauri/target/release/bundle/
```

`bun run dev` serves the UI alone at http://localhost:1420 with fake data (`src/dev/mock/`), handy for design work in a normal browser. A DevTools panel in the corner drives the mock (start a track, make an agent wait for permission, send a notification…). Add `#settings` to the URL for the settings window, `#whats-new` for the release notes, or `#pip` for the pinned video.

### Project layout

```
src/
  core/        island state, provider bridge, settings, appearance, i18n, plugin host
  modules/     one folder per module (music, ai-agents, ask, find, notifications, activities, shelf, clipboard,
               github, hydration, weather, monitor, clock), each with its own UI and settings
  locales/     translations (*.json5)
  settings/    settings window
  whats-new/   "What's new" window
  pip/         pinned YouTube video window
  dev/         browser-only mock and DevTools panel
src-tauri/src/
  providers/   OS-side data sources, one per module (media controls, Claude Code, Codex, Antigravity, GitHub,
               local API + volume, battery and Bluetooth, Windows notifications, `claude -p` chat, screen text (OCR),
               shelf, clipboard history, calendars, weather, performance counters)
  plugins/     plugin sources, packages, permissions and the WebAssembly backend runtime
  window.rs    click-through overlay window (no caption buttons) + hover hit-testing
  glass.rs     frosted glass behind the island
  tray.rs      tray menu and black hole
  updater.rs   update channels and modes
  pip.rs       pinned video window
```

### Adding a language

Copy `src/locales/en.json5` to `src/locales/<code>.json5` (e.g. `es.json5`), translate the values and set `language.name`. That's it — both the UI and the tray pick it up automatically.

### Releasing

```sh
bun run v patch            # bumps package.json, commits and tags vX.Y.Z
git push --follow-tags

bun run beta               # next beta: vX.Y.Z-beta.0 after a stable vX.Y.(Z-1), then -beta.1, ...
bun run beta:minor         # or a beta of the next minor: vX.Y.0-beta.0
bun run v patch            # the final release of a vX.Y.Z-beta.N: vX.Y.Z
```

Each version needs its release notes in [`docs/whats-new/`](docs/whats-new/README.md) (`bun run v` warns when they're missing): they're what the "What's new" window shows after the update.

The tag triggers [the release workflow](.github/workflows/release.yml), which builds the installers and publishes them as a GitHub release. A pre-release version (`-beta.N`) becomes a GitHub pre-release, which only apps on the beta update channel install.

## Acknowledgements

This project is based on [Vorssaint](https://vorssaint.com).

## License

Copyright © 2026 HeyyCzer and contributors. Licensed under the [GNU General Public License v3.0](LICENSE) or later, with an attribution term under section 7(b): see [NOTICE](NOTICE).
