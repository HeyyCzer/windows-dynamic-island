import {
	ActivityIcon,
	CommandIcon,
	InfoIcon,
	LayoutGridIcon,
	PaletteIcon,
	SettingsIcon,
	StoreIcon,
} from "lucide-react";
import { motion } from "motion/react";
import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router";
import { SettingsInterfaceContext } from "../components/ui/card";
import { useTauriEvent } from "../core/bridge";
import { useSyncLocale, useT } from "../core/i18n";
import { appearanceSettings, readSetting, useSettings } from "../core/settings";
import { NavItem, NavSection } from "./components/NavItem";
import { TitleBar } from "./components/TitleBar";
import { resolveSettingsRoute, SETTINGS_HOME_EVENT } from "./navigation";
import { AboutPage } from "./pages/AboutPage";
import { AppearancePage } from "./pages/AppearancePage";
import { DiagnosticsPage } from "./pages/DiagnosticsPage";
import { GeneralPage } from "./pages/GeneralPage";
import { MarketplacePage } from "./pages/MarketplacePage";
import { ModulePage } from "./pages/ModulePage";
import { ModulesPage } from "./pages/ModulesPage";
import { PluginPage } from "./pages/PluginPage";
import { ShortcutsPage } from "./pages/ShortcutsPage";

/**
 * Settings window: frameless, with a sidebar in two groups — the app itself
 * (general, appearance) and the island's modules (one page listing them all,
 * each opening its own settings) — plus about. Pages are routes in a
 * `MemoryRouter`, since the window has no URL.
 */
export function SettingsApp() {
	const values = useSettings();
	useSyncLocale();

	return (
		<MemoryRouter>
			<SettingsContent values={values} />
		</MemoryRouter>
	);
}

function SettingsContent({ values }: { values: Record<string, unknown> }) {
	const t = useT();
	const { pathname } = useLocation();
	const navigate = useNavigate();
	const content = useRef<HTMLElement>(null);

	useLayoutEffect(() => {
		if (content.current && content.current.dataset.route !== pathname) {
			content.current.scrollTop = 0;
			content.current.dataset.route = pathname;
		}
	}, [pathname]);

	// A second launch should reopen Settings at its home page, not a stale plugin route.
	useTauriEvent(SETTINGS_HOME_EVENT, () => {
		navigate(resolveSettingsRoute(pathname, null, true));
	});

	// Listen for remote navigate events (e.g. from island widget clicking "配置")
	useEffect(() => {
		const checkNavigate = () => {
			try {
				const target = localStorage.getItem("settings_navigate");
				if (target) {
					localStorage.removeItem("settings_navigate");
					navigate(resolveSettingsRoute(pathname, target));
				}
			} catch {}
		};
		checkNavigate();
		window.addEventListener("storage", checkNavigate);
		return () => window.removeEventListener("storage", checkNavigate);
	}, [navigate, pathname]);

	const isMarketplaceActive = pathname === "/marketplace" || pathname.startsWith("/plugins");
	const interfaceStyle = readSetting(values, appearanceSettings.settingsInterface);
	const theme = readSetting(values, appearanceSettings.settingsTheme);

	return (
		<div
			className="settings-shell flex h-full min-h-0 min-w-0 flex-col"
			data-settings
			data-settings-interface={interfaceStyle}
			data-settings-theme={theme}
		>
			<TitleBar />
			<div className="flex min-h-0 flex-1">
				<nav className="settings-sidebar flex min-h-0 w-53 flex-none flex-col gap-0.5 overflow-y-auto px-2.5 pt-2 pb-4">
					<NavSection label={t("settings.section.app")} />
					<NavItem to="/" icon={<SettingsIcon size={15} />} label={t("settings.general")} />
					<NavItem to="/appearance" icon={<PaletteIcon size={15} />} label={t("appearance.title")} />
					<NavSection label={t("settings.section.island")} />
					{/* Stays highlighted on each module's own page too. */}
					<NavItem to="/modules" end={false} icon={<LayoutGridIcon size={14} />} label={t("modules.title")} />
					<NavItem
						to="/marketplace"
						active={isMarketplaceActive}
						icon={<StoreIcon size={14} />}
						label={t("marketplace.title")}
					/>
					<NavItem to="/shortcuts" icon={<CommandIcon size={14} />} label={t("shortcuts.title")} />
					<NavItem to="/diagnostics" icon={<ActivityIcon size={14} />} label={t("diagnostics.title")} />
					<div className="flex-1" />
					<NavItem to="/about" icon={<InfoIcon size={15} />} label={t("settings.about.title")} />
				</nav>
				<SettingsInterfaceContext.Provider value={interfaceStyle}>
					<main
						ref={content}
						className="settings-content min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto rounded-tl-xl shadow-[inset_1px_1px_0_var(--hairline)] [&::-webkit-scrollbar]:w-2.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:border-3 [&::-webkit-scrollbar-thumb]:border-solid [&::-webkit-scrollbar-thumb]:border-transparent [&::-webkit-scrollbar-thumb]:bg-white/12 [&::-webkit-scrollbar-thumb]:bg-clip-padding"
					>
						<Page>
							<Routes>
								<Route index element={<GeneralPage values={values} />} />
								<Route path="appearance" element={<AppearancePage values={values} />} />
								<Route path="modules" element={<ModulesPage values={values} />} />
								<Route path="modules/:id" element={<ModulePage values={values} />} />
								<Route path="plugins/:id" element={<PluginPage values={values} />} />
								<Route path="marketplace" element={<MarketplacePage />} />
								<Route path="shortcuts" element={<ShortcutsPage values={values} />} />
								<Route path="diagnostics" element={<DiagnosticsPage values={values} />} />
								<Route path="about" element={<AboutPage values={values} />} />
							</Routes>
						</Page>
					</main>
				</SettingsInterfaceContext.Provider>
			</div>
		</div>
	);
}

/** Fades each page in when the route changes. */
function Page({ children }: { children: ReactNode }) {
	const { pathname } = useLocation();
	return (
		<motion.div
			key={pathname}
			className="mx-auto flex min-h-full w-full min-w-0 max-w-170 flex-col gap-3.5 px-9 pt-7 pb-10 select-text"
			initial={{ opacity: 0, y: 6 }}
			animate={{ opacity: 1, y: 0 }}
			transition={{ duration: 0.18, ease: "easeOut" }}
		>
			{children}
		</motion.div>
	);
}
