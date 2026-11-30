import { CheckIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import { command } from "../../bridge";
import { useT } from "../../i18n";
import { useIsland } from "../../island";

interface MemoItem {
	id: string;
	text: string;
	done: boolean;
}

const storageKey = "island_memo_items";
function readMemos(): MemoItem[] {
	const value: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
	if (!Array.isArray(value)) throw Error("Invalid memo storage");
	return value;
}

function loadMemos(): MemoItem[] {
	try {
		return readMemos();
	} catch {
		return [];
	}
}

const inputClass = "min-w-0 flex-1 rounded-lg border border-white/10 bg-white/6 px-2 py-1 text-xs";
export function QuickMemoWidget({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const { keepOpen } = useIsland();
	const [memos, setMemos] = useState(loadMemos);
	const [draft, setDraft] = useState("");
	const [query, setQuery] = useState("");
	const [all, setAll] = useState(false);
	const [editing, setEditing] = useState<string | null>(null);
	const [editText, setEditText] = useState("");
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		const reload = (event: StorageEvent) => {
			if (event.key === storageKey) setMemos(loadMemos());
		};
		window.addEventListener("storage", reload);
		return () => {
			window.removeEventListener("storage", reload);
			keepOpen(false, "memo");
		};
	}, [keepOpen]);

	const save = (change: (current: MemoItem[]) => MemoItem[]) => {
		try {
			const next = change(readMemos());
			localStorage.setItem(storageKey, JSON.stringify(next));
			setMemos(next);
			setFailed(false);
			return true;
		} catch {
			setFailed(true);
			return false;
		}
	};
	const visible = all
		? memos.filter((item) => item.text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
		: memos.slice(0, 3);
	const focus = {
		onFocus: () => keepOpen(true, "memo"),
		onBlur: () => keepOpen(false, "memo"),
		onPointerDown: (event: React.PointerEvent<HTMLInputElement>) => {
			const input = event.currentTarget;
			void command("focus_island")
				.then(() => input.isConnected && input.focus())
				.catch(() => {});
		},
		onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => event.stopPropagation(),
	};
	return (
		<section className="flex h-full min-h-0 flex-col gap-2 text-xs" data-no-drag>
			<header className="flex flex-wrap items-center justify-between gap-2">
				<strong>{t("marketplace.widgets.memo.title")}</strong>
				<button type="button" className="rounded-lg bg-white/8 px-2 py-1" onClick={() => setAll(!all)}>
					{t(all ? "pluginQuality.memoRecent" : "pluginQuality.memoAll", { n: memos.length })}
				</button>
			</header>
			<form
				className="flex gap-2"
				onSubmit={(event) => {
					event.preventDefault();
					if (draft.trim() && save((items) => [{ id: crypto.randomUUID(), text: draft.trim(), done: false }, ...items]))
						setDraft("");
				}}
			>
				<input
					{...focus}
					className={inputClass}
					value={draft}
					onChange={(event) => setDraft(event.target.value)}
					aria-label={t("marketplace.widgets.memo.placeholder")}
					placeholder={t("marketplace.widgets.memo.placeholder")}
				/>
				<button
					type="submit"
					aria-label={t("pluginQuality.add")}
					disabled={!draft.trim()}
					className="rounded-lg bg-amber-400 px-2 text-black disabled:opacity-40"
				>
					<PlusIcon size={14} />
				</button>
			</form>
			{all && (
				<input
					{...focus}
					className={`${inputClass} flex-none`}
					type="search"
					value={query}
					onChange={(event) => setQuery(event.target.value)}
					placeholder={t("pluginQuality.memoSearch")}
					aria-label={t("pluginQuality.memoSearch")}
				/>
			)}
			{failed && (
				<p role="alert" className="text-rose-300">
					{t("pluginQuality.memoFailed")}
				</p>
			)}
			<div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
				{!visible.length && (
					<p className="py-2 text-center text-text-faint">
						{t(query && all ? "pluginQuality.noMatches" : "marketplace.widgets.memo.empty")}
					</p>
				)}
				{visible.map((item) => (
					<div key={item.id} className="flex items-center gap-2 rounded-lg bg-white/5 px-2 py-1.5">
						<input
							type="checkbox"
							checked={item.done}
							aria-label={item.text}
							onChange={(event) =>
								save((items) =>
									items.map((entry) => (entry.id === item.id ? { ...entry, done: event.target.checked } : entry)),
								)
							}
						/>
						{editing === item.id ? (
							<form
								className="flex min-w-0 flex-1 gap-2"
								onSubmit={(event) => {
									event.preventDefault();
									if (
										editText.trim() &&
										save((items) =>
											items.map((entry) => (entry.id === item.id ? { ...entry, text: editText.trim() } : entry)),
										)
									)
										setEditing(null);
								}}
							>
								<input
									{...focus}
									aria-label={t("pluginQuality.edit")}
									className={inputClass}
									value={editText}
									onChange={(event) => setEditText(event.target.value)}
								/>
								<button type="submit" aria-label={t("pluginQuality.save")}>
									<CheckIcon size={14} />
								</button>
								<button type="button" onClick={() => setEditing(null)}>
									{t("pluginQuality.cancel")}
								</button>
							</form>
						) : (
							<>
								<span
									className={`min-w-0 flex-1 wrap-anywhere ${item.done ? "text-text-faint line-through" : ""}`}
									style={{ fontSize: settings.fontSize === "large" ? 15 : undefined }}
								>
									{item.text}
								</span>
								<button
									type="button"
									aria-label={t("pluginQuality.edit")}
									onClick={() => {
										setEditing(item.id);
										setEditText(item.text);
									}}
								>
									<PencilIcon size={13} />
								</button>
							</>
						)}
						<button
							type="button"
							aria-label={t("pluginQuality.delete")}
							onClick={() => save((items) => items.filter((entry) => entry.id !== item.id))}
						>
							<Trash2Icon size={13} />
						</button>
					</div>
				))}
			</div>
		</section>
	);
}
