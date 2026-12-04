import {
	BellIcon,
	CircleDotIcon,
	GitCommitHorizontalIcon,
	GitPullRequestIcon,
	SlidersHorizontalIcon,
	TagIcon,
	XIcon,
} from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { Button, IconButton, LinkButton } from "../../../components/ui/button";
import { Block, Card, Collapsible, Desc, List, ListItem, Row } from "../../../components/ui/card";
import { Input, Select } from "../../../components/ui/form";
import { providerAction, useProvider } from "../../../core/bridge";
import { cn } from "../../../core/cn";
import { useT } from "../../../core/i18n";
import { readSetting, setSetting, useSetting, useSettings } from "../../../core/settings";
import type { MessageKey } from "../../../locales/keys.gen";
import { ToggleRow } from "../../../settings/components/Toggle";
import { formatCount, notifies, parseRepo, repoKey, repoOptions } from "../repo";
import {
	githubPollMinutes,
	githubRepoOptions,
	githubRepos,
	notifySettings,
	POLL_CHOICES,
	type RepoOptions,
} from "../settings";
import type { GithubKind, GithubState } from "../types";

const TOKEN_URL = "https://github.com/settings/tokens/new?scopes=repo&description=Dynamic%20Island";

const KINDS: { kind: GithubKind; label: MessageKey; icon: ReactNode }[] = [
	{ kind: "issues", label: "github.tab.issues", icon: <CircleDotIcon size={12} /> },
	{ kind: "pulls", label: "github.tab.pulls", icon: <GitPullRequestIcon size={12} /> },
	{ kind: "commits", label: "github.tab.commits", icon: <GitCommitHorizontalIcon size={12} /> },
	{ kind: "releases", label: "github.tab.releases", icon: <TagIcon size={12} /> },
];

type T = ReturnType<typeof useT>;

/** Followed repositories, polling, notifications and GitHub account, for the settings window. */
export function GithubSettings() {
	const t = useT();
	const values = useSettings();
	return (
		<>
			<Card>
				<Repos />
				<PollRow />
			</Card>
			<Collapsible title={t("github.notify.title")} icon={<BellIcon size={15} className="text-text-dim" />}>
				<Block>
					<Desc>{t("github.notify.desc")}</Desc>
				</Block>
				{Object.values(notifySettings).map((def) => (
					<ToggleRow key={def.key} def={def} value={readSetting(values, def)} />
				))}
			</Collapsible>
			<Card>
				<Account />
			</Card>
		</>
	);
}

const minutesLabel = (t: T, m: number) =>
	m >= 60 && m % 60 === 0 ? t("github.poll.hours", { n: m / 60 }) : t("github.poll.minutes", { n: m });

/** The choices, plus a saved value that isn't one of them. */
const withCurrent = (m: number | undefined) =>
	m == null || POLL_CHOICES.includes(m) ? POLL_CHOICES : [...POLL_CHOICES, m].sort((a, b) => a - b);

function PollRow() {
	const t = useT();
	const minutes = useSetting(githubPollMinutes);
	return (
		<Row label={t("github.poll.label")} desc={t("github.poll.desc")}>
			<Select value={minutes} onChange={(e) => setSetting(githubPollMinutes, Number(e.target.value))}>
				{withCurrent(minutes).map((m) => (
					<option key={m} value={m}>
						{minutesLabel(t, m)}
					</option>
				))}
			</Select>
		</Row>
	);
}

function Repos() {
	const t = useT();
	const state = useProvider<GithubState>("github");
	const repos = useSetting(githubRepos);
	const options = useSetting(githubRepoOptions);
	const [input, setInput] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [editing, setEditing] = useState<string | null>(null);

	const add = (e: FormEvent) => {
		e.preventDefault();
		const name = parseRepo(input);
		if (!name) return setError(t("github.repos.invalid"));
		if (repos.some((r) => r.toLowerCase() === name.toLowerCase())) return setError(t("github.repos.duplicate"));
		setSetting(githubRepos, [...repos, name]);
		setInput("");
		setError(null);
	};

	const remove = (name: string) => {
		setSetting(
			githubRepos,
			repos.filter((r) => r !== name),
		);
		const { [repoKey(name)]: _, ...rest } = options;
		setSetting(githubRepoOptions, rest);
	};

	return (
		<Block>
			<Row label={t("github.repos.title")} desc={t("github.repos.desc")} />
			<form className="flex gap-2" onSubmit={add}>
				<Input
					className="flex-1"
					value={input}
					placeholder={t("github.repos.placeholder")}
					spellCheck={false}
					onChange={(e) => {
						setInput(e.target.value);
						setError(null);
					}}
				/>
				<Button type="submit" variant="primary" disabled={!input.trim()}>
					{t("github.repos.add")}
				</Button>
			</form>
			{error && <Desc tone="error">{error}</Desc>}
			{repos.length > 0 && (
				<List>
					{repos.map((name) => {
						const repo = state?.repos.find((r) => r.name.toLowerCase() === name.toLowerCase());
						const custom = Object.keys(options[repoKey(name)] ?? {}).length > 0;
						const open = editing === name;
						return (
							<ListItem key={name} name={name} details={open && <RepoDetails name={name} />}>
								{repo?.error ? (
									<span className="flex items-center gap-1 text-[12px] font-medium text-danger">
										{t(`github.error.${repo.error}`)}
									</span>
								) : (
									repo?.issues?.count != null && (
										<span className="flex items-center gap-1 text-[12px] font-[650] text-[#3fb950]">
											<CircleDotIcon size={12} />
											{formatCount(repo.issues.count)}
										</span>
									)
								)}
								<IconButton
									size="sm"
									tone="faint"
									aria-expanded={open}
									className={cn("relative", (open || custom) && "text-text")}
									title={t("github.repo.options")}
									onClick={() => setEditing(open ? null : name)}
								>
									<SlidersHorizontalIcon size={12} />
									{custom && <span className="absolute top-0.5 right-0.5 size-1.25 rounded-full bg-ok" />}
								</IconButton>
								<IconButton size="sm" tone="danger" title={t("github.repos.remove")} onClick={() => remove(name)}>
									<XIcon size={12} />
								</IconButton>
							</ListItem>
						);
					})}
				</List>
			)}
		</Block>
	);
}

/** A repo's own poll interval and notifications; whatever matches the module's settings isn't stored. */
function RepoDetails({ name }: { name: string }) {
	const t = useT();
	const values = useSettings();
	const all = readSetting(values, githubRepoOptions);
	const own = repoOptions(values, name);
	const globalMinutes = readSetting(values, githubPollMinutes);

	const save = (next: RepoOptions) => {
		const { [repoKey(name)]: _, ...rest } = all;
		const empty = next.pollMinutes == null && !Object.keys(next.notify ?? {}).length;
		setSetting(githubRepoOptions, empty ? rest : { ...rest, [repoKey(name)]: next });
	};

	const setNotify = (kind: GithubKind, on: boolean) => {
		const { [kind]: _, ...notify } = own.notify ?? {};
		const global = readSetting(values, notifySettings[kind]);
		save({ ...own, notify: on === global ? notify : { ...notify, [kind]: on } });
	};

	return (
		<div className="flex flex-col gap-2.5 border-t border-hairline px-3 pt-2.5 pb-3">
			<div className="flex items-center justify-between gap-4">
				<span className="text-[12.5px] text-text-dim">{t("github.repo.poll")}</span>
				<Select
					size="sm"
					value={own.pollMinutes ?? ""}
					onChange={(e) => {
						const { pollMinutes: _, ...rest } = own;
						save(e.target.value ? { ...rest, pollMinutes: Number(e.target.value) } : rest);
					}}
				>
					<option value="">{t("github.repo.default", { value: minutesLabel(t, globalMinutes) })}</option>
					{withCurrent(own.pollMinutes).map((m) => (
						<option key={m} value={m}>
							{minutesLabel(t, m)}
						</option>
					))}
				</Select>
			</div>
			<div className="flex items-center justify-between gap-4">
				<span className="text-[12.5px] text-text-dim">{t("github.repo.notify")}</span>
				<div className="flex flex-wrap justify-end gap-1">
					{KINDS.map((k) => {
						const on = notifies(values, name, k.kind);
						return (
							<button
								type="button"
								key={k.kind}
								role="switch"
								aria-checked={on}
								className={cn(
									"inline-flex h-6.5 items-center gap-1.25 rounded-full px-2.5 text-[12px] font-[550] shadow-[inset_0_0_0_1px_var(--hairline)] transition-colors duration-150",
									on ? "bg-ok/18 text-text" : "text-text-faint hover:text-text-dim",
								)}
								onClick={() => setNotify(k.kind, !on)}
							>
								{k.icon}
								{t(k.label)}
							</button>
						);
					})}
				</div>
			</div>
			{Object.keys(own).length > 0 && (
				<LinkButton className="self-start text-[12px]" onClick={() => save({})}>
					{t("github.repo.reset")}
				</LinkButton>
			)}
		</div>
	);
}

function Account() {
	const t = useT();
	const state = useProvider<GithubState>("github");
	const [token, setToken] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const run = async (action: "setToken" | "clearToken", payload?: unknown) => {
		setBusy(true);
		setError(null);
		try {
			await providerAction("github", action, payload);
			setToken("");
		} catch (e) {
			const code = String(e);
			setError(code === "unauthorized" ? t("github.error.unauthorized") : code);
		} finally {
			setBusy(false);
		}
	};

	const login = state?.login ?? "…";
	const status = state?.authError
		? t("github.account.rejected")
		: state?.auth === "token"
			? t("github.account.token", { login })
			: state?.auth === "gh"
				? t("github.account.gh", { login })
				: t("github.account.none");

	return (
		<Block>
			<Row label={t("github.account.title")} desc={status} descTone={state?.authError ? "warn" : undefined}>
				{state?.auth === "token" && (
					<Button variant="danger" disabled={busy} onClick={() => run("clearToken")}>
						{busy ? "…" : t("github.account.remove")}
					</Button>
				)}
			</Row>
			{state?.auth !== "token" && (
				<>
					<form
						className="flex gap-2"
						onSubmit={(e) => {
							e.preventDefault();
							run("setToken", { token });
						}}
					>
						<Input
							className="flex-1"
							type="password"
							value={token}
							placeholder={t("github.account.placeholder")}
							autoComplete="off"
							spellCheck={false}
							onChange={(e) => setToken(e.target.value)}
						/>
						<Button type="submit" variant="primary" disabled={busy || !token.trim()}>
							{busy ? "…" : t("github.account.save")}
						</Button>
					</form>
					<Desc>
						{t("github.account.stored")}{" "}
						<LinkButton onClick={() => providerAction("github", "open", { url: TOKEN_URL })}>
							{t("github.account.create")}
						</LinkButton>
					</Desc>
				</>
			)}
			{error && <Desc tone="error">{error}</Desc>}
		</Block>
	);
}
