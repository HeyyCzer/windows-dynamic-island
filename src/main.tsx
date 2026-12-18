// Windows Dynamic Island
// Copyright (C) 2026 HeyyCzer <contato@rafaelpereira.me> and contributors
// Original by HeyyCzer - https://github.com/HeyyCzer
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses/>.
// Additional terms under GPLv3 section 7(b) apply: see the NOTICE file.

import { getCurrentWindow } from "@tauri-apps/api/window";
import React from "react";
import ReactDOM from "react-dom/client";
import { isTauri, startBridge } from "./core/bridge";
import { startPlugins } from "./core/plugins/store";
import { startSettings } from "./core/settings";
import "./styles.css";

startBridge();
startSettings();

// Same bundle for every window; pick the UI by window label
// (or `#settings` / `#pip` / `#whats-new` when previewing in a browser).
const label = isTauri ? getCurrentWindow().label : location.hash.slice(1) || "island";

// The PiP and "What's new" windows never show plugins.
if (label !== "pip" && label !== "whats-new") startPlugins();

// Once after an update, the island opens "What's new".
if (label === "island") import("./whats-new/auto").then((m) => m.checkWhatsNew());

// No browser context menu (reload, inspect…) in release builds.
if (import.meta.env.PROD) document.addEventListener("contextmenu", (e) => e.preventDefault());

// Browser preview only: fake wallpaper so the black island is visible.
if (!isTauri && label === "island") document.body.classList.add("preview");

type LoadUi = () => Promise<{ default: React.ComponentType }>;

// Each window loads only its own UI, so a webview doesn't keep the others' code in memory.
const windows: Record<string, LoadUi> = {
	island: async () => ({ default: (await import("./components/Island")).Island }),
	settings: async () => ({ default: (await import("./settings/SettingsApp")).SettingsApp }),
	pip: async () => ({ default: (await import("./pip/PipApp")).PipApp }),
	"whats-new": async () => ({ default: (await import("./whats-new/WhatsNewApp")).WhatsNewApp }),
};

const App = React.lazy(windows[label] ?? windows.island);

// Browser preview only: the panel that drives the mock (not in `?demo`, the README GIF).
// `import.meta.env.DEV` first, so release builds drop the chunk.
const showDevTools =
	import.meta.env.DEV && !isTauri && label === "island" && !new URLSearchParams(location.search).has("demo");
const DevTools = showDevTools && React.lazy(async () => ({ default: (await import("./dev/DevTools")).DevTools }));

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
	<React.StrictMode>
		<React.Suspense>
			<App />
			{DevTools && <DevTools />}
		</React.Suspense>
	</React.StrictMode>,
);
