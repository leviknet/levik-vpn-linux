import { existsSync, renameSync, writeFileSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
export function desktopExec(path: string): string {
  if (!path.startsWith("/") || /[\r\n\0]/.test(path)) throw new Error("Invalid executable path");
  return `"${path.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("`", "\\`").replaceAll("$", "\\$").replaceAll("%", "%%")}"`;
}
function autostartPath(): string {
  const config = process.env.XDG_CONFIG_HOME;
  const directory = join(config?.startsWith("/") ? config : join(homedir(), ".config"), "autostart");
  return join(directory, "levik-vpn.desktop");
}

function desktopEntry(executable: string): string {
  return `[Desktop Entry]\nType=Application\nName=Levik VPN\nExec=${desktopExec(executable)}\nTerminal=false\nX-GNOME-Autostart-enabled=true\n`;
}

export async function setAutostart(enabled: boolean): Promise<void> {
  const path = autostartPath();
  if (!enabled) { await rm(path, { force: true }); return; }
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, desktopEntry(process.env.APPIMAGE ?? process.execPath), { mode: 0o600 });
}

export function updateAutostartAfterAppImageChange(executable: string): void {
  const path = autostartPath();
  if (!existsSync(path)) return;
  // electron-updater is about to quit the process after emitting the new path.
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, desktopEntry(executable), { mode: 0o600, flag: "wx" });
  renameSync(temporary, path);
}
