import {
	ChevronRightIcon,
	CircleDotIcon,
	ExternalLinkIcon,
	FilterIcon,
	GitCommitHorizontalIcon,
	GitPullRequestIcon,
	RefreshCwIcon,
	TagIcon,
} from "lucide-react";
import { motion } from "motion/react";
import { type ReactNode, useEffect } from "react";
import { IconButton, LinkButton } from "../../../components/ui/button";
import { command, providerAction } from "../../../core/bridge";
import { cn } from "../../../core/cn";
import { useT } from "../../../core/i18n";
import { useSettings } from "../../../core/settings";
import type { MessageKey } from "../../../locales/keys.gen";
import { formatAgo, useNow } from "../../ai-agents/common/format";
import { formatCount, listUrl, repoOptions } from "../repo";
import type { RepoFilters } from "../settings";
import type { GithubEntry, GithubKind, GithubNewItem, GithubRepo, GithubState } from "../types";
import { githubView, ITEM_ROW, REPO_ROW, setKind, toggleRepo } from "../view";

const open = (url: string) => providerAction("github", "open", { url });

const KINDS: { kind: GithubKind; label: MessageKey; empty: MessageKey; icon: ReactNode }[] = [
	{ kind: "issues", label: "github.tab.issues", empty: "github.noIssues", icon: <CircleDotIcon size={13} /> },
	{ kind: "pulls", label: "github.tab.pulls", empty: "github.noPulls", icon: <GitPullRequestIcon size={13} /> },
	{
		kind: "commits",
		label: "github.tab.commits",
		empty: "github.noCommits",
		icon: <GitCommitHorizontalIcon size={13} />,
	},
	{ kind: "releases", label: "github.tab.releases", empty: "github.noReleases", icon: <TagIcon size={13} /> },
];

const KIND_SPRING = { type: "spring", stiffness: 500, damping: 38 } as const;

/** Expanded panel: a list picker, then one row per followed repository, unfolding into its newest entries. */
export function GithubPanel({ state, news }: { state: GithubState | undefined; news: GithubNewItem[] }) {
	const t = useT();
	const now = useNow(30_000);
	const { kind, expanded } = githubView.use();
	const settings = useSettings();
	const repos = state?.repos ?? [];
	const arrived = news[0];
	// Opens on the list of whatever just arrived.
	// biome-ignore lint/correctness/useExhaustiveDependencies: only when the panel opens
	useEffect(() => {
		if (arrived) setKind(arrived.kind);
	}, []);

	let meta = "";
	if (state?.rateLimitedUntil && state.rateLimitedUntil > now) {
		const time = new Date(state.rateLimitedUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
		meta = t("github.rateLimited", { time });
	} else if (state?.loading) meta = t("github.loading");
	else if (state?.updatedAt) meta = t("github.updated", { time: formatAgo(t, state.updatedAt, now) });

	return (
		<div className="flex h-full flex-col gap-2">
			<div className="flex h-7 flex-none items-center gap-2.5">
				<div className="flex flex-none rounded-full bg-white/5 p-0.5" role="tablist">
					{KINDS.map((k) => {
						const selected = k.kind === kind;
						return (
							// Only the open list spells out its name; the others are icons.
							<motion.button
								type="button"
								key={k.kind}
								role="tab"
								aria-selected={selected}
								title={t(k.label)}
								layout
								transition={KIND_SPRING}
								className={cn(
									"relative inline-flex h-6 items-center justify-center gap-1.5 rounded-full text-[12px] font-[650] text-text-faint transition-colors duration-150 hover:text-text-dim",
									selected ? "px-2.5 text-text hover:text-text" : "w-7",
								)}
								onClick={(e) => {
									e.stopPropagation();
									setKind(k.kind);
								}}
							>
								{selected && (
									<motion.span
										layoutId="github-kind-pill"
										className="absolute inset-0 rounded-full bg-white/12"
										transition={KIND_SPRING}
									/>
								)}
								<motion.span layout="position" className="relative grid place-items-center">
									{k.icon}
								</motion.span>
								{selected && (
									<motion.span
										className="relative whitespace-nowrap"
										initial={{ opacity: 0 }}
										animate={{ opacity: 1 }}
										transition={{ duration: 0.15, delay: 0.05 }}
									>
										{t(k.label)}
									</motion.span>
								)}
								{!selected && news.some((n) => n.kind === k.kind) && (
									<span className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-[#d29922] shadow-[0_0_0_1.5px_var(--island)]" />
								)}
							</motion.button>
						);
					})}
				</div>
				<span className="min-w-0 flex-1 truncate text-right text-[11.5px] text-text-faint">{meta}</span>
				<IconButton
					size="sm"
					tone="faint"
					className={state?.loading ? "[&_svg]:animate-spin-fast" : undefined}
					title={t("github.refresh")}
					onClick={() => providerAction("github", "refresh")}
				>
					<RefreshCwIcon size={14} />
				</IconButton>
			</div>

			{repos.length === 0 ? (
				<div className="flex flex-1 flex-col items-center justify-center gap-1.5 text-[13px] text-text-dim">
					<span>{t("github.empty")}</span>
					<LinkButton onClick={() => command("open_settings")}>{t("github.addInSettings")}</LinkButton>
				</div>
			) : (
				// data-scroll: the wheel scrolls the list instead of switching tabs.
				<div className="flex min-h-0 flex-col gap-0.5 overflow-y-auto scrollbar-none" data-scroll>
					{repos.map((repo) => (
						<RepoRow
							key={repo.name}
							repo={repo}
							kind={kind}
							now={now}
							open={expanded.includes(repo.name)}
							filtered={isFiltered(repoOptions(settings, repo.name).filters, kind)}
							fresh={news.find((n) => n.kind === kind && n.repo === repo.name)?.item.id}
						/>
					))}
				</div>
			)}
		</div>
	);
}

function RepoRow({
	repo,
	kind,
	now,
	open: unfolded,
	fresh,
	filtered,
}: {
	repo: GithubRepo;
	kind: GithubKind;
	now: number;
	open: boolean;
	/** Id of the entry that just arrived in this list, if any. */
	fresh: string | undefined;
	/** The repo's filters narrow this list. */
	filtered: boolean;
}) {
	const t = useT();
	const [owner, name] = repo.name.split("/");
	const section = repo[kind];
	const items = section?.items ?? [];
	const latest = items[0];
	const def = KINDS.find((k) => k.kind === kind) ?? KINDS[0];
	const freshTop = !!fresh && fresh === latest?.id;

	let sub: ReactNode;
	if (repo.error) sub = t(`github.error.${repo.error}`);
	else if (unfolded) sub = null;
	else if (latest) sub = <EntryText kind={kind} entry={latest} />;
	else if (section) sub = t(def.empty);
	else sub = "…";

	// Issues and PRs: how many are open. Commits and releases: how long ago.
	let side: ReactNode;
	if (kind === "issues" || kind === "pulls") {
		side = (
			<span
				className={cn(
					"flex flex-none items-center gap-1.25 text-[13px] font-bold text-[#3fb950] tabular-nums",
					!section?.count && "text-text-faint",
				)}
			>
				{def.icon}
				{section?.count == null ? "—" : formatCount(section.count)}
			</span>
		);
	} else {
		side = <Ago at={latest?.at} now={now} className="text-[12px]" />;
	}

	return (
		<div className="group flex flex-none flex-col">
			<div
				className={cn(
					"flex flex-none items-center rounded-xl transition-colors duration-150 hover:bg-card",
					freshTop && !unfolded && "bg-[rgba(210,153,34,0.1)]",
				)}
				style={{ height: REPO_ROW - 2 }}
			>
				<button
					type="button"
					aria-expanded={unfolded}
					className="flex h-full min-w-0 flex-1 items-center gap-2 pl-1.5 text-left"
					onClick={() => toggleRepo(repo.name)}
				>
					<ChevronRightIcon
						size={14}
						className={cn("flex-none text-text-faint transition-transform duration-200", unfolded && "rotate-90")}
					/>
					<div className="flex min-w-0 flex-1 flex-col">
						<span className="truncate text-[13px] font-[650]">
							<span className="font-medium text-text-dim">{owner}/</span>
							{name}
							{filtered && (
								<FilterIcon
									size={11}
									className="ml-1.5 inline align-[-1px] text-text-faint"
									aria-label={t("github.filtered")}
								/>
							)}
						</span>
						{sub != null && (
							<span className={cn("truncate text-[11.5px] text-text-faint", repo.error && "text-danger")}>
								{freshTop && <NewBadge />}
								{sub}
							</span>
						)}
					</div>
					{side}
				</button>
				<IconButton
					size="sm"
					tone="faint"
					className="mx-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
					title={t("github.openOnGithub")}
					onClick={() => open(listUrl(repo.name, kind))}
				>
					<ExternalLinkIcon size={13} />
				</IconButton>
			</div>
			{unfolded && !repo.error && (
				<motion.ul
					className="flex flex-col pt-0.5 pb-1"
					initial={{ opacity: 0, y: -4 }}
					animate={{ opacity: 1, y: 0 }}
					transition={{ duration: 0.15 }}
				>
					{items.length === 0 ? (
						<li className="flex items-center pl-7.5 text-[12px] text-text-faint" style={{ height: ITEM_ROW }}>
							{section ? t(def.empty) : "…"}
						</li>
					) : (
						items.map((entry) => (
							<li key={entry.id}>
								<button
									type="button"
									className={cn(
										"flex w-full items-center gap-2 rounded-lg pr-2.5 pl-7.5 text-left text-[12px] transition-colors duration-150 hover:bg-card",
										entry.id === fresh && "bg-[rgba(210,153,34,0.1)]",
									)}
									style={{ height: ITEM_ROW }}
									onClick={() => open(entry.url)}
								>
									<span
										className={cn(
											"grid flex-none place-items-center",
											kind === "issues" || kind === "pulls" ? "text-[#3fb950]" : "text-text-faint",
										)}
									>
										{def.icon}
									</span>
									<span className="min-w-0 flex-1 truncate text-text-dim">
										{entry.id === fresh && <NewBadge />}
										<EntryText kind={kind} entry={entry} />
									</span>
									{entry.author && (
										<span className="max-w-30 flex-none truncate text-[11.5px] text-text-faint">{entry.author}</span>
									)}
									<Ago at={entry.at} now={now} className="w-14 text-right text-[11.5px]" />
								</button>
							</li>
						))
					)}
				</motion.ul>
			)}
		</div>
	);
}

/** Whether a repo's filters narrow its `kind` list (commits only by author, releases never). */
function isFiltered(filters: RepoFilters | undefined, kind: GithubKind): boolean {
	if (!filters || kind === "releases") return false;
	return kind === "commits" ? !!filters.author : true;
}

/** `#128 Title`, `a1b2c3d message` or `v1.0.0 Name`. */
function EntryText({ kind, entry }: { kind: GithubKind; entry: GithubEntry }) {
	return (
		<>
			<span className={cn(kind !== "issues" && kind !== "pulls" && "font-mono text-[11px]")}>{entry.id}</span>{" "}
			{entry.title !== entry.id && entry.title}
		</>
	);
}

function Ago({ at, now, className }: { at: string | undefined; now: number; className?: string }) {
	const t = useT();
	const ms = at ? Date.parse(at) : Number.NaN;
	return (
		<span className={cn("flex-none text-text-faint tabular-nums", className)}>
			{Number.isNaN(ms) ? "—" : formatAgo(t, ms, now)}
		</span>
	);
}

function NewBadge() {
	const t = useT();
	return (
		<span className="mr-1.5 rounded-sm bg-[#d29922] px-1.25 text-[10px] font-[750] text-black uppercase">
			{t("github.newItem")}
		</span>
	);
}
