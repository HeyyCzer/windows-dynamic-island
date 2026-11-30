import { languageSetting, resolveLocale, translator } from "../src/core/i18n";
import { getSetting } from "../src/core/settings";
import { queryEverything } from "../src/core/plugins/everythingClient";
import { fetchNavoPathSummary, fetchNavoPathTasks } from "../src/core/plugins/navopathMcp";
import { fetchRecentNotes } from "../src/core/plugins/obsidianClient";
import { dailyNoteName } from "../src/core/plugins/obsidianDailyNote";
import { readVpnSnapshot, vpnConfig } from "../src/core/plugins/vpnClient";

const translate = () => translator(resolveLocale(getSetting?.(languageSetting) ?? languageSetting.default));

export async function diagnoseNavoPath(settings:Record<string,unknown>) {
	const endpoint=String(settings.mcpEndpoint||"https://navopath-mcp.shawn89890916.workers.dev/mcp");
	const token=String(settings.token||"").trim();if(!token)throw Error("请先填写个人 Token");
	const [summary]=await Promise.all([fetchNavoPathSummary(endpoint,token),fetchNavoPathTasks(endpoint,token,1)]);
	return {status:"success" as const,message:translate()("pluginQuality.diagnostics.navopath", { projects: summary.projects, tasks: summary.openTasks })};
}
export async function diagnoseVpn(settings:Record<string,unknown>) {
	const state=await readVpnSnapshot(vpnConfig(settings));
	return {status:"success" as const,message:translate()("pluginQuality.diagnostics.vpn", { count: Object.keys(state.proxies).length, mode: state.mode })};
}
export async function diagnoseObsidian(settings:Record<string,unknown>) {
	const path=String(settings.vaultPath||"");const vault=String(settings.vaultName||path.split(/[\\/]/).pop()||"");
	const name=dailyNoteName(new Date(),String(settings.dailyDateFormat||"YYYY-MM-DD"));
	const notes=await fetchRecentNotes(vault,Number(settings.httpPort||8080),path);
	return {status:"success" as const,message:translate()("pluginQuality.diagnostics.obsidian", { count: notes.length, name })};
}
export async function diagnoseEverything(settings:Record<string,unknown>) {
	const result=await queryEverything("",Number(settings.httpPort||8080),1);
	if(!result.ok)throw Error(result.error||"Everything 不可用");
	return {status:"success" as const,message:translate()("pluginQuality.diagnostics.everything", { count: result.total })};
}
