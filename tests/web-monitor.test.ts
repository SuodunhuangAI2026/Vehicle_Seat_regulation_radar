import { reusableOnPush } from "../scripts/monitor/index";
import { describe, expect, it, vi, afterEach } from "vitest";
import {
  inspectPage,
  monitorPage,
  resetPageCache,
} from "../scripts/monitor/adapters/web";
import { sourceAdapters } from "../scripts/monitor/adapters/index";
import { runMonitor } from "../scripts/monitor/runner";
import sources from "../src/data/sources.json";
import type { SourceRecord } from "../src/types";

const catalog = sources as SourceRecord[];
const url = "https://example.org";
const html = (link: string, nonce = "1") =>
  "<title>Updates</title><script>" +
  nonce +
  "</script><main>" +
  "Vehicle seat regulations ".repeat(6) +
  "<a href='" +
  link +
  "'>Download</a></main>";
afterEach(() => {
  vi.unstubAllGlobals();
  resetPageCache();
});
describe("public monitoring", () => {
  it("has a matching adapter for every source", () => {
    expect(catalog.length).toBeGreaterThanOrEqual(92);
    for (const s of catalog) {
      expect(s.monitoringMode).toBe("automated");
      expect(
        sourceAdapters.some((a) => a.id === s.adapterId && a.matches(s)),
      ).toBe(true);
    }
  });
  it("ignores script noise but tracks attachment replacements", async () => {
    const digest = async (link: string, nonce?: string) =>
      (await inspectPage(Buffer.from(html(link, nonce)), url)).digest;
    expect(await digest("a.pdf")).toBe(await digest("a.pdf", "2"));
    expect(await digest("a.pdf")).not.toBe(await digest("b.pdf"));
  });
  it("rejects challenges, wrong records and incomplete documents", async () => {
    await expect(
      inspectPage(
        Buffer.from("<title>Access denied</title>" + "x".repeat(200)),
        url,
      ),
    ).rejects.toThrow();
    await expect(
      inspectPage(Buffer.from(html("a.pdf")), url + "/a.pdf"),
    ).rejects.toThrow();
    await expect(inspectPage(Buffer.from("%PDF-1.6"), url)).rejects.toThrow();
    await expect(
      inspectPage(
        Buffer.from('{"data":{"id":"other"}}'),
        "https://api.regulations.gov/",
      ),
    ).rejects.toThrow();
  });
  it("labels fallback coverage and records the actual entry point", async () => {
    const s = catalog.find((s) => s.id === "src-393043c8755e")!;
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(new Response("", { status: 403 }))
        .mockResolvedValueOnce(
          Object.defineProperty(
            new Response("健康指数" + html("a.pdf")),
            "url",
            { value: "https://autoindex.org.cn/" },
          ),
        ),
    );
    const result = await monitorPage(s);
    expect(result.coverage).toBe("partial");
    expect(result.warning).toContain("403");
    expect(result.retrievalUrls?.[0]).toContain("autoindex.org.cn");
  });
  it("tries the next verified publication after a rate limit", async () => {
    const s = catalog.find((s) => s.id === "src-d7b79d783cf8")!;
    const url = "https://www.legislation.gov.uk/eur/2019/2144/contents/adopted";
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 202 }))
      .mockResolvedValueOnce(new Response("", { status: 429 }))
      .mockResolvedValueOnce(
        Object.defineProperty(
          new Response(
            html("a.pdf").replace("Updates", "Regulation 2019/2144"),
          ),
          "url",
          { value: url },
        ),
      );
    vi.stubGlobal("fetch", fetch);
    const result = await monitorPage(s);
    expect(result.coverage).toBe("partial");
    expect(result.warning).toContain("429");
    expect(result.retrievalUrls).toEqual([url]);
  });
  it("flags a changed web page without generating a regulation report", async () => {
    const source = { ...catalog[0], url, id: "test-source", adapterId: "web" };
    const analyze = vi.fn();
    const options = { sources: [source], adapters: sourceAdapters, analyze };
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementationOnce(() =>
          Object.defineProperty(new Response(html("a.pdf")), "url", {
            value: url,
          }),
        )
        .mockImplementationOnce(() =>
          Object.defineProperty(new Response(html("b.pdf")), "url", {
            value: url,
          }),
        ),
    );
    const first = await runMonitor(options);
    expect(first.health[0].baseline).toBe(true);
    resetPageCache();
    const next = await runMonitor({ ...options, snapshots: first.snapshots });
    expect(next.health[0].contentChanged).toBe(true);
    expect(analyze).not.toHaveBeenCalled();
  });
});

it("only reuses fresh successful matching snapshots on push", () => {
  const time = "2026-01-01T10:00:00Z",
    now = Date.parse(time) + 120000;
  const health = {
    sourceId: "s",
    checkedAt: time,
    lastSuccessAt: time,
    status: "partial" as const,
  };
  const snap = { sourceUrl: url, fetchedAt: time };
  expect(reusableOnPush(health, snap, url, now)).toBe(true);
  expect(reusableOnPush({ ...health, status: "failed" }, snap, url, now)).toBe(
    false,
  );
  expect(reusableOnPush(health, snap, url + "new", now)).toBe(false);
  expect(reusableOnPush(health, snap, url, now + 1800000)).toBe(false);
  expect(reusableOnPush(health, snap, url, now - 300000)).toBe(false);
  expect(reusableOnPush(health, undefined, url, now)).toBe(false);
});
