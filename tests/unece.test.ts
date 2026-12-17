import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { SourceRecord } from "../src/types";
import { createSnapshot } from "../scripts/monitor/adapters";
import {
  parseUneceTreatyListing,
  parseUneceTreatyXml,
  uneceAdapter,
} from "../scripts/monitor/adapters/unece";
import { runMonitor } from "../scripts/monitor/runner";

const source: SourceRecord = {
  id: "src-unece",
  name: "UNECE regulations",
  url: "https://unece.org/un-regulations-addenda-1958-agreement",
  category: "UNECE",
  monitoringMode: "automated",
  adapterId: "unece",
};
const catalogUrl =
  "https://treaties.un.org/Pages/Treaties.aspx?id=11&subid=B&lang=_en&clang=_en";
const fixture = (name: string) =>
  readFileSync(resolve("tests/fixtures", name), "utf8");

afterEach(() => vi.unstubAllGlobals());

function officialFallback(primaryStatus = 403, brokenRegulation?: string) {
  return vi.fn(async (url: string, _init?: RequestInit) => {
    if (url === source.url)
      return new Response("Access denied", { status: primaryStatus });
    if (url === catalogUrl) return new Response(fixture("untc-catalog.html"));
    const regulation = url.match(/XI-B-16-(\d+)\.en\.xml$/)?.[1];
    if (regulation) {
      return new Response(
        regulation === brokenRegulation
          ? "<html>Verification required</html>"
          : fixture(`untc-r${regulation}.xml`),
      );
    }
    throw new Error(`Unexpected request: ${url}`);
  });
}

it("keeps official regulation identities, including R13H, and never treats conclusion dates as revision dates", () => {
  const items = parseUneceTreatyListing(
    fixture("untc-catalog.html"),
    catalogUrl,
  );
  expect(items).toHaveLength(9);
  expect(items.find((item) => item.key === "untc:XI-B-16-13H")).toBeDefined();
  expect(items.find((item) => item.key === "untc:XI-B-16-177")).toBeDefined();
  const r17 = items.find((item) => item.key === "untc:XI-B-16-17")!;
  expect(new URL(r17.url).hostname).toBe("treaties.un.org");
  expect(r17.publishedAt).toBeUndefined();
});

it("extracts actual notice dates and keeps all notices on the latest date", () => {
  const r17 = parseUneceTreatyXml(fixture("untc-r17.xml"), "17");
  expect(r17.title).toContain("Regulation No. 17");
  expect(r17.publishedAt).toBe("2026-01-19");
  expect(r17.version).toBe("C.N.21.2026");
  const r16 = parseUneceTreatyXml(fixture("untc-r16.xml"), "16");
  expect(r16.publishedAt).toBe("2026-06-12");
  expect(r16.version).toBe("C.N.197.2026 / C.N.198.2026 / C.N.199.2026");
  const differentYear = fixture("untc-r17.xml").replace(
    /<Text>[\s\S]*?<\/Text>/,
    "<Text>C.N.500.2022.TREATIES-XI.B.16.17 of 3 February 2023 (Amendments).</Text>",
  );
  expect(parseUneceTreatyXml(differentYear, "17").publishedAt).toBe(
    "2023-02-03",
  );
});

it("falls back from HTTP 403 to the public UN catalog and all five notice feeds with an explicit partial status", async () => {
  const fetchMock = officialFallback();
  vi.stubGlobal("fetch", fetchMock);
  const run = await runMonitor({
    sources: [source],
    adapters: [uneceAdapter],
    analyze: async () => null,
    rateLimitMs: 0,
  });
  expect(run.health[0].status).toBe("partial");
  expect(run.health[0].error).toContain("HTTP 403");
  expect(run.health[0].error).toContain("R14、R16、R17、R25、R145");
  expect(run.changes).toHaveLength(0);
  expect(run.snapshots[source.id].items).toHaveLength(9);
  expect(
    run.snapshots[source.id].items.find(
      (item) => item.key === "untc:XI-B-16-17",
    )?.version,
  ).toBe("C.N.21.2026");
  expect(run.snapshots[source.id].retrievalUrls).toHaveLength(6);
  expect(fetchMock).toHaveBeenCalledTimes(7);
});

it("treats a 200 challenge page as unreadable and never reuses backup cache validators for the main site", async () => {
  const fetchMock = officialFallback(200);
  vi.stubGlobal("fetch", fetchMock);
  const previous = {
    ...createSnapshot({
      source,
      fetchedAt: "2026-01-01T00:00:00.000Z",
      items: [],
      excerpt: "",
    }),
    retrievalUrls: [catalogUrl],
    etag: "backup-etag",
  };
  const result = await uneceAdapter.fetch(source, previous);
  expect(result.warning).toContain("未提取到法规条目");
  expect(
    new Headers(fetchMock.mock.calls[0][1]?.headers).has("If-None-Match"),
  ).toBe(false);
});

it("retains the last good snapshot when an official backup feed becomes empty or returns a challenge", async () => {
  vi.stubGlobal("fetch", officialFallback(403, "145"));
  const previous = createSnapshot({
    source,
    fetchedAt: "2026-01-01T00:00:00.000Z",
    items: [{ key: "r17", title: "UN R17", url: "https://unece.org/r17" }],
    excerpt: "UN R17",
  });
  const run = await runMonitor({
    sources: [source],
    adapters: [uneceAdapter],
    snapshots: { [source.id]: previous },
    analyze: async () => null,
    rateLimitMs: 0,
  });
  expect(run.health[0].status).toBe("failed");
  expect(run.health[0].error).toContain("145");
  expect(run.snapshots[source.id]).toEqual(previous);
});

it.each([true, false])(
  "retries a transient backup timeout once and stops (recovery: %s)",
  async (recover) => {
    const normalFetch = officialFallback();
    let attempts = 0;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url.endsWith("XI-B-16-17.en.xml")) {
        attempts += 1;
        if (attempts === 1 || !recover)
          throw Object.assign(new Error("request timed out"), {
            name: "AbortError",
          });
      }
      return normalFetch(url, init);
    });
    const run = await runMonitor({
      sources: [source],
      adapters: [uneceAdapter],
      analyze: async () => null,
      rateLimitMs: 0,
    });
    expect(attempts).toBe(2);
    expect(run.health[0].status).toBe(recover ? "partial" : "failed");
    if (recover) expect(run.snapshots[source.id].items).toHaveLength(9);
    else expect(run.snapshots[source.id]).toBeUndefined();
  },
);
