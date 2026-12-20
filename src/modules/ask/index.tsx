/**
 * Ask Claude — a conversation with Claude (through the Claude Code CLI and
 * the user's own login) right in the island. A global shortcut (Ctrl+Alt+Space
 * by default) opens it from anywhere; the camera button attaches a screenshot of the window you were in,
 * and files dropped on it (or sent from the shelf) become attachments.
 * Backend: `src-tauri/src/providers/ask/`.
 */
import { motion } from "motion/react";
import { useProvider } from "../../core/bridge";
import { useT } from "../../core/i18n";
import type { IslandModule, ModuleView } from "../../core/types";
import { ClaudeIcon } from "../ai-agents/claude/ClaudeIcon";
import { AskPanel, statusText } from "./components/AskPanel";
import { AskToggle } from "./components/AskToggle";
import {
	AGENTS_MODULE,
	ASK_PROVIDER,
	type AskState,
	CLAUDE_ORANGE,
	pendingAttachments,
	useAgentsEnabled,
} from "./store";

export const askModule: IslandModule = {
	id: "ask",
	shortcut: "ask",
	title: "ask.title",
	settingsIcon: (
		<span style={{ color: CLAUDE_ORANGE, display: "grid" }}>
			<ClaudeIcon size={15} />
		</span>
	),
	useView(): ModuleView {
		const state = useProvider<AskState>(ASK_PROVIDER);
		const attachments = pendingAttachments.use();
		const t = useT();
		const running = !!state?.running;
		const messages = state?.messages.length ?? 0;
		// With the AI Agents tab around, the chat is a page of it (a toggle swaps the two).
		const inAgents = useAgentsEnabled();

		const glyph = (size: number) => (
			<motion.span
				style={{ color: CLAUDE_ORANGE, display: "grid" }}
				animate={running ? { rotate: 360 } : { rotate: 0 }}
				transition={running ? { duration: 2.4, repeat: Infinity, ease: "linear" } : { duration: 0.3 }}
			>
				<ClaudeIcon size={size} />
			</motion.span>
		);

		return {
			// While Claude answers, it holds a spot in the compact island.
			active: running,
			priority: 60,
			accent: CLAUDE_ORANGE,
			icon: glyph(16),
			compact: running
				? {
						left: (
							<>
								{glyph(18)}
								<span className="text-[13px] font-[650]">Claude</span>
							</>
						),
						right: (
							<span className="max-w-37.5 truncate text-[12px] text-text-dim">
								{state?.status ? statusText(t, state.status) : ""}
							</span>
						),
						width: 320,
					}
				: undefined,
			partOf: inAgents ? AGENTS_MODULE : undefined,
			tabBarExtra: inAgents ? <AskToggle chat /> : undefined,
			expanded: <AskPanel state={state} />,
			expandedSize: { width: 560, height: messages ? 340 : attachments.length ? 190 : 150 },
		};
	},
};
