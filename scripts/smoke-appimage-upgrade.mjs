import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { chmod, copyFile, mkdir, readFile, readdir, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { basename, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const [workspace, baselinePath, candidatePath, manifestPath, version] = process.argv.slice(2);
assert(process.platform === "linux" && process.getuid() !== 0, "Run this check as the CI user inside its isolated Linux namespace");
assert((await readFile("/proc/self/net/route", "utf8")).trim().split("\n").length === 1, "The upgrade test requires loopback-only networking");
assert(workspace && baselinePath && candidatePath && manifestPath && /^\d+\.\d+\.\d+$/.test(version));

const baselineVersion = "1.0.201";
const manifestName = "latest-linux.yml";
const baselineHash = "Kvx62sPzCmicviX9Yzy5hvEkbasUAt8r8dwUrK2v4k2RuERflfRsazImhm3phedlrmbUpRUSRMqdZiArLs/VyQ==";
const baselineName = `LevikVPN-Linux-${baselineVersion}-x86_64.AppImage`;
const candidateName = `LevikVPN-Linux-${version}-x86_64.AppImage`;
assert.equal(basename(candidatePath), candidateName);

async function sha512(file) {
  const hash = createHash("sha512");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("base64");
}

async function eventually(description, operation, timeout = 35_000) {
  const deadline = Date.now() + timeout;
  let failure;
  while (Date.now() < deadline) {
    try {
      const result = await operation();
      if (result) return result;
    } catch (error) { failure = error; }
    await delay(250);
  }
  throw new Error(`Timed out ${description}`, { cause: failure });
}

async function listen(server) {
  await new Promise((ready, failed) => {
    server.once("error", failed);
    server.listen(0, "127.0.0.1", ready);
  });
  return server.address().port;
}

async function debugPage(port) {
  const target = await eventually("waiting for the packaged renderer", async () => {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1_000) });
    const pages = await response.json();
    return pages.find((page) => page.type === "page" && page.url.startsWith("file:") && page.webSocketDebuggerUrl);
  });
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ready, failed) => {
    socket.addEventListener("open", ready, { once: true });
    socket.addEventListener("error", () => failed(new Error("Local inspector could not attach")), { once: true });
  });
  const requests = new Map();
  let nextId = 0;
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    requests.get(message.id)?.(message);
  });
  function evaluate(expression) {
    const id = ++nextId;
    return new Promise((ready, failed) => {
      const timer = setTimeout(() => {
        requests.delete(id);
        failed(new Error("Local renderer request expired"));
      }, 12_000);
      requests.set(id, ({ result, error }) => {
        clearTimeout(timer);
        requests.delete(id);
        if (error || result.exceptionDetails) {
          failed(new Error(result?.exceptionDetails?.exception?.description ?? error?.message ?? "Local renderer request failed"));
        } else ready(result.result.value);
      });
      socket.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
    });
  }
  return { evaluate, close: () => socket.close() };
}

const appDirectory = join(workspace, "installed");
const config = join(workspace, "config");
const runtime = join(workspace, "runtime");
const initial = join(appDirectory, baselineName);
const installed = join(appDirectory, candidateName);
const applicationRun = randomUUID();
const env = { ...process.env, APPIMAGE_EXTRACT_AND_RUN: "1", XDG_CURRENT_DESKTOP: "GNOME", XDG_CONFIG_HOME: config,
  XDG_DATA_HOME: join(workspace, "data"), XDG_CACHE_HOME: join(workspace, "cache"), XDG_RUNTIME_DIR: runtime };

async function findProfile() {
  const names = await readdir(config);
  for (const name of names) {
    const directory = join(config, name);
    if ((await stat(join(directory, "secure-v1", "device_identity.json")).catch(() => null))?.isFile()) return directory;
  }
  return null;
}

async function fixtureProcesses() {
  const marker = `LEVIK_UPGRADE_SMOKE_ID=${applicationRun}`;
  const processes = [];
  for (const pid of await readdir("/proc")) {
    if (!/^\d+$/.test(pid)) continue;
    const variables = await readFile(`/proc/${pid}/environ`, "utf8").catch(() => "");
    if (variables.split("\0").includes(marker)) processes.push(Number(pid));
  }
  return processes;
}

async function stopFixtureApps() {
  for (const pid of await fixtureProcesses()) {
    try { process.kill(pid, "SIGTERM"); } catch (error) { if (error.code !== "ESRCH") throw error; }
  }
}

async function unusedDebugPort(previous) {
  for (;;) {
    const probe = createServer();
    const port = await listen(probe);
    await new Promise((ready) => probe.close(ready));
    if (port !== previous) return port;
  }
}

async function launch(image, port) {
  const child = spawn(image, ["--no-sandbox", "--password-store=gnome-libsecret", `--remote-debugging-port=${port}`], {
    env: { ...env, LEVIK_UPGRADE_SMOKE_ID: applicationRun }, stdio: ["ignore", "ignore", "inherit"],
  });
  child.on("error", (error) => console.error("Fixture AppImage could not start", error.message));
  return debugPage(port);
}

await Promise.all([mkdir(appDirectory, { recursive: true }), mkdir(config), mkdir(runtime, { mode: 0o700 })]);
assert.equal((await stat(baselinePath)).size, 178786561);
assert.equal(await sha512(baselinePath), baselineHash);
await copyFile(baselinePath, initial);
await chmod(initial, 0o700);
const manifest = await readFile(manifestPath, "utf8");
assert(manifest.includes(`version: ${version}\n`) && manifest.includes(candidateName));
const candidateHash = await sha512(candidatePath);
assert(manifest.includes(`sha512: ${candidateHash}`));

const keyring = spawnSync("gnome-keyring-daemon", ["--components=secrets", "--unlock"], {
  env, input: randomUUID(), encoding: "utf8", timeout: 10_000,
});
assert.equal(keyring.status, 0, keyring.stderr || "Secret Service could not start");
const keyringControl = /^GNOME_KEYRING_CONTROL=(.+)$/m.exec(keyring.stdout)?.[1];
if (keyringControl) env.GNOME_KEYRING_CONTROL = keyringControl;

const candidateSize = (await stat(candidatePath)).size;
const feed = createServer((request, response) => {
  const path = new URL(request.url, "http://127.0.0.1").pathname;
  if (path === `/${manifestName}`) {
    response.writeHead(200, { "content-type": "application/x-yaml" });
    response.end(manifest);
    return;
  }
  if (path !== `/${candidateName}`) { response.writeHead(404).end(); return; }
  const range = request.headers.range;
  const match = typeof range === "string" && /^bytes=(\d+)-(\d*)$/.exec(range);
  const start = match ? Number(match[1]) : 0;
  const end = match?.[2] ? Number(match[2]) : candidateSize - 1;
  if (range && (!match || start > end || end >= candidateSize)) { response.writeHead(416).end(); return; }
  const headers = { "accept-ranges": "bytes", "content-length": end - start + 1 };
  if (match) headers["content-range"] = `bytes ${start}-${end}/${candidateSize}`;
  response.writeHead(match ? 206 : 200, headers);
  if (request.method === "HEAD") { response.end(); return; }
  const stream = createReadStream(candidatePath, { start, end });
  response.once("close", () => stream.destroy());
  stream.pipe(response);
});
const feedPort = await listen(feed);
env.LEVIK_UPDATE_URL = `http://127.0.0.1:${feedPort}`;
delete env.LEVIK_API_ORIGIN;
const port = await unusedDebugPort();

let page;
try {
  page = await launch(initial, port);
  const snapshot = (property) => page.evaluate(`window.levik.snapshot().then(snapshot => snapshot.${property})`);
  await eventually("initializing the published build", async () => await snapshot("busy") === false);
  assert.equal(await snapshot("appVersion"), baselineVersion);
  await page.evaluate('window.levik.updateSettings({ theme: "dark", launchAtLogin: true })');
  const profile = await eventually("finding the encrypted identity", findProfile);
  const identityPath = join(profile, "secure-v1", "device_identity.json");
  const originalIdentity = await readFile(identityPath);
  assert.equal(await snapshot("settings.theme"), "dark");
  const autostartEntry = join(config, "autostart", "levik-vpn.desktop");
  await eventually("writing the original autostart entry", async () =>
    (await readFile(autostartEntry, "utf8")).includes(`Exec="${initial}"`));
  console.log(`Initialized the published AppImage ${baselineVersion} with isolated encrypted settings`);

  await page.evaluate("window.levik.checkForUpdates()");
  await eventually("checking the candidate feed", async () => (await snapshot("update")).status === "available");
  assert.equal((await snapshot("update")).version, version);
  await page.evaluate("void window.levik.downloadUpdate()");
  await eventually("downloading the candidate AppImage", async () => (await snapshot("update")).status === "downloaded", 90_000);
  console.log(`The published AppImage downloaded candidate ${version}`);
  await page.evaluate("setTimeout(() => void window.levik.installUpdate(), 50); true");
  page.close();
  page = null;
  await eventually("installing the versioned AppImage", async () => (await stat(installed)).size === candidateSize);
  assert.equal(await sha512(installed), candidateHash);
  await assert.rejects(stat(initial), { code: "ENOENT" });
  await eventually("relaunching the updated build", async () => {
    const log = await readFile(join(profile, "logs", "levik-vpn.log"), "utf8");
    return log.includes(`Levik VPN ${version} started on Linux`);
  });
  await eventually("moving the autostart entry to the updated executable", async () =>
    (await readFile(autostartEntry, "utf8")).includes(`Exec="${installed}"`));

  await stopFixtureApps();
  // The updater reopens the image with no inspector flag. Reopen the same
  // installed file explicitly to verify Secret Service can decrypt its data.
  await eventually("waiting for the fixture processes to exit", async () => (await fixtureProcesses()).length === 0);
  page = await launch(installed, await unusedDebugPort(port));
  await eventually("reopening the installed build", async () => await snapshot("busy") === false);
  assert.equal(await snapshot("appVersion"), version);
  assert.equal(await snapshot("settings.theme"), "dark");
  assert.equal(await snapshot("settings.launchAtLogin"), true);
  assert.deepEqual(await readFile(identityPath), originalIdentity);
  console.log(`AppImage OTA ${baselineVersion} → ${version}: download, replacement, relaunch and encrypted profile verified`);
} finally {
  page?.close();
  await stopFixtureApps();
  feed.closeAllConnections();
  await new Promise((ready) => feed.close(ready));
}
