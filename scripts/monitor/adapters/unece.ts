import { load } from "cheerio";
import type { SourceRecord } from "../../../src/types/index.js";
import type { SourceAdapter, SourceItem, SourceSnapshot } from "../adapters.js";
import {
  contentFingerprint,
  createSnapshot,
  parseListingHtml,
  stripMarkup,
} from "../adapters.js";
import { fetchSource, type FetchResult } from "../fetch-source.js";

const treatyCatalogUrl =
  "https://treaties.un.org/Pages/Treaties.aspx?id=11&subid=B&lang=_en&clang=_en";
const noticeRegulations = ["14", "16", "17", "25", "145"];

export function parseUneceHtml(input: {
  sourceId: string;
  sourceUrl: string;
  sourceTitle: string;
  html: string;
  fetchedAt: string;
  etag?: string;
  lastModified?: string;
}): SourceSnapshot {
  return parseListingHtml({
    source: {
      id: input.sourceId,
      name: input.sourceTitle,
      url: input.sourceUrl,
      category: "UNECE / WP.29 全球统一法规",
      monitoringMode: "automated",
      adapterId: "unece",
    },
    html: input.html,
    fetchedAt: input.fetchedAt,
    etag: input.etag,
    lastModified: input.lastModified,
    acceptLink: (title, url) => {
      const path = url.pathname.toLowerCase();
      const official =
        url.hostname === "unece.org" || url.hostname.endsWith(".unece.org");
      const regulation =
        /\b(?:UN\s+)?Regulations?\s+No\.?\s*\d+|\bR\d{1,3}\b/i.test(title);
      const regulationFile = /\/r\d{2,3}[^/]*\.pdf$/i.test(path);
      return (
        official &&
        (regulationFile ||
          (regulation &&
            (path.includes("regulations") || path.includes("1958-agreement"))))
      );
    },
  });
}

/** UNTC uses query parameters for identity; generic path-only keys lose the other regulations. */
export function parseUneceTreatyListing(
  html: string,
  baseUrl: string,
): SourceItem[] {
  const $ = load(html);
  const items = new Map<string, SourceItem>();
  $("a[href]").each((_, element) => {
    const title = $(element).text().replace(/\s+/g, " ").trim();
    let url: URL;
    try {
      url = new URL($(element).attr("href") ?? "", baseUrl);
    } catch {
      return;
    }
    const treaty = url.searchParams.get("mtdsg_no") ?? "";
    if (
      url.protocol !== "https:" ||
      url.hostname !== "treaties.un.org" ||
      url.pathname.toLowerCase() !== "/pages/viewdetails.aspx" ||
      !/^XI-B-16-\d{1,3}H?$/.test(treaty) ||
      !/Regulations?\s+No\./i.test(title)
    )
      return;
    const key = `untc:${treaty}`;
    // The catalog date is the original conclusion date, not the latest amendment.
    items.set(key, { key, title, url: url.toString() });
  });
  if (!items.size) throw new Error("联合国条约库目录未提取到法规条目");
  return [...items.values()];
}

export function parseUneceTreatyXml(
  xml: string,
  regulation: string,
): SourceItem {
  const $ = load(xml, { xmlMode: true });
  const header = $("Document > Treaty > Header > ExternalData");
  const title = stripMarkup(header.children("Subtitlesect").text());
  const text = stripMarkup(header.find("TreatyText > Text").text());
  if (
    header.children("Numsect").text().trim() !== "16" ||
    header.children("Subnumsect").text().trim() !== regulation ||
    !title.includes(`Regulation No. ${regulation}.`) ||
    !text
  ) {
    throw new Error(`联合国条约库 R${regulation} XML 缺少有效法规记录`);
  }
  const months = [
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
  ];
  const notices: Array<{ id: string; date: string }> = [];
  for (const match of text.matchAll(
    /(C\.N\.\d+\.\d{4})[^\s;]*\s+of\s+(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/g,
  )) {
    const [, id, day, month, year] = match;
    const monthIndex = months.indexOf(month.toLowerCase());
    if (monthIndex < 0) continue;
    const date = new Date(Date.UTC(Number(year), monthIndex, Number(day)));
    if (date.getUTCMonth() !== monthIndex || date.getUTCDate() !== Number(day))
      continue;
    notices.push({ id, date: date.toISOString().slice(0, 10) });
  }
  if (!notices.length)
    throw new Error(`联合国条约库 R${regulation} 未提取到修订通知日期`);
  const latestDate = notices
    .map((notice) => notice.date)
    .sort()
    .at(-1)!;
  const latestIds = [
    ...new Set(
      notices
        .filter((notice) => notice.date === latestDate)
        .map((notice) => notice.id),
    ),
  ];
  return {
    key: `untc:XI-B-16-${regulation}`,
    title,
    url: `https://treaties.un.org/Pages/ViewDetails.aspx?src=TREATY&mtdsg_no=XI-B-16-${regulation}&chapter=11&clang=_en`,
    // A depositary notice identifier, not an inferred series/revision number.
    version: latestIds.join(" / "),
    publishedAt: latestDate,
    contentHash: contentFingerprint(text),
    summary: text.slice(-1800),
  };
}

async function fetchTreatySource(url: string): Promise<FetchResult> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await fetchSource(url);
    } catch (error) {
      const transient =
        error instanceof Error &&
        (error.name === "AbortError" ||
          error.name === "TimeoutError" ||
          (error instanceof TypeError && error.message === "fetch failed"));
      if (attempt === 1 || !transient) {
        throw new Error(`联合国条约库请求失败（${url}）：${String(error)}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error(`联合国条约库重试结束：${url}`);
}

async function fetchTreatyBackup(
  source: SourceRecord,
  primaryError: unknown,
): Promise<SourceSnapshot> {
  const catalog = await fetchTreatySource(treatyCatalogUrl);
  const items = new Map(
    parseUneceTreatyListing(catalog.body, treatyCatalogUrl).map((item) => [
      item.key,
      item,
    ]),
  );
  const retrievalUrls = [treatyCatalogUrl];
  for (const regulation of noticeRegulations) {
    const url = `https://treaties.un.org/doc/Publication/MTDSG/Volume%20I/Chapter%20XI/XI-B-16-${regulation}.en.xml`;
    if (!items.has(`untc:XI-B-16-${regulation}`))
      throw new Error(`联合国条约库目录缺少 R${regulation}`);
    const response = await fetchTreatySource(url);
    items.set(
      `untc:XI-B-16-${regulation}`,
      parseUneceTreatyXml(response.body, regulation),
    );
    retrievalUrls.push(url);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  const reason =
    primaryError instanceof Error ? primaryError.message : String(primaryError);
  const noticeSummary = noticeRegulations
    .map((regulation) => {
      const item = items.get(`untc:XI-B-16-${regulation}`)!;
      return `R${regulation}：${item.version}（${item.publishedAt}）`;
    })
    .join("；");
  return createSnapshot({
    source,
    fetchedAt: new Date().toISOString(),
    items: [...items.values()],
    excerpt: noticeRegulations
      .map((regulation) => {
        const item = items.get(`untc:XI-B-16-${regulation}`)!;
        return `${item.title} | ${item.version} | ${item.publishedAt}`;
      })
      .join("\n"),
    retrievalUrls,
    coverage: "partial",
    warning: `UNECE 主目录无法读取（${reason}）。本轮使用联合国条约库官方备用：${items.size} 项法规登记目录，以及 R14、R16、R17、R25、R145 修订通知。最新通知：${noticeSummary}。通知日期不是技术合订本版本或生效日期；此范围不包含 UNECE 全部草案、补充件及技术原文。首次成功抓取仅建立监测基线。`,
  });
}

export const uneceAdapter: SourceAdapter = {
  id: "unece",
  matches: (source) =>
    source.adapterId === "unece" ||
    source.url.includes("unece.org/un-regulations-addenda-1958-agreement"),
  async fetch(source, previous) {
    let primaryError: unknown;
    try {
      const primaryPrevious = previous?.retrievalUrls?.length
        ? undefined
        : previous;
      const response = await fetchSource(source.url, {
        etag: primaryPrevious?.etag,
        lastModified: primaryPrevious?.lastModified,
      });
      if (response.notModified && primaryPrevious?.items.length) {
        return { ...primaryPrevious, fetchedAt: new Date().toISOString() };
      }
      const snapshot = parseUneceHtml({
        sourceId: source.id,
        sourceUrl: source.url,
        sourceTitle: source.name,
        html: response.body,
        fetchedAt: new Date().toISOString(),
        etag: response.etag,
        lastModified: response.lastModified,
      });
      if (!snapshot.items.length)
        throw new Error(
          "UNECE 主目录未提取到法规条目，可能是验证页或页面结构已变化",
        );
      return snapshot;
    } catch (error) {
      primaryError = error;
    }
    try {
      return await fetchTreatyBackup(source, primaryError);
    } catch (error) {
      throw new Error(
        `UNECE 主目录失败：${String(primaryError)}；联合国官方备用也失败：${String(error)}`,
      );
    }
  },
};
