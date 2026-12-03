export const SETTINGS_HOME_EVENT = "settings://navigate-home";

export function resolveSettingsRoute(currentPath: string, requestedPath: string | null, resetToHome = false) {
	if (resetToHome) return "/";
	return requestedPath ?? currentPath;
}
