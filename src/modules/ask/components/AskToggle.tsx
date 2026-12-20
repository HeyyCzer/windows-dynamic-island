import { LayoutDashboardIcon } from "lucide-react";
import { motion } from "motion/react";
import { useT } from "../../../core/i18n";
import { ClaudeIcon } from "../../ai-agents/claude/ClaudeIcon";
import { askPage, CLAUDE_ORANGE, requestAskFocus } from "../store";

/**
 * Swaps the AI Agents tab's summary for the "Ask Claude" chat, and back: at
 * the right of the agent tabs on the summary, of the header on the chat.
 * `chat`: the chat is the page on screen.
 */
export function AskToggle({ chat }: { chat: boolean }) {
	const t = useT();
	return (
		<motion.button
			type="button"
			className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-white/5 px-2.5 text-[12px] font-[650] text-text-dim transition-colors duration-150 hover:bg-white/9 hover:text-text"
			style={chat ? undefined : { color: CLAUDE_ORANGE }}
			title={t(chat ? "ask.toggle.summary" : "ask.toggle.chat")}
			aria-pressed={chat}
			whileTap={{ scale: 0.92 }}
			onClick={(e) => {
				e.stopPropagation();
				askPage.set(!chat);
				if (!chat) requestAskFocus();
			}}
		>
			{chat ? <LayoutDashboardIcon size={13} /> : <ClaudeIcon size={13} />}
			<span>{t(chat ? "ask.toggle.summaryShort" : "ask.toggle.chatShort")}</span>
		</motion.button>
	);
}
