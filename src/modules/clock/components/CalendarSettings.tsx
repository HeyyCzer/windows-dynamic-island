import { XIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Button, IconButton, LinkButton } from "../../../components/ui/button";
import { Block, Desc, Divider, List, ListItem, Row, RowText } from "../../../components/ui/card";
import { Input, Select } from "../../../components/ui/form";
import { command, providerAction, useProvider } from "../../../core/bridge";
import { cn } from "../../../core/cn";
import { useT } from "../../../core/i18n";
import { setSetting, useSetting } from "../../../core/settings";
import { SoundVolume } from "../../../settings/components/SoundVolume";
import { Toggle } from "../../../settings/components/Toggle";
import {
	calendarSettings,
	calendarVisibility,
	eventReminders,
	leadList,
	remindMinutes,
	remindSound,
	remindSoundVolume,
} from "../settings";
import { CALENDAR_PROVIDER, type CalendarState } from "../types";

const CLOUD_CONSOLE_URL = "https://console.cloud.google.com/apis/credentials";
const LEAD_OPTIONS = [0, 1, 5, 10, 15, 30, 60, 120, 1440];

const errorText = (t: ReturnType<typeof useT>, code: string) =>
	[
		"unauthorized",
		"notFound",
		"invalid",
		"network",
		"http",
		"noClient",
		"denied",
		"timeout",
		"duplicate",
		"tooMany",
	].includes(code)
		? t(`calendar.error.${code}` as Parameters<typeof t>[0])
		: code;

/** Reminder times, Google account, iCal links and which calendars show. */
export function CalendarSettings() {
	return (
		<>
			<Reminder />
			<Divider className="mb-1" />
			<GoogleAccount />
			<Divider className="mb-1" />
			<IcalLinks />
			<Calendars />
		</>
	);
}

function Reminder() {
	const t = useT();
	const remind = useSetting(calendarSettings.remind);
	const leads = leadList(useSetting(remindMinutes));
	const own = useSetting(eventReminders);
	const sound = useSetting(remindSound);
	const label = (n: number) =>
		n === 0
			? t("calendar.remindMinutes.atStart")
			: n < 60
				? t("calendar.remindMinutes.before", { n })
				: n < 1440
					? t("calendar.remindMinutes.hoursBefore", { n: n / 60 })
					: t("calendar.remindMinutes.daysBefore", { n: n / 1440 });
	const free = LEAD_OPTIONS.filter((n) => !leads.includes(n));

	return (
		<Block className={cn(!remind && "*:opacity-45")}>
			<Row label={t("calendar.remindMinutes.label")} desc={t("calendar.remindMinutes.desc")}>
				<Select
					value={null}
					placeholder={t("calendar.remindMinutes.add")}
					disabled={!remind || !free.length}
					onChange={(n) => setSetting(remindMinutes, leadList([...leads, n]))}
					options={free.map((n) => ({ value: n, label: label(n) }))}
				/>
			</Row>
			<ul className="flex list-none flex-wrap gap-1.5">
				{leads.map((n) => (
					<li
						key={n}
						className={cn(
							"flex h-6.5 items-center gap-0.5 rounded-[13px] bg-white/6 pr-1 pl-3 text-[12.5px] font-[550]",
							leads.length <= 1 && "pr-3",
						)}
					>
						{label(n)}
						{leads.length > 1 && (
							<IconButton
								size="sm"
								tone="danger"
								className="size-5"
								title={t("calendar.remindMinutes.remove")}
								disabled={!remind}
								onClick={() =>
									setSetting(
										remindMinutes,
										leads.filter((m) => m !== n),
									)
								}
							>
								<XIcon size={10} />
							</IconButton>
						)}
					</li>
				))}
			</ul>
			<Row
				as="label"
				label={t(eventReminders.label)}
				desc={eventReminders.description && t(eventReminders.description)}
			>
				<Toggle checked={own} disabled={!remind} onChange={(v) => setSetting(eventReminders, v)} />
			</Row>
			<Row label={t(remindSound.label)} desc={remindSound.description && t(remindSound.description)}>
				<div className="flex flex-none items-center gap-3">
					<SoundVolume
						def={remindSoundVolume}
						onPreview={(volume) => providerAction(CALENDAR_PROVIDER, "chime", { volume })}
					/>
					<Toggle checked={sound} disabled={!remind} onChange={(v) => setSetting(remindSound, v)} />
				</div>
			</Row>
		</Block>
	);
}

function GoogleAccount() {
	const t = useT();
	const google = useProvider<CalendarState>(CALENDAR_PROVIDER)?.google;
	const [busy, setBusy] = useState<"connect" | "other" | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [clientId, setClientId] = useState("");
	const [clientSecret, setClientSecret] = useState("");

	const run = async (action: string, payload?: unknown, kind: "connect" | "other" = "other") => {
		setBusy(kind);
		setError(null);
		try {
			await providerAction(CALENDAR_PROVIDER, action, payload);
			return true;
		} catch (e) {
			const code = String(e);
			if (code !== "cancelled") setError(errorText(t, code));
			return false;
		} finally {
			setBusy(null);
		}
	};

	const status = !google?.hasClient
		? t("calendar.google.noClient")
		: google.error === "unauthorized"
			? t("calendar.google.revoked")
			: google.connected
				? t("calendar.google.connected", { account: google.account ?? "…" })
				: t("calendar.google.none");

	const saveClient = async (e: FormEvent) => {
		e.preventDefault();
		if (await run("setClient", { id: clientId, secret: clientSecret })) {
			setClientId("");
			setClientSecret("");
		}
	};

	return (
		<Block>
			<Row
				label={t("calendar.google.title")}
				desc={busy === "connect" ? t("calendar.google.waiting") : status}
				descTone={google?.error === "unauthorized" ? "warn" : undefined}
			>
				{busy === "connect" ? (
					<Button onClick={() => providerAction(CALENDAR_PROVIDER, "cancelConnect")}>
						{t("calendar.google.cancel")}
					</Button>
				) : google?.connected && google.error !== "unauthorized" ? (
					<Button variant="danger" disabled={!!busy} onClick={() => run("disconnectGoogle")}>
						{t("calendar.google.disconnect")}
					</Button>
				) : (
					google?.hasClient && (
						<Button variant="primary" disabled={!!busy} onClick={() => run("connectGoogle", undefined, "connect")}>
							{t("calendar.google.connect")}
						</Button>
					)
				)}
			</Row>

			{google && !google.hasClient && (
				<>
					<Desc>
						{t("calendar.google.clientHow")}{" "}
						<LinkButton onClick={() => command("open_external", { url: CLOUD_CONSOLE_URL })}>
							{t("calendar.google.clientOpen")}
						</LinkButton>
					</Desc>
					<form className="flex gap-2" onSubmit={saveClient}>
						<Input
							className="flex-1"
							value={clientId}
							placeholder={t("calendar.google.clientId")}
							spellCheck={false}
							onChange={(e) => setClientId(e.target.value)}
						/>
						<Input
							className="flex-1"
							type="password"
							value={clientSecret}
							placeholder={t("calendar.google.clientSecret")}
							autoComplete="off"
							spellCheck={false}
							onChange={(e) => setClientSecret(e.target.value)}
						/>
						<Button type="submit" variant="primary" disabled={!!busy || !clientId.trim()}>
							{t("calendar.google.clientSave")}
						</Button>
					</form>
				</>
			)}
			{google?.hasClient && !google.builtinClient && !google.connected && (
				<Desc>
					<LinkButton disabled={!!busy} onClick={() => run("clearClient")}>
						{t("calendar.google.clientRemove")}
					</LinkButton>
				</Desc>
			)}
			{error && <Desc tone="error">{error}</Desc>}
		</Block>
	);
}

function IcalLinks() {
	const t = useT();
	const state = useProvider<CalendarState>(CALENDAR_PROVIDER);
	const [url, setUrl] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const add = async (e: FormEvent) => {
		e.preventDefault();
		setBusy(true);
		setError(null);
		try {
			await providerAction(CALENDAR_PROVIDER, "addFeed", { url });
			setUrl("");
		} catch (err) {
			setError(errorText(t, String(err)));
		} finally {
			setBusy(false);
		}
	};

	const feeds = state?.feeds ?? [];
	return (
		<Block>
			<RowText label={t("calendar.ics.title")} desc={t("calendar.ics.desc")} />
			<form className="flex gap-2" onSubmit={add}>
				<Input
					className="flex-1"
					type="password"
					value={url}
					placeholder={t("calendar.ics.placeholder")}
					autoComplete="off"
					spellCheck={false}
					onChange={(e) => {
						setUrl(e.target.value);
						setError(null);
					}}
				/>
				<Button type="submit" variant="primary" disabled={busy || !url.trim()}>
					{busy ? "…" : t("calendar.ics.add")}
				</Button>
			</form>
			{error && <Desc tone="error">{error}</Desc>}
			{feeds.length > 0 && (
				<List>
					{feeds.map((f) => (
						<ListItem key={f.id} name={f.name ?? f.host}>
							<span className={cn("text-[12px] whitespace-nowrap text-text-faint", f.error && "text-danger")}>
								{f.error ? errorText(t, f.error) : f.name ? f.host : ""}
							</span>
							<IconButton
								size="sm"
								tone="danger"
								title={t("calendar.ics.remove")}
								onClick={() => providerAction(CALENDAR_PROVIDER, "removeFeed", { id: f.id })}
							>
								<XIcon size={12} />
							</IconButton>
						</ListItem>
					))}
				</List>
			)}
		</Block>
	);
}

function Calendars() {
	const t = useT();
	const calendars = useProvider<CalendarState>(CALENDAR_PROVIDER)?.calendars ?? [];
	const visibility = useSetting(calendarVisibility);
	if (!calendars.length) return null;

	return (
		<>
			<Divider className="mb-1" />
			<Block>
				<RowText label={t("calendar.calendars.title")} desc={t("calendar.calendars.desc")} />
				<List>
					{calendars.map((c) => {
						// From the setting, not `c.visible`: that one only catches up after
						// the backend has fetched every calendar again.
						const visible = visibility[c.key] ?? c.defaultVisible;
						return (
							<li key={c.key} className="flex min-h-8.5 items-center gap-2.5 rounded-[9px] bg-white/4 pr-1.5 pl-3">
								<i className="size-2.5 flex-none rounded-[3px]" style={{ background: c.color }} />
								<span className="min-w-0 flex-1 truncate text-[13px] font-[550]">{c.name}</span>
								<span className={cn("text-[12px] whitespace-nowrap text-text-faint", c.error && "text-danger")}>
									{c.error ? errorText(t, c.error) : c.source === "google" ? "Google" : "iCal"}
								</span>
								<Toggle
									checked={visible}
									onChange={(v) => {
										const next = { ...visibility, [c.key]: v };
										// Back to the calendar's own default: forget the override.
										if (v === c.defaultVisible) delete next[c.key];
										setSetting(calendarVisibility, next);
									}}
								/>
							</li>
						);
					})}
				</List>
			</Block>
		</>
	);
}
