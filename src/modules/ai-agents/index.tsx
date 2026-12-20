import { SparklesIcon } from "lucide-react";
/**
 * AI Agents module — shows what coding agents are doing.
 *
 * Layout:
 *   common/   agent-agnostic types, formatting and UI (cards, session list…)
 *   claude/   Claude Code integration (one `AgentDefinition`)
 *   codex/    OpenAI Codex integration
 *   antigravity/  Google Antigravity (plan quota only)
 *
 * The "Ask Claude" chat (`modules/ask/`) is a page of this tab: a toggle
 * swaps it with the agents' summary.
 *
 * To support another agent, add a folder exporting an `AgentDefinition` and
 * append it to `agents` below.
 */
import { useSetting } from "../../core/settings";
import type { IslandModule, ModuleView } from "../../core/types";
import { useAskPage } from "../ask";
import { AskToggle } from "../ask/components/AskToggle";
import { askChatSetting } from "../ask/store";
import { antigravityAgent } from "./antigravity";
import { claudeAgent } from "./claude";
import { codexAgent } from "./codex";
import { AgentStatusAlert, PermissionAlert } from "./common/components/AgentAlert";
import { AgentCompactLeft, AgentCompactRight } from "./common/components/AgentCompact";
import { AgentsPanel } from "./common/components/AgentsPanel";
import { AgentsSettings } from "./common/components/AgentsSettings";
import { StatusGlyph } from "./common/components/StatusGlyph";
import { useNow } from "./common/format";
import { pickPrimary } from "./common/primary";
import type { AgentDefinition, AgentSessionRef, AgentStatus } from "./common/types";
import { agentSettings } from "./settings";

const agents: AgentDefinition[] = [claudeAgent, codexAgent, antigravityAgent];

/** How long a finished turn keeps the island's attention. */
const DONE_VISIBLE_MS = 8_000;
const RECENT_MS = 30 * 60_000;
/** Height of the 7-day usage row. */
const USAGE_CHART = 74;
/** The permission request card plus the "Now" heading. */
const PERMISSION_PROMPT = 196;
/** The agent tabs, when more than one agent is installed (or for the "Ask Claude" toggle). */
const AGENT_TABS = 34;

/** Claude answering in the chat, with no agent session going on. */
const ASK_PRIORITY = 60;

const RANK: Record<AgentStatus, number> = { waiting: 0, limitsReset: 1, working: 2, done: 3, idle: 4 };
const PRIORITY: Record<AgentStatus, number> = { waiting: 90, limitsReset: 80, done: 70, working: 60, idle: 0 };

export const aiAgentsModule: IslandModule = {
	id: "ai-agents",
	title: "agents.title",
	settingsIcon: <SparklesIcon size={15} />,
	settings: [...Object.values(agentSettings), askChatSetting],
	shortcuts: ["ask"],
	SettingsSection: () => <AgentsSettings agents={agents} />,
	settingsSectionCards: true,
	useView(): ModuleView {
		const peekOnWaiting = useSetting(agentSettings.peekOnWaiting);
		const peekOnDone = useSetting(agentSettings.peekOnDone);
		const peekOnLimitsReset = useSetting(agentSettings.peekOnLimitsReset);
		const ask = useAskPage();
		const peekOn: Partial<Record<AgentStatus, boolean>> = {
			waiting: peekOnWaiting,
			done: peekOnDone,
			limitsReset: peekOnLimitsReset,
		};

		// Static list → stable hook order.
		// biome-ignore lint/correctness/useHookAtTopLevel: the agent list is static, so the hook order is stable
		const all = agents.map((a) => a.useAgent());
		// Agents not on this computer stay out of sight (Claude is always shown).
		const shown = agents.flatMap((agent, i) => (i === 0 || all[i].available ? [{ agent, snapshot: all[i] }] : []));
		const visible = shown.map((s) => s.agent);
		const snapshots = shown.map((s) => s.snapshot);

		const sessions: AgentSessionRef[] = visible
			.flatMap((agent, i) => snapshots[i].sessions.map((session) => ({ agent, session })))
			.sort((a, b) => RANK[a.session.status] - RANK[b.session.status] || b.session.lastEventAt - a.session.lastEventAt);

		const hasDone = sessions.some((s) => s.session.status === "done");
		const now = useNow(1000, hasDone);

		const isHot = ({ session: s }: AgentSessionRef) =>
			s.status === "working" ||
			s.status === "waiting" ||
			// Only present while fresh — the agent drops it.
			s.status === "limitsReset" ||
			(s.status === "done" && now - (s.finishedAt ?? 0) < DONE_VISIBLE_MS);

		const hot = sessions.find(isHot);
		const busyCount = sessions.filter((s) => s.session.status === "working" || s.session.status === "waiting").length;
		const recent = sessions
			.filter((s) => s.session.status !== "idle" || now - s.session.lastEventAt < RECENT_MS)
			.slice(0, 4);

		const primary = pickPrimary(visible, snapshots);
		const askingAll = sessions.filter((s) => s.session.permission && s.agent.decide);
		const asking = askingAll.length > 0;
		// What the one-line alert says: a permission to answer comes first.
		const alertOf = (): ModuleView["alert"] => {
			if (asking) return { content: <PermissionAlert item={askingAll[0]} more={askingAll.length - 1} />, width: 500 };
			if (!hot || hot.session.status === "working" || hot.session.status === "idle") return undefined;
			return { content: <AgentStatusAlert item={hot} />, width: 400, opensOnHover: true };
		};

		// A permission to answer takes the tab over the chat.
		const chat = ask.open && !asking;

		return {
			// An agent's session first; else Claude answering in the chat.
			active: !!hot || ask.running,
			priority: hot ? PRIORITY[hot.session.status] : ask.running ? ASK_PRIORITY : 0,
			// A permission to answer: opening the island goes straight to it.
			attention: asking,
			// It stays as a one-line alert until answered (here or in the terminal).
			forceExpanded: asking && peekOnWaiting,
			// Lets it through quiet hours when the user allows that.
			blocking: asking,
			alert: alertOf(),
			icon:
				!hot && ask.running ? (
					ask.glyph(18)
				) : (
					<StatusGlyph agent={hot?.agent ?? primary} status={hot?.session.status ?? "idle"} size={18} />
				),
			compact: hot
				? {
						left: <AgentCompactLeft hot={hot} busyCount={busyCount} />,
						right: <AgentCompactRight hot={hot} />,
						width: 340,
					}
				: ask.compact,
			expanded: chat ? (
				ask.panel
			) : (
				<AgentsPanel
					agents={visible}
					snapshots={snapshots}
					sessions={recent}
					extra={ask.enabled ? <AskToggle chat={false} /> : undefined}
				/>
			),
			expandedSize: chat
				? { width: 620, height: ask.height }
				: asking
					? { width: 620, height: PERMISSION_PROMPT + Math.max(1, recent.length) * 30 }
					: {
							width: 620,
							height:
								236 +
								Math.max(1, recent.length) * 30 +
								(snapshots.some((s) => s.usage?.daily.length) ? USAGE_CHART : 0) +
								(visible.length > 1 || ask.enabled ? AGENT_TABS : 0),
						},
			// Peek when an agent needs you, just finished or its limits reset (each is a setting).
			activityKey:
				hot && peekOn[hot.session.status]
					? `${hot.agent.id}:${hot.session.id}:${hot.session.status}:${hot.session.finishedAt ?? hot.session.lastEventAt}`
					: undefined,
		};
	},
};
