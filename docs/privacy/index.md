# Privacy Policy — Island for Windows

*Last updated: December 20, 2026*

Island for Windows ("the app") is a free, open-source desktop app published at [github.com/HeyyCzer/windows-island](https://github.com/HeyyCzer/windows-island). This policy explains what data the app touches, where it goes and how to remove it.

## The short version

- The app runs entirely on your computer. **There is no server of ours**: no account, no analytics, no telemetry, no ads, no crash reporting.
- We (the developers) **never receive any of your data**.
- When a feature needs an online service (Google Calendar, Spotify, GitHub, Anthropic, YouTube, LRCLIB, Open-Meteo, OpenStreetMap, update checks, release notes), the app talks to that service directly from your computer, and only after you turn that feature on (update checks and release notes are on by default).
- We do not sell, rent or share your data with anyone.

## What stays on your computer

| Data | Where | Why |
| --- | --- | --- |
| Settings | `%APPDATA%\com.heyyczer.dynamicisland\settings.json` | Remember your preferences |
| Tokens and private links (Google Calendar and Spotify refresh tokens, GitHub token, private calendar feed URLs) | Windows Credential Manager | Keep secrets out of plain-text files |
| Shelf items (paths to files you dropped, not the files) | `%APPDATA%\com.heyyczer.dynamicisland\shelf.json` | Keep the shelf between restarts |
| Screenshots and attachments for Ask Claude, clipboard pictures | `%APPDATA%\com.heyyczer.dynamicisland\` and, when you choose to keep a picture, *Pictures\Screenshots* | Attach them to a question or let you drag them out |
| Calendar events, clipboard text, mirrored notifications, now-playing info, system stats, the text read off the screen by Find on screen | Memory only | Show them in the island; gone when the app closes |

The app reads, without uploading anywhere, information Windows and other apps already keep on your computer: media playback info, Windows notifications (only after you enable the Notifications module), the clipboard (anything copied by password managers is ignored), battery, volume, Bluetooth devices, performance counters, and Claude Code's local transcripts and settings in `~/.claude`.

## How your data is protected

Because the app has no server, none of your data ever reaches us, so there is no database of ours that could leak. On your computer and on the way to the services you connect, the app protects it like this:

- **Encrypted in transit.** Every request to Google, GitHub, Anthropic, YouTube, LRCLIB, Open-Meteo and OpenStreetMap uses HTTPS (TLS). Google user data is never sent over an unencrypted connection.
- **Encrypted at rest.** Secrets (the Google refresh token, the GitHub token and private calendar feed URLs) are kept only in the Windows Credential Manager, which encrypts them with Windows Data Protection (DPAPI) tied to your Windows user account. They are never written to settings files, logs or any other plain-text file, and other Windows users on the same computer cannot read them.
- **Secure sign-in.** Google sign-in happens on Google's own page; the app never sees your password. It uses OAuth with PKCE (S256) and a random `state` value, and the browser returns to a one-time server on `127.0.0.1` (a random port, reachable only from your computer) that closes as soon as sign-in finishes or after three minutes.
- **Least privilege.** The app requests only the read-only scope `calendar.readonly`, so it cannot change or delete anything in your Google account.
- **Short-lived, memory-only access.** Google access tokens expire after about an hour and are kept in memory only. Calendar events are kept in memory only, are never written to disk, logs or caches, and are discarded when the app closes or you disconnect.
- **Local only.** The app's built-in servers (the local API, the Claude Code bridge and the sign-in redirect) listen on `127.0.0.1` only and cannot be reached from your network or the internet.
- **Sensitive clipboard content skipped.** Anything password managers mark as private is never read, and clipboard pictures saved for dragging are deleted every time the app starts.
- **Revocation.** **Disconnect** revokes the Google token with Google and deletes it from your computer.
- **Open source.** All of the app's code is public at [github.com/HeyyCzer/windows-island](https://github.com/HeyyCzer/windows-island), so anyone can check how data is handled. Security problems can be reported through the repository's issues.

## Online services

Each one is used only when the related module is enabled.

### Google Calendar

If you click **Connect Google Calendar**, you sign in on Google's own page and grant the app the read-only scope `https://www.googleapis.com/auth/calendar.readonly`.

- **What is accessed:** your calendar list (name, color, whether it is selected/primary) and events within a short window around today (title, start/end, location, description, status, meeting links).
- **How it is used:** only to show your upcoming events and meeting links inside the island. The app cannot create, change or delete anything in your calendar.
- **Where it goes:** requests go directly from your computer to Google (`accounts.google.com`, `oauth2.googleapis.com`, `www.googleapis.com`). Event data is kept in memory only and is never written to disk or sent to anyone else, including us.
- **Storage:** only the OAuth refresh token is stored, in the Windows Credential Manager.
- **Disconnecting:** **Disconnect** in the app revokes the token with Google and deletes it from your computer. You can also revoke access at any time at [myaccount.google.com/permissions](https://myaccount.google.com/permissions).

The app's use and transfer of information received from Google APIs adheres to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements. Google user data is not used for advertising, is not sold, is not transferred to third parties, is not used to train AI models, and is not read by humans.

### Spotify

If Spotify plays on another device (a phone, a speaker, another computer), you can connect your Spotify account in the Music settings so the island's volume slider controls that device. You create your own Spotify app, paste its Client ID, and sign in on Spotify's own page, granting the scopes `user-read-playback-state` and `user-modify-playback-state`.

- **What is accessed:** the device your account is playing on (its name and volume), read every few seconds while the music panel shows Spotify playing elsewhere.
- **How it is used:** only to show that volume next to the island's gear and to change it when you move the slider. Nothing else in your account is read or changed.
- **Where it goes:** requests go directly from your computer to Spotify (`accounts.spotify.com`, `api.spotify.com`) over HTTPS. Sign-in uses OAuth with PKCE (S256) and a random `state`; the browser returns to `127.0.0.1:43821` (fixed, because Spotify requires a registered redirect), reachable only from your computer and closed when sign-in ends or after three minutes.
- **Storage:** the Client ID and the refresh token are stored in the Windows Credential Manager. Access tokens are kept in memory only.
- **Disconnecting:** **Disconnect** deletes the token from your computer (Spotify has no endpoint to revoke it). You can remove the app's access at any time at [spotify.com/account/apps](https://www.spotify.com/account/apps/).

### Calendar feeds (iCal)

Calendar links you add are fetched directly from the server that hosts them. The links are stored in the Windows Credential Manager.

### GitHub

To count open issues for the repositories you follow, the app calls `api.github.com`, anonymously or with your GitHub CLI login or a token you provide (stored in the Windows Credential Manager).

### Claude Code and Anthropic

- **Plan limits:** the app sends the OAuth token that Claude Code already keeps in `~/.claude/.credentials.json` to `api.anthropic.com` only, to read your usage limits.
- **Ask Claude:** questions, and any screenshot or file you attach, are passed to the Claude Code CLI (`claude -p`) installed on your computer, which sends them to Anthropic under your own Claude account. [Anthropic's privacy policy](https://www.anthropic.com/legal/privacy) applies to that.
- **Integration:** when you enable it, the app adds hooks and a statusline bridge to `~/.claude/settings.json` (with a backup). These send session status only to the app itself on `127.0.0.1`.

### YouTube

To play a muted copy of a YouTube video you are watching in your browser, the app searches `youtube.com` for the current track's title and artist. YouTube's privacy policy applies to that request.

### Synced lyrics (LRCLIB)

When you turn on **Synced lyrics** (**Settings → Modules → Music**, off by default), the app looks up the current track on LRCLIB (`lrclib.net`), a free lyrics database: it sends the track's title, artist, album and length. Each track is looked up once per session. LRCLIB's own terms apply to that request.

### Weather (Open-Meteo)

When you turn on the **Weather** module (off by default) and pick a city, the app gets the forecast from Open-Meteo (`open-meteo.com`). The city is found by the name you type (sent to Open-Meteo's geocoding service), never from your IP address; after that, only its coordinates are sent, every 15 minutes, while the module is on. The chosen city is kept in the app's settings file on your computer. Open-Meteo's own terms apply to those requests.

If you turn on **Use this PC's location** instead (off by default), the app asks Windows where the computer is, through Windows location services, which you have to allow in Windows (**Settings → Privacy & security → Location**). The position is rounded to about a kilometer before it is used, and only those rounded coordinates are sent to Open-Meteo. To show the place's name, they are also sent once per place to OpenStreetMap's Nominatim service (`nominatim.openstreetmap.org`); Nominatim's own usage policy and the OpenStreetMap Foundation's privacy policy apply to that request. The position isn't saved by the app.

### Updates

The app checks GitHub Releases for new versions. On the beta update channel (**Settings → About**), it first asks the GitHub API (`api.github.com`) for the list of releases, to find the newest pre-release. GitHub sees a normal download request (such as your IP address), as with any website.

### What's new

After an update, the app opens a "What's new" window with that version's release notes (you can turn this off in **Settings → General**, and open it any time from the tray menu or **Settings → About**). The text of the notes ships with the app; while the window is open, it loads their pictures and short videos from the project's website (`island.heyyczer.com`, hosted on GitHub Pages) or, for a note that links one, from another site such as GitHub, and the thumbnails of YouTube videos from `i.ytimg.com`. Those servers see a normal request (such as your IP address), as with any website; we don't get their logs. A YouTube video only plays when you click it, in your browser.

### Local API

The app listens on `127.0.0.1:5199`, reachable only from your own computer, so your scripts can send it alerts.

## Third-party services

When the app talks to Google, Spotify, GitHub, Anthropic, YouTube, LRCLIB, Open-Meteo or OpenStreetMap, those companies process the request under their own privacy policies. We have no access to that data.

## Deleting your data

- Disconnect Google Calendar or Spotify, or remove GitHub tokens and feeds, in **Settings**.
- Uninstall the app and delete `%APPDATA%\com.heyyczer.dynamicisland`.
- Disabling the Claude Code integration in **Settings** restores your previous `~/.claude/settings.json`.

## Children

The app is not directed at children under 13 and does not knowingly collect data from them.

## Changes

Changes to this policy are published in this file, with the date at the top updated. The full history is in the repository's commit log.

## Contact

Questions or requests: open an issue at [github.com/HeyyCzer/windows-island/issues](https://github.com/HeyyCzer/windows-island/issues).
