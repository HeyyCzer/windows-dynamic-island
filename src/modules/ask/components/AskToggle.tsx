import { LayoutDashboardIcon } from "lucide-react";
import { motion } from "motion/react";
import { useT } from "../../../core/i18n";
import { useIsland } from "../../../core/island";
import { ClaudeIcon } from "../../ai-agents/claude/ClaudeIcon";
import { AGENTS_MODULE, ASK_PROVIDER, CLAUDE_ORANGE, requestAskFocus } from "../store";

/**
 * In the AI Agents tab's bar: swaps the agents' summary for the "Ask Claude"
 * chat, and back. `chat`: the chat is the page on screen.
 */
export function AskToggle({ chat }: { chat: boolean }) {
	const t = useT();
	const island = useIsland();
	return (
		<motion.button
			type="button"
			className="flex h-7.5 items-center gap-1.5 rounded-[15px] bg-white/6 px-2.5 text-[12px] font-semibold text-text-dim transition-colors duration-200 hover:bg-white/10 hover:text-text"
			style={chat ? undefined : { color: CLAUDE_ORANGE }}
			title={t(chat ? "ask.toggle.summary" : "ask.toggle.chat")}
			aria-pressed={chat}
			whileTap={{ scale: 0.92 }}
			onClick={(e) => {
				e.stopPropagation();
				if (chat) return island.setTab(AGENTS_MODULE);
				island.setTab(ASK_PROVIDER);
				requestAskFocus();
			}}
		>
			{chat ? <LayoutDashboardIcon size={14} /> : <ClaudeIcon size={14} />}
			<span>{t(chat ? "ask.toggle.summaryShort" : "ask.toggle.chatShort")}</span>
		</motion.button>
	);
}
