import type { ComponentType, ReactNode } from "react";
import type { MessageKey } from "./i18n";
import type { PluginInfo, PluginModuleDef } from "./plugins/types";
import type { SettingDef } from "./settings";
import type { ShortcutId } from "./shortcuts";

/** What a module wants the island to render right now. */
export interface ModuleView {
	/** Wants a spot in the compact island (e.g. music playing, Claude working). */
	active: boolean;
	/** Higher wins the main compact slot; the runner-up becomes the side bubble. */
	priority: number;
	/** Small glyph used for the side bubble and the tab bar. */
	icon: ReactNode;
	/** Compact pill content. Required when `active`. */
	compact?: {
		left: ReactNode;
		right: ReactNode;
		/** Pill width in px (default 300). */
		width?: number;
	};
	/**
	 * Persistent bubble on the island's left while it is collapsed, shown even
	 * when the module isn't `active` (e.g. a counter). Clicking it opens the
	 * module's tab.
	 */
	ambient?: ReactNode;
	/**
	 * One-line alert shown instead of the full panel when this module peeks or
	 * waits on the user (`forceExpanded`): no tab bar, sized to its content.
	 * Hovering it doesn't open the panel (its buttons stay put under the
	 * pointer); a click on its background does. The content fills the whole
	 * row, so it brings its own icon, text and buttons.
	 */
	alert?: ModuleAlert;
	/** Full panel shown on hover / peek. */
	expanded: ReactNode;
	/** Panel size in px (default 560×190). */
	expandedSize?: { width: number; height: number };
	/** Small controls in the tab bar, next to the gear, while this tab is open (e.g. volume). */
	tabBarExtra?: ReactNode;
	/**
	 * Changing this value makes the island briefly auto-expand ("peek") to show
	 * this module, e.g. a new track started. `undefined` never peeks.
	 */
	activityKey?: string;
	/**
	 * Left out of the tab bar (e.g. an empty shelf). It can still own the
	 * compact island, peek, or be opened by `expand(id)`.
	 */
	hidden?: boolean;
	/**
	 * Shown as a page of another module's tab (its id): it stays out of the
	 * tab bar, and while it's open that module's tab is the highlighted one.
	 */
	partOf?: string;
	/** Color of the module's tab ring in the Windows Island style. */
	accent?: string;
	/**
	 * Waiting on the user (e.g. a permission to answer): opening the island
	 * goes to this module's tab instead of the last one used.
	 */
	attention?: boolean;
	/** Keeps the island open until this module's required action is resolved. */
	forceExpanded?: boolean;
	/**
	 * What it waits on holds up work (a permission an agent asks for): it may
	 * open the island during quiet hours, if the user allows that.
	 */
	blocking?: boolean;
}

export interface IslandModule {
	id: string;
	/** Translation key of the tab / settings card title. */
	title: MessageKey;
	/** Static glyph for the settings sidebar. */
	settingsIcon?: ReactNode;
	/** Whether the module starts on before the user toggles it. Defaults to true. */
	enabledByDefault?: boolean;
	/**
	 * React hook returning the module's current view. Called on every render of
	 * the island, in registry order, so it must follow the rules of hooks.
	 */
	useView: () => ModuleView;
	/** Toggles shown under this module in the settings window. */
	settings?: SettingDef[];
	/**
	 * Hook returning the keys of `settings` that don't apply to this machine
	 * (e.g. battery alerts on a desktop); the settings window leaves them out.
	 */
	useHiddenSettings?: () => string[];
	/** Extra custom UI for the settings window (e.g. integration status), shown in a card. */
	SettingsSection?: ComponentType;
	/** `SettingsSection` lays out its own cards instead of sitting in one. */
	settingsSectionCards?: boolean;
	/** Global shortcut that opens it, editable on its settings page. */
	shortcut?: ShortcutId;
	/** More global shortcuts of its own (e.g. one that opens a page of it), listed with it in the settings. */
	shortcuts?: ShortcutId[];
	/**
	 * Set on a plugin's module (`core/plugins/modules.tsx`): its view comes
	 * from the plugin, not from `useView`.
	 */
	plugin?: { plugin: PluginInfo; def: PluginModuleDef };
}

/** An enabled module together with its current view. */
export interface ModuleEntry {
	module: IslandModule;
	view: ModuleView;
}

/**
 * `hidden`: a fullscreen app is in front. `swallowed`: hidden in the tray's black hole.
 * `tucked`: shrunk to a sliver, out of the way of the app in front (see `useCovered`).
 */
export type IslandMode = "hidden" | "swallowed" | "tucked" | "idle" | "compact" | "alert" | "peek" | "expanded";

/** See {@link ModuleView.alert}. */
export interface ModuleAlert {
	content: ReactNode;
	/** Width in px (default {@link ALERT_SIZE}). */
	width?: number;
	/** Height in px (default {@link ALERT_SIZE}). */
	height?: number;
	/** Nothing to click in it (just news): hovering opens the full panel, as on the resting island. */
	opensOnHover?: boolean;
}

/** Default size of an alert (px). */
export const ALERT_SIZE = { width: 420, height: 60 };
