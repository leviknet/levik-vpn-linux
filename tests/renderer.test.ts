// @vitest-environment jsdom
import { afterAll, describe, expect, it, vi } from "vitest";
import type { AppSnapshot, LevikDesktopApi } from "../src/shared/contracts";
const snapshot: AppSnapshot = {
  appVersion: "1.0.0", tab: "home", status: "disconnected", statusDetail: null,
  sessionAvailable: true, selectedServerId: "de", selectedSubscriptionId: "sub", serverLatencies: {}, serverMaintenance: {}, serverLoad: {},
  account: { userLabel: "Test", subscriptions: [{ uuid: "sub", title: "Test", status: "active", expireAt: null,
    traffic: { usedBytes: 0, limitBytes: 1000 }, devices: { used: 1, limit: 2, items: [{ id: "device", label: "Desktop" }] },
    shield: { supported: false, enabled: false }, actions: { renew: true, revokeDevice: true } }] },
  servers: [{ id: "de", tag: "de", name: "Berlin", countryCode: "DE", outbound: { protocol: "vless" } }, { id: "nl", tag: "nl", name: "Amsterdam", countryCode: "NL", outbound: { protocol: "vless" } }],
  settings: { routingMode: "global", automaticServer: true, autoReconnect: true, killSwitch: true, useDoh: true, dnsServer: "1.1.1.1", theme: "dark", launchAtLogin: false, autoConnectOnLaunch: false, closeToTray: true, preventDnsLeaks: true, favoriteServerIds: [], favoriteNodes: null, antiDpiEnabled: false, antiDpiPackets: "tlshello", antiDpiLength: "100-200", antiDpiInterval: "10-20", splitTunnelMode: "bypass", splitTunnelProcesses: [], connectionTelemetry: true, telemetryNoticeShown: true, syncSettings: true, sharePresence: true, sleepAtHome: true },
  sessionStartedAt: null, downloadBytes: 0, uploadBytes: 0, logs: [], busy: false,
  update: { status: "idle", version: null, progress: null, message: null },
  announcements: [], settingsSyncedAt: null, pendingApprovals: [], loginPending: false, homeRoad: null,
  remote: { devices: [], commands: [], notes: {}, loadedAt: null },
  drop: { available: false, loadedAt: null, currentDevice: null, devices: [], transfers: [], quota: null, limits: { maxFiles: 20, maxBytes: 2 * 1024 ** 3 }, folder: "/home/test/Downloads", error: null },
};
let emit: (value: AppSnapshot) => void = () => {};
const noop = vi.fn(async () => {});
const bridge: LevikDesktopApi = {
  locale: "en",
  connectGuest: vi.fn(async () => {}), disconnectGuest: vi.fn(async () => {}), importGuestInvite: vi.fn(async () => {}),
  snapshot: async () => structuredClone(snapshot), onSnapshot: (listener) => { emit = listener; return () => {}; },
  login: async () => ({ verificationUri: "https://leviknet.com", verificationCode: null, expiresAt: "", matchNumber: 37, telegramUri: null, approvalRequested: true }),
  answerApproval: vi.fn(async () => "approved" as const),
  cancelLogin: noop, logout: noop, refreshAccount: noop, selectSubscription: noop, selectServer: vi.fn(async () => {}), selectCountry: vi.fn(async () => {}), selectAutomatic: vi.fn(async () => {}),
  connect: noop, disconnect: noop, pauseVpn: vi.fn(async () => {}), updateSettings: vi.fn(async () => {}), openExternal: noop,
  listProcesses: async () => [{ name: "firefox", path: "/usr/bin/firefox", running: true }, { name: "code", path: "/usr/bin/code", running: true }],
  selectExecutable: async () => null, pingServers: vi.fn(async () => {}), revokeDevice: noop, setSubscriptionShield: noop, payPersonalIp: noop, personalPaymentMethods: async () => [],
  authorizeActivation: vi.fn(async () => {}), checkForUpdates: noop, downloadUpdate: noop, installUpdate: noop, createSupportReport: async () => "https://note.leviknet.com/x#v1.key",
  dismissAnnouncement: vi.fn(async () => {}), openCabinet: vi.fn(async () => {}), onNavigate: () => () => {},
  refreshRemote: noop, sendRemoteCommand: vi.fn(async () => {}), openRemoteNote: vi.fn(async () => {}), setHomeRoad: vi.fn(async () => {}),
  diagnose: vi.fn(async () => ({ verdict: "SERVICE_RESTRICTED", text: "YouTube ограничен в России: через VPN он работает.", action: "connect" as const, actionLabel: "Подключить VPN" })),
  cancelDiagnosis: noop,
  serviceTrial: vi.fn(async () => ({ text: "Checked", verdict: "SITE_RULE_VERIFIED", action: null, actionLabel: null })),
  applyDiagnosisAction: vi.fn(async () => {}),
  refreshDrop: noop, sendDropFiles: vi.fn(async () => {}), hasSystemDropFiles: () => false, answerDrop: vi.fn(async () => {}),
  controlDrop: vi.fn(async () => {}), chooseDropFolder: noop, showDropFiles: noop,
  signInWithPairingCode: vi.fn(async () => {}),
  createDevicePairing: vi.fn(async () => ({ id: "74ea3429-0a7e-4f42-a4ef-50f019c13a39", uri: `https://leviknet.com/activate?pair=${"p".repeat(43)}`, code: "ABCD-EFGH-JK23", expiresAt: new Date(Date.now() + 300_000).toISOString() })),
  devicePairingStatus: vi.fn(async () => ({ state: "connected" as const, deviceName: "<b>Android TV</b>" })),
  cancelDevicePairing: vi.fn(async () => {}),
};
function button(selector: string): HTMLButtonElement { const node = document.querySelector<HTMLButtonElement>(selector); if (!node) throw new Error(`Missing ${selector}`); return node; }
function press(key: string, ctrlKey = false): void { document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey, bubbles: true })); }
vi.useFakeTimers();
document.body.innerHTML = '<div id="app"></div><div id="toast"></div>';
window.levik = bridge;
afterAll(() => { vi.clearAllTimers(); vi.useRealTimers(); });
describe("Rendered desktop integration", () => {
  it("preserves server/favorite focus and binds each action only once after snapshots", async () => {
    await import("../src/renderer/app.js"); await Promise.resolve();
    expect(document.documentElement.lang).toBe("en");
    expect(document.querySelector("h1")?.textContent).toBe("Home");
    expect(document.querySelector(".connection-title")?.textContent).toBe("Disconnected");
    expect(document.querySelector(".nav")?.getAttribute("aria-label")).toBe("Main navigation");
    expect(button("#power-button").getAttribute("aria-label")).toBe("Connect VPN");
    emit({ ...snapshot, status: "connected" });
    expect(document.querySelector(".connection-title")?.textContent).toBe("VPN is on");
    expect(button("#power-button").getAttribute("aria-label")).toBe("Disconnect VPN");
    expect(document.querySelector(".quick-location .quick-ms")?.textContent).toContain("—");
    emit({ ...snapshot, status: "connected", serverLatencies: { de: 47 } });
    expect(document.querySelector(".quick-location .quick-ms")?.textContent).toContain("47 ms");
    button('[data-tab="servers"]').click();
    expect(document.querySelector("h1")?.textContent).toBe("VPN servers");
    expect(button("#ping-button").getAttribute("aria-label")).toBe("Measure latency");
    expect(bridge.pingServers).toHaveBeenCalledOnce();
    emit({ ...snapshot, status: "connected", serverLatencies: { de: 47, nl: 62 } });
    expect(document.querySelector(".catalog-results")?.textContent).toContain("62 ms");
    expect(bridge.pingServers).toHaveBeenCalledOnce();
    const favorite = button('[data-favorite-server-id="de"]'); favorite.focus();
    for (let i = 1; i <= 5; i++) emit({ ...snapshot, serverLatencies: { de: i } });
    expect(document.activeElement).toBe(favorite);
    favorite.click(); expect(bridge.updateSettings).toHaveBeenCalledTimes(1);
    expect(bridge.updateSettings).toHaveBeenCalledWith({ favoriteServerIds: ["de"] });
  });
  it("uses Ctrl tabs and slash search, and preserves search caret on snapshots", () => {
    press("4", true); expect(document.querySelector("#cabinet-button")).not.toBeNull();
    press("/"); const search = document.querySelector<HTMLInputElement>("#server-search-input")!;
    expect(document.activeElement).toBe(search);
    search.value = "Ber"; search.dispatchEvent(new Event("input", { bubbles: true })); search.setSelectionRange(1, 2);
    emit({ ...snapshot, serverLatencies: { de: 80 } });
    expect(document.activeElement).toBe(search); expect(search.value).toBe("Ber"); expect(search.selectionStart).toBe(1);
  });
  it("keeps process dialog focus through loading/snapshots and restores its trigger", async () => {
    button('[data-tab="settings"]').click();
    button("#panel-routes").click();
    const trigger = button("#process-picker-button"); trigger.focus(); trigger.click();
    await Promise.resolve(); await Promise.resolve();
    const process = button('[data-process-name="firefox"]'); process.focus();
    emit({ ...snapshot, downloadBytes: 123 }); expect(document.activeElement).toBe(process);
    process.click(); expect(document.activeElement).toBe(process);
    press("Escape"); expect(document.querySelector('[role="dialog"]')).toBeNull(); expect(document.activeElement).toBe(trigger);
  });
  it("restores the devices trigger after Escape and gives all visible controls names", () => {
    button('[data-tab="profile"]').click();
    const trigger = button('[data-devices-subscription-id="sub"]'); trigger.focus(); trigger.click();
    expect(document.querySelector('[role="dialog"]')?.contains(document.activeElement)).toBe(true);
    press("Escape"); expect(document.activeElement).toBe(trigger);
    for (const control of Array.from(document.querySelectorAll<HTMLElement>("button,input,select"))) {
      const label = control.getAttribute("aria-label") || control.textContent?.trim() || (control.id && document.querySelector(`label[for="${control.id}"]`)?.textContent);
      expect(Boolean(label), `${control.tagName}#${control.id}`).toBe(true);
    }
  });
  it("shows announcements and opens the personal cabinet signed in", () => {
    emit({ ...snapshot, announcements: [{ id: "0b8f5f0e-7d1c-4d6f-9b6a-1d8f0e2a3b4c", level: "critical", title: "Сбой", body: "Чиним", linkUrl: null, notify: false, startsAt: 0, endsAt: 1 }] });
    expect(document.querySelector(".announcement.critical")?.getAttribute("role")).toBe("alert");
    button('[data-dismiss-announcement]').click();
    expect(bridge.dismissAnnouncement).toHaveBeenCalledWith("0b8f5f0e-7d1c-4d6f-9b6a-1d8f0e2a3b4c");
    button("#cabinet-button").click();
    expect(bridge.openCabinet).toHaveBeenCalledWith("/dashboard");
  });
  it("lets people in at home from Settings and shows how the exit is doing", async () => {
    button('[data-tab="profile"]').click();
    expect(document.querySelector("#home-road-switch")).toBeNull();
    const road = { available: true, enabled: false, name: null, mode: null, lanAccess: false, status: "off" as const, detail: null };
    emit({ ...snapshot, homeRoad: road });
    button("#home-road-switch").click();
    await Promise.resolve();
    expect(bridge.setHomeRoad).toHaveBeenCalledWith(true);
    emit({ ...snapshot, homeRoad: { ...road, enabled: true, name: "<i>Дом</i>", mode: "direct", status: "online" } });
    expect(button("#home-road-switch").getAttribute("aria-checked")).toBe("true");
    expect(document.querySelector("#home-road-title")?.closest("section")?.textContent).toContain("“<i>Дом</i>”, home internet outside the VPN");
    expect(document.querySelector("#home-road-title")?.closest("section")?.querySelector("i")).toBeNull();
    emit({ ...snapshot, homeRoad: { ...road, enabled: true, name: "Дом", mode: "direct", status: "online" }, status: "connected", settings: { ...snapshot.settings, killSwitch: true } });
    expect(document.querySelector(".setting-warning")).not.toBeNull();
    button("#home-road-cabinet-button").click();
    expect(bridge.openCabinet).toHaveBeenCalledWith("/dashboard/road");
  });
  it("asks for the number of a new sign-in, answers once and hides it on Escape", async () => {
    const approval = { id: "5e0c7a52-8b1d-4f3a-9c2e-7d6b5a4f3e21", deviceName: "<b>DESKTOP-7F</b>", platformLabel: "Windows", choices: [37, 52, 81], expiresAt: new Date(Date.now() + 300_000).toISOString() };
    emit({ ...snapshot, pendingApprovals: [approval] });
    const dialog = document.querySelector('[role="alertdialog"]');
    expect(dialog?.textContent).toContain("<b>DESKTOP-7F</b>");
    expect(dialog?.querySelector("b")).toBeNull();
    expect(dialog?.contains(document.activeElement)).toBe(true);
    for (let i = 1; i <= 3; i++) emit({ ...snapshot, downloadBytes: i, pendingApprovals: [approval] });
    button('[data-approval-number="52"]').click();
    expect(bridge.answerApproval).toHaveBeenCalledTimes(1);
    expect(bridge.answerApproval).toHaveBeenCalledWith(approval.id, 52);
    await Promise.resolve(); await Promise.resolve();
    const second = { ...approval, id: "6f1d8b63-9c2e-4a4b-8d3f-8e7c6b5a4f32" };
    emit({ ...snapshot, pendingApprovals: [second] });
    press("Escape");
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    emit({ ...snapshot, pendingApprovals: [second] });
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(bridge.answerApproval).toHaveBeenCalledTimes(1);
  });
  it("shows the sign-in number and offers to start again once the attempt is over", async () => {
    const signedOut = { ...snapshot, sessionAvailable: false, account: null };
    emit(signedOut);
    button("#login-button").click();
    emit({ ...signedOut, busy: true });
    await Promise.resolve(); await Promise.resolve();
    emit({ ...signedOut, loginPending: true });
    expect(document.querySelector(".login-match-number")?.textContent).toBe("37");
    expect(button("#login-button").getAttribute("aria-disabled")).toBe("true");
    emit({ ...signedOut, loginPending: false, statusDetail: "Вход отменён: выбрано другое число или нажато «Это не я»" });
    expect(button("#login-button").getAttribute("aria-disabled")).toBeNull();
    expect(document.querySelector(".login-status")?.textContent).toContain("Вход отменён");
    expect(document.querySelector(".login-match")).toBeNull();
  });
  it("signs in either way: shows this computer's QR or takes the code of a signed-in device", async () => {
    const signedOut = { ...snapshot, sessionAvailable: false, account: null };
    emit(signedOut);
    expect(document.querySelector(".login h1")?.textContent).toBe("Welcome to Levik VPN");
    expect(button("#login-button").textContent?.trim()).toBe("Sign in with Levik Account");
    button("#qr-login-button").click();
    await vi.waitFor(() => expect(document.querySelector(".login-qr svg")).not.toBeNull());
    expect(button('[data-login-qr="show"]').getAttribute("aria-pressed")).toBe("true");
    const cancels = vi.mocked(bridge.cancelLogin).mock.calls.length;
    button('[data-login-qr="enter"]').click();
    expect(bridge.cancelLogin).toHaveBeenCalledTimes(cancels + 1);
    expect(document.querySelector(".login-qr")).toBeNull();
    const input = document.querySelector<HTMLInputElement>("#pairing-sign-in-code")!;
    expect(document.querySelector('label[for="pairing-sign-in-code"]')?.textContent).toBe("Code from another device");
    input.value = "abcd efgh jk23";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(input.value).toBe("ABCD-EFGH-JK23");
    document.querySelector<HTMLFormElement>("#pairing-sign-in-form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    expect(bridge.signInWithPairingCode).toHaveBeenCalledWith("ABCD-EFGH-JK23");
    await Promise.resolve(); await Promise.resolve();
    button("#cancel-login-button").click();
    expect(document.querySelector("#qr-login-button")).not.toBeNull();
  });
  it("connects a new device from the profile: QR with a code, or the code the new device shows", async () => {
    emit({ ...snapshot });
    button('[data-tab="profile"]').click();
    button("#panel-connect-device").click();
    button("#device-pairing-create").click();
    await vi.waitFor(() => expect(document.querySelector(".pairing-qr svg")).not.toBeNull());
    expect(bridge.createDevicePairing).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".pairing-code")?.textContent).toBe("ABCD-EFGH-JK23");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.devicePairingStatus).toHaveBeenCalledWith("74ea3429-0a7e-4f42-a4ef-50f019c13a39");
    await vi.waitFor(() => expect(document.querySelector(".pairing-result")?.textContent).toContain("<b>Android TV</b> is connected"));
    expect(document.querySelector(".pairing-result b")).toBeNull();
    button('[data-pairing-mode="enter"]').click();
    const input = document.querySelector<HTMLInputElement>("#activation-code")!;
    input.value = "abcdefghjk23mn45";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector<HTMLFormElement>("#activation-form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    expect(bridge.authorizeActivation).toHaveBeenCalledWith("ABCD-EFGH-JK23-MN45");
    await Promise.resolve(); await Promise.resolve();
    button('[data-pairing-mode="show"]').click();
  });
  it("marks a server going into maintenance in the list", () => {
    const end = new Date(2026, 9, 14, 14, 30).getTime();
    const time = new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit" }).format(end);
    emit({ ...snapshot, serverMaintenance: { de: end } });
    button('[data-tab="servers"]').click();
    expect(document.querySelector('[data-server-id="de"] .server-maintenance')?.textContent).toBe(`Maintenance until ${time}`);
    expect(button('[data-server-id="de"]').getAttribute("aria-label")).toContain(`maintenance until ${time.toLocaleLowerCase("en")}`);
    expect(document.querySelector('[data-server-id="nl"] .server-maintenance')).toBeNull();
  });
  it("offers Automatic first in the list and on the home screen instead of a settings switch", () => {
    emit({ ...snapshot, settings: { ...snapshot.settings, automaticServer: true }, selectedServerId: "de" });
    button('[data-tab="servers"]').click();
    const auto = button("#auto-server-button");
    expect(document.querySelector(".server-list > .server-card")?.contains(auto)).toBe(true);
    expect(auto.getAttribute("aria-pressed")).toBe("true");
    expect(auto.textContent).toContain("Current: ");
    // While Smart Auto chooses, no single server is marked as picked by hand.
    expect(button('[data-server-id="de"]').getAttribute("aria-pressed")).toBe("false");
    emit({ ...snapshot, settings: { ...snapshot.settings, automaticServer: false }, selectedServerId: "de" });
    expect(button("#auto-server-button").getAttribute("aria-pressed")).toBe("false");
    expect(button('[data-server-id="de"]').getAttribute("aria-pressed")).toBe("true");
    button("#auto-server-button").click();
    expect(bridge.selectAutomatic).toHaveBeenCalledTimes(1);
    button('[data-tab="home"]').click();
    const select = document.querySelector<HTMLSelectElement>("#home-server-select")!;
    expect(select.options[0]?.value).toBe("auto");
    select.value = "auto";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    expect(bridge.selectAutomatic).toHaveBeenCalledTimes(2);
    button('[data-tab="profile"]').click();
    expect(document.querySelector('[data-setting="automaticServer"]')).toBeNull();
  });
  it("shows the servers of one country under one card", () => {
    const at = (id: string, name: string, address: string, protocol = "vless") => ({ id, tag: id, name, countryCode: "DE", outbound: { protocol, settings: { vnext: [{ address }] } } });
    emit({
      ...snapshot,
      selectedServerId: "nl",
      servers: [at("fra", "🇩🇪 Германия · Франкфурт", "fra.example.net"), at("fra-hy2", "🇩🇪 Германия · Франкфурт", "fra.example.net", "hysteria2"), at("nue", "🇩🇪 Германия · Нюрнберг", "nue.example.net"), snapshot.servers[1]!],
      serverLatencies: { fra: 34, nue: 51 },
    });
    button('[data-tab="servers"]').click();
    const country = button('[data-country-code="DE"]');
    expect(country.textContent).toContain("2 servers · from 34 ms");
    const search = document.querySelector<HTMLInputElement>("#server-search-input")!;
    for (const query of ["Germany", "Германия"]) {
      search.value = query;
      search.dispatchEvent(new Event("input", { bubbles: true }));
      expect(country.closest<HTMLElement>("[data-server-filter]")?.hidden).toBe(false);
    }
    search.value = "";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    const toggle = button('[data-country-toggle="DE"]');
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    toggle.click();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById("country-servers-DE")?.hidden).toBe(false);
    expect(button('#country-servers-DE [data-server-id="nue"]').getAttribute("aria-label")).toBe("Select Germany, Нюрнберг");
    expect(document.querySelectorAll('#country-servers-DE .protocol-option')).toHaveLength(0);
    emit({ ...snapshot, settings: { ...snapshot.settings, advancedMode: true },
      selectedServerId: "nl", servers: [at("fra", "Франкфурт", "fra.example.net"),
        at("fra-hy2", "Франкфурт", "fra.example.net", "hysteria2"), at("nue", "Нюрнберг", "nue.example.net"), snapshot.servers[1]!] });
    expect(document.querySelectorAll('#country-servers-DE .protocol-option')).toHaveLength(2);
    country.click();
    expect(bridge.selectCountry).toHaveBeenCalledWith("DE");
  });
  it("blocks sign-in and navigation until a required update is cleared", () => {
    emit({ ...snapshot, sessionAvailable: false, account: null,
      update: { status: "available", version: "1.2.3", progress: null, message: null, required: true } });
    expect(document.getElementById("required-update-title")?.textContent).toContain("1.2.3");
    expect(document.querySelector("#power-button")).toBeNull();
    press("Escape");
    press("4", true);
    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(button("#required-update-button").textContent).toContain("Download");
    emit(snapshot);
    expect(document.getElementById("required-update-title")).toBeNull();
  });
  it("sends remote commands to another app once, waits for the answer and opens its diagnostics", () => {
    const phone = { deviceId: "phone", name: "<i>Pixel</i>", platform: "android" as const, appVersion: "2.7.30", current: false, remote: true, online: true, vpnConnected: true, country: "DE" };
    const self = { ...phone, deviceId: "self", name: "Laptop", platform: "linux" as const, current: true };
    const remote = { devices: [self, phone], commands: [], notes: {}, loadedAt: Date.now() };
    emit({ ...snapshot, remote });
    button('[data-tab="devices"]').click();
    expect(document.querySelector("#remote-devices-title")?.textContent).toBe("My devices");
    expect(document.querySelector('[data-remote-device-id="self"]')).toBeNull();
    expect(document.querySelector(".remote-devices")?.innerHTML).toContain("&lt;i&gt;Pixel&lt;/i&gt;");
    const trigger = button('[data-remote-device-id="phone"]'); trigger.focus(); trigger.click();
    expect(document.querySelector('[role="dialog"]')?.contains(document.activeElement)).toBe(true);
    expect(document.querySelector("#remote-dialog-title")?.textContent).toBe("Remote control: <i>Pixel</i>");
    expect(document.querySelector('[data-remote-command="disconnect"]')).toBeNull();
    emit({ ...snapshot, remote, downloadBytes: 5 });
    button('[data-remote-command="connect"]').click();
    expect(bridge.sendRemoteCommand).toHaveBeenCalledTimes(1);
    expect(bridge.sendRemoteCommand).toHaveBeenCalledWith("phone", "connect");
    const id = "0b8f5f0e-7d1c-4d6f-9b6a-1d8f0e2a3b4d";
    emit({ ...snapshot, remote: { ...remote, commands: [{ id, deviceId: "phone", command: "collect_diagnostics", state: "delivered", detail: null }] } });
    expect(button('[data-remote-command="connect"]').getAttribute("aria-disabled")).toBe("true");
    expect(document.querySelector("#remote-dialog-status")?.textContent).toContain("is running it");
    emit({ ...snapshot, remote: { ...remote, commands: [{ id, deviceId: "phone", command: "collect_diagnostics", state: "done", detail: "sealed" }], notes: { [id]: "https://note.leviknet.org/a#b" } } });
    button(`[data-remote-note="${id}"]`).click();
    expect(bridge.openRemoteNote).toHaveBeenCalledWith(id);
    press("Escape"); expect(document.querySelector('[role="dialog"]')).toBeNull(); expect(document.activeElement).toBe(trigger);
  });
  it("checks what is wrong when the support dialog opens and offers one button", async () => {
    emit({ ...snapshot });
    button('[data-tab="profile"]').click();
    button("#support-button").click();
    expect(document.querySelector("#support-dialog-title")?.textContent).toBe("Report a problem");
    expect(document.querySelector(".diagnosis")?.getAttribute("aria-busy")).toBe("true");
    await Promise.resolve(); await Promise.resolve();
    expect(bridge.diagnose).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".diagnosis-text")?.textContent).toBe("YouTube ограничен в России: через VPN он работает.");
    button("#diagnosis-action").click();
    await Promise.resolve();
    expect(bridge.applyDiagnosisAction).toHaveBeenCalledWith("connect");
    await Promise.resolve(); await Promise.resolve();
    expect(bridge.diagnose).toHaveBeenCalledTimes(2);
    expect(document.querySelector(".diagnosis")?.getAttribute("aria-busy")).toBe("false");
    button("#close-support-dialog").click();
    expect(document.querySelector(".support-dialog")).toBeNull();
  });
  it("offers a trial only after confirming an empty subscription list", () => {
    emit({ ...snapshot, accessCheck: "accountError", account: null, servers: [] });
    button('[data-tab="home"]').click();
    expect(document.querySelector("#power-button")).toBeNull();
    expect(button("#access-retry").textContent).toContain("Try again");
    emit({ ...snapshot, account: { userLabel: "Test", subscriptions: [], trialEligible: true }, servers: [] });
    expect(button("#access-action").textContent).toContain("Try for free");
    button("#access-action").click();
    expect(bridge.openCabinet).toHaveBeenLastCalledWith("/dashboard");
    emit(snapshot);
    expect(button("#power-button")).toBeDefined();
  });
  it("checks a chosen service while connected and keeps the report out of the cabinet URL", async () => {
    emit({ ...snapshot, status: "connected" });
    button("#rail-help").click();
    await Promise.resolve(); await Promise.resolve();
    const target = document.querySelector<HTMLSelectElement>("#diagnosis-target")!;
    target.value = "openai";
    target.dispatchEvent(new Event("change"));
    await Promise.resolve(); await Promise.resolve();
    expect(bridge.diagnose).toHaveBeenLastCalledWith({ site: "openai" });
    expect(document.querySelector<HTMLInputElement>("#support-log")?.checked).toBe(false);
    button("#create-support-report").click();
    await Promise.resolve(); await Promise.resolve();
    expect(document.querySelector<HTMLInputElement>("#support-link")?.value).toContain("#v1.");
    button("#support-cabinet").click();
    expect(bridge.openCabinet).toHaveBeenLastCalledWith("/dashboard/support");
    button("#close-support-dialog").click();
    emit(snapshot);
  });
  it("distinguishes Windows recipients and sends to the selected device ID", async () => {
    const pc = { name: "Windows", platform: "windows" as const, ready: true, supported: true };
    emit({ ...snapshot, drop: { ...snapshot.drop, available: true, loadedAt: Date.now(),
      currentDevice: { name: "Studio <PC>", tag: "#SD2V5Y" },
      devices: [
        { ...pc, deviceId: "office-windows-1", tag: "#AWTB3S" },
        { ...pc, deviceId: "office-windows-2", tag: "#9CP54R" },
        { ...pc, deviceId: "office-windows-3", tag: "#B3JB55", ready: false },
      ],
    } });
    button('[data-tab="profile"]').click();
    button('[data-tab="drop"]').click();
    expect(document.querySelector(".pn-drop .pn-feature")?.textContent).toContain("This computer · Studio <PC> #SD2V5Y");
    expect(Array.from(document.querySelectorAll(".drop-device .drop-tag"), node => node.textContent)).toEqual(["#AWTB3S", "#9CP54R", "#B3JB55"]);
    const offline = button('[data-drop-send="office-windows-3"]');
    expect(offline.getAttribute("aria-disabled")).toBe("true");
    offline.click();
    expect(bridge.sendDropFiles).not.toHaveBeenCalled();
    const second = button('[data-drop-send="office-windows-2"]');
    expect(second.getAttribute("aria-label")).toContain("Windows #9CP54R");
    second.click();
    await Promise.resolve();
    expect(bridge.sendDropFiles).toHaveBeenCalledWith("office-windows-2", null);
    button('[data-tab="profile"]').click();
    emit(snapshot);
  });
  it("shows a LevikDrop offer with its code and answers with that code", async () => {
    const transfer = {
      id: "11111111-2222-4333-8444-555555555555", role: "receiver" as const, peerDeviceId: "phone", peerName: "Pixel", peerPlatform: "android" as const,
      state: "offered" as const, reason: null, fileCount: 1, totalBytes: 2048, files: [{ name: "photo.jpg", size: 2048 }], doneBytes: 0, bytesPerSecond: null,
      path: "relay" as const, link: "session" as const, prompt: { kind: "offer" as const, code: "123 456", trust: "new" as const }, folder: null, saved: false,
      createdAt: Date.now(), finishedAt: null,
    };
    emit({ ...snapshot, drop: { ...snapshot.drop, available: true, loadedAt: Date.now(), devices: [{ deviceId: "phone", name: "Pixel", tag: "#PJ7SC8", platform: "android", ready: true, supported: true }], transfers: [transfer] } });
    const card = document.querySelector('.drop-dock [data-dock-id="11111111-2222-4333-8444-555555555555"]');
    expect(card?.querySelector(".dock-code")?.getAttribute("aria-label")).toBe("Code 123 456");
    expect(card?.textContent).toContain("photo.jpg");
    button('.drop-dock [data-dock-action="accept"]').click();
    await Promise.resolve();
    expect(bridge.answerDrop).toHaveBeenCalledWith(transfer.id, "accept", "123 456");
    // Once received, the same card says so; files the window never saw open get none.
    emit({ ...snapshot, drop: { ...snapshot.drop, available: true, loadedAt: Date.now(), devices: [], transfers: [{ ...transfer, state: "done", prompt: null, doneBytes: 2048, finishedAt: Date.now() }, { ...transfer, id: "old", state: "done", prompt: null }] } });
    expect(document.querySelector('.drop-dock [data-dock-id="11111111-2222-4333-8444-555555555555"]')?.textContent).toContain("Received");
    expect(document.querySelector('.drop-dock [data-dock-id="old"]')).toBeNull();
  });
  it("updates English statistics and saves settings using their existing values", () => {
    emit({ ...snapshot, downloadBytes: 1024, trafficHistory: [{ date: "2026-11-28", downloadBytes: 2048, uploadBytes: 1024 }] });
    button('[data-tab="stats"]').click();
    expect(document.querySelector("h1")?.textContent).toBe("Connection statistics");
    expect(document.querySelector("[data-download-bytes]")?.textContent).toBe("1.0 KB");
    expect(document.querySelector("#traffic-history-title")?.textContent).toBe("Traffic history");
    expect(document.querySelector(".traffic-history")?.textContent).toContain("2.0 KB");
    emit({ ...snapshot, downloadBytes: 4096, logs: ["Log detail"] });
    expect(document.querySelector("[data-download-bytes]")?.textContent).toBe("4.0 KB");
    expect(document.querySelector(".log-view")?.textContent).toBe("Log detail");
    button('[data-tab="profile"]').click();
    expect(document.querySelector("h1")?.textContent).toBe("Profile");
    button('[data-tab="settings"]').click();
    button("#panel-security").click();
    expect(document.querySelector("#advanced-settings summary")?.textContent).toBe("Advanced network settings");
    button("#panel-routes").click();
    const routing = document.querySelector<HTMLSelectElement>("#routing-mode")!;
    expect(routing.querySelector('option[value="bypassRu"]')?.textContent).toBe("Sites outside Russia");
    routing.value = "bypassRu";
    routing.dispatchEvent(new Event("change", { bubbles: true }));
    expect(bridge.updateSettings).toHaveBeenCalledWith({ routingMode: "bypassRu" });
  });

  it("uses the current session to pause for an hour, with just one request across rerenders", () => {
    emit({ ...snapshot, status: "connected", sessionStartedAt: Date.now() - 65_000 });
    button('.nav [data-tab="home"]').click();
    expect(document.querySelector("[data-session-duration]")?.textContent).toBe("00:01:05");
    const trigger = button("#pause-open");
    trigger.focus();
    trigger.click();
    expect(document.querySelector('[aria-labelledby="quick-dialog-title"]')).toBeTruthy();
    press("Escape");
    expect(document.activeElement).toBe(trigger);
    trigger.click();
    button('[data-minutes="60"]').click();
    emit({ ...snapshot, status: "connected", downloadBytes: 120 });
    button("#pause-confirm").click();
    expect(bridge.pauseVpn).toHaveBeenCalledTimes(1);
    expect(bridge.pauseVpn).toHaveBeenCalledWith(60);
    emit({ ...snapshot, pauseUntil: Date.now() + 3_600_000 });
    expect(document.querySelector(".hero")?.getAttribute("data-dial-state")).toBe("paused");
    expect(button("#power-button").getAttribute("aria-label")).toBe("Resume");
    expect(document.querySelector("#pause-open")).toBeNull();
    emit(snapshot);
  });

  it("changes routing, switches a favorite and treats legacy AMOLED as dark without rewriting settings", () => {
    const old = { ...snapshot.settings, favoriteServerIds: ["nl"], theme: "amoled" as const };
    const calls = vi.mocked(bridge.updateSettings).mock.calls.length;
    emit({ ...snapshot, settings: old });
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(vi.mocked(bridge.updateSettings).mock.calls.length).toBe(calls);
    button(".quick-pick").click();
    expect(bridge.selectServer).toHaveBeenLastCalledWith("nl");
    button("#mode-open").click();
    button('[data-mode="blockedOnly"]').click();
    expect(bridge.updateSettings).toHaveBeenLastCalledWith({ routingMode: "blockedOnly" });
    button("#toggle-theme").click();
    expect(bridge.updateSettings).toHaveBeenLastCalledWith({ theme: "light" });
    button('.nav [data-tab="settings"]').click();
    button("#panel-appearance").click();
    expect(document.querySelectorAll("[data-panel-theme]")).toHaveLength(3);
    expect(button("#panel-theme-dark").getAttribute("aria-pressed")).toBe("true");
    button("#panel-theme-system").click();
    expect(bridge.updateSettings).toHaveBeenLastCalledWith({ theme: "system" });
    emit(snapshot);
  });

  it("keeps live warnings visible and never attributes old counters to a new session", () => {
    const favorite = { ...snapshot.settings, favoriteServerIds: ["nl"] };
    const detail = "Main exit unavailable <test>";
    const live = { ...snapshot, status: "connected" as const, settings: favorite, statusDetail: detail, sessionStartedAt: Date.now() - 10_000 };
    emit(live);
    button('.nav [data-tab="home"]').click();
    expect(document.querySelector(".session-detail")?.textContent).toBe(detail);
    expect(document.querySelector(".session-detail test")).toBeNull();
    expect(button(".quick-pick").textContent).toContain("requires reconnecting");
    emit({ ...live, downloadBytes: 2048 });
    expect(document.querySelector("[data-download-bytes]")?.textContent).toBe("2.0 KB");
    emit({ ...snapshot, downloadBytes: 2048 });
    emit({ ...snapshot, downloadBytes: 4096 });
    expect(document.querySelector("[data-download-bytes]")?.textContent).toBe("—");
    button('.nav [data-tab="stats"]').click();
    expect(document.querySelector(".session-stats h2")?.textContent).toBe("Last session");
    expect(document.querySelector("[data-download-bytes]")?.textContent).toBe("4.0 KB");
  });

  it("keeps release details open through download and shows only meaningful news after restart", () => {
    button('.nav [data-tab="home"]').click();
    const version = "1.2.3";
    const notes = "- Faster search\n- Fixed <b>server</b> names";
    const update = { ...snapshot.update, version, releaseNotes: notes };
    emit({ ...snapshot, update: { ...update, status: "available" } });
    expect(document.querySelector(".release-preview")?.textContent).toBe("Faster search");
    const details = document.querySelector<HTMLDetailsElement>(".release-notes");
    expect(details?.open).toBe(false);
    details?.querySelector("summary")?.click();
    emit({ ...snapshot, update: { ...update, status: "downloading", progress: 50 } });
    expect(document.querySelector("details.release-notes[open]")).toBe(details);
    expect(document.querySelector(".release-full b")).toBeNull();
    expect(document.querySelector(".release-full")?.textContent).toContain("<b>server</b>");
    emit({ ...snapshot, updateNews: { version, notes, title: null } });
    expect(document.querySelector("#update-news-title")?.textContent).toContain(version);
    expect(document.querySelector(".release-preview")?.textContent).toBe("Faster search");
    expect(document.querySelector("details.release-notes[open]")).toBeNull();
    emit({ ...snapshot, updateNews: { version, notes: " ", title: null } });
    expect(document.querySelector("#update-news-title")).toBeNull();
    emit(snapshot);
  });
});
