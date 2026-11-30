import { useEffect, useMemo, useState } from "react";
import { Button } from "../../components/ui/button";
import { NumberField, Select } from "../../components/ui/form";
import { useLocale, useT } from "../../core/i18n";
import { setSetting } from "../../core/settings";
import { defaultParental, HISTORY_KEY, PARENTAL_KEY, type ParentalConfig, readUsage } from "./access";
import { GAME_LIST } from "./catalog";

const PIN_KEY = "games.parentalPin.v1";
const ATTEMPTS_KEY = "games.parentalPinAttempts.v1";
type PinRecord = { salt: string; digest: string };
type HistoryDay = { seconds: number; byGame: Record<string, number>; plays: number };

const button = "rounded-lg bg-white/8 px-2.5 py-1.5 text-xs text-text hover:bg-white/12 disabled:opacity-40";

function encode(bytes: Uint8Array) {
	return btoa(String.fromCharCode(...bytes));
}
function decode(value: string) {
	return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}
async function pinDigest(pin: string, salt: Uint8Array) {
	const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
	const bits = await crypto.subtle.deriveBits(
		{ name: "PBKDF2", salt: salt.slice().buffer as ArrayBuffer, iterations: 150_000, hash: "SHA-256" },
		key,
		256,
	);
	return encode(new Uint8Array(bits));
}
function equal(a: string, b: string) {
	if (a.length !== b.length) return false;
	let difference = 0;
	for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return difference === 0;
}
function readPin(value: unknown): PinRecord | null {
	if (!value || typeof value !== "object") return null;
	const pin = value as Partial<PinRecord>;
	return typeof pin.salt === "string" && typeof pin.digest === "string" ? (pin as PinRecord) : null;
}
function history() {
	try {
		return JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "{}") as Record<string, HistoryDay>;
	} catch {
		return {};
	}
}

export function ParentalControls({ values }: { values: Record<string, unknown> }) {
	const t = useT();
	const locale = useLocale();
	const days = Array.from({ length: 7 }, (_, index) =>
		new Intl.DateTimeFormat(locale, { weekday: "long" }).format(new Date(2024, 0, 7 + index)),
	);
	const [config, setConfig] = useState<ParentalConfig>(() => ({
		...defaultParental,
		...(values[PARENTAL_KEY] as Partial<ParentalConfig> | undefined),
	}));
	const pin = readPin(values[PIN_KEY]);
	const duration = (seconds: number) =>
		t("pluginQuality.workedTime", { h: Math.floor(seconds / 3600), m: Math.floor((seconds % 3600) / 60) });
	const [verifiedDigest, setVerifiedDigest] = useState<string | undefined>();
	const unlocked = !pin || verifiedDigest === pin.digest;
	const [pinEntry, setPinEntry] = useState("");
	const [newPin, setNewPin] = useState("");
	const [confirmPin, setConfirmPin] = useState("");
	const [message, setMessage] = useState("");
	const [attempts, setAttempts] = useState(() => {
		try {
			return JSON.parse(localStorage.getItem(ATTEMPTS_KEY) ?? '{"count":0,"until":0}') as {
				count: number;
				until: number;
			};
		} catch {
			return { count: 0, until: 0 };
		}
	});
	const [snapshot, setSnapshot] = useState(readUsage);
	const [records, setRecords] = useState(history);
	useEffect(() => {
		const tick = window.setInterval(() => {
			setSnapshot(readUsage());
			setRecords(history());
		}, 30_000);
		return () => window.clearInterval(tick);
	}, []);
	useEffect(() => {
		setConfig({ ...defaultParental, ...(values[PARENTAL_KEY] as Partial<ParentalConfig> | undefined) });
	}, [values[PARENTAL_KEY]]);
	const stats = useMemo(() => {
		const keys = Object.keys(records).sort().reverse();
		return [keys.slice(0, 7), keys.slice(0, 30)].map((span) =>
			span.reduce((sum, day) => sum + (records[day]?.seconds ?? 0), 0),
		);
	}, [records]);
	const update = (change: Partial<ParentalConfig>) => setConfig((current) => ({ ...current, ...change }));
	const save = () => {
		if (!unlocked) return;
		setSetting(PARENTAL_KEY, config);
		setMessage(t("pluginQuality.parental.saved"));
	};
	const unlock = async (event: React.FormEvent) => {
		event.preventDefault();
		if (attempts.until > Date.now())
			return setMessage(t("pluginQuality.parental.retry", { n: Math.ceil((attempts.until - Date.now()) / 1000) }));
		try {
			if (!pin || equal(await pinDigest(pinEntry, decode(pin.salt)), pin.digest)) {
				setVerifiedDigest(pin?.digest);
				setPinEntry("");
				setMessage("");
				setAttempts({ count: 0, until: 0 });
				localStorage.removeItem(ATTEMPTS_KEY);
				return;
			}
		} catch {
			setMessage(t("pluginQuality.parental.verifyFailed"));
			return;
		}
		const count = attempts.count + 1,
			next = { count: count % 5, until: count >= 5 ? Date.now() + 60_000 : 0 };
		setAttempts(next);
		localStorage.setItem(ATTEMPTS_KEY, JSON.stringify(next));
		setPinEntry("");
		setMessage(next.until ? t("pluginQuality.parental.tooMany") : t("pluginQuality.parental.wrong"));
	};
	const setPin = async (event: React.FormEvent) => {
		event.preventDefault();
		if (!unlocked) return;
		if (!/^\d{4,12}$/.test(newPin)) return setMessage(t("pluginQuality.parental.digits"));
		if (newPin !== confirmPin) return setMessage(t("pluginQuality.parental.mismatch"));
		try {
			const salt = crypto.getRandomValues(new Uint8Array(16));
			const digest = await pinDigest(newPin, salt);
			setSetting(PIN_KEY, { salt: encode(salt), digest });
			setVerifiedDigest(digest);
			setNewPin("");
			setConfirmPin("");
			setMessage(t("pluginQuality.parental.pinSaved"));
		} catch {
			setMessage(t("pluginQuality.parental.pinFailed"));
		}
	};
	const removePin = () => {
		if (!unlocked) return;
		setSetting(PIN_KEY, null);
		setVerifiedDigest(undefined);
		setMessage(t("pluginQuality.parental.removed"));
	};
	const dayRows = Object.keys(records).sort().reverse().slice(0, 7);
	return (
		<section className="space-y-3 py-3" data-no-drag>
			<div className="flex items-center justify-between gap-2">
				<div>
					<h2 className="text-sm font-semibold">{t("games.parentalTitle")}</h2>
					<p className="text-[11px] text-text-dim">
						An app-level game lock. It does not replace Windows Family Safety.
					</p>
				</div>
				{pin && unlocked && (
					<button type="button" className={button} onClick={() => setVerifiedDigest(undefined)}>
						Lock settings
					</button>
				)}
			</div>
			{pin && !unlocked ? (
				<form onSubmit={unlock} className="flex items-center gap-2 rounded-xl bg-white/5 p-3">
					<input
						className="w-32 rounded-lg bg-white/8 px-3 py-2 text-sm"
						aria-label={t("pluginQuality.parental.pin")}
						type="password"
						inputMode="numeric"
						autoComplete="off"
						maxLength={12}
						value={pinEntry}
						onChange={(event) => setPinEntry(event.target.value)}
					/>
					<Button type="submit">{t("pluginQuality.parental.unlock")}</Button>
				</form>
			) : (
				<>
					<div className="grid grid-cols-3 gap-2 rounded-xl bg-white/5 p-3 text-xs">
						<Stat label={t("pluginQuality.parental.today")} value={duration(snapshot.totalSeconds)} />
						<Stat label={t("pluginQuality.parental.week")} value={duration(stats[0])} />
						<Stat label={t("pluginQuality.parental.month")} value={duration(stats[1])} />
						<div className="col-span-3 flex flex-wrap gap-x-3 gap-y-1 border-t border-white/8 pt-2 text-text-dim">
							{GAME_LIST.map((game) => (
								<span key={game.id}>
									{t(`pluginQuality.miniGames.gameTitle.${game.id}`)} · {duration(snapshot.byGame[game.id] ?? 0)}
								</span>
							))}
							<span>{t("pluginQuality.parental.starts", { n: snapshot.plays })}</span>
						</div>
						{dayRows.length > 1 && (
							<div className="col-span-3 flex gap-3 overflow-x-auto text-[10px] text-text-faint">
								{dayRows.map((day) => (
									<span key={day} className="whitespace-nowrap">
										{day}: {duration(records[day]?.seconds ?? 0)}
									</span>
								))}
							</div>
						)}
					</div>
					<div
						role="img"
						className="flex h-16 items-end gap-1.5 rounded-xl bg-white/5 px-3 py-2"
						aria-label={t("pluginQuality.parental.chart")}
					>
						{dayRows
							.slice(0, 7)
							.reverse()
							.map((day) => {
								const maximum = Math.max(60, ...dayRows.slice(0, 7).map((key) => records[key]?.seconds ?? 0));
								const value = records[day]?.seconds ?? 0;
								return (
									<div
										key={day}
										title={`${day}: ${duration(value)}`}
										className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
									>
										<div
											className="w-full max-w-7 rounded-t-sm bg-violet-300/70"
											style={{ height: `${Math.max(value ? 5 : 1, (value / maximum) * 38)}px` }}
										/>
										<span className="text-[9px] text-text-faint">{day.slice(5)}</span>
									</div>
								);
							})}
					</div>
					<div className="grid grid-cols-2 gap-2">
						<div className="space-y-1 text-xs">
							<span>{t("pluginQuality.parental.mode")}</span>
							<Select
								className="w-full"
								value={config.mode}
								onChange={(event) => update({ mode: event.target.value as ParentalConfig["mode"] })}
							>
								<option value="allow">{t("pluginQuality.parental.allow")}</option>
								<option value="limited">{t("pluginQuality.parental.limited")}</option>
								<option value="scheduled">{t("pluginQuality.parental.scheduled")}</option>
								<option value="blocked">{t("pluginQuality.parental.blocked")}</option>
							</Select>
						</div>
						<div className="space-y-1 text-xs">
							<span>{t("pluginQuality.parental.session")}</span>
							<NumberField
								aria-label={t("pluginQuality.parental.session")}
								min={1}
								max={240}
								unit="min"
								value={config.sessionMinutes}
								onChange={(event) => update({ sessionMinutes: Math.max(1, Number(event.target.value) || 1) })}
							/>
						</div>
						<div className="space-y-1 text-xs">
							<span>{t("pluginQuality.parental.weekday")}</span>
							<NumberField
								aria-label={t("pluginQuality.parental.weekday")}
								min={1}
								max={600}
								unit="min"
								value={config.weekdayMinutes}
								onChange={(event) => update({ weekdayMinutes: Math.max(1, Number(event.target.value) || 1) })}
							/>
						</div>
						<div className="space-y-1 text-xs">
							<span>{t("pluginQuality.parental.weekend")}</span>
							<NumberField
								aria-label={t("pluginQuality.parental.weekend")}
								min={1}
								max={600}
								unit="min"
								value={config.weekendMinutes}
								onChange={(event) => update({ weekendMinutes: Math.max(1, Number(event.target.value) || 1) })}
							/>
						</div>
					</div>
					<div className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
						{!["limited", "blocked"].includes(config.mode) && (
							<label className="flex items-center gap-2">
								<input
									type="checkbox"
									checked={config.limitsEnabled}
									onChange={(event) => update({ limitsEnabled: event.target.checked })}
								/>
								Also enforce time limits
							</label>
						)}
						{!["scheduled", "blocked"].includes(config.mode) && (
							<label className="flex items-center gap-2">
								<input
									type="checkbox"
									checked={config.scheduleEnabled}
									onChange={(event) => update({ scheduleEnabled: event.target.checked })}
								/>
								Also enforce allowed hours
							</label>
						)}
					</div>
					{(config.mode === "scheduled" || config.scheduleEnabled) && (
						<div className="space-y-1 rounded-xl bg-white/5 p-2.5">
							<div className="text-xs font-medium">{t("pluginQuality.parental.byDay")}</div>
							{days.map((day, index) => (
								<div className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-2 text-[11px]" key={day}>
									<label className="flex items-center gap-1">
										<input
											type="checkbox"
											checked={config.schedule[index]?.enabled ?? false}
											onChange={(event) =>
												update({
													schedule: config.schedule.map((slot, i) =>
														i === index ? { ...slot, enabled: event.target.checked } : slot,
													),
												})
											}
										/>
										{day}
									</label>
									<input
										aria-label={t("pluginQuality.parental.from", { day })}
										type="time"
										value={config.schedule[index]?.start ?? "08:00"}
										onChange={(event) =>
											update({
												schedule: config.schedule.map((slot, i) =>
													i === index ? { ...slot, start: event.target.value } : slot,
												),
											})
										}
										className="rounded bg-white/8 px-1.5 py-1"
									/>
									<span>{t("pluginQuality.parental.to")}</span>
									<input
										aria-label={t("pluginQuality.parental.until", { day })}
										type="time"
										value={config.schedule[index]?.end ?? "21:00"}
										onChange={(event) =>
											update({
												schedule: config.schedule.map((slot, i) =>
													i === index ? { ...slot, end: event.target.value } : slot,
												),
											})
										}
										className="rounded bg-white/8 px-1.5 py-1"
									/>
								</div>
							))}
						</div>
					)}
					<label className="flex items-center gap-2 text-xs">
						<input
							type="checkbox"
							checked={config.blockDuringFocus}
							onChange={(event) => update({ blockDuringFocus: event.target.checked })}
						/>
						Block games during Pomodoro focus sessions
					</label>
					<div className="flex flex-wrap items-center gap-2">
						<Button onClick={save}>{t("pluginQuality.parental.save")}</Button>
						{pin && (
							<button type="button" className={button} onClick={removePin}>
								Remove PIN
							</button>
						)}
					</div>
					<form onSubmit={setPin} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2 rounded-xl bg-white/5 p-3">
						<label className="space-y-1 text-xs">
							<span>{pin ? t("pluginQuality.parental.newPin") : t("pluginQuality.parental.setParent")}</span>
							<input
								className="block w-full rounded-lg bg-white/8 px-2.5 py-2"
								type="password"
								inputMode="numeric"
								autoComplete="new-password"
								maxLength={12}
								value={newPin}
								onChange={(event) => setNewPin(event.target.value)}
							/>
						</label>
						<label className="space-y-1 text-xs">
							<span>{t("pluginQuality.parental.confirm")}</span>
							<input
								className="block w-full rounded-lg bg-white/8 px-2.5 py-2"
								type="password"
								inputMode="numeric"
								autoComplete="new-password"
								maxLength={12}
								value={confirmPin}
								onChange={(event) => setConfirmPin(event.target.value)}
							/>
						</label>
						<Button type="submit">{pin ? t("pluginQuality.parental.change") : t("pluginQuality.parental.set")}</Button>
					</form>
				</>
			)}
			{message && (
				<p aria-live="polite" className="text-[11px] text-text-dim">
					{message}
				</p>
			)}
		</section>
	);
}

function Stat({ label, value }: { label: string; value: string }) {
	return (
		<div>
			<div className="text-[10px] text-text-dim">{label}</div>
			<div className="font-semibold tabular-nums">{value}</div>
		</div>
	);
}
