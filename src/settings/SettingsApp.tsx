import { CommandIcon, InfoIcon, MousePointerClickIcon, PaletteIcon, PuzzleIcon, SettingsIcon } from "lucide-react";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { cn } from "../core/cn";
import { useSyncLocale, useT } from "../core/i18n";
import { usePluginUpdates } from "../core/plugins/store";
import { useSettings } from "../core/settings";
import { ModulesNav } from "./components/ModulesNav";
import { NavItem, NavSection } from "./components/NavItem";
import { TitleBar } from "./components/TitleBar";
import { AboutPage } from "./pages/AboutPage";
import { AppearancePage } from "./pages/AppearancePage";
import { BehaviorPage } from "./pages/BehaviorPage";
import { GeneralPage } from "./pages/GeneralPage";
import { ModulePage } from "./pages/ModulePage";
import { ModulesPage } from "./pages/ModulesPage";
import { PluginPage } from "./pages/plugins/PluginPage";
import { PluginsPage } from "./pages/plugins/PluginsPage";
import { ShortcutsPage } from "./pages/ShortcutsPage";

/** Thin rounded scrollbar thumb, inset from the edges (sidebar and pages). */
const scrollbar =
	"[&::-webkit-scrollbar]:w-2.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:border-3 [&::-webkit-scrollbar-thumb]:border-solid [&::-webkit-scrollbar-thumb]:border-transparent [&::-webkit-scrollbar-thumb]:bg-white/12 [&::-webkit-scrollbar-thumb]:bg-clip-padding";

/**
 * Settings window: frameless, with a sidebar in two groups — the app itself
 * (general, appearance, behavior) and the island's modules (one page listing
 * them all, each also folded under it in the sidebar, opening its own
 * settings) — plus about. Pages are routes in a `MemoryRouter`, since the
 * window has no URL.
 */
export function SettingsApp() {
	const values = useSettings();
	const t = useT();
	const pluginUpdates = usePluginUpdates();
	useSyncLocale();

	return (
		<MemoryRouter>
			<div className="flex h-full flex-col" data-settings>
				<TitleBar />
				<div className="flex min-h-0 flex-1">
					<nav className="flex w-53 flex-none flex-col gap-2 px-2.5 pt-2 pb-4">
						{/*
						 * Scrolls on its own when the module list outgrows the window; "About" stays
						 * pinned below. The scrollbar's gutter sits in the sidebar's right padding,
						 * so the entries keep their width whether it shows or not.
						 */}
						<div
							className={cn(
								"-mr-2.5 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto [scrollbar-gutter:stable] *:shrink-0",
								scrollbar,
							)}
						>
							<NavSection label={t("settings.section.app")} />
							<NavItem to="/" icon={<SettingsIcon size={15} />} label={t("settings.general")} />
							<NavItem to="/appearance" icon={<PaletteIcon size={15} />} label={t("appearance.title")} />
							<NavItem to="/behavior" icon={<MousePointerClickIcon size={15} />} label={t("behavior.title")} />
							<NavSection label={t("settings.section.island")} />
							<ModulesNav values={values} />
							<NavItem to="/shortcuts" icon={<CommandIcon size={14} />} label={t("shortcuts.title")} />
							<NavItem
								to="/plugins"
								end={false}
								icon={<PuzzleIcon size={14} />}
								label={t("plugins.title")}
								badge={
									pluginUpdates.length ? t("plugins.updates.badge", { count: String(pluginUpdates.length) }) : undefined
								}
							/>
						</div>
						<NavItem to="/about" icon={<InfoIcon size={15} />} label={t("settings.about.title")} />
					</nav>
					<main
						className={cn(
							"min-w-0 flex-1 overflow-y-auto rounded-tl-xl bg-[#121217] shadow-[inset_1px_1px_0_var(--hairline)]",
							scrollbar,
						)}
					>
						<Page>
							<Routes>
								<Route index element={<GeneralPage values={values} />} />
								<Route path="appearance" element={<AppearancePage values={values} />} />
								<Route path="behavior" element={<BehaviorPage values={values} />} />
								<Route path="modules" element={<ModulesPage values={values} />} />
								<Route path="modules/:id" element={<ModulePage values={values} />} />
								<Route path="shortcuts" element={<ShortcutsPage values={values} />} />
								<Route path="plugins" element={<PluginsPage values={values} />} />
								<Route path="plugins/:id" element={<PluginPage values={values} />} />
								<Route path="about" element={<AboutPage />} />
							</Routes>
						</Page>
					</main>
				</div>
			</div>
		</MemoryRouter>
	);
}

/** Fades each page in when the route changes. */
function Page({ children }: { children: ReactNode }) {
	const { pathname } = useLocation();
	return (
		<motion.div
			key={pathname}
			className="mx-auto flex max-w-170 flex-col gap-3.5 px-9 pt-7 pb-10 select-text"
			initial={{ opacity: 0, y: 6 }}
			animate={{ opacity: 1, y: 0 }}
			transition={{ duration: 0.18, ease: "easeOut" }}
		>
			{children}
		</motion.div>
	);
}
