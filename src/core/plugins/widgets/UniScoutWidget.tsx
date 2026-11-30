import { ExternalLinkIcon, GraduationCapIcon, SearchIcon, StarIcon, Trash2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Input, Select } from "../../../components/ui/form";
import { command, openExternal } from "../../bridge";
import { useT } from "../../i18n";
import { useIsland } from "../../island";
import { type Course, clearUniScoutCache, courses, type School, schools, UNI_SCOUT } from "./uniscoutClient";

type Choice = { id: string; name: string; university: string; year: number; url: string };
type Search = { query: string; school: string; university?: string };
const choicesKey = "island.uniscout.choices";
const searchesKey = "island.uniscout.searches";
const button =
	"inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs hover:bg-white/15 disabled:opacity-50";
function readList<T>(key: string, isItem: (item: unknown) => item is T, strict = false): T[] {
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
		return Array.isArray(saved) ? saved.filter(isItem) : [];
	} catch (error) {
		if (strict) throw error;
		return [];
	}
}

function isChoice(item: unknown): item is Choice {
	return (
		!!item &&
		typeof item === "object" &&
		"id" in item &&
		typeof item.id === "string" &&
		"name" in item &&
		typeof item.name === "string"
	);
}

function isSearch(item: unknown): item is Search {
	return (
		!!item &&
		typeof item === "object" &&
		"query" in item &&
		typeof item.query === "string" &&
		"school" in item &&
		typeof item.school === "string" &&
		/^(?:\d{1,16})?$/.test(item.school) &&
		(!("university" in item) || typeof item.university === "string")
	);
}

function sameSearch(a: Search, b: Search) {
	return a.school === b.school && a.query.trim().toLowerCase() === b.query.trim().toLowerCase();
}

export function UniScoutWidget({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const { keepOpen } = useIsland();
	const searchInput = useRef<HTMLInputElement>(null);
	const ownsKeyboard = useRef(false);
	const focusRequest = useRef(0);
	const year =
		typeof settings.entryYear === "number" && settings.entryYear >= 2027 && settings.entryYear <= 2100
			? Math.round(settings.entryYear)
			: 2027;
	const [tab, setTab] = useState(settings.defaultPage === "choices" ? "choices" : "search");
	const [connected, setConnected] = useState(() => localStorage.getItem("island.uniscout.connected") === "true");
	const [universities, setUniversities] = useState<School[]>([]);
	const [choices, setChoices] = useState(() => readList(choicesKey, isChoice));
	const [savedSearches, setSavedSearches] = useState(() => readList(searchesKey, isSearch));
	const [saveError, setSaveError] = useState("");
	const [query, setQuery] = useState("");
	const [school, setSchool] = useState("");
	const [rows, setRows] = useState<Course[]>([]);
	const [total, setTotal] = useState(0);
	const [offset, setOffset] = useState(0);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [lastSync, setLastSync] = useState(() => Number(localStorage.getItem("island.uniscout.lastSync") ?? 0));
	const generation = useRef(0);
	useEffect(() => {
		const refresh = (event: StorageEvent) => {
			if (event.key === choicesKey) setChoices(readList(choicesKey, isChoice));
			if (event.key === searchesKey) setSavedSearches(readList(searchesKey, isSearch));
		};
		window.addEventListener("storage", refresh);
		return () => window.removeEventListener("storage", refresh);
	}, []);
	useEffect(
		() => () => {
			generation.current += 1;
		},
		[],
	);
	useEffect(
		() => () => {
			keepOpen(false, "uniscout-search");
			keepOpen(false, "uniscout-request");
			if (ownsKeyboard.current && document.hasFocus()) void command("restore_focus").catch(() => {});
			ownsKeyboard.current = false;
		},
		[keepOpen],
	);

	const focusSearch = (input: HTMLInputElement) => {
		const request = ++focusRequest.current;
		keepOpen(true, "uniscout-search");
		ownsKeyboard.current = true;
		void command("focus_island")
			.then(() => {
				if (searchInput.current === input && focusRequest.current === request && document.activeElement !== input)
					input.focus();
			})
			.catch((err: unknown) => {
				if (searchInput.current === input && focusRequest.current === request) setError(String(err));
			});
	};

	const synced = () => {
		const now = Date.now();
		setLastSync(now);
		localStorage.setItem("island.uniscout.lastSync", String(now));
	};
	const connect = async () => {
		if (busy) return;
		const current = ++generation.current;
		setBusy(true);
		keepOpen(true, "uniscout-request");
		setError("");
		try {
			const list = await schools();
			if (current !== generation.current) return;
			setUniversities(list);
			setConnected(true);
			localStorage.setItem("island.uniscout.connected", "true");
			synced();
		} catch (err) {
			if (current === generation.current) setError(String(err));
		} finally {
			if (current === generation.current) setBusy(false);
			keepOpen(false, "uniscout-request");
		}
	};

	const search = async (more = false, criteria = { query: query.trim(), school }) => {
		if (busy) return;
		const current = ++generation.current;
		setBusy(true);
		keepOpen(true, "uniscout-request");
		setError("");
		if (!more) {
			setRows([]);
			setTotal(0);
			setOffset(0);
		}
		try {
			const result = await courses(criteria.query, criteria.school, more ? offset : 0);
			if (current !== generation.current) return;
			setRows((previous) => (more ? [...previous, ...result.courses] : result.courses));
			setTotal(result.total);
			setOffset(result.offset + result.limit);
			synced();
		} catch (err) {
			if (current === generation.current) setError(String(err));
		} finally {
			if (current === generation.current) setBusy(false);
			keepOpen(false, "uniscout-request");
		}
	};
	const persist = <T,>(
		key: string,
		isItem: (item: unknown) => item is T,
		update: (previous: T[]) => T[],
		apply: (next: T[]) => void,
	) => {
		try {
			const next = update(readList(key, isItem, true));
			localStorage.setItem(key, JSON.stringify(next));
			apply(next);
			setSaveError("");
		} catch {
			setSaveError("UniScout could not save your changes on this device. Please try again.");
		}
	};
	const add = (name: string, university: string, id: string, path: string) => {
		const choice = { id: `${year}:${id}`, name, university, year, url: UNI_SCOUT + path };
		persist(
			choicesKey,
			isChoice,
			(previous) => (previous.some((entry) => entry.id === choice.id) ? previous : [...previous, choice]),
			setChoices,
		);
	};
	const selected = universities.find((entry) => entry.id === school);
	const searchCriteria = {
		query: query.trim(),
		school,
		university: selected?.name ?? savedSearches.find((entry) => entry.school === school)?.university,
	};
	const searchSaved = savedSearches.some((entry) => sameSearch(entry, searchCriteria));

	return (
		<section data-no-drag className="flex h-full min-h-0 flex-col gap-2.5 text-text">
			<header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
				<div className="flex items-center gap-2 text-sm font-semibold">
					<GraduationCapIcon size={18} className="text-sky-400" /> UniScout
					<span className="text-xs font-normal text-text-dim">
						{connected ? t("pluginQuality.copy.publicCourseAccess") : t("pluginQuality.copy.disconnected")}
					</span>
				</div>
				{connected ? (
					<div className="flex flex-wrap gap-1">
						<button type="button" className={button} disabled={busy} onClick={() => void connect()}>
							{universities.length
								? t("pluginQuality.copy.refreshUniversities")
								: t("pluginQuality.copy.loadUniversities")}
						</button>
						<button
							type="button"
							className={button}
							onClick={() => {
								generation.current += 1;
								clearUniScoutCache();
								setUniversities([]);
								setRows([]);
								setTotal(0);
								setOffset(0);
								setSchool("");
								setError("");
								setBusy(false);
								setConnected(false);
								setLastSync(0);
								localStorage.removeItem("island.uniscout.connected");
								localStorage.removeItem("island.uniscout.lastSync");
							}}
						>
							{t("pluginQuality.copy.disconnect")}
						</button>
					</div>
				) : (
					<button type="button" className={button} disabled={busy} onClick={() => void connect()}>
						{t("pluginQuality.copy.connectToUniScout")}
					</button>
				)}
			</header>
			<nav className="flex flex-wrap items-center gap-1" aria-label="UniScout">
				{[
					["search", t("pluginQuality.copy.search")],
					["choices", t("pluginQuality.copy.myChoices")],
					["tracker", t("pluginQuality.copy.offerTracker")],
				].map(([id, label]) => (
					<button key={id} type="button" aria-pressed={tab === id} className={button} onClick={() => setTab(id)}>
						{label}
					</button>
				))}
			</nav>
			{tab === "search" && connected && (
				<form
					className="flex flex-wrap items-center gap-1.5"
					onSubmit={(e) => {
						e.preventDefault();
						void search();
					}}
				>
					<Input
						ref={searchInput}
						className="min-w-36 flex-1"
						aria-label={t("pluginQuality.copy.courseSearch")}
						maxLength={120}
						placeholder={t("pluginQuality.copy.courseTitleOrSubject")}
						value={query}
						onPointerDown={(e) => focusSearch(e.currentTarget)}
						onFocus={() => keepOpen(true, "uniscout-search")}
						onBlur={() => {
							// Native focus can briefly move while the no-activate island is
							// switching modes. Keep the keyboard hold through that handoff.
							window.setTimeout(() => {
								if (document.activeElement !== searchInput.current) {
									focusRequest.current += 1;
									keepOpen(false, "uniscout-search");
								}
							}, 0);
						}}
						onChange={(e) => {
							setQuery(e.target.value);
							setRows([]);
							setTotal(0);
							setOffset(0);
						}}
					/>
					<Select
						aria-label={t("pluginQuality.copy.university")}
						value={school}
						disabled={busy}
						onChange={(e) => {
							setSchool(e.target.value);
							setRows([]);
							setTotal(0);
							setOffset(0);
						}}
					>
						<option value="">{t("pluginQuality.copy.allUniversities")}</option>
						{school && !selected && (
							<option value={school}>
								{savedSearches.find((entry) => entry.school === school)?.university ?? school}
							</option>
						)}
						{universities.map((entry) => (
							<option key={entry.id} value={entry.id}>
								{entry.name}
							</option>
						))}
					</Select>
					<button type="submit" className={button} disabled={busy}>
						<SearchIcon size={14} /> {t("pluginQuality.copy.search")}
					</button>
					<button
						type="button"
						className={button}
						disabled={(!query.trim() && !school) || searchSaved}
						onClick={() =>
							persist(
								searchesKey,
								isSearch,
								(previous) =>
									previous.some((entry) => sameSearch(entry, searchCriteria))
										? previous
										: [...previous, searchCriteria],
								setSavedSearches,
							)
						}
					>
						{searchSaved ? t("pluginQuality.copy.searchSaved") : t("pluginQuality.copy.saveSearch")}
					</button>
					{selected && (
						<button
							type="button"
							className={button}
							onClick={() => add(selected.name, selected.name, `school:${selected.id}`, "/universities")}
						>
							{t("pluginQuality.copy.followUniversity")}
						</button>
					)}
				</form>
			)}
			{error && (
				<p role="alert" className="text-xs text-red-400">
					{t("pluginQuality.uniscoutError")}
				</p>
			)}
			{saveError && (
				<p role="alert" className="text-xs text-red-400">
					{t("pluginQuality.settingsFailed")}
				</p>
			)}
			{busy && (
				<p role="status" className="text-xs text-text-dim">
					{t("pluginQuality.copy.loadingUniScoutData")}
				</p>
			)}
			<div data-scroll className="min-h-0 flex-1 space-y-2 overflow-auto overscroll-contain pr-1">
				{tab === "search" &&
					(connected ? (
						rows.map((course) => (
							<div key={course.id} className="flex items-start justify-between gap-2 rounded-lg bg-white/5 p-2">
								<div className="min-w-0 text-xs">
									<div className="font-semibold">{course.display_title}</div>
									<div className="text-text-dim">
										{[course.institution, course.ucas_code, course.entry_alevel, course.entry_ib]
											.filter(Boolean)
											.join(" · ")}
									</div>
								</div>
								<div className="flex shrink-0 gap-1">
									<button
										type="button"
										className={button}
										aria-label={t("pluginQuality.copy.followCourse")}
										aria-pressed={choices.some((entry) => entry.id === `${year}:${course.id}`)}
										onClick={() =>
											add(
												course.display_title,
												course.institution,
												course.id,
												`/course/${encodeURIComponent(course.id)}`,
											)
										}
									>
										<StarIcon
											size={14}
											className={
												choices.some((entry) => entry.id === `${year}:${course.id}`)
													? "fill-current text-sky-400"
													: undefined
											}
										/>
									</button>
									<button
										type="button"
										className={button}
										aria-label={t("pluginQuality.copy.viewCourseOnUniScout")}
										onClick={() => void openExternal(`${UNI_SCOUT}/course/${encodeURIComponent(course.id)}`)}
									>
										<ExternalLinkIcon size={14} />
									</button>
								</div>
							</div>
						))
					) : (
						<p className="text-xs text-text-dim">
							{t("pluginQuality.copy.connectToSearchPublicCoursesWithoutAnAccount")}
						</p>
					))}
				{tab === "search" && offset > 0 && rows.length === 0 && (
					<p className="text-xs text-text-dim">{t("pluginQuality.copy.noCoursesFound")}</p>
				)}
				{tab === "search" && offset < total && (
					<button type="button" className={button} disabled={busy} onClick={() => void search(true)}>
						{t("pluginQuality.copy.loadMoreTotalResults", { total })}
					</button>
				)}
				{tab === "choices" && savedSearches.length > 0 && (
					<section aria-label={t("pluginQuality.copy.savedSearches")} className="space-y-1.5">
						<h3 className="text-xs font-semibold text-text-dim">{t("pluginQuality.copy.savedSearches")}</h3>
						{savedSearches.map((entry) => (
							<div
								key={JSON.stringify([entry.query, entry.school])}
								className="flex items-center justify-between gap-2 rounded-lg bg-white/5 p-2"
							>
								<button
									type="button"
									className={button}
									disabled={!connected || busy}
									onClick={() => {
										setQuery(entry.query);
										setSchool(entry.school);
										setTab("search");
										void search(false, entry);
									}}
								>
									<SearchIcon size={14} />
									{[entry.query, entry.university || entry.school].filter(Boolean).join(" · ")}
								</button>
								<button
									type="button"
									className={button}
									aria-label={t("pluginQuality.copy.removeSavedSearch")}
									onClick={() =>
										persist(
											searchesKey,
											isSearch,
											(previous) => previous.filter((item) => !sameSearch(item, entry)),
											setSavedSearches,
										)
									}
								>
									<Trash2Icon size={14} />
								</button>
							</div>
						))}
					</section>
				)}
				{tab === "choices" &&
					(choices.length ? (
						choices.map((entry) => (
							<div key={entry.id} className="flex items-center justify-between gap-2 rounded-lg bg-white/5 p-2">
								<button
									type="button"
									className="text-left text-xs hover:underline"
									onClick={() => {
										if (entry.url?.startsWith(`${UNI_SCOUT}/`)) void openExternal(entry.url);
									}}
								>
									{entry.name} · {t("pluginQuality.copy.yearEntry", { year: entry.year })}
								</button>
								<button
									type="button"
									className={button}
									aria-label={t("pluginQuality.copy.removeChoice")}
									onClick={() =>
										persist(
											choicesKey,
											isChoice,
											(previous) => previous.filter((item) => item.id !== entry.id),
											setChoices,
										)
									}
								>
									<Trash2Icon size={14} />
								</button>
							</div>
						))
					) : savedSearches.length === 0 ? (
						<p className="text-xs text-text-dim">{t("pluginQuality.copy.followACourseOrUniversityFromSearch")}</p>
					) : null)}
				{tab === "tracker" && (
					<div className="space-y-2 text-xs text-text-dim">
						<p>
							{t(
								"pluginQuality.copy.signInOnUniScoutToViewCommunityDecisionsAndSetUpOfferAlertsAlertsAreSentAtMostOnceEveryFourHours",
							)}
						</p>
						<p>{t("pluginQuality.copy.entriesAreSharedByApplicantsAndCannotPredictYourOwnApplicationOutcome")}</p>
						<button type="button" className={button} onClick={() => void openExternal(`${UNI_SCOUT}/offer-tracker`)}>
							<ExternalLinkIcon size={14} /> {t("pluginQuality.copy.openOfferTracker")}
						</button>
					</div>
				)}
			</div>
			{lastSync > 0 && (
				<p className="text-[11px] text-text-dim">
					{t("pluginQuality.copy.lastCourseLookupTime", { time: new Date(lastSync).toLocaleString() })}
				</p>
			)}
		</section>
	);
}
