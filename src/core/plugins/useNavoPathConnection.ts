import { useEffect, useState } from "react";
import { command, isTauri } from "../bridge";
import { useSettings } from "../settings";
import { resolveNavoPathConnection } from "./navopathConnection";
import { pluginCredentialReference, useInstalledPlugins, useResolvedPluginSettings } from "./registry";

/** Calendar and widget read the same saved credentials in every window. */
export function useNavoPathConnection() {
	const settings = useSettings();
	const plugin = useInstalledPlugins().find((item) => item.manifest.id === "com.island.navopath");
	const resolved = useResolvedPluginSettings(plugin);
	const [legacy, setLegacy] = useState<Record<string, unknown>>();
	const legacyToken = settings["calendar.navopath.token"];
	const useLegacyReference = isTauri && !plugin && legacyToken === pluginCredentialReference;
	useEffect(() => {
		if (!useLegacyReference) return;
		let active = true;
		void command<Record<string, unknown>>("plugin_resolve_settings", { id: "com.island.navopath" })
			.then((value) => {
				if (active) setLegacy(value);
			})
			.catch(() => {});
		return () => {
			active = false;
		};
	}, [useLegacyReference]);
	if (useLegacyReference) return resolveNavoPathConnection(legacy);
	return resolveNavoPathConnection(plugin ? (resolved ?? { token: "" }) : undefined, settings);
}
