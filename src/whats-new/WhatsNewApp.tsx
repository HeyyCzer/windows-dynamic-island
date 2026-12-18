import { getCurrentWindow } from "@tauri-apps/api/window";
import { PlayIcon } from "lucide-react";
import { motion } from "motion/react";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { AppLogo } from "../components/icons";
import { Button } from "../components/ui/button";
import { command, isTauri } from "../core/bridge";
import { cn } from "../core/cn";
import { useLocale, useSyncLocale, useT } from "../core/i18n";
import { setSetting, useSettings } from "../core/settings";
import { UNSEEN_SINCE_KEY } from "./auto";
import type { Block, Inline } from "./markdown";
import type { Media } from "./media";
import { compareVersions, loadRelease, noteVersions, type Release } from "./releases";

const scrollbar =
	"[&::-webkit-scrollbar]:w-2.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:border-3 [&::-webkit-scrollbar-thumb]:border-solid [&::-webkit-scrollbar-thumb]:border-transparent [&::-webkit-scrollbar-thumb]:bg-white/12 [&::-webkit-scrollbar-thumb]:bg-clip-padding";

const openLink = (href: string) => {
	if (!href.startsWith("https://")) return;
	if (isTauri) command("open_external", { url: href });
	else window.open(href, "_blank", "noopener");
};

/**
 * "What's new" window (see `src-tauri/src/whats_new.rs`): every release's
 * notes, newest first. Releases the user hadn't seen when an update opened it
 * carry a "New" badge until it's dismissed.
 */
export function WhatsNewApp() {
	const t = useT();
	const locale = useLocale();
	useSyncLocale();
	const values = useSettings();
	const [releases, setReleases] = useState<Release[] | null>(null);

	useEffect(() => {
		let live = true;
		Promise.all(noteVersions(__APP_VERSION__).map((v) => loadRelease(v, locale))).then((all) => {
			if (live) setReleases(all.filter((r): r is Release => !!r));
		});
		return () => {
			live = false;
		};
	}, [locale]);

	const since = values[UNSEEN_SINCE_KEY];
	const isNew = (version: string) =>
		typeof since === "string"
			? compareVersions(version, since) > 0 && compareVersions(version, __APP_VERSION__) <= 0
			: since === null && compareVersions(version, __APP_VERSION__) === 0;

	const dismiss = () => {
		// Seen up to this version: nothing is new anymore.
		if (since !== __APP_VERSION__) setSetting(UNSEEN_SINCE_KEY, __APP_VERSION__);
		if (isTauri) getCurrentWindow().close();
	};

	return (
		<div className="flex h-full flex-col" data-settings>
			<header className="flex h-10 flex-none items-center justify-between pl-4" data-tauri-drag-region>
				<div className="flex items-center gap-2 text-[12px] font-semibold text-text-dim" data-tauri-drag-region>
					<AppLogo className="pointer-events-none flex-none" />
					<span className="pointer-events-none">Island for Windows</span>
				</div>
				<button
					type="button"
					className="grid w-11.5 place-items-center self-stretch text-text-dim transition-colors duration-120 hover:bg-[#c42b1c] hover:text-white"
					aria-label={t("settings.close")}
					onClick={dismiss}
				>
					<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
						<path d="M0 0l10 10M10 0L0 10" stroke="currentColor" strokeWidth="1" />
					</svg>
				</button>
			</header>

			<main className={cn("min-h-0 flex-1 overflow-y-auto px-7 pt-3 pb-6 select-text", scrollbar)}>
				<h1 className="mb-5 text-[26px] font-bold tracking-[-0.02em]">{t("whatsNew.title")}</h1>
				{releases && !releases.length && <p className="text-[13px] text-text-dim">{t("whatsNew.empty")}</p>}
				<div className="flex flex-col gap-4">
					{releases?.map((release, i) => (
						<motion.article
							key={release.version}
							initial={{ opacity: 0, y: 8 }}
							animate={{ opacity: 1, y: 0 }}
							transition={{ duration: 0.22, ease: "easeOut", delay: Math.min(i, 4) * 0.05 }}
						>
							<ReleaseCard release={release} isNew={isNew(release.version)} />
						</motion.article>
					))}
				</div>
			</main>

			<footer className="flex flex-none justify-end border-t border-hairline px-7 py-3.5">
				<Button variant="primary" onClick={dismiss}>
					{t("whatsNew.close")}
				</Button>
			</footer>
		</div>
	);
}

function ReleaseCard({ release, isNew }: { release: Release; isNew: boolean }) {
	const t = useT();
	const locale = useLocale();
	// The first media, if the note opens with one, spans the card's top as a cover.
	const [first, ...rest] = release.blocks;
	const cover = first?.type === "media" ? first : null;
	const blocks = cover ? rest : release.blocks;
	const date = release.date && formatDate(release.date, locale);

	return (
		<section className="overflow-hidden rounded-2xl bg-white/3.5 shadow-[inset_0_0_0_1px_var(--hairline)]">
			{cover && <MediaView media={cover.media} alt={cover.alt} cover />}
			<div className="flex flex-col gap-3 px-5.5 pt-4.5 pb-5">
				<div className="flex flex-wrap items-center gap-2 text-[11.5px] font-semibold text-text-faint">
					<span className="rounded-full bg-white/6 px-2.25 py-0.5 text-text-dim tabular-nums">
						{t("whatsNew.version", { version: release.version })}
					</span>
					{isNew && (
						<span className="rounded-full bg-accent/18 px-2.25 py-0.5 text-accent">{t("whatsNew.unseen")}</span>
					)}
					{date && <span>{date}</span>}
				</div>
				{release.title && (
					<h2 className="text-[19px]/[1.25] font-bold tracking-[-0.015em]">
						<Inlines nodes={[{ type: "text", text: release.title }]} />
					</h2>
				)}
				{blocks.map((block, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: blocks come from a static note, never reordered
					<BlockView key={i} block={block} />
				))}
			</div>
		</section>
	);
}

function formatDate(date: string, locale: string): string {
	const d = new Date(`${date}T00:00:00`);
	return Number.isNaN(d.getTime()) ? date : d.toLocaleDateString(locale, { dateStyle: "long" });
}

function BlockView({ block }: { block: Block }) {
	switch (block.type) {
		case "heading":
			return block.level === 2 ? (
				<h3 className="mt-1.5 text-[14.5px] font-bold">
					<Inlines nodes={block.children} />
				</h3>
			) : (
				<h4 className="mt-1 text-[13px] font-bold text-text-dim">
					<Inlines nodes={block.children} />
				</h4>
			);
		case "paragraph":
			return (
				<p className="text-[13px]/[1.55] text-text-dim">
					<Inlines nodes={block.children} />
				</p>
			);
		case "list":
			return (
				<ul className="flex list-disc flex-col gap-1 pl-4.5 text-[13px]/[1.5] text-text-dim marker:text-text-faint">
					{block.items.map((item, i) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: items come from a static note, never reordered
						<li key={i}>
							<Inlines nodes={item} />
						</li>
					))}
				</ul>
			);
		case "media":
			return <MediaView media={block.media} alt={block.alt} />;
	}
}

function Inlines({ nodes }: { nodes: Inline[] }): ReactNode {
	return nodes.map((node, i) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: parts come from a static note, never reordered
		<Fragment key={i}>{inline(node)}</Fragment>
	));
}

function inline(node: Inline): ReactNode {
	switch (node.type) {
		case "text":
			return node.text;
		case "bold":
			return (
				<strong className="font-[650] text-text">
					<Inlines nodes={node.children} />
				</strong>
			);
		case "italic":
			return (
				<em>
					<Inlines nodes={node.children} />
				</em>
			);
		case "code":
			return (
				<code className="rounded-[5px] bg-white/7 px-1 py-px font-[Cascadia_Mono,Consolas,monospace] text-[12px] text-text">
					{node.text}
				</code>
			);
		case "link":
			return (
				<a
					href={node.href}
					className="font-semibold text-accent hover:underline"
					onClick={(e) => {
						e.preventDefault();
						openLink(node.href);
					}}
				>
					<Inlines nodes={node.children} />
				</a>
			);
	}
}

/** An image, GIF, looping clip or YouTube card. Hidden if it fails to load (offline). */
function MediaView({ media, alt, cover }: { media: Media; alt: string; cover?: boolean }) {
	const t = useT();
	const [failed, setFailed] = useState(false);
	if (failed) return null;

	const frame = cn(
		"block w-full bg-black/40 object-cover",
		cover ? "aspect-video" : "aspect-video rounded-xl shadow-[inset_0_0_0_1px_var(--hairline)]",
	);

	switch (media.kind) {
		case "image":
			return (
				<img
					src={media.src}
					alt={alt}
					loading="lazy"
					draggable={false}
					className={frame}
					onError={() => setFailed(true)}
				/>
			);
		case "video":
			return <Clip src={media.src} label={alt} className={frame} onError={() => setFailed(true)} />;
		case "youtube":
			return (
				<button
					type="button"
					className={cn(frame, "group relative overflow-hidden")}
					aria-label={alt || t("whatsNew.watch")}
					title={t("whatsNew.watch")}
					onClick={() => openLink(media.url)}
				>
					<img
						src={media.thumbnail}
						alt=""
						loading="lazy"
						draggable={false}
						className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
						onError={() => setFailed(true)}
					/>
					<span className="absolute inset-0 grid place-items-center bg-black/25 transition-colors group-hover:bg-black/10">
						<span className="flex items-center gap-2 rounded-full bg-black/70 py-2 pr-4 pl-3 text-[12.5px] font-semibold text-white backdrop-blur-sm">
							<PlayIcon size={15} fill="currentColor" />
							{t("whatsNew.watch")}
						</span>
					</span>
				</button>
			);
	}
}

/** A short muted loop (like a GIF, much smaller), playing only while on screen. */
function Clip({
	src,
	label,
	className,
	onError,
}: {
	src: string;
	label: string;
	className: string;
	onError: () => void;
}) {
	const ref = useRef<HTMLVideoElement>(null);
	useEffect(() => {
		const video = ref.current;
		if (!video) return;
		const observer = new IntersectionObserver(([entry]) => {
			if (entry.isIntersecting) video.play().catch(() => {});
			else video.pause();
		});
		observer.observe(video);
		return () => observer.disconnect();
	}, []);
	return (
		<video
			ref={ref}
			src={src}
			aria-label={label}
			className={className}
			muted
			loop
			playsInline
			preload="metadata"
			onError={onError}
		/>
	);
}
