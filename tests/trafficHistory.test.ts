// @vitest-environment jsdom
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TrafficHistory } from "../src/desktop-core/main/platform/trafficHistory";
import { TrafficRates, rateMbps, trafficHistoryMarkup, trafficStatsMarkup, updateTrafficChart, updateTrafficHistory } from "../src/desktop-core/renderer/traffic";

let directory: string;
beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), "levik-traffic-test-")); });
afterEach(async () => { await rm(directory, { recursive: true, force: true }); });

function localDay(daysAgo: number): number {
  const current = new Date();
  return new Date(current.getFullYear(), current.getMonth(), current.getDate() - daysAgo, 12).getTime();
}

describe("TrafficHistory", () => {
  it("keeps the latest seven local dates across sessions and reloads", async () => {
    const path = join(directory, "traffic.json");
    const history = new TrafficHistory(path);
    await history.load();
    for (let daysAgo = 9; daysAgo >= 0; daysAgo--) history.record(1, daysAgo, localDay(daysAgo));
    history.record(20, 300, localDay(0));
    await history.flush();

    const restored = new TrafficHistory(path);
    await restored.load();
    expect(restored.history()).toHaveLength(7);
    expect(restored.history().map((day) => day.uploadBytes)).toEqual([6, 5, 4, 3, 2, 1, 300]);
    expect(restored.history().at(-1)).toMatchObject({ downloadBytes: 21, uploadBytes: 300 });
  });

  it("ignores malformed persisted rows and rejects invalid increments", async () => {
    const path = join(directory, "traffic.json");
    await writeFile(path, '[{"date":"2035-01-01","downloadBytes":-1,"uploadBytes":100},null,{}]');
    const history = new TrafficHistory(path);
    await history.load();
    history.record(100, -4);
    history.record(0, 0);
    history.record(Infinity, 0);
    expect(history.history()).toEqual([]);
  });

  it("serializes concurrent flushes and includes traffic recorded during a save", async () => {
    const path = join(directory, "traffic.json");
    const history = new TrafficHistory(path);
    await history.load();
    history.record(10, 0);
    const first = history.flush();
    await new Promise<void>((resolve) => setImmediate(resolve));
    history.record(5, 4);
    await Promise.all([first, history.flush()]);
    const restored = new TrafficHistory(path);
    await restored.load();
    expect(restored.history().at(-1)).toMatchObject({ downloadBytes: 15, uploadBytes: 4 });
  });
});

describe("Traffic rates and history rendering", () => {
  it("samples elapsed time, decays to zero, and drops old session values on reset", () => {
    const rates = new TrafficRates();
    const state = { status: "connected", sessionStartedAt: 1, downloadBytes: 1_000, uploadBytes: 500 } as const;
    rates.sample(state, 100);
    rates.sample({ ...state, downloadBytes: 1_200 }, 500);
    expect(rates.chart().download).toBe("");
    rates.sample({ ...state, downloadBytes: 4_000 }, 1_600);
    expect(rates.chart().latest).toMatchObject({ downloadBytes: 2_000, uploadBytes: 0 });
    rates.sample({ ...state, downloadBytes: 4_000 }, 2_600);
    expect(rates.chart().latest).toMatchObject({ downloadBytes: 0, uploadBytes: 0 });
    expect(rates.chart().download.split(" ")).toHaveLength(2);
    rates.sample({ ...state, sessionStartedAt: 2, downloadBytes: 0 }, 3_600);
    expect(rates.chart().download).toBe("");
  });

  it("converts bytes per second to decimal megabits and distinguishes a slow stream from zero", () => {
    expect(rateMbps(6_075_000, "ru")).toBe("48,6");
    expect(rateMbps(6_075_000, "en")).toBe("48.6");
    expect(rateMbps(512, "ru")).toBe("<0,1");
    expect(rateMbps(0, "ru")).toBe("0");
  });

  it("renders only valid local dates and presents the most recent date first", () => {
    const markup = trafficHistoryMarkup([
      { date: "2026-11-28", downloadBytes: 20, uploadBytes: 1 },
      { date: "2026-11-29", downloadBytes: 30, uploadBytes: 5 },
      { date: '<img onerror="no">', downloadBytes: 20, uploadBytes: 1 },
    ], String);
    expect(markup).toContain('<th scope="col">Получено</th>');
    expect(markup.indexOf("2026-11-29")).toBeLessThan(markup.indexOf("2026-11-28"));
    expect(markup).not.toContain("onerror");
  });

  it("displays English chart labels, rate units, history columns, and dates", () => {
    const root = document.createElement("div");
    root.innerHTML = trafficStatsMarkup("en");
    updateTrafficChart(root, new TrafficRates(), String, "en");
    updateTrafficHistory(root, [{ date: "2026-11-29", downloadBytes: 30, uploadBytes: 5 }], String, "en");

    expect(root.querySelector("#traffic-speed-title")?.textContent).toBe("Connection speed");
    expect(root.querySelector("[data-speed-download]")?.textContent).toBe("0");
    expect(root.querySelector("[data-speed-upload]")?.textContent).toBe("0");
    expect(root.querySelector(".speed-meter small")?.textContent).toBe("Mbps");
    expect(root.querySelectorAll("thead th")[1]?.textContent).toBe("Downloaded");
    expect(root.querySelector("time")?.textContent).toBe("Nov 29");
  });

  it("keeps the default Russian empty state and localizes the English one", () => {
    expect(trafficHistoryMarkup([], String)).toBe('<p class="card-caption">Данные появятся после подключения и передачи трафика.</p>');
    expect(trafficHistoryMarkup([], String, "en")).toContain("Traffic will appear here once you connect and transfer data.");
  });
});
