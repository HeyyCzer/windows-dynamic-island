/**
 * Fails when `@tauri-apps/api` and the `tauri` crate are on different
 * major.minor releases, which the Tauri CLI rejects at dev/build time.
 * Run from the repo root after `bun install`.
 */
import { readFileSync } from "node:fs";

const api: string = JSON.parse(readFileSync("node_modules/@tauri-apps/api/package.json", "utf8")).version;
const crate = /\[\[package\]\]\r?\nname = "tauri"\r?\nversion = "([^"]+)"/.exec(
	readFileSync("src-tauri/Cargo.lock", "utf8"),
)?.[1];

if (!crate) {
	console.error("tauri crate not found in src-tauri/Cargo.lock");
	process.exit(1);
}

const minor = (v: string) => v.split(".").slice(0, 2).join(".");
if (minor(api) !== minor(crate)) {
	console.error(
		`Tauri version mismatch: @tauri-apps/api ${api} vs tauri crate ${crate}. Keep both on the same major.minor.`,
	);
	process.exit(1);
}
console.log(`Tauri versions match: @tauri-apps/api ${api}, tauri crate ${crate}`);
