import { app, BrowserWindow, dialog, Menu, nativeImage, Notification, powerMonitor, Tray } from "electron";
import { join } from "node:path";
import { DESKTOP_LOCALE_ARGUMENT, preferredDesktopLocale, resolveDesktopLocale, type DesktopLocale } from "../desktop-core/shared/locale";
import { nativeMessages } from "../desktop-core/shared/nativeLocale";
import type { AppSnapshot, AppTab, ConnectionStatus } from "../shared/contracts";
import { AppController } from "./appController";
import { networkHelper } from "./linux/networkHelper";
import { openCabinet, registerIpc } from "./ipc";
import { DEEP_LINK_SCHEME, deepLinkFromArgv } from "./platform/links";
import type { AppNotice } from "./platform/notices";

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let controller: AppController | null = null;
let quitting = false;
let lastTrayKey = "";
let started = false;
let desktopLocale: DesktopLocale = "ru";
/** A levik:// link that arrived before the window was ready. */
let pendingLink: AppTab | null = deepLinkFromArgv(process.argv);

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) app.quit();

app.on("second-instance", (_event, argv) => {
  showWindow();
  const tab = deepLinkFromArgv(argv);
  if (tab) openLink(tab);
});

app.whenReady().then(async () => {
  desktopLocale = resolveDesktopLocale(app.getPreferredSystemLanguages());
  // Installed builds only: a development run would register the Electron binary instead.
  if (app.isPackaged) app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME);
  controller = new AppController();
  networkHelper.setLocaleResolver(() => controller?.uiLocale() ?? desktopLocale);
  mainWindow = createWindow();
  registerIpc(controller, mainWindow, () => controller?.uiLocale() ?? desktopLocale);
  createTray();
  controller.on("changed", updateTray);
  controller.on("updateInstalling", () => { quitting = true; });
  controller.on("notify", showNotice);
  powerMonitor.on("suspend", () => controller?.recordPowerEvent("suspend"));
  powerMonitor.on("resume", () => {
    controller?.recordPowerEvent("resume");
    void controller?.restoreAfterSystemResume();
  });
  powerMonitor.on("unlock-screen", () => void controller?.restoreAfterSystemResume());
  await controller.initialize();
  mainWindow.show();
  started = true;
  if (pendingLink) {
    const tab = pendingLink;
    pendingLink = null;
    // The renderer listens for navigation once its page has loaded.
    if (mainWindow.webContents.isLoading()) mainWindow.webContents.once("did-finish-load", () => openLink(tab));
    else openLink(tab);
  }
}).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error("Levik VPN startup failed", message);
  dialog.showErrorBox(nativeMessages(desktopLocale).dialog.startupError, message);
  app.quit();
});

app.on("activate", () => showWindow());

app.on("before-quit", (event) => {
  if (quitting || !controller) return;
  event.preventDefault();
  quitting = true;
  if (controller.hasUpdateReadyOnQuit()) {
    void controller.installUpdate().catch(() => {
      quitting = false;
      showWindow();
      const copy = nativeMessages(desktopLocale).dialog;
      dialog.showErrorBox(copy.updateFailed, copy.updateFailedHelp);
    });
    return;
  }
  void controller.shutdown().then(() => app.quit()).catch(() => {
    quitting = false;
    showWindow();
    const copy = nativeMessages(desktopLocale).dialog;
    dialog.showErrorBox(copy.shutdownFailed, copy.shutdownFailedHelp);
  });
});

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 400,
    minHeight: 620,
    show: false,
    backgroundColor: "#090e18",
    title: "Levik VPN",
    icon: applicationIconPath(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, "..", "preload.js"),
      additionalArguments: [DESKTOP_LOCALE_ARGUMENT + desktopLocale],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      devTools: !app.isPackaged,
    },
  });
  window.loadFile(join(__dirname, "..", "renderer", "index.html"));
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    if (controller?.snapshot().settings.closeToTray ?? true) window.hide();
    else requestQuit();
  });
  window.on("focus", () => controller?.returnedFromCabinet());
  window.on("show", refreshTrayMenu);
  window.on("hide", refreshTrayMenu);
  return window;
}

function createTray(): void {
  const icon = trayIcon("disconnected");
  if (icon.isEmpty()) {
    console.error("Levik VPN tray icon is unavailable; continuing without tray");
    return;
  }
  tray = new Tray(icon);
  tray.setToolTip(`Levik VPN — ${nativeMessages(desktopLocale).tray.status.disconnected}`);
  tray.on("click", () => toggleWindow());
  updateTray(controller?.snapshot());
}

function updateTray(snapshot?: AppSnapshot): void {
  if (!tray) return;
  desktopLocale = preferredDesktopLocale(snapshot?.settings.language, resolveDesktopLocale(app.getPreferredSystemLanguages?.() ?? []));
  const status = snapshot?.status ?? "disconnected";
  const server = snapshot?.servers.find((item) => item.id === snapshot.selectedServerId);
  const favorites = new Set(snapshot?.settings.favoriteServerIds ?? []);
  const countries = [...new Set((snapshot?.servers ?? []).filter((item) => favorites.has(item.id))
    .map((item) => item.countryCode.toUpperCase()).filter((code) => /^[A-Z]{2}$/.test(code)))];
  const available = snapshot?.sessionAvailable === true && !snapshot.guest && !snapshot.update.required;
  const key = JSON.stringify([desktopLocale, status, server?.id, snapshot?.settings.routingMode, countries, available, snapshot?.pauseUntil]);
  if (key === lastTrayKey) return;
  lastTrayKey = key;
  tray.setImage(trayIcon(status));
  const copy = nativeMessages(desktopLocale);
  const statusText = copy.tray.status[status];
  tray.setToolTip(`Levik VPN — ${statusText}${server ? ` · ${server.name}` : ""}`);
  const transitional = ["connecting", "reconnecting", "disconnecting"].includes(status);
  const actions: Electron.MenuItemConstructorOptions[] = [];
  if (available && snapshot) {
    if (snapshot.pauseUntil) {
      const time = new Intl.DateTimeFormat(desktopLocale, { hour: "2-digit", minute: "2-digit" }).format(snapshot.pauseUntil);
      actions.push({ label: copy.tray.pausedUntil(time), enabled: false });
    } else if (status === "connected") {
      actions.push({
        label: copy.tray.pause,
        submenu: ([15, 60] as const).map((minutes) => ({
          label: minutes === 15 ? copy.tray.pause15 : copy.tray.pause60,
          click: () => runTrayAction(() => controller?.pauseVpn(minutes)),
        })),
      });
    }
    const labels = new Intl.DisplayNames([desktopLocale], { type: "region" });
    if (countries.length) {
      actions.push({
        label: copy.tray.favorites,
        enabled: !transitional,
        submenu: countries.map((country) => ({
          label: labels.of(country) ?? country,
          click: () => runTrayAction(() => controller?.chooseCountry(country)),
        })),
      });
    }
    const modes = ["global", "bypassRu", "blockedOnly"] as const;
    actions.push({
      label: copy.tray.mode,
      enabled: !transitional,
      submenu: modes.map((routingMode) => ({
        label: copy.tray.routing[routingMode], type: "radio", checked: snapshot.settings.routingMode === routingMode,
        click: () => runTrayAction(() => controller?.updateSettings({ routingMode })),
      })),
    });
  }
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: mainWindow?.isVisible() ? copy.tray.hide : copy.tray.show, click: () => toggleWindow() },
    { type: "separator" },
    { label: copy.tray.connect, enabled: !transitional && status !== "connected", click: () => void controller?.connect() },
    { label: copy.tray.disconnect, enabled: status === "connected" || status === "error", click: () => {
      void controller?.disconnect().catch(() => {
        showWindow();
        dialog.showErrorBox(copy.dialog.disconnectFailed, copy.dialog.disconnectFailedHelp);
      });
    } },
    { type: "separator" },
    ...actions,
    { label: copy.tray.rules, click: () => void (controller ? openCabinet(controller, "/dashboard/rules") : Promise.resolve()).catch(() => showWindow()) },
    { type: "separator" },
    { label: copy.tray.quit, click: requestQuit },
  ]));
}

function runTrayAction(operation: () => Promise<unknown> | undefined): void {
  void operation()?.catch((error: unknown) => {
    showWindow();
    const copy = nativeMessages(desktopLocale).dialog;
    dialog.showErrorBox(copy.actionFailed, error instanceof Error ? error.message : copy.actionFailedHelp);
  });
}

function trayIcon(status: ConnectionStatus): Electron.NativeImage {
  const tone = status === "connected" ? "connected" : "disconnected";
  const statusIcon = nativeImage.createFromPath(join(__dirname, "..", "assets", `tray-${tone}.png`));
  if (!statusIcon.isEmpty()) return statusIcon.resize({ width: 16, height: 16 });
  return nativeImage.createFromPath(applicationIconPath()).resize({ width: 16, height: 16 });
}

function applicationIconPath(): string {
  return join(__dirname, "..", "assets", "icon.png");
}

function openLink(tab: AppTab): void {
  if (!controller || !mainWindow || !started) {
    pendingLink = tab;
    return;
  }
  showWindow();
  controller.handleDeepLink(tab);
}

function showNotice(notice: AppNotice): void {
  if (!Notification.isSupported()) return;
  const notification = new Notification({ title: notice.title, body: notice.body, icon: applicationIconPath() });
  notification.on("click", () => {
    const cabinet = notice.cabinet;
    if (cabinet && controller) void openCabinet(controller, cabinet).catch(() => openLink(notice.tab));
    else openLink(notice.tab);
  });
  notification.show();
}

function showWindow(): void {
  if (!mainWindow) return;
  mainWindow.show();
  mainWindow.focus();
}

function toggleWindow(): void {
  if (!mainWindow) return;
  if (mainWindow.isVisible()) mainWindow.hide();
  else showWindow();
}

function refreshTrayMenu(): void {
  lastTrayKey = "";
  updateTray(controller?.snapshot());
}

function requestQuit(): void {
  if (!quitting) app.quit();
}
