/**
 * Runs before `tauri dev` (`beforeDevCommand`): quits any running copy of the
 * app (installed, Store or a leftover dev build). They share the identifier,
 * so the single-instance plugin would otherwise hand the dev build's launch to
 * the running copy and exit, and the dev build never shows.
 *
 * Leaves out the short-lived Claude Code statusline bridge (the same exe, run
 * with `--claude-statusline`): it isn't the app.
 */

if (process.platform !== "win32") process.exit(0);

const script = `
$procs = Get-CimInstance Win32_Process -Filter "Name = 'dynamic-island.exe'" |
  Where-Object { $_.CommandLine -notlike '*--claude-statusline*' }
foreach ($p in $procs) {
  Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
  Write-Output $p.ExecutablePath
}
`;

const proc = Bun.spawnSync(["powershell", "-NoProfile", "-NonInteractive", "-Command", script]);
const stopped = proc.stdout.toString().trim();
if (stopped) {
	for (const path of new Set(stopped.split(/\r?\n/))) console.log(`Stopped the running app: ${path}`);
}
// Never block the dev server over this.
process.exit(0);
