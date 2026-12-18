import { useEffect, useState } from "react";
import { Card, Row } from "../../components/ui/card";
import { Select } from "../../components/ui/form";
import { command, isTauri } from "../../core/bridge";
import { type LanguagePref, languageSetting, locales, systemLocale, useT } from "../../core/i18n";
import { readSetting, setSetting } from "../../core/settings";
import { showAfterUpdate } from "../../whats-new/auto";
import { Title } from "../components/Heading";
import { Toggle } from "../components/Toggle";

export function GeneralPage({ values }: { values: Record<string, unknown> }) {
	const t = useT();
	return (
		<>
			<Title>{t("settings.general")}</Title>
			<Card>
				<LanguageRow value={readSetting(values, languageSetting)} />
				<AutostartRow />
				<Row
					as="label"
					label={t(showAfterUpdate.label)}
					desc={showAfterUpdate.description && t(showAfterUpdate.description)}
				>
					<Toggle checked={readSetting(values, showAfterUpdate)} onChange={(v) => setSetting(showAfterUpdate, v)} />
				</Row>
			</Card>
		</>
	);
}

function LanguageRow({ value }: { value: LanguagePref }) {
	const t = useT();
	const system = locales[systemLocale()].name;
	return (
		<Row as="label" label={t("settings.language.label")} desc={t("settings.language.desc")}>
			<Select<LanguagePref>
				value={value}
				onChange={(v) => setSetting(languageSetting, v)}
				options={[
					{ value: "auto", label: t("settings.language.auto", { language: system }) },
					...Object.entries(locales).map(([code, { name }]) => ({ value: code as LanguagePref, label: name })),
				]}
			/>
		</Row>
	);
}

function AutostartRow() {
	const t = useT();
	const [on, setOn] = useState<boolean | null>(null);
	// Store edition: turned off in Task Manager, which only lets it back on there.
	const [blocked, setBlocked] = useState(false);
	useEffect(() => {
		command<boolean>("get_autostart").then((v) => setOn(!!v));
	}, []);

	const desc = !isTauri ? t("settings.autostart.appOnly") : blocked && t("settings.autostart.disabledByUser");
	return (
		<Row as="label" label={t("settings.autostart.label")} desc={desc}>
			<Toggle
				checked={!!on}
				disabled={on === null}
				onChange={async (v) => {
					setOn(v);
					try {
						const result = await command<boolean>("set_autostart", { enabled: v });
						if (typeof result === "boolean") setOn(result);
						setBlocked(false);
					} catch (e) {
						setOn(false);
						setBlocked(e === "disabledByUser");
					}
				}}
			/>
		</Row>
	);
}
