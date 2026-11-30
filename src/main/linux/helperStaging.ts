import { copyFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CORE_FILES = ["xray", "geoip.dat", "geosite.dat"] as const;

export type StagedHelper = { script: string; manifest: string; assets: string; trustTunnel: string; cleanup: () => Promise<void> };

/**
 * An AppImage is a FUSE mount without allow_other, so root cannot read the
 * helper inside it. Read the program and pinned manifest into arguments that
 * are fixed before the polkit prompt. Only data is copied to user-owned staging.
 */
export async function stageHelper(resources: string, parent = tmpdir()): Promise<StagedHelper> {
  const [script, manifest] = await Promise.all([
    readFile(join(resources, "linux", "levik-network.py"), "utf8"),
    readFile(join(resources, "linux", "xray-integrity.json"), "utf8"),
  ]);
  // Linux caps each exec argument at 32 pages, 128 KiB on 4 KiB systems.
  if (Buffer.byteLength(script) >= 128 * 1024 || Buffer.byteLength(manifest) >= 128 * 1024) {
    throw new Error("AppImage helper exceeds the Linux argument size limit");
  }
  const root = await mkdtemp(join(parent, "levik-vpn-helper-"));
  const cleanup = () => rm(root, { recursive: true, force: true });
  const assets = join(root, "xray");
  const trustTunnel = join(root, "trusttunnel");
  try {
    await mkdir(assets);
    const copies = await Promise.allSettled([
      ...CORE_FILES.map((name) => copyFile(join(resources, "xray", name), join(assets, name))),
      copyFile(join(resources, "trusttunnel", "sing-box"), trustTunnel).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      }),
    ]);
    const failure = copies.find((copy) => copy.status === "rejected");
    if (failure) throw failure.reason;
  } catch (error) {
    await cleanup();
    throw error;
  }
  return { script, manifest, assets, trustTunnel, cleanup };
}
