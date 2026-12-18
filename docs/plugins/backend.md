# Plugin backends in WebAssembly (design, draft)

> **Status:** SDK 1.2. The runtime, every interface and `pipe:discord-ipc` are in the app ([`src-tauri/src/plugins/backend/`](../../src-tauri/src/plugins/backend)). Still to come: the `island-plugin` crate, the examples rewritten as backends, JavaScript tooling, and the index fallback (`older`, below).
> The interface lives in [`src-tauri/wit/plugin.wit`](../../src-tauri/wit/plugin.wit).

## Why

Today a plugin's background is a web page in a hidden, sandboxed iframe of the island window. Every privileged call goes `postMessage` → frontend host → Tauri IPC → Rust, and back. It works, but:

- The "backend" runs in the UI's renderer: it shares its CPU budget, and a persistent background costs a whole frame for a few timers.
- Views, state, alarms and the wake/idle scheduler live in the frontend ([`host.ts`](../../src/core/plugins/host.ts)), so the source of truth for a plugin is the island's page, not the app.
- Every API is untyped JSON over `postMessage`, checked twice (host, then Rust).
- Anything long-lived (a pipe, a socket, a subscription) has to be routed through the UI.

A **backend** is a WebAssembly component (`backend.wasm`) that the app runs in Rust with [wasmtime](https://wasmtime.dev). It can only call the functions we import into it, each one checked against the plugin's granted permissions in Rust. The permission model stays the same, and the enforcement gets simpler: there is no other way out of the sandbox.

Panels don't change: they stay HTML pages in sandboxed iframes.

```
plugin.json
 ├─ modules[].panel ─► <iframe sandbox> (UI, unchanged)
 │                          ▲ state / messages
 │                          ▼
 └─ backend ─────────► backend.wasm in wasmtime (one Store per plugin)
                            │ imports island:plugin/* (WIT)
                            ▼
                       Rust host ─ Permission check ─► net, fs, clipboard,
                                                       apps, media, providers, pipe
```

## Manifest

```json
{
  "id": "discord-presence",
  "sdk": "1.2",
  "backend": "backend.wasm",
  "persistent": false,
  "permissions": ["provider:music", "pipe:discord-ipc"]
}
```

- `backend`: path to a component built against the `island:plugin/backend` world. Hashed and verified like every other file.
- A manifest has `background` **or** `backend`, not both.
- `persistent` keeps its meaning (below). It needs a `background` or a `backend`.
- A component whose imports don't match the world (unknown interface, newer version) fails to load with a clear problem in the settings, like an SDK mismatch does today.

## Lifecycle and events

The guest exports two functions:

- `init()`: once per instance, before any event.
- `on-event(event)`: one event at a time, in order.

The host does all the waiting. A guest never blocks on the network or a pipe: it starts the operation and gets the outcome as an event (`http-response`, `pipe-data`, `provider-changed`…). So a call into the guest is pure compute and returns quickly, which is what keeps the CPU limit simple and lets one thread serve many plugins.

**On demand** (default): the instance is created when an event arrives (shortcut, alarm, panel state or message, settings change), and dropped once it has nothing pending: no queued events, no open pipe, no provider subscription, no timer, no request in flight, and quiet for the idle delay the background uses today. Instantiating a precompiled component takes about a millisecond, so this costs nothing noticeable. Memory goes back to zero between runs.

**Persistent**: the instance lives as long as the plugin is on.

Either way, storage, state, alarms and views live in the host and survive the instance.

### Where the runtime lives

For a plugin with a `backend`, state, views, alarms and the wake/idle scheduler live in Rust (`plugins::backend`), the single source of truth. Its panels reach them through the frontend host, which relays to Rust commands and forwards Rust events to the frames. The frontend draws the views Rust sends.

JavaScript backgrounds keep the machinery they have today in `host.ts`. They are deprecated and leave in 2.0, so moving them to Rust would be work thrown away; the two paths sit side by side until then.

## API

Every interface in the world, and what it maps to in the JavaScript SDK:

| WIT interface | JS SDK today | Permission |
|---|---|---|
| `log` | `console.*` | |
| `storage` | `island.storage` | |
| `state` | `island.state` | |
| `settings` | `island.settings` | |
| `alarms` | `island.alarms` | |
| `timers` | `setTimeout`/`setInterval` | |
| `view` | `island.setView` | |
| `island` | `expand`, `collapse`, `locale`, `t` | |
| `panels` | (new) | |
| `http` | `island.net.fetch` | `network:<host>` |
| `clipboard` | `island.clipboard` | `clipboard:read`, `clipboard:write` |
| `fs` | `island.fs.readText` | `fs:read:<pattern>` |
| `browser` | `island.openUrl` | `open-url` |
| `apps` | `island.apps` | `launch:<target>` |
| `media` | `island.media.control` | `media:control` |
| `providers` | `island.providers` | `provider:<id>` |
| `pipe` | (new) | `pipe:<name>` (new) |

Conventions:

- Open-ended values (state, storage, settings, provider state, messages) cross as JSON text. The host validates them and enforces the same size limits as today.
- A refused call returns `error.denied(...)`. It never traps, so a plugin can handle a missing permission.
- The permission checks are the existing functions in [`permissions.rs`](../../src-tauri/src/plugins/permissions.rs) (`allows_host`, `allows_path`, …). The backend gets no new way around them.

### Panels and the backend

Panels gain `island.backend.send(message)` and `island.backend.onMessage(fn)`. A panel message arrives as `event.message(module, json)`, and `panels.send(module?, json)` answers. Shared state (`island.state` ↔ `state`) works as it does today. Panels keep the privileged APIs they have now, since a UI may need them.

### No raw WASI

A component only imports the WASI interfaces it uses. A Rust `wasm32-wasip2` backend imports `wasi:cli` (stdio, environment, exit, terminal), `wasi:io` and `wasi:clocks`, and **not** `wasi:filesystem` or `wasi:sockets` unless its code touches them (checked with the prototype below). The host links WASI from `wasmtime-wasi` with no preopened folders, no environment and networking turned off, so even a component that imports filesystem or sockets reaches nothing. Stdout is discarded; stderr is kept (16 KB) for trap reports. Use the `log` interface for logging: it goes to the app's log. `wasi:http` is an open question (below).

## New permission: `pipe:<name>`

Local named pipes (`\\.\pipe\<name>`), the way desktop apps talk to each other on Windows.

| Permission | Lets the plugin open | Shown to the user as |
|---|---|---|
| `pipe:discord-ipc` | `discord-ipc-0` … `discord-ipc-9` | Talk to Discord on this PC |

It starts as an **allowlist of known pipes** with a friendly label each, not free text: a free pipe name could reach services the user can't judge (an elevated updater's pipe, say). New entries get added as plugins need them, like `provider:` ids.

The host connects, reads in the background, and delivers `pipe-data` / `pipe-closed` events. It never interprets the bytes: the protocol is the plugin's business.

### Example: Discord Rich Presence

Discord's desktop client listens on `discord-ipc-N`. Frames are `opcode: u32 LE`, `length: u32 LE`, then JSON. A plugin sends a handshake with its own Discord application's `client_id`, then `SET_ACTIVITY`. Setting a presence needs no OAuth. Other RPC commands (voice, guilds, channels) need `AUTHORIZE`, which Discord only allows for approved apps or their testers, so this plugin sticks to presence.

```
init           → providers.subscribe("music"); pipe.connect("discord-ipc-0") (try 1…9 on failure)
pipe-data      → parse frames; after READY, mark connected
provider-changed(music) → write SET_ACTIVITY { details: title, state: artist, timestamps } (or clear it)
pipe-closed    → retry with an alarm, Discord may have been closed
```

Permissions: `provider:music`, `pipe:discord-ipc`. Persistent isn't needed: the open pipe and the subscription keep it awake while Discord runs.

## Limits

| Limit | Value | Mechanism |
|---|---|---|
| Linear memory | 64 MB per plugin | `ResourceLimiter` on the `Store` |
| Time in one `init`/`on-event` call | 1 s | `epoch_interruption`, ticked every 10 ms; the guest can't skip the check |
| Event queue | 256 per plugin | `state-changed`, `settings-changed`, `locale-changed` and `provider-changed` (per provider) are coalesced to the latest; beyond that the oldest is dropped and logged, except `http-response` and `pipe-closed` |
| Timers | 32 per plugin | |
| Open pipes | 4 per plugin | |
| HTTP requests in flight | 8 per plugin | |

A trap (panic, out of memory, time limit) drops the instance and logs why, with what the backend wrote to stderr (a Rust panic's message). The event that trapped is lost; the ones queued behind it go to a new instance. Three traps within a minute suspend the backend, with the reason on the plugin's row in the settings, until the user presses Reload or turns the plugin off and on. A component that can't start at all (not a component, a missing import) is suspended right away. Storage, state, alarms and views are untouched by a trap.

Since memory is bounded, the time limit holds even for large `memory.copy` instructions (wasmtime only checks the epoch at their start).

## Packaging, integrity, compile cache

- `backend.wasm` is a package file like any other: hashed at install, checked at every start and before compiling.
- Compiled code is cached as `plugins/cache/<sha256>.cwasm`, keyed by the file hash plus the wasmtime version and engine config. A miss or a stale key recompiles (once, off the main thread). Deserializing is only done from this folder, which the app alone writes.
- Developer mode compiles on every reload, without the cache.

## Deprecating JavaScript backgrounds

- **SDK 1.2**: `backend` ships. `background` still works, but is deprecated: the settings mark such a plugin as "Old format", and `island-plugin validate` warns. The docs and examples move to backends.
- **SDK 2.0**: `background` is removed. A plugin that still has one fails to load with "needs an update", and stays off until its source publishes a new version.

The examples (`counter`, `pomodoro`, `water`) get rewritten as backends in 1.2, so authors have something to copy from.

### Updates across SDK versions

Plugins don't update on their own: the marketplace offers an update when the index lists a newer version, and only if that version's `sdk` is one the app has. Otherwise it shows "incompatible" instead, and the installed version keeps working.

The catch is that an index lists **one entry per plugin**. Once a source publishes a version for SDK 1.2, someone on an older app can no longer install the plugin at all: the only entry is incompatible. An optional `older` list fixes that, keeping previous releases as fallbacks:

```json
{
  "schema": 1,
  "plugins": [
    {
      "id": "spotify-autoplay",
      "version": "2.0.0",
      "sdk": "1.2",
      "permissions": ["…"],
      "package": "https://…/spotify-autoplay-2.0.0.zip",
      "sha256": "…",
      "older": [
        {
          "version": "1.0.0",
          "sdk": "1.1",
          "permissions": ["…"],
          "persistent": false,
          "package": "https://…/spotify-autoplay-1.0.0.zip",
          "sha256": "…"
        }
      ]
    }
  ]
}
```

- `older` lists previous releases, newest first. Each carries what differs between releases: `version`, `sdk`, `permissions`, `persistent`, `package`, `sha256`. Name, description, icon, author and homepage come from the entry.
- The app picks the newest release whose `sdk` it has: the entry itself, else the first compatible one in `older`. The marketplace shows that release (its version and its permissions), and installing or updating installs that one.
- "Incompatible" only shows when no release fits.
- It stays `schema: 1`: the index parser ignores fields it doesn't know, so older apps keep reading the index and just see the top entry (bumping the schema would make them refuse the whole index). Only apps from 1.2 on get the fallback.
- Publishing tools (`windows-island-plugins`' release script) add the previous entry to `older` when a release raises `sdk`.

## Writing a backend

### Rust (first-class)

Until the crate below ships, use `wit-bindgen` directly: `wit_bindgen::generate!({ path: "wit", world: "backend" })` with a copy of [`plugin.wit`](../../src-tauri/wit/plugin.wit), then implement `Guest` and `export!` it. [`windows-island-plugins/prototypes/wasm`](https://github.com/HeyyCzer/windows-island-plugins/tree/main/prototypes/wasm) has a complete one (`spotify-autoplay`).

A crate, `island-plugin` (planned), wraps `wit-bindgen` with the world and adds helpers (typed JSON for state, storage and messages; builders for views). Target `wasm32-wasip2`. Sketch:

```rust
use island_plugin::{alarms, events::Event, export, view, Guest};

struct Water;

impl Guest for Water {
    fn init() {
        if alarms::list().iter().all(|a| a.every != Some(3600)) {
            alarms::create("remind", None, Some(3600)).unwrap();
        }
    }

    fn on_event(event: Event) {
        if let Event::Alarm(name) = event && name == "remind" {
            view::set("water", Some(&view::active("Drink water"))).unwrap();
        }
    }
}

export!(Water);
```

The plugin-sdk CLI gets `island-plugin new --rust` (template) and `island-plugin build` (cargo build + checks the component against the world).

### JavaScript

Two ways, not exclusive:

1. **componentize-js, per plugin.** [ComponentizeJS](https://github.com/bytecodealliance/ComponentizeJS) (also `jco componentize`) builds a component from an ES module and a WIT world by embedding the StarlingMonkey engine. WIT imports become JS imports (`import { set } from "island:plugin/state"`), exports become exported functions. The host needs nothing extra: it's just a component. The cost is size, since each plugin carries a whole JS engine (several MB). `island-plugin build` would wrap it and disable the features we don't link (`http`, `fetch-event`).
2. **One JS engine shipped with the app.** The app bundles a JS runtime component once. A plugin ships `backend.js`, and the host instantiates the engine with the plugin's source and the same imports. Packages stay tiny, and the engine is updated with the app. This costs host work (engine choice, a JS-facing binding of the world, source loading) and grows the app once.

Recommendation: support (1) as soon as backends ship, since it's free, and decide on (2) once we see real plugin sizes.

## Rollout

1. **Runtime** (done). wasmtime embedding, compile cache, lifecycle (on demand, persistent), event queue, limits. `log`, `storage`, `state`, `settings`, `alarms`, `timers`, `view`, `island`, `panels`.
2. **Permissions** (done). `http`, `clipboard`, `fs`, `browser`, `apps`, `media`, `providers`. Deprecation notice for `background`.
3. **Pipes** (done). `pipe:discord-ipc`. A Discord Presence example is still to write.
4. **Authoring.** The `island-plugin` crate, `island-plugin new --rust` / `build` / `dev` (build, copy, reload), and `water`, `pomodoro`, `counter` rewritten as backends.
5. **JavaScript.** `island-plugin build` for componentize-js, then decide on a shared engine.
6. **Index fallback** (`older`).

## Open questions

- **App size (measured).** Release profile of the app (`opt-level = "s"`, LTO, strip), Windows x64, wasmtime 51.0.2 + wasmtime-wasi (p2), next to a baseline with tokio and serde_json:

  | Build | Size | Added |
  |---|---|---|
  | Baseline | 0.25 MB | |
  | wasmtime `runtime, cranelift, component-model, async, std` + WASI p2 | 7.67 MB | **+7.4 MB** |
  | wasmtime default features + WASI p2 | 9.95 MB | +9.7 MB |

  The app is 10.1 MB today, so about 17.5 MB with backends. Winch isn't offered as a feature in 51. Compiling the example backend takes ~90 ms (once, then cached: 369 KB `.cwasm`), and instantiating it ~0.1 ms.
- **`wasi:http`.** Linking `wasi:http/outgoing-handler` with our own send hook (permission check, HTTPS only, no redirects, 10 MB) would let plugins use ordinary HTTP libraries, and make `fetch` work in componentize-js. Check that wasmtime-wasi-http lets us intercept every request before choosing it over (or alongside) `island:plugin/http`.
- **Component-model async (WASI 0.3).** wasmtime supports async functions in components. Once guest tooling (`wit-bindgen`, componentize-js) is solid, async imports could replace the event-per-outcome style for authors who prefer `await`. The event model stays the base: it's simpler to limit and to wake on demand.
- **Timeline** between 1.2 (deprecated) and 2.0 (removed).
- **Free-form pipes.** Whether `pipe:` ever accepts names outside the allowlist, for example behind a stronger warning.
