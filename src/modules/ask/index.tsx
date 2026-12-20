/**
 * Ask Claude — a conversation with Claude (through the Claude Code CLI and
 * the user's own login) right in the island. It is a page of the AI Agents
 * tab (a toggle swaps it with the agents' summary), not a module of its own.
 * A global shortcut (Ctrl+Alt+Space by default) opens it from anywhere; the
 * camera button attaches a screenshot of the window you were in, and files
 * dropped on it (or sent from the shelf) become attachments.
 * Backend: `src-tauri/src/providers/ask/`.
 */
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { useProvider } from "../../core/bridge";
import { useT } from "../../core/i18n";
import type { ModuleView } from "../../core/types";
import { ClaudeIcon } from "../ai-agents/claude/ClaudeIcon";
import { AskPanel, statusText } from "./components/AskPanel";
import { AskToggle } from "./components/AskToggle";
import { ASK_PROVIDER, type AskState, askPage, CLAUDE_ORANGE, pendingAttachments, useAskEnabled } from "./store";

export interface AskPageView {
	/** The chat is turned on. */
	enabled: boolean;
	/** The chat is the page the AI Agents tab shows. */
	open: boolean;
	/** Claude is answering. */
	running: boolean;
	glyph: (size: number) => ReactNode;
	/** The compact island while Claude answers. */
	compact: ModuleView["compact"];
	panel: ReactNode;
	height: number;
}

/** The "Ask Claude" page, for the AI Agents module's view. */
export function useAskPage(): AskPageView {
	const enabled = useAskEnabled();
	const open = askPage.use() && enabled;
	const state = useProvider<AskState>(ASK_PROVIDER);
	const attachments = pendingAttachments.use();
	const t = useT();
	const running = enabled && !!state?.running;
	const messages = state?.messages.length ?? 0;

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
		enabled,
		open,
		running,
		glyph,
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
		panel: <AskPanel state={state} toggle={<AskToggle chat />} />,
		height: messages ? 340 : attachments.length ? 190 : 150,
	};
}
