import { ExternalLinkIcon, GraduationCapIcon, SearchIcon, StarIcon, Trash2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Input, Select } from "../../../components/ui/form";
import { openExternal } from "../../bridge";
import { type Course, clearUniScoutCache, courses, type School, schools, UNI_SCOUT } from "./uniscoutClient";

type Choice = { id: string; name: string; university: string; year: number; url: string };
const key = "island.uniscout.choices";
const button =
	"inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs hover:bg-white/15 disabled:opacity-50";
function loadChoices(): Choice[] {
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
		return Array.isArray(saved)
			? saved.filter((item) => typeof item?.id === "string" && typeof item.name === "string")
			: [];
	} catch {
		return [];
	}
}

export function UniScoutWidget({ settings }: { settings: Record<string, unknown> }) {
	const year =
		typeof settings.entryYear === "number" && settings.entryYear >= 2027 && settings.entryYear <= 2100
			? Math.round(settings.entryYear)
			: 2027;
	const [tab, setTab] = useState(settings.defaultPage === "choices" ? "choices" : "search");
	const [connected, setConnected] = useState(() => localStorage.getItem("island.uniscout.connected") === "true");
	const [universities, setUniversities] = useState<School[]>([]);
	const [choices, setChoices] = useState(loadChoices);
	const [query, setQuery] = useState("");
	const [school, setSchool] = useState("");
	const [rows, setRows] = useState<Course[]>([]);
	const [total, setTotal] = useState(0);
	const [offset, setOffset] = useState(0);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [lastSync, setLastSync] = useState(() => Number(localStorage.getItem("island.uniscout.lastSync") ?? 0));
	const generation = useRef(0);
	useEffect(
		() => () => {
			generation.current += 1;
		},
		[],
	);

	const synced = () => {
		const now = Date.now();
		setLastSync(now);
		localStorage.setItem("island.uniscout.lastSync", String(now));
	};
	const connect = async () => {
		if (busy) return;
		const current = ++generation.current;
		setBusy(true);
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
		}
	};

	const search = async (more = false) => {
		if (busy) return;
		const current = ++generation.current;
		setBusy(true);
		setError("");
		if (!more) {
			setRows([]);
			setTotal(0);
			setOffset(0);
		}
		try {
			const result = await courses(query.trim(), school, more ? offset : 0);
			if (current !== generation.current) return;
			setRows((previous) => (more ? [...previous, ...result.courses] : result.courses));
			setTotal(result.total);
			setOffset(result.offset + result.limit);
			synced();
		} catch (err) {
			if (current === generation.current) setError(String(err));
		} finally {
			if (current === generation.current) setBusy(false);
		}
	};
	const save = (next: Choice[]) => {
		localStorage.setItem(key, JSON.stringify(next));
		setChoices(next);
	};
	const add = (name: string, university: string, id: string, path: string) => {
		const choice = { id: `${year}:${id}`, name, university, year, url: UNI_SCOUT + path };
		if (!choices.some((entry) => entry.id === choice.id)) save([...choices, choice]);
	};
	const selected = universities.find((entry) => entry.id === school);

	return (
		<section className="flex h-full min-h-0 flex-col gap-2.5 text-text">
			<header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
				<div className="flex items-center gap-2 text-sm font-semibold">
					<GraduationCapIcon size={18} className="text-sky-400" /> UniScout
					<span className="text-xs font-normal text-text-dim">
						{connected ? "Public course access" : "Disconnected"}
					</span>
				</div>
				{connected ? (
					<div className="flex flex-wrap gap-1">
						<button type="button" className={button} disabled={busy} onClick={() => void connect()}>
							{universities.length ? "Refresh universities" : "Load universities"}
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
							Disconnect
						</button>
					</div>
				) : (
					<button type="button" className={button} disabled={busy} onClick={() => void connect()}>
						Connect to UniScout
					</button>
				)}
			</header>
			<nav className="flex flex-wrap items-center gap-1" aria-label="UniScout">
				{[
					["search", "Search"],
					["choices", "My Choices"],
					["tracker", "Offer Tracker"],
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
						className="min-w-36 flex-1"
						aria-label="Course search"
						maxLength={120}
						placeholder="Course title or subject"
						value={query}
						disabled={busy}
						onChange={(e) => {
							setQuery(e.target.value);
							setRows([]);
							setTotal(0);
							setOffset(0);
						}}
					/>
					<Select
						aria-label="University"
						value={school}
						disabled={busy}
						onChange={(e) => {
							setSchool(e.target.value);
							setRows([]);
							setTotal(0);
							setOffset(0);
						}}
					>
						<option value="">All universities</option>
						{universities.map((entry) => (
							<option key={entry.id} value={entry.id}>
								{entry.name}
							</option>
						))}
					</Select>
					<button type="submit" className={button} disabled={busy}>
						<SearchIcon size={14} /> Search
					</button>
					{selected && (
						<button
							type="button"
							className={button}
							onClick={() => add(selected.name, selected.name, `school:${selected.id}`, "/universities")}
						>
							Follow university
						</button>
					)}
				</form>
			)}
			{error && (
				<p role="alert" className="text-xs text-red-400">
					{error}
				</p>
			)}
			{busy && (
				<p role="status" className="text-xs text-text-dim">
					Loading UniScout data…
				</p>
			)}
			<div data-no-drag className="min-h-0 flex-1 space-y-2 overflow-auto overscroll-contain pr-1">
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
										aria-label="Follow course"
										onClick={() =>
											add(
												course.display_title,
												course.institution,
												course.id,
												`/course/${encodeURIComponent(course.id)}`,
											)
										}
									>
										<StarIcon size={14} />
									</button>
									<button
										type="button"
										className={button}
										aria-label="View course on UniScout"
										onClick={() => void openExternal(`${UNI_SCOUT}/course/${encodeURIComponent(course.id)}`)}
									>
										<ExternalLinkIcon size={14} />
									</button>
								</div>
							</div>
						))
					) : (
						<p className="text-xs text-text-dim">Connect to search public courses without an account.</p>
					))}
				{tab === "search" && offset > 0 && rows.length === 0 && (
					<p className="text-xs text-text-dim">No courses found.</p>
				)}
				{tab === "search" && offset < total && (
					<button type="button" className={button} disabled={busy} onClick={() => void search(true)}>
						Load more · {total} results
					</button>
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
									{entry.name} · {entry.year} Entry
								</button>
								<button
									type="button"
									className={button}
									aria-label="Remove choice"
									onClick={() => save(choices.filter((item) => item.id !== entry.id))}
								>
									<Trash2Icon size={14} />
								</button>
							</div>
						))
					) : (
						<p className="text-xs text-text-dim">Follow a course or university from Search.</p>
					))}
				{tab === "tracker" && (
					<div className="space-y-2 text-xs text-text-dim">
						<p>
							Sign in on UniScout to view community decisions and set up Offer Alerts. Alerts are sent at most once
							every four hours.
						</p>
						<p>Entries are shared by applicants and cannot predict your own application outcome.</p>
						<button type="button" className={button} onClick={() => void openExternal(`${UNI_SCOUT}/offer-tracker`)}>
							<ExternalLinkIcon size={14} /> Open Offer Tracker
						</button>
					</div>
				)}
			</div>
			{lastSync > 0 && (
				<p className="text-[11px] text-text-dim">Last course lookup · {new Date(lastSync).toLocaleString()}</p>
			)}
		</section>
	);
}
