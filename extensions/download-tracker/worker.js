/* global chrome */
const host = "com.island.download_tracker";
const alarm = "download-tracker";
let running = false;
let dirty = false;
let profileTask;
let poll;

async function profile() {
	const saved = await chrome.storage.local.get("downloadTrackerProfile");
	if (saved.downloadTrackerProfile) return saved.downloadTrackerProfile;
	const id = crypto.randomUUID();
	await chrome.storage.local.set({ downloadTrackerProfile: id });
	return id;
}

async function sync() {
	dirty = true;
	if (running) return;
	running = true;
	try {
		while (dirty) {
			dirty = false;
			profileTask ??= profile();
			const after = new Date(Date.now() - 86_400_000).toISOString();
			const [active, recent] = await Promise.all([
				chrome.downloads.search({ state: "in_progress", limit: 120 }),
				chrome.downloads.search({ startedAfter: after, orderBy: ["-startTime"], limit: 40 }),
			]);
			const unique = new Map([...active, ...recent].map((item) => [item.id, item]));
			await chrome.runtime.sendNativeMessage(host, {
				profile: await profileTask,
				source: /Edg\//.test(navigator.userAgent) ? "Microsoft Edge" :
					/Vivaldi\//.test(navigator.userAgent) ? "Vivaldi" : "Google Chrome / Chromium",
				rows: [...unique.values()].map((item) => ({
					id: item.id,
					path: item.filename || "",
					status: item.state === "complete" ? "completed" :
						item.state === "interrupted" ? (item.error === "USER_CANCELED" ? "cancelled" : "failed") :
						item.paused ? "paused" : "downloading",
					bytes: item.bytesReceived,
					total: item.totalBytes < 0 ? null : item.totalBytes,
					startedAt: Date.parse(item.startTime) || null,
					completedAt: Date.parse(item.endTime) || null,
				})),
			});
			clearTimeout(poll);
			if (active.some((item) => !item.paused)) poll = setTimeout(sync, 3000);
		}
	} catch {
		// The next download event or alarm retries a temporarily unavailable host.
	} finally {
		running = false;
	}
}

function schedule() {
	void chrome.alarms.create(alarm, { periodInMinutes: 1 });
	void sync();
}
chrome.runtime.onInstalled.addListener(schedule);
chrome.runtime.onStartup.addListener(schedule);
chrome.alarms.onAlarm.addListener((event) => { if (event.name === alarm) void sync(); });
chrome.downloads.onCreated.addListener(sync);
chrome.downloads.onChanged.addListener(sync);
chrome.downloads.onErased.addListener(sync);
