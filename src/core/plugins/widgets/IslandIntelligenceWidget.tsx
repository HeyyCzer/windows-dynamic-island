import { emit } from "@tauri-apps/api/event";
import {
	BotIcon,
	CheckIcon,
	CopyIcon,
	ImagePlusIcon,
	MicIcon,
	SendIcon,
	SparklesIcon,
	SquareIcon,
	Trash2Icon,
	VolumeXIcon,
	XIcon,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Button, IconButton } from "../../../components/ui/button";
import { command, isTauri } from "../../../core/bridge";
import { useT } from "../../../core/i18n";
import type { MessageKey } from "../../../locales/keys.gen";

type Role = "user" | "assistant";
type ChatMessage = {
	id: string;
	role: Role;
	text: string;
	imageDataUrl?: string;
	streaming?: boolean;
	error?: boolean;
};
type StreamEvent = { requestId: string; delta?: string; error?: string; done: boolean; latencyMs?: number };
type Provider = "openai" | "gemini" | "qwen" | "deepseek" | "custom";
const HISTORY_KEY = "island.island-intelligence.history.v1";
const defaultModels: Record<Provider, string> = {
	openai: "gpt-4.1-mini",
	gemini: "gemini-2.5-flash",
	qwen: "qwen-plus",
	deepseek: "deepseek-flash",
	custom: "",
};

const str = (settings: Record<string, unknown>, key: string, fallback = "") => String(settings[key] ?? fallback);
const on = (settings: Record<string, unknown>, key: string, fallback = false) =>
	settings[key] === true || (settings[key] === undefined && fallback);

export function IslandIntelligenceWidget({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const scrollRef = useRef<HTMLDivElement>(null);
	const [messages, setMessages] = useState<ChatMessage[]>(() => {
		if (!on(settings, "conversationHistory")) return [];
		try {
			const saved = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
			return Array.isArray(saved) ? saved.slice(-40).map((row) => ({ ...row, imageDataUrl: undefined })) : [];
		} catch {
			return [];
		}
	});
	const [draft, setDraft] = useState("");
	const [image, setImage] = useState<{ dataUrl: string; name: string }>();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [latency, setLatency] = useState<number>();
	const [copied, setCopied] = useState("");
	const [preview, setPreview] = useState(false);
	const [listening, setListening] = useState(false);
	const [speaking, setSpeaking] = useState(false);
	const [voiceLevel, setVoiceLevel] = useState(0);
	const recorder = useRef<MediaRecorder | undefined>(undefined);
	const mediaStream = useRef<MediaStream | undefined>(undefined);
	const audioContext = useRef<AudioContext | undefined>(undefined);
	const speechAudio = useRef<HTMLAudioElement | undefined>(undefined);
	const speechUrl = useRef<string | undefined>(undefined);
	const speechContext = useRef<AudioContext | undefined>(undefined);
	const speechFrame = useRef(0);
	const dismissTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const finishEffectRef = useRef<(delay?: number) => void>(() => {});
	const playResponseAudioRef = useRef<(text: string) => Promise<void>>(async () => {});
	const animationFrame = useRef(0);
	const lastMeterUpdate = useRef(0);
	const requestId = useRef("");
	const responseText = useRef("");
	const streamReady = useRef<Promise<() => void> | undefined>(undefined);
	const settingsRef = useRef(settings);
	settingsRef.current = settings;
	const inputRef = useRef<HTMLTextAreaElement>(null);
	const provider = str(settings, "provider", "openai") as Provider;
	const providerRef = useRef(provider);
	providerRef.current = provider;
	const modelKey = `${provider}ChatModel`;
	const model = str(settings, modelKey, defaultModels[provider] ?? "");
	const style = str(settings, "animationStyle", "edgeGlow");
	const reduceMotion = on(settings, "reduceMotion");
	const language = str(settings, "responseLanguage", "auto");
	const historyEnabled = on(settings, "conversationHistory");
	const voiceSupported = provider === "openai";

	useEffect(() => {
		if (!historyEnabled) {
			localStorage.removeItem(HISTORY_KEY);
			return;
		}
		try {
			localStorage.setItem(
				HISTORY_KEY,
				JSON.stringify(
					messages
						.filter((m) => !m.streaming)
						.slice(-40)
						.map(({ id, role, text }) => ({ id, role, text })),
				),
			);
		} catch {
			setError(t("pluginQuality.islandIntelligence.storageError"));
		}
	}, [historyEnabled, messages, t]);

	useEffect(() => {
		const element = scrollRef.current;
		if (element && messages.length > 0) element.scrollTop = element.scrollHeight;
	}, [messages]);

	useEffect(
		() => () => {
			if (dismissTimer.current) clearTimeout(dismissTimer.current);
			if (requestId.current)
				void command("island_intelligence_cancel", { requestId: requestId.current }).catch(() => {});
			if (recorder.current && recorder.current.state !== "inactive") recorder.current.onstop = null;
			cancelAnimationFrame(animationFrame.current);
			mediaStream.current?.getTracks().forEach((track) => {
				track.stop();
			});
			void audioContext.current?.close().catch(() => {});
			cancelAnimationFrame(speechFrame.current);
			if (speechAudio.current) {
				speechAudio.current.pause();
				speechAudio.current.src = "";
			}
			void speechContext.current?.close().catch(() => {});
			if (speechUrl.current) URL.revokeObjectURL(speechUrl.current);
			if (isTauri) void command("island_intelligence_set_audio_capture", { active: false }).catch(() => {});
			if (isTauri) void emit("island-intelligence://audio-level", 0).catch(() => {});
			if (isTauri) void command("island_intelligence_stop_effect").catch(() => {});
		},
		[],
	);

	function stopMicrophone() {
		cancelAnimationFrame(animationFrame.current);
		if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
		recorder.current = undefined;
		mediaStream.current?.getTracks().forEach((track) => {
			track.stop();
		});
		mediaStream.current = undefined;
		void audioContext.current?.close().catch(() => {});
		audioContext.current = undefined;
		setVoiceLevel(0);
		setListening(false);
		if (isTauri) void command("island_intelligence_set_audio_capture", { active: false }).catch(() => {});
		if (isTauri) void emit("island-intelligence://audio-level", 0).catch(() => {});
	}

	function finishEffect(delay = 500) {
		if (!isTauri) return;
		if (dismissTimer.current) clearTimeout(dismissTimer.current);
		void emit("island-intelligence://state", "dismissing").catch(() => {});
		dismissTimer.current = setTimeout(() => {
			setPreview(false);
			void command("island_intelligence_stop_effect").catch(() => {});
		}, delay);
	}
	finishEffectRef.current = finishEffect;

	function stopSpeech() {
		cancelAnimationFrame(speechFrame.current);
		if (speechAudio.current) {
			speechAudio.current.onended = null;
			speechAudio.current.onerror = null;
			speechAudio.current.pause();
			speechAudio.current.src = "";
			speechAudio.current = undefined;
		}
		void speechContext.current?.close().catch(() => {});
		speechContext.current = undefined;
		if (speechUrl.current) URL.revokeObjectURL(speechUrl.current);
		speechUrl.current = undefined;
		setSpeaking(false);
		if (isTauri) void emit("island-intelligence://audio-level", 0).catch(() => {});
	}

	async function playResponseAudio(text: string) {
		const current = settingsRef.current;
		if (!on(current, "voiceResponse") || providerRef.current !== "openai") {
			finishEffect(900);
			return;
		}
		try {
			void emit("island-intelligence://state", "speaking").catch(() => {});
			const base64 = await command<string>("island_intelligence_speak", { text: text.slice(0, 24_000) });
			const bytes = Uint8Array.from(atob(base64), (value) => value.charCodeAt(0));
			const url = URL.createObjectURL(new Blob([bytes], { type: "audio/mpeg" }));
			speechUrl.current = url;
			const audio = new Audio(url);
			speechAudio.current = audio;
			const sinkId = str(current, "audioOutputDevice");
			const output = audio as HTMLAudioElement & { setSinkId?: (deviceId: string) => Promise<void> };
			if (sinkId && output.setSinkId) await output.setSinkId(sinkId);
			const context = new AudioContext();
			speechContext.current = context;
			const analyser = context.createAnalyser();
			analyser.fftSize = 512;
			const source = context.createMediaElementSource(audio);
			source.connect(analyser);
			analyser.connect(context.destination);
			const values = new Uint8Array(analyser.frequencyBinCount);
			let lastEmit = 0;
			const meter = (now: number) => {
				analyser.getByteTimeDomainData(values);
				let sum = 0;
				for (const value of values) sum += (value - 128) ** 2;
				if (now - lastEmit > 80) {
					lastEmit = now;
					void emit("island-intelligence://audio-level", Math.min(1, Math.sqrt(sum / values.length) / 38)).catch(
						() => {},
					);
				}
				speechFrame.current = requestAnimationFrame(meter);
			};
			const finish = () => {
				stopSpeech();
				finishEffect();
			};
			audio.onended = finish;
			audio.onerror = finish;
			setSpeaking(true);
			setBusy(false);
			await context.resume();
			await audio.play();
			meter(performance.now());
		} catch (cause) {
			setError(String(cause));
			setBusy(false);
			finishEffect();
		}
	}
	playResponseAudioRef.current = playResponseAudio;

	const receiveChunk = useCallback((event: StreamEvent) => {
		if (event.requestId !== requestId.current) return;
		if (event.delta) {
			responseText.current += event.delta;
			setMessages((current) =>
				current.map((row) => (row.id === event.requestId ? { ...row, text: row.text + event.delta } : row)),
			);
		}
		if (event.error) {
			setError(event.error);
			setMessages((current) =>
				current.map((row) => (row.id === event.requestId ? { ...row, error: true, streaming: false } : row)),
			);
			finishEffectRef.current(0);
		}
		if (event.done) {
			if (!on(settingsRef.current, "voiceResponse") || providerRef.current !== "openai" || event.error) setBusy(false);
			else void playResponseAudioRef.current(responseText.current);
			requestId.current = "";
			if (event.latencyMs !== undefined) setLatency(event.latencyMs);
		}
	}, []);

	useEffect(() => {
		let unlisten: (() => void) | undefined;
		let live = true;
		streamReady.current = import("@tauri-apps/api/event").then(({ listen }) =>
			listen<StreamEvent>("island-intelligence://stream", (event) => receiveChunk(event.payload)),
		);
		void streamReady.current.then((fn) => {
			if (live) unlisten = fn;
			else fn();
		});
		return () => {
			live = false;
			unlisten?.();
		};
	}, [receiveChunk]);

	const startEffect = useCallback(
		async (phase: "activating" | "thinking" = "activating") => {
			setError("");
			setPreview(true);
			try {
				await command("island_intelligence_show_effect", {
					style,
					intensity: Number(settings.animationIntensity ?? 65),
					speed: Number(settings.animationSpeed ?? 50),
					orbSize: Number(settings.orbSize ?? 280),
					display: str(settings, "displaySelection", "current"),
					reduceMotion,
					phase,
				});
				if (phase !== "activating") void emit("island-intelligence://state", phase).catch(() => {});
			} catch (cause) {
				setPreview(false);
				setError(String(cause));
			}
		},
		[settings, style, reduceMotion],
	);

	const stopEffect = () => finishEffect(180);

	async function send(event?: FormEvent) {
		event?.preventDefault();
		const text = draft.trim();
		if ((!text && !image) || busy) return;
		if (!isTauri) {
			setError(t("pluginQuality.islandIntelligence.nativeOnly"));
			return;
		}
		const user: ChatMessage = {
			id: crypto.randomUUID(),
			role: "user",
			text,
			...(image ? { imageDataUrl: image.dataUrl } : {}),
		};
		const answerId = crypto.randomUUID();
		const next = [...messages, user, { id: answerId, role: "assistant" as const, text: "", streaming: true }];
		setMessages(next);
		setDraft("");
		setImage(undefined);
		setError("");
		setBusy(true);
		requestId.current = answerId;
		responseText.current = "";
		try {
			await streamReady.current;
			await startEffect("thinking");
			await command("island_intelligence_chat", {
				request: {
					requestId: answerId,
					messages: next
						.filter((row) => !row.streaming)
						.map(({ role, text: content, imageDataUrl }) => ({
							role,
							text: content,
							...(imageDataUrl ? { imageDataUrl } : {}),
						})),
				},
			});
			setMessages((current) => current.map((row) => (row.id === answerId ? { ...row, streaming: false } : row)));
		} catch (cause) {
			const message = String(cause);
			setError(message);
			setBusy(false);
			requestId.current = "";
			finishEffect(0);
			setMessages((current) =>
				current.map((row) =>
					row.id === answerId
						? {
								...row,
								streaming: false,
								error: true,
								text: row.text || t("pluginQuality.islandIntelligence.requestFailed"),
							}
						: row,
				),
			);
		}
	}

	async function attachImage(file?: File) {
		if (!file) return;
		if (!on(settings, "allowImages", true)) {
			setError(t("pluginQuality.islandIntelligence.imagesNotAllowed"));
			return;
		}
		if (!file.type.startsWith("image/") || file.size > 8 * 1024 * 1024) {
			setError(t("pluginQuality.islandIntelligence.imageLimit"));
			return;
		}
		const dataUrl = await new Promise<string>((resolve, reject) => {
			const reader = new FileReader();
			reader.onerror = () => reject(Error("Could not read image"));
			reader.onload = () => resolve(String(reader.result));
			reader.readAsDataURL(file);
		});
		setImage({ dataUrl, name: file.name });
	}

	async function toggleMicrophone() {
		if (listening) {
			recorder.current?.stop();
			return;
		}
		if (!on(settings, "voiceInput") || !on(settings, "allowMicrophone")) {
			setError(t("pluginQuality.islandIntelligence.microphonePermissionRequired"));
			return;
		}
		if (!voiceSupported) {
			setError(t("pluginQuality.islandIntelligence.voiceUnavailable"));
			return;
		}
		try {
			const deviceId = str(settings, "microphoneDevice");
			const stream = await navigator.mediaDevices.getUserMedia({
				audio: deviceId ? { deviceId: { exact: deviceId } } : true,
			});
			mediaStream.current = stream;
			const context = new AudioContext();
			audioContext.current = context;
			const analyser = context.createAnalyser();
			analyser.fftSize = 512;
			context.createMediaStreamSource(stream).connect(analyser);
			const values = new Uint8Array(analyser.frequencyBinCount);
			const sample = () => {
				analyser.getByteTimeDomainData(values);
				let sum = 0;
				for (const value of values) sum += (value - 128) ** 2;
				const level = Math.min(1, Math.sqrt(sum / values.length) / 38);
				if (performance.now() - lastMeterUpdate.current > 80) {
					lastMeterUpdate.current = performance.now();
					setVoiceLevel(level);
					void emit("island-intelligence://audio-level", level).catch(() => {});
				}
				animationFrame.current = requestAnimationFrame(sample);
			};
			sample();
			const chunks: BlobPart[] = [];
			const recorderInstance = new MediaRecorder(stream);
			recorder.current = recorderInstance;
			recorderInstance.ondataavailable = (event) => {
				if (event.data.size) chunks.push(event.data);
			};
			recorderInstance.onstop = async () => {
				const blob = new Blob(chunks, { type: recorderInstance.mimeType || "audio/webm" });
				stopMicrophone();
				setBusy(true);
				try {
					const base64 = await new Promise<string>((resolve, reject) => {
						const reader = new FileReader();
						reader.onerror = () => reject(Error("Could not read microphone recording"));
						reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
						reader.readAsDataURL(blob);
					});
					const transcript = await command<string>("island_intelligence_transcribe", {
						audioBase64: base64,
						contentType: blob.type,
					});
					void emit("island-intelligence://state", "thinking").catch(() => {});
					setDraft((current) => `${current}${current ? " " : ""}${transcript}`);
					inputRef.current?.focus();
				} catch (cause) {
					setError(String(cause));
				} finally {
					setBusy(false);
				}
			};
			if (isTauri) await command("island_intelligence_set_audio_capture", { active: true });
			recorderInstance.start();
			setListening(true);
			void emit("island-intelligence://state", "listening").catch(() => {});
		} catch (cause) {
			setError(String(cause));
			stopMicrophone();
		}
	}

	function clearConversation() {
		setMessages([]);
		setError("");
		localStorage.removeItem(HISTORY_KEY);
	}

	return (
		<section className="flex h-full min-h-0 flex-col gap-3 overflow-hidden text-text" data-no-drag>
			<header className="flex shrink-0 items-center gap-2 border-b border-white/8 pb-2">
				<div className="grid size-8 place-items-center rounded-xl bg-accent/15 text-accent">
					<SparklesIcon size={17} />
				</div>
				<div className="min-w-0 flex-1">
					<h2 className="truncate text-sm font-semibold">{t("pluginQuality.islandIntelligence.title")}</h2>
					<p className="truncate text-[10px] text-text-dim">
						{providerLabel(provider)} · {model || t("pluginQuality.islandIntelligence.noModel")}
					</p>
				</div>
				{latency !== undefined && <span className="text-[10px] tabular-nums text-text-dim">{latency} ms</span>}
				{preview ? (
					<IconButton title={t("pluginQuality.islandIntelligence.hideEffect")} onClick={stopEffect}>
						<XIcon size={14} />
					</IconButton>
				) : (
					<IconButton title={t("pluginQuality.islandIntelligence.previewEffect")} onClick={() => void startEffect()}>
						<SparklesIcon size={14} />
					</IconButton>
				)}
				<IconButton title={t("pluginQuality.islandIntelligence.clearConversation")} onClick={clearConversation}>
					<Trash2Icon size={14} />
				</IconButton>
			</header>
			{messages.length === 0 ? (
				<div className="relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden rounded-2xl bg-[#101116] px-5 text-center">
					<div
						className={`pointer-events-none absolute inset-0 opacity-60 ${style === "edgeGlow" ? "bg-[radial-gradient(ellipse_at_50%_120%,rgba(144,126,255,.24),transparent_65%)]" : "bg-[radial-gradient(circle_at_50%_48%,rgba(142,160,255,.24),transparent_32%)]"}`}
					/>
					<motion.div
						animate={reduceMotion ? undefined : { scale: [1, 1.06, 1], opacity: [0.75, 1, 0.75] }}
						transition={{ duration: Math.max(1.2, Number(settings.animationSpeed ?? 50) / 20), repeat: Infinity }}
						className={`relative mb-3 grid size-16 place-items-center rounded-full border border-white/15 bg-white/8 text-accent shadow-[0_0_40px_rgba(137,126,255,.24)] ${style === "orb" ? "backdrop-blur-xl" : ""}`}
					>
						<BotIcon size={28} />
					</motion.div>
					<p className="relative max-w-md text-xs text-text-dim">{t("pluginQuality.islandIntelligence.welcome")}</p>
					<div className="relative mt-3 flex flex-wrap justify-center gap-1.5">
						{["summarize", "translate", "proofread"].map((action) => (
							<button
								key={action}
								type="button"
								onClick={() => setDraft(`${t(`pluginQuality.islandIntelligence.prompt.${action}` as MessageKey)} `)}
								className="rounded-full bg-white/7 px-2.5 py-1 text-[10px] text-text-dim transition hover:bg-white/12 hover:text-text"
							>
								{t(`pluginQuality.islandIntelligence.action.${action}` as MessageKey)}
							</button>
						))}
					</div>
				</div>
			) : (
				<div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1" aria-live="polite">
					<AnimatePresence initial={false}>
						{messages.map((message) => (
							<motion.article
								key={message.id}
								initial={{ opacity: 0, y: 5 }}
								animate={{ opacity: 1, y: 0 }}
								className={`max-w-[92%] rounded-2xl px-3 py-2 text-xs leading-relaxed ${message.role === "user" ? "ml-auto bg-accent/15" : "bg-white/6"}`}
							>
								{message.imageDataUrl && (
									<img
										src={message.imageDataUrl}
										alt={t("pluginQuality.islandIntelligence.attachment")}
										className="mb-2 max-h-32 max-w-full rounded-lg object-contain"
									/>
								)}
								{message.text && <p className="whitespace-pre-wrap wrap-anywhere">{message.text}</p>}
								{message.streaming && (
									<span className="mt-1 inline-flex items-center gap-1 text-accent">
										<span className="size-1 animate-pulse rounded-full bg-current" />
										{t("pluginQuality.islandIntelligence.thinking")}
									</span>
								)}
								{message.role === "assistant" && !message.streaming && message.text && (
									<button
										type="button"
										className="mt-1 flex items-center gap-1 text-[10px] text-text-dim hover:text-text"
										onClick={() => {
											void navigator.clipboard.writeText(message.text).then(() => {
												setCopied(message.id);
												setTimeout(() => setCopied(""), 1200);
											});
										}}
									>
										{copied === message.id ? <CheckIcon size={11} /> : <CopyIcon size={11} />}
										{copied === message.id
											? t("pluginQuality.islandIntelligence.copied")
											: t("pluginQuality.islandIntelligence.copy")}
									</button>
								)}
							</motion.article>
						))}
					</AnimatePresence>
				</div>
			)}
			{error && (
				<div
					role="alert"
					className="max-h-14 shrink-0 overflow-auto rounded-xl bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300"
				>
					{error}
				</div>
			)}
			{image && (
				<div className="flex shrink-0 items-center gap-2 rounded-xl bg-white/6 px-2 py-1 text-[10px]">
					<ImagePlusIcon size={13} className="text-accent" />
					<span className="min-w-0 flex-1 truncate">{image.name}</span>
					<button
						type="button"
						aria-label={t("pluginQuality.islandIntelligence.removeAttachment")}
						onClick={() => setImage(undefined)}
					>
						<XIcon size={13} />
					</button>
				</div>
			)}
			<form
				className="shrink-0 rounded-2xl border border-white/10 bg-white/5 p-2 focus-within:border-accent/50"
				onSubmit={(event) => void send(event)}
			>
				<textarea
					ref={inputRef}
					value={draft}
					onChange={(event) => setDraft(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
							event.preventDefault();
							void send();
						}
					}}
					placeholder={t("pluginQuality.islandIntelligence.promptPlaceholder")}
					aria-label={t("pluginQuality.islandIntelligence.promptPlaceholder")}
					className="max-h-24 min-h-8 w-full resize-none bg-transparent px-1 py-1.5 text-xs outline-none placeholder:text-text-dim/70"
					rows={2}
				/>
				<div className="flex items-center gap-1">
					<label
						className={`grid size-7 place-items-center rounded-lg text-text-dim hover:bg-white/8 hover:text-text ${on(settings, "allowImages", true) ? "cursor-pointer" : "cursor-not-allowed opacity-40"}`}
						title={t("pluginQuality.islandIntelligence.addImage")}
					>
						<ImagePlusIcon size={14} />
						<input
							className="sr-only"
							type="file"
							accept="image/*"
							disabled={!on(settings, "allowImages", true)}
							onChange={(event) => {
								void attachImage(event.target.files?.[0]).catch((cause) => setError(String(cause)));
								event.currentTarget.value = "";
							}}
						/>
					</label>
					<button
						type="button"
						title={
							listening
								? t("pluginQuality.islandIntelligence.stopListening")
								: t("pluginQuality.islandIntelligence.voiceInput")
						}
						onClick={() => void toggleMicrophone()}
						className={`grid size-7 place-items-center rounded-lg transition ${listening ? "bg-rose-500/20 text-rose-300" : "text-text-dim hover:bg-white/8 hover:text-text"}`}
					>
						<MicIcon size={14} />
					</button>
					{listening && (
						<span className="mr-auto flex items-center gap-1 text-[10px] text-rose-300">
							<span
								className="size-2 rounded-full bg-rose-400"
								style={{ transform: `scale(${1 + voiceLevel * 1.4})` }}
							/>
							{t("pluginQuality.islandIntelligence.listening")}
						</span>
					)}
					{!listening && (
						<span className="mr-auto text-[9px] text-text-dim">
							{language === "auto" ? t("pluginQuality.islandIntelligence.autoLanguage") : language}
						</span>
					)}
					{busy ? (
						<Button
							type="button"
							variant="soft"
							className="h-7 px-2.5 text-[11px]"
							onClick={() => {
								if (speaking) {
									stopSpeech();
									finishEffect();
								} else if (requestId.current)
									void command("island_intelligence_cancel", { requestId: requestId.current });
							}}
						>
							<SquareIcon size={12} /> {t("pluginQuality.islandIntelligence.stop")}
						</Button>
					) : (
						<Button type="submit" className="h-7 px-2.5 text-[11px]" disabled={!draft.trim() && !image}>
							<SendIcon size={12} /> {t("pluginQuality.islandIntelligence.send")}
						</Button>
					)}
					{speaking && (
						<button
							type="button"
							title={t("pluginQuality.islandIntelligence.stopSpeaking")}
							onClick={() => {
								stopSpeech();
								finishEffect();
							}}
							className="grid size-7 place-items-center rounded-lg text-accent hover:bg-accent/10"
						>
							<VolumeXIcon size={14} />
						</button>
					)}
				</div>
			</form>
			<p className="shrink-0 text-center text-[9px] text-text-dim/70">
				{t("pluginQuality.islandIntelligence.dataNotice")}
			</p>
		</section>
	);
}

function providerLabel(provider: Provider) {
	return {
		openai: "OpenAI",
		gemini: "Google Gemini",
		qwen: "Alibaba Cloud Qwen",
		deepseek: "DeepSeek",
		custom: "Custom API",
	}[provider];
}

const settingClass =
	"w-full rounded-xl border border-hairline bg-[var(--settings-control)] px-3 py-2 text-xs text-text outline-none focus:border-accent/60";
const groupClass = "space-y-3 rounded-2xl border border-hairline bg-[var(--settings-surface)] p-4";

export function IslandIntelligenceConfigure({
	settings,
	onChange,
}: {
	settings: Record<string, unknown>;
	onChange: (key: string, value: unknown) => void;
}) {
	const t = useT();
	const [page, setPage] = useState("general");
	const [status, setStatus] = useState("");
	const [busy, setBusy] = useState(false);
	const [models, setModels] = useState<{ id: string; displayName: string }[]>([]);
	const [devices, setDevices] = useState<{ inputs: MediaDeviceInfo[]; outputs: MediaDeviceInfo[] }>({
		inputs: [],
		outputs: [],
	});
	const [preview, setPreview] = useState(false);
	const provider = str(settings, "provider", "openai") as Provider;
	const modelKey = `${provider}ChatModel`;
	const style = str(settings, "animationStyle", "edgeGlow");
	const reduceMotion = on(settings, "reduceMotion");
	const pages = ["general", "provider", "appearance", "voice", "permissions", "privacy"];
	useEffect(() => {
		if (!navigator.mediaDevices?.enumerateDevices) return;
		void navigator.mediaDevices.enumerateDevices().then((all) =>
			setDevices({
				inputs: all.filter((device) => device.kind === "audioinput"),
				outputs: all.filter((device) => device.kind === "audiooutput"),
			}),
		);
	}, []);
	useEffect(
		() => () => {
			if (preview && isTauri) void command("island_intelligence_stop_effect").catch(() => {});
		},
		[preview],
	);
	function field(key: string, label: string, fallback = "", type: "text" | "password" = "text", placeholder = "") {
		const saved = type === "password" && str(settings, key).startsWith("island:credential");
		return (
			<label className="block space-y-1.5 text-xs">
				<span className="text-text-dim">{label}</span>
				<input
					type={type}
					className={settingClass}
					defaultValue={type === "password" ? "" : str(settings, key, fallback)}
					placeholder={saved ? t("pluginQuality.islandIntelligence.keyAlreadySaved") : placeholder}
					autoComplete={type === "password" ? "new-password" : "off"}
					onBlur={(event) => {
						if (event.currentTarget.value) onChange(key, event.currentTarget.value);
						event.currentTarget.value = "";
					}}
				/>
			</label>
		);
	}
	function toggle(key: string, label: string, defaultValue = false) {
		return (
			<label className="flex cursor-pointer items-center justify-between gap-4 text-xs">
				<span>{label}</span>
				<input
					type="checkbox"
					checked={on(settings, key, defaultValue)}
					onChange={(event) => onChange(key, event.target.checked)}
					className="size-4 accent-violet-400"
				/>
			</label>
		);
	}
	function select(key: string, label: string, choices: [string, string][], fallback: string) {
		return (
			<label className="block space-y-1.5 text-xs">
				<span className="text-text-dim">{label}</span>
				<select
					value={str(settings, key, fallback)}
					onChange={(event) => onChange(key, event.target.value)}
					className={settingClass}
				>
					{choices.map(([value, text]) => (
						<option key={value} value={value}>
							{text}
						</option>
					))}
				</select>
			</label>
		);
	}
	async function testConnection() {
		setBusy(true);
		setStatus("");
		try {
			const ms = await command<number>("island_intelligence_test_connection");
			setStatus(t("pluginQuality.islandIntelligence.connectionOk", { ms }));
		} catch (cause) {
			setStatus(String(cause));
		} finally {
			setBusy(false);
		}
	}
	async function refreshModels() {
		setBusy(true);
		setStatus("");
		try {
			setModels(await command("island_intelligence_models"));
			setStatus(t("pluginQuality.islandIntelligence.modelsUpdated"));
		} catch (cause) {
			setStatus(String(cause));
		} finally {
			setBusy(false);
		}
	}
	function resetProvider() {
		for (const key of ["openai", "gemini", "qwen", "deepseek", "custom"] as const) {
			onChange(`${key}ApiKey`, "");
			onChange(`${key}ChatModel`, defaultModels[key]);
		}
		onChange("deepseekVisionModel", "deepseek-flash");
		onChange("provider", "openai");
		onChange("customBaseUrl", "");
	}
	return (
		<div className="flex min-h-[520px] flex-col gap-4 text-text">
			<nav className="flex flex-wrap gap-1 rounded-xl bg-[var(--settings-control)] p-1">
				{pages.map((name) => (
					<button
						key={name}
						type="button"
						onClick={() => setPage(name)}
						className={`rounded-lg px-3 py-1.5 text-[11px] transition ${page === name ? "bg-accent/15 text-accent" : "text-text-dim hover:bg-[var(--settings-hover)] hover:text-text"}`}
					>
						{t(`pluginQuality.islandIntelligence.section.${name}` as MessageKey)}
					</button>
				))}
			</nav>
			<div className="max-h-[62vh] min-h-0 space-y-3 overflow-y-auto pr-1">
				{page === "general" && (
					<section className={groupClass}>
						<h3 className="text-sm font-semibold">{t("pluginQuality.islandIntelligence.section.general")}</h3>
						{toggle("enabled", t("pluginQuality.islandIntelligence.enable"), true)}
						{select(
							"defaultInputMethod",
							t("pluginQuality.islandIntelligence.defaultInput"),
							[
								["text", t("pluginQuality.islandIntelligence.text")],
								["voice", t("pluginQuality.islandIntelligence.voice")],
							],
							"text",
						)}
						{select(
							"responseLanguage",
							t("pluginQuality.islandIntelligence.language"),
							[
								["auto", t("pluginQuality.islandIntelligence.autoLanguage")],
								["en", "English"],
								["zh-CN", "简体中文"],
								["zh-TW", "繁體中文"],
								["ja", "日本語"],
								["ko", "한국어"],
								["fr", "Français"],
								["de", "Deutsch"],
								["es", "Español"],
							],
							"auto",
						)}
						{field("systemPrompt", t("pluginQuality.islandIntelligence.customInstructions"))}
						{toggle("conversationHistory", t("pluginQuality.islandIntelligence.history"))}
						<p className="text-[10px] leading-relaxed text-text-dim">
							{t("pluginQuality.islandIntelligence.shortcutHint")}
						</p>
					</section>
				)}
				{page === "provider" && (
					<>
						<section className={groupClass}>
							<h3 className="text-sm font-semibold">{t("pluginQuality.islandIntelligence.section.provider")}</h3>
							{select(
								"provider",
								t("pluginQuality.islandIntelligence.provider"),
								[
									["openai", "OpenAI"],
									["gemini", "Google Gemini"],
									["qwen", "Alibaba Cloud Qwen"],
									["deepseek", "DeepSeek"],
									["custom", "Custom OpenAI-compatible API"],
								],
								"openai",
							)}
							{provider === "openai" && (
								<>
									{field("openaiApiKey", t("pluginQuality.islandIntelligence.apiKey"), "", "password", "sk-…")}
									{field("openaiChatModel", t("pluginQuality.islandIntelligence.chatModel"), defaultModels.openai)}
									{field("openaiVisionModel", t("pluginQuality.islandIntelligence.visionModel"), "gpt-4.1-mini")}
									{field("openaiSpeechModel", t("pluginQuality.islandIntelligence.sttModel"), "gpt-4o-mini-transcribe")}
									{field("openaiTtsModel", t("pluginQuality.islandIntelligence.ttsModel"), "gpt-4o-mini-tts")}
								</>
							)}
							{provider === "gemini" && (
								<>
									{field("geminiApiKey", t("pluginQuality.islandIntelligence.apiKey"), "", "password", "AIza…")}
									{field("geminiChatModel", t("pluginQuality.islandIntelligence.chatModel"), defaultModels.gemini)}
									{field("geminiVisionModel", t("pluginQuality.islandIntelligence.visionModel"), "gemini-2.5-flash")}
									{field(
										"geminiBaseUrl",
										t("pluginQuality.islandIntelligence.baseUrl"),
										"https://generativelanguage.googleapis.com/v1beta",
									)}
								</>
							)}
							{provider === "qwen" && (
								<>
									{field("qwenApiKey", t("pluginQuality.islandIntelligence.apiKey"), "", "password", "sk-…")}
									{field("qwenChatModel", t("pluginQuality.islandIntelligence.chatModel"), defaultModels.qwen)}
									{field("qwenVisionModel", t("pluginQuality.islandIntelligence.visionModel"), "qwen-vl-max")}
									{field(
										"qwenBaseUrl",
										t("pluginQuality.islandIntelligence.baseUrl"),
										"https://dashscope.aliyuncs.com/compatible-mode/v1",
									)}
								</>
							)}
							{provider === "deepseek" && (
								<>
									{field("deepseekApiKey", t("pluginQuality.islandIntelligence.apiKey"), "", "password", "sk-…")}
									{field("deepseekChatModel", t("pluginQuality.islandIntelligence.chatModel"), defaultModels.deepseek)}
									{field("deepseekVisionModel", t("pluginQuality.islandIntelligence.visionModel"), "deepseek-flash")}
								</>
							)}
							{provider === "custom" && (
								<>
									{field(
										"customBaseUrl",
										t("pluginQuality.islandIntelligence.baseUrl"),
										"",
										"text",
										"https://api.example.com/v1",
									)}
									{field("customApiKey", t("pluginQuality.islandIntelligence.apiKey"), "", "password")}
									{field("customChatModel", t("pluginQuality.islandIntelligence.chatModel"))}
									{field("customVisionModel", t("pluginQuality.islandIntelligence.visionModel"))}
								</>
							)}
							<div className="grid grid-cols-2 gap-2">
								<Button type="button" variant="soft" disabled={busy} onClick={() => void testConnection()}>
									{t("pluginQuality.islandIntelligence.testConnection")}
								</Button>
								<Button type="button" variant="soft" disabled={busy} onClick={() => void refreshModels()}>
									{t("pluginQuality.islandIntelligence.refreshModels")}
								</Button>
							</div>
							{field("connectionTimeout", t("pluginQuality.islandIntelligence.timeout"), "45")}
							{models.length > 0 && (
								<select
									className={settingClass}
									value={str(settings, modelKey)}
									onChange={(event) => onChange(modelKey, event.target.value)}
								>
									{models.map((row) => (
										<option key={row.id} value={row.id}>
											{row.displayName} ({row.id})
										</option>
									))}
								</select>
							)}
							{status && (
								<p role="status" className="break-all text-[10px] text-text-dim">
									{status}
								</p>
							)}
						</section>
						<section className={groupClass}>
							<div className="flex items-center justify-between">
								<span className="text-xs font-medium">{t("pluginQuality.islandIntelligence.configuration")}</span>
								<button type="button" onClick={resetProvider} className="text-[10px] text-text-dim hover:text-text">
									{t("pluginQuality.islandIntelligence.reset")}
								</button>
							</div>
							<p className="text-[10px] text-text-dim">{t("pluginQuality.islandIntelligence.keyStorage")}</p>
						</section>
					</>
				)}
				{page === "appearance" && (
					<section className={groupClass}>
						<h3 className="text-sm font-semibold">{t("pluginQuality.islandIntelligence.section.appearance")}</h3>
						<div className="grid grid-cols-2 gap-2">
							{[
								["edgeGlow", t("pluginQuality.islandIntelligence.edgeGlow")],
								["orb", t("pluginQuality.islandIntelligence.liquidOrb")],
							].map(([value, label]) => (
								<button
									key={value}
									type="button"
									onClick={() => onChange("animationStyle", value)}
									className={`rounded-xl border p-3 text-left text-xs transition ${style === value ? "border-accent bg-accent/10" : "border-white/8 bg-white/3"}`}
								>
									<span
										className={`mb-2 block h-10 rounded-lg ${value === "edgeGlow" ? "bg-[radial-gradient(ellipse_at_50%_120%,#8175ff55,transparent_70%)]" : "bg-[radial-gradient(circle_at_50%_50%,#a7bcff66,#6959ad22_40%,transparent_65%)]"}`}
									/>
									{label}
								</button>
							))}
						</div>
						<label className="block space-y-1 text-xs">
							<span>{t("pluginQuality.islandIntelligence.intensity")}</span>
							<input
								type="range"
								min="10"
								max="100"
								value={Number(settings.animationIntensity ?? 65)}
								onChange={(event) => onChange("animationIntensity", Number(event.target.value))}
								className="w-full accent-violet-400"
							/>
						</label>
						<label className="block space-y-1 text-xs">
							<span>{t("pluginQuality.islandIntelligence.speed")}</span>
							<input
								type="range"
								min="10"
								max="100"
								value={Number(settings.animationSpeed ?? 50)}
								onChange={(event) => onChange("animationSpeed", Number(event.target.value))}
								className="w-full accent-violet-400"
							/>
						</label>
						{style === "orb" && (
							<label className="block space-y-1 text-xs">
								<span>{t("pluginQuality.islandIntelligence.orbSize")}</span>
								<input
									type="range"
									min="140"
									max="520"
									value={Number(settings.orbSize ?? 280)}
									onChange={(event) => onChange("orbSize", Number(event.target.value))}
									className="w-full accent-violet-400"
								/>
							</label>
						)}
						{select(
							"displaySelection",
							t("pluginQuality.islandIntelligence.display"),
							[
								["current", t("pluginQuality.islandIntelligence.currentDisplay")],
								["all", t("pluginQuality.islandIntelligence.allDisplays")],
							],
							"current",
						)}
						{toggle("reduceMotion", t("pluginQuality.islandIntelligence.reduceMotion"))}
						<Button
							type="button"
							variant="soft"
							onClick={() => {
								if (preview) {
									setPreview(false);
									void command("island_intelligence_stop_effect");
								} else {
									setPreview(true);
									void command("island_intelligence_show_effect", {
										style,
										intensity: Number(settings.animationIntensity ?? 65),
										speed: Number(settings.animationSpeed ?? 50),
										orbSize: Number(settings.orbSize ?? 280),
										display: str(settings, "displaySelection", "current"),
										phase: "activating",
										reduceMotion,
									});
								}
							}}
						>
							{preview
								? t("pluginQuality.islandIntelligence.hideEffect")
								: t("pluginQuality.islandIntelligence.previewAnimation")}
						</Button>
					</section>
				)}
				{page === "voice" && (
					<section className={groupClass}>
						<h3 className="text-sm font-semibold">{t("pluginQuality.islandIntelligence.section.voice")}</h3>
						{toggle("voiceInput", t("pluginQuality.islandIntelligence.voiceInput"))}
						{select(
							"microphoneDevice",
							t("pluginQuality.islandIntelligence.microphone"),
							[
								["", t("pluginQuality.islandIntelligence.defaultDevice")],
								...devices.inputs.map(
									(device, index) =>
										[
											device.deviceId,
											device.label || `${t("pluginQuality.islandIntelligence.microphone")} ${index + 1}`,
										] as [string, string],
								),
							],
							"",
						)}
						{toggle("voiceResponse", t("pluginQuality.islandIntelligence.voiceResponse"))}
						{select(
							"voiceSelection",
							t("pluginQuality.islandIntelligence.voiceSelection"),
							[
								["alloy", "Alloy"],
								["ash", "Ash"],
								["ballad", "Ballad"],
								["coral", "Coral"],
								["echo", "Echo"],
								["fable", "Fable"],
								["nova", "Nova"],
								["onyx", "Onyx"],
								["sage", "Sage"],
								["shimmer", "Shimmer"],
							],
							"alloy",
						)}
						{select(
							"audioOutputDevice",
							t("pluginQuality.islandIntelligence.audioOutput"),
							[
								["", t("pluginQuality.islandIntelligence.defaultDevice")],
								...devices.outputs.map(
									(device, index) =>
										[
											device.deviceId,
											device.label || `${t("pluginQuality.islandIntelligence.audioOutput")} ${index + 1}`,
										] as [string, string],
								),
							],
							"",
						)}
						{select(
							"pushToTalk",
							t("pluginQuality.islandIntelligence.pushToTalk"),
							[
								["hold", t("pluginQuality.islandIntelligence.holdToTalk")],
								["toggle", t("pluginQuality.islandIntelligence.clickToTalk")],
							],
							"hold",
						)}
						{provider !== "openai" && (
							<p className="text-[10px] text-text-dim">{t("pluginQuality.islandIntelligence.voiceProviderLimit")}</p>
						)}
						<p className="text-[10px] text-text-dim">{t("pluginQuality.islandIntelligence.wakeWordOff")}</p>
					</section>
				)}
				{page === "permissions" && (
					<section className={groupClass}>
						<h3 className="text-sm font-semibold">{t("pluginQuality.islandIntelligence.section.permissions")}</h3>
						{toggle("allowMicrophone", t("pluginQuality.islandIntelligence.permissionMicrophone"))}
						{toggle("allowImages", t("pluginQuality.islandIntelligence.permissionImages"), true)}
						{["permissionSelectedText", "permissionPluginActions", "permissionSystemActions"].map((key) => (
							<label
								key={key}
								className="flex cursor-not-allowed items-center justify-between gap-4 text-xs text-text-dim"
							>
								<span>{t(`pluginQuality.islandIntelligence.${key}` as MessageKey)}</span>
								<input type="checkbox" disabled checked={false} className="size-4 accent-violet-400" />
							</label>
						))}
						<p className="text-[10px] leading-relaxed text-text-dim">
							{t("pluginQuality.islandIntelligence.permissionsNote")}
						</p>
						<p className="text-[10px] text-text-faint">{t("pluginQuality.islandIntelligence.permissionUnavailable")}</p>
					</section>
				)}
				{page === "privacy" && (
					<section className={groupClass}>
						<h3 className="text-sm font-semibold">{t("pluginQuality.islandIntelligence.section.privacy")}</h3>
						{toggle("conversationHistory", t("pluginQuality.islandIntelligence.history"))}
						<Button variant="soft" type="button" onClick={() => localStorage.removeItem(HISTORY_KEY)}>
							{t("pluginQuality.islandIntelligence.clearHistory")}
						</Button>
						<p className="text-[10px] leading-relaxed text-text-dim">
							{t("pluginQuality.islandIntelligence.privacyNote")}
						</p>
						<p className="text-[10px] text-text-dim">
							{providerLabel(provider)} · {t("pluginQuality.islandIntelligence.apiUsageNotice")}
						</p>
					</section>
				)}
			</div>
		</div>
	);
}

export function IslandIntelligenceDispose() {
	if (isTauri) void command("island_intelligence_stop_effect").catch(() => {});
}

