import { AlertText } from "../../../components/island/alert";
import { useT } from "../../../core/i18n";
import type { ClipItem } from "../types";

/** A screenshot just copied, as a one-line alert; hovering opens it big with its actions. */
export function ClipboardAlert({ item }: { item: ClipItem }) {
	const t = useT();
	const size = item.width && item.height ? `${item.width} × ${item.height}` : null;
	return (
		<>
			{item.thumb && (
				<img className="size-10 flex-none rounded-[10px] object-cover" src={item.thumb} alt="" draggable={false} />
			)}
			<AlertText title={t("clipboard.screenshotCopied")} subtitle={[size, item.source].filter(Boolean).join(" · ")} />
		</>
	);
}
