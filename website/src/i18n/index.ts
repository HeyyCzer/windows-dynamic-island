import en, { type Strings } from "./en";
import ptBr from "./pt-br";
import pkg from "../../../package.json";

export type Lang = "en" | "pt-br";

export const REPO = "https://github.com/HeyyCzer/windows-island";
export const DOWNLOAD = `${REPO}/releases/latest`;
export const STORE = "https://get.microsoft.com/installer/download/9nxff6h0lpdl?referrer=appbadge";

/**
 * Version in the footer: the latest stable release, which is what the download
 * button (`releases/latest`) gets. That's `package.json`'s version, unless it's
 * a beta (`X.Y.Z-beta.N`): then it's asked from GitHub at build time, and left
 * out if GitHub doesn't answer.
 */
export const VERSION: string | null = await stableVersion();

async function stableVersion(): Promise<string | null> {
  if (!pkg.version.includes("-")) return pkg.version;
  try {
    const res = await fetch("https://api.github.com/repos/HeyyCzer/windows-island/releases/latest", {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "windows-island-website" },
    });
    if (!res.ok) return null;
    const { tag_name } = (await res.json()) as { tag_name?: string };
    return tag_name?.replace(/^v/, "") ?? null;
  } catch {
    return null;
  }
}

/** Path of a page in the given language, with the GitHub Pages base. */
export function href(lang: Lang, page: "" | "privacy" = ""): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  const prefix = lang === "en" ? "" : `/${lang}`;
  return `${base}${prefix}/${page ? `${page}/` : ""}`;
}

export const strings: Record<Lang, Strings> = { en, "pt-br": ptBr };
