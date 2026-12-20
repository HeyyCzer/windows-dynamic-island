import { providerAction } from "../../core/bridge";
import { createStore } from "../../core/island";
import { moduleEnabled, readSetting, type SettingDef, useSettings } from "../../core/settings";

/** Mirrors `Attachment` in `src-tauri/src/providers/ask/mod.rs`. */
export interface Attachment {
	path: string;
	name: string;
	isImage: boolean;
	label: string | null;
	thumb: string | null;
}

export interface AskMessage {
	fromUser: boolean;
	text: string;
	error: boolean;
	attachments: Attachment[];
}

export interface AskState {
	available: boolean;
	messages: AskMessage[];
	running: boolean;
	status: { kind: "thinking" | "writing" | "tool"; arg: string | null } | null;
	unread: boolean;
}

export const ASK_PROVIDER = "ask";
/** "Ask Claude" is a page of the AI Agents tab. */
export const AGENTS_MODULE = "ai-agents";
export const CLAUDE_ORANGE = "#D97757";

const agentsEnabled = moduleEnabled({ id: AGENTS_MODULE, title: "agents.title" });
/** The chat's own switch, on the AI Agents settings page (the key it had as a module of its own). */
export const askChatSetting: SettingDef = {
	key: "module.ask.enabled",
	label: "ask.enable.label",
	description: "ask.enable.desc",
	default: true,
};

/** "Ask Claude" is on (AI Agents and its chat): other modules offer to send it things. */
export const askEnabledIn = (values: Record<string, unknown>) =>
	readSetting(values, agentsEnabled) && readSetting(values, askChatSetting);
export const useAskEnabled = () => askEnabledIn(useSettings());

/** The AI Agents tab shows the chat instead of the agents' summary. */
export const askPage = createStore(false);

/** Opens the chat page of the AI Agents tab, its input taking the keyboard. */
export function openAsk(island: { expand: (moduleId?: string) => void }) {
	askPage.set(true);
	requestAskFocus();
	island.expand(AGENTS_MODULE);
}

/** Goes with the next question (screenshots, dropped files, shelf items). */
export const pendingAttachments = createStore<Attachment[]>([]);

/** The input should take the keyboard (global shortcut, "ask about this file"); the panel consumes it. */
export const focusRequest = createStore(false);

/** Text to put in the question box (e.g. copied text); the panel consumes it. */
export const draftRequest = createStore<string | null>(null);

export function addAttachments(list: Attachment[]) {
	pendingAttachments.set((prev) => [
		...prev,
		...list.filter((a) => !prev.some((p) => p.path.toLowerCase() === a.path.toLowerCase())),
	]);
}

export async function attachFiles(paths: string[]) {
	const list = await providerAction<Attachment[]>(ASK_PROVIDER, "attachments", paths);
	if (list?.length) addAttachments(list);
}

export function requestAskFocus() {
	focusRequest.set(true);
}
