# Permissions and security

A plugin runs isolated by default. Anything that reaches outside its own pages requires a permission declared in `plugin.json`:

```json
"permissions": ["network:api.github.com", "clipboard:write", "open-url"]
```

The marketplace shows them in plain words before installing ("Connect to api.github.com"). The user approves all of them or doesn't install. Every update shows the list again before installing, and the app refuses a package that asks for anything the user didn't approve: a permission is its exact text, so a changed one counts as new.

| Permission | Lets the plugin |
|---|---|
| `network:<host>` | `island.net.fetch` to `https://<host>`. `*.example.com` also covers `example.com` and its subdomains. `host:port` limits it to one port. |
| `clipboard:read` | Read text from the clipboard |
| `clipboard:write` | Put text on the clipboard |
| `open-url` | Open `https://` links in the default browser |
| `fs:read:<pattern>` | Read text files matching the pattern |
| `provider:<id>` | Read the state of a built-in module: `music`, `monitor` |
| `launch:<target>` | Start an exe, or the app that opens a URI scheme (SDK 1.1) |
| `media:control` | Play, pause and skip in media sessions (SDK 1.1) |
| `pipe:<name>` | Talk to a local app over its named pipes (SDK 1.2, backends only). Only names on the list below |

`fs:read` patterns start with `$HOME`, `$APPDATA`, `$LOCALAPPDATA`, `$DOCUMENTS` or `$PROGRAMFILES`:

| Pattern | Matches |
|---|---|
| `$HOME/.config/tool/state.json` | that file |
| `$HOME/notes/*` | files directly in `notes` |
| `$HOME/notes/**` | anything below `notes` |

Wildcards can only be the last part (`*` or `**`), and `..` isn't allowed.

`launch:` names exactly what will run, and the user sees it before installing:

| Target | Lets the plugin |
|---|---|
| `launch:$APPDATA/Spotify/Spotify.exe` | Run that exe, with any arguments. It starts with a path variable (as above), then plain folder names; no wildcards, no `..` |
| `launch:spotify:` | Open the bare `spotify:` URI, which starts whatever app is registered for it. Nothing after the colon, no arguments |

There's no list of approved apps: running an exe is as powerful as it sounds, and the user takes that risk knowingly. Grants are stored as the exact text, so an update that changes a target (another exe, another folder) is a new permission and asks again.

`pipe:` takes a name from a fixed list, not free text: a free pipe name could reach services you can't judge, like an elevated updater's.

| Permission | Opens | Shown as |
|---|---|---|
| `pipe:discord-ipc` | `\\.\pipe\discord-ipc-0` … `discord-ipc-9` | Talk to Discord on this PC |

The app only moves bytes: what goes through the pipe is up to the plugin.

These don't need permissions: the plugin's own storage, settings, state, translations and views, opening or closing the island, and its own shortcuts.

**Ask for as little as you can.** Name exact hosts, not wildcards, and the narrowest folder that works. Users read this list.

## How it's enforced

Several layers, so a mistake in one doesn't open everything:

1. **Sandboxed iframe** (`sandbox="allow-scripts"`). Each page gets an opaque origin, so it has no access to the island's page, no cookies or storage, no popups, no forms, and no top-level navigation.
2. **Content Security Policy** on every file the `plugin://` protocol serves. It allows only the plugin's own files and the SDK: `connect-src 'none'` blocks fetch, XHR, WebSocket and EventSource, remote images, fonts and media are blocked, and so are frames and workers. The SDK also removes WebRTC, which CSP doesn't cover.
3. **Navigation guard.** On Windows, a plugin frame can't navigate away from the `plugin://` protocol.
4. **No app API.** The app's IPC isn't available inside plugin frames. A plugin only reaches the app through `postMessage` to the island's host, which identifies it by the frame the message came from, never by anything the message claims.
5. **The app checks again.** Network, file and clipboard calls are checked in Rust against the permissions the user granted, so even a bug in the host can't widen them. Network requests don't follow redirects, so a granted host can't bounce the plugin elsewhere.
6. **WebAssembly backends** (SDK 1.2) can only call the functions the app imports into them, each checked against the grants in Rust. WASI's filesystem and sockets are linked with no folders and no network, so they reach nothing. Each backend has 64 MB of memory and 1 second per call; three traps in a minute suspend it until you reload it. See [backend.md](backend.md).
7. **Integrity.**
   - When installing, the package's SHA-256 has to match the one in the source's index, or nothing is unpacked.
   - Unpacking rejects entries that would land outside the plugin's folder, links, and oversized archives.
   - The SHA-256 of every file is recorded. At every start, a plugin whose files changed or went missing doesn't load ("its files changed after it was installed"), and every file served to it is checked against its hash again.

### What the hashes do and don't promise

They guarantee that what runs is **exactly what the source published** when you installed it, and that nothing changed it on disk afterwards. They don't say **who** wrote it: whoever controls the source's repository controls its index and hashes. Only add sources you trust, the way you would with browser extensions. Signed sources (a key pinned when adding the source) are on the roadmap.

### Developer mode

Plugins loaded from a folder are served as they are, without hashes, so you can rebuild and reload them. They're marked **Developer** in the settings. Their permissions are granted as declared, since you're the author.

### Known limits

- CSP doesn't cover a page navigating *itself* to another URL, which could carry data out through the address. On Windows the app cancels any navigation of a plugin frame that leaves the `plugin://` protocol (WebView2 frame events). Other platforms aren't supported by the app.
- Plugin panels share the island's renderer budget: a plugin that spins the CPU slows the island down. Turn it off or remove it.
