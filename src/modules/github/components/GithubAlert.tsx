import { GitHubIcon } from "../../../components/icons";
import { AlertIcon, AlertText } from "../../../components/island/alert";
import { useT } from "../../../core/i18n";
import type { GithubNewItem } from "../types";

/** Something new on a followed repo, as a one-line alert: what and where, then its title. */
export function GithubAlert({ news }: { news: GithubNewItem }) {
	const t = useT();
	return (
		<>
			<AlertIcon background="#24292f">
				<GitHubIcon size={18} />
			</AlertIcon>
			<AlertText
				title={t(`github.alert.${news.kind}`, { repo: news.repo })}
				subtitle={`${news.item.id} ${news.item.title}`}
			/>
		</>
	);
}
