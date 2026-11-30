import type { DesktopLocale } from "../../desktop-core/shared/locale";
import { app, dialog } from "electron";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { stageHelper } from "./helperStaging";

const helperCopy = {
  ru: {
    platform: "VPN доступен только в Linux-сборке",
    timeout: "Истекло время ожидания сетевого помощника",
    linkLost: "Связь с сетевым помощником потеряна",
    authorize: "Разрешите настроить VPN",
    authorizeDetail: "Система попросит пароль администратора, чтобы настроить сетевое подключение и защитить трафик.",
    continue: "Продолжить",
    cancel: "Отмена",
    connectionCancelled: "Подключение отменено",
    stage: "Не удалось подготовить сетевой помощник: проверьте свободное место во временной папке",
    generic: "Ошибка сетевого помощника",
    badReply: "Некорректный ответ сетевого помощника",
    polkit: "Не удалось открыть системный запрос пароля. Проверьте, настроено ли подтверждение прав администратора в вашем Linux.",
    denied: "Запрос прав администратора отменён",
    authFailed: "Система не выдала права администратора. Проверьте пароль и повторите подключение.",
    startup: "Сетевой помощник не запустился",
    exited: "Сетевой помощник завершён; Kill Switch сохраняет блокировку",
  },
  en: {
    platform: "The VPN is available in the Linux build.",
    timeout: "The network helper did not respond in time.",
    linkLost: "The connection to the network helper was lost.",
    authorize: "Allow Levik VPN to set up the connection",
    authorizeDetail: "Your system will ask for your administrator password to set up the network connection and protect your traffic.",
    continue: "Continue",
    cancel: "Cancel",
    connectionCancelled: "Connection cancelled.",
    stage: "Could not prepare the network helper. Check the space available in the temporary folder.",
    generic: "The network helper encountered an error.",
    badReply: "The network helper returned an invalid response.",
    polkit: "Could not open the system password prompt. Check that administrator authorization is set up on your Linux system.",
    denied: "The administrator authorization request was cancelled.",
    authFailed: "The system did not grant administrator access. Check your password and connect again.",
    startup: "The network helper could not start",
    exited: "The network helper stopped. Kill Switch is still blocking traffic.",
  },
};

export class NetworkHelper extends EventEmitter<{ exit: [code: number | null]; lost: [] }> {
  private child: ChildProcessWithoutNullStreams | null = null;
  private starting: Promise<ChildProcessWithoutNullStreams> | null = null;
  private serial = 0;
  private locale: () => DesktopLocale = () => "ru";

  setLocaleResolver(locale: () => DesktopLocale): void { this.locale = locale; }
  private get copy() { return helperCopy[this.locale()]; }
  private pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  async request(command: string, data: Record<string, unknown> = {}): Promise<unknown> {
    if (process.platform !== "linux") throw new Error(this.copy.platform);
    const child = this.child ?? await this.start();
    const id = ++this.serial;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        // Do not allow a late authorized start to outlive a timed-out request.
        child.stdin.end();
        this.failAll(new Error(this.copy.timeout));
      }, 120_000);
      this.pending.set(id, { resolve, reject, timer });
      child.stdin.write(`${JSON.stringify({ id, command, ...data })}\n`, (error) => {
        if (error) this.failAll(new Error(this.copy.linkLost));
      });
    });
  }
  private start(): Promise<ChildProcessWithoutNullStreams> {
    this.starting ??= this.launch().finally(() => { this.starting = null; });
    return this.starting;
  }
  private explainedAuthorization = false;

  private async launch(): Promise<ChildProcessWithoutNullStreams> {
    if (app.isPackaged && !this.explainedAuthorization) {
      const answer = await dialog.showMessageBox({
        type: "info",
        message: this.copy.authorize,
        detail: this.copy.authorizeDetail,
        buttons: [this.copy.continue, this.copy.cancel],
        cancelId: 1,
      });
      if (answer.response !== 0) throw new Error(this.copy.connectionCancelled);
      this.explainedAuthorization = true;
    }
    const helper = app.isPackaged ? join(process.resourcesPath, "linux", "levik-network.py") : join(app.getAppPath(), "native", "levik-network.py");
    const assets = app.isPackaged ? join(process.resourcesPath, "xray") : join(app.getAppPath(), "vendor", "xray", "linux-x64");
    const trustTunnel = app.isPackaged ? join(process.resourcesPath, "trusttunnel", "sing-box")
      : join(app.getAppPath(), "vendor", "trusttunnel", "linux-x64", "sing-box");
    let args = [helper, assets, trustTunnel];
    let cleanup: (() => Promise<void>) | null = null;
    if (app.isPackaged && process.env.APPIMAGE) {
      try {
        const staged = await stageHelper(process.resourcesPath);
        args = ["-c", staged.script, staged.assets, staged.trustTunnel, staged.manifest];
        cleanup = staged.cleanup;
      } catch { throw new Error(this.copy.stage); }
    }
    const removeStaged = () => { const pending = cleanup; cleanup = null; void pending?.().catch(() => undefined); };
    // pkexec grants authority only to the helper; Electron never runs as root.
    const child = spawn("pkexec", ["/usr/bin/python3", "-I", ...args], { stdio: ["pipe", "pipe", "pipe"] });
    this.child = child;
    let startupError: string | null = null;
    child.stderr.resume(); // Never forward privileged process output or profiles to UI logs.
    child.stdin.on("error", () => this.failAll(new Error(this.copy.linkLost)));
    createInterface({ input: child.stdout }).on("line", (line) => {
      // Any output means the helper has already installed the core from the staged copy.
      removeStaged();
      try {
        const reply: unknown = JSON.parse(line);
        if (!reply || typeof reply !== "object") return;
        const message = reply as Record<string, unknown>;
        if (message.event === "fatal") { startupError = typeof message.error === "string" ? message.error : null; return; }
        if (message.event === "exit") { this.emit("exit", typeof message.code === "number" ? message.code : null); return; }
        if (typeof message.id !== "number") return;
        const pending = this.pending.get(message.id);
        if (!pending) return;
        clearTimeout(pending.timer);
        this.pending.delete(message.id);
        if (message.ok === true) pending.resolve(message.result);
        else pending.reject(new Error(typeof message.error === "string" ? message.error : this.copy.generic));
      } catch { this.failAll(new Error(this.copy.badReply)); }
    });
    child.on("error", () => this.failAll(new Error(this.copy.polkit)));
    child.on("exit", (code) => {
      removeStaged();
      if (this.child === child) this.child = null;
      this.failAll(new Error(helperExitMessage(code, startupError, this.locale())));
      this.emit("lost");
    });
    return child;
  }
  private failAll(error: Error): void {
    for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(error); }
    this.pending.clear();
  }
  close(): void { this.child?.stdin.end(); }
}
export const networkHelper = new NetworkHelper();

export function helperExitMessage(code: number | null, startupError: string | null, locale: DesktopLocale = "ru"): string {
  const copy = helperCopy[locale];
  // pkexec exits 126 when the dialog is dismissed and 127 when authorization fails.
  if (code === 126) return copy.denied;
  if (code === 127) return copy.authFailed;
  if (startupError) return `${copy.startup}: ${startupError}`;
  return copy.exited;
}
export async function previousKillSwitch(): Promise<boolean> {
  try { return JSON.parse(await readFile("/run/levik-vpn/state.json", "utf8")).killSwitch === true; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw new Error("Не удалось проверить сохранённое состояние Kill Switch");
  }
}

export async function previousDnsProtection(): Promise<boolean> {
  try { return JSON.parse(await readFile("/run/levik-vpn/state.json", "utf8")).dnsProtection === true; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw new Error("Не удалось проверить сохранённое состояние DNS-защиты");
  }
}
