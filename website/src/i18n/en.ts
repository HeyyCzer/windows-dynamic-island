import type { Lang } from ".";

const en = {
  htmlLang: "en",
  otherLang: { lang: "pt-br" as Lang, label: "Português" },
  meta: {
    title: "Island for Windows",
    description:
      "An iPhone-style island for your Windows desktop, at the top of the screen or in the taskbar: music, AI agents, weather, notifications and more.",
    privacyTitle: "Privacy Policy · Island for Windows",
  },
  island: {
    waiting: "Waiting for you",
    request: "Claude Code wants to run",
    command: "bun run build",
    project: "windows-island",
    allow: "Allow",
    always: "Always allow",
    deny: "Deny",
    working: "Building",
    denied: "Denied",
    done: "Build finished",
    track: "Midnight City",
    artist: "M83",
    album: "Hurry Up, We're Dreaming",
    nextTrack: "Blinding Lights",
    nextArtist: "The Weeknd",
    nextAlbum: "After Hours",
    app: "WhatsApp",
    sender: "Ana",
    message: "Are we still on for tonight?",
    now: "now",
    meeting: "Daily stand-up",
    soon: "in 5 min",
    join: "Join",
    pause: "Pause the demo",
    play: "Play the demo",
    captions: {
      music: "What's playing, from Spotify, your browser or any other player.",
      notify: "Notifications from WhatsApp, Teams, Outlook and other apps.",
      track: "A new song gets a quick peek, then the island shrinks back.",
      calendar: "A heads-up before your next meeting, with a button to join.",
      request: "Try the buttons. In the app, this is how you answer Claude Code without leaving what you're doing.",
      working: "Claude gets back to work, and the island gets out of your way.",
    },
  },
  hero: {
    title: "An island for your Windows desktop",
    lead: "At the top of the screen or in the taskbar, it shows what's playing, what your AI agents are doing, the weather and your notifications, and stays out of the way the rest of the time.",
    download: "Download for free",
    store: "Get it from Microsoft",
    storeBadge: "en-us",
    github: "View the source",
    note: "The GitHub download is free and open source. The Microsoft Store version is paid: buy it if you want to support the project. For Windows 10 and 11.",
  },
  demo: {
    title: "A minute with the island",
    alt: "The island in use: a WhatsApp message arrives, the next song starts, Claude Code asks to run a command, the volume changes, then the music and notifications tabs",
  },
  features: {
    agents: {
      title: "Your AI agents, live",
      body: "Claude Code, Codex and Antigravity, each in its own tab. See which session is working, which one is waiting for you and how much of your plan is left. Claude Code's permission requests show up in the island with the command, file or URL, so you can allow or deny them from there.",
      alt: "AI Agents panel with Claude, Codex and Antigravity tabs, plan limits, tokens used today, a 7-day chart and the live sessions",
    },
    alerts: {
      title: "Quick alerts, not pop-ups",
      body: "A permission request, an agent that finished, a new pull request, a copied screenshot, rain on the way: the island shows one short line instead of opening the whole panel. Click it, or hover the island, for the rest.",
      alt: "A one-line alert in the island: new pull request in HeyyCzer/windows-island",
    },
    music: {
      title: "Music from any player",
      body: "Spotify, browsers, Apple Music, VLC: anything in Windows' media controls. Track, artwork, a progress bar you can click, a visualizer and synced lyrics. A YouTube video plays muted right in the island, and Pin pops it out into a small floating window.",
      alt: "Expanded music panel with album art, track, a synced lyrics line, progress bar and controls",
    },
    weather: {
      title: "The weather, and a heads-up for rain",
      body: "Today's temperature, the next hours and the next 7 days. A small bubble beside the island shows the sky, and the island warns you when rain is likely in the next two hours.",
      alt: "Weather panel: 27° and partly cloudy in São Paulo, with the next hours",
    },
    taskbar: {
      title: "At the top, or in the taskbar",
      body: "Hang it from the top of the screen, or sit it in the taskbar, where it opens upward and is never in the way. Turn on frosted glass and it blurs the desktop behind it.",
      alt: "The island opened upward from the taskbar on the clock and calendar, with frosted glass",
      altClosed: "The island closed in the taskbar, left of the Start button: weather and GitHub bubbles and a Claude Code session thinking",
    },
    ask: {
      title: "Ask Claude from anywhere",
      body: "Press Ctrl+Alt+Space and type. It uses your Claude Code login, so you don't need an API key, and it can attach a screenshot of the window you were in.",
      alt: "Ask Claude inside the AI Agents tab, with a streamed answer",
    },
    launcher: {
      title: "Many modules, little clutter",
      body: "Pin the modules you use most to the tab bar and keep the rest one click away in the launcher. Drag to reorder them, turn off the ones you don't need, or swap the tab bar for page dots.",
      alt: "Launcher showing every module as a tile",
    },
    plugins: {
      title: "More modules with plugins",
      body: "Install plugins from the marketplace in the settings. They run in a sandbox, can only do what you allow, and update themselves. Writing one takes a little HTML and JavaScript.",
      alt: "Plugins marketplace in the settings, with the Counter, Pomodoro and Water examples",
    },
    shelf: {
      title: "A shelf and a clipboard",
      body: "Drop files on the island to keep them until you drag them into another app. What you copy shows up for a moment, and the last 20 items stay in a list.",
      alt: "Shelf holding a PDF, a folder and a picture",
    },
  },
  looks: {
    title: "A black notch or a glowing pill",
    body: "Keep it as a plain black notch hanging from the top edge, or switch to a floating pill with a rim in one of seven gradients, or two colors of your own.",
    items: ["Notch", "Windows Island, classic", "Windows Island, thin mono", "Windows Island, Aurora with glow"],
  },
  more: {
    title: "And also",
    items: [
      ["Notifications", "WhatsApp, Teams, Outlook, Discord and other apps, mirrored from Windows."],
      ["Calendar", "Your next meetings from Google Calendar or any iCal link, with a button to join."],
      ["GitHub", "Issues, pull requests, commits and releases of the repositories you follow."],
      ["Find on screen", "Ctrl+Alt+F finds any text on your monitors, even inside pictures, and takes the mouse to each match."],
      ["Hydration", "A reminder to drink water that counts your glasses toward a daily goal."],
      ["System monitor", "CPU, memory, GPU and network, with a warning when something stays maxed out."],
      ["Live activities", "Volume, battery, Bluetooth headphones, and anything your scripts send to the local API."],
      ["Quiet hours", "Pick the days and times when nothing opens the island by itself."],
      ["Out of the way", "Hides during fullscreen games and videos, expands on hover and scrolls through tabs with the mouse wheel."],
    ],
  },
  privacy: {
    title: "Your data stays on your computer",
    body: "No account, no analytics, no telemetry. When a module needs an online service, like Google Calendar, GitHub or the weather, the app talks to it directly, and only after you turn that module on.",
    link: "Read the privacy policy",
  },
  footer: {
    version: "Latest version",
    license: "Licensed under GPL-3.0",
    privacy: "Privacy policy",
    issues: "Report a problem",
  },
  policy: {
    back: "Back to the home page",
  },
};

export default en;
export type Strings = typeof en;
