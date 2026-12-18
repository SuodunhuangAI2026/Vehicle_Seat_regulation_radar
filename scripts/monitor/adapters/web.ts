import { load } from "cheerio";
import { createHash } from "node:crypto";
import { extractText } from "unpdf";
import type { SourceRecord } from "../../../src/types/index.js";
import {
  createSnapshot,
  type SourceAdapter,
  type SourceSnapshot,
} from "../adapters.js";
import routes from "../routes.json" with { type: "json" };
import { parseUneceTreatyListing } from "./unece.js";

type Route = { url: string; note: string };
const alternatives: Record<string, Route | Route[]> = routes;
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const hash = (s: string | Uint8Array) =>
  createHash("sha256").update(s).digest("hex");
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
type Page = { digest: string; description: string; title: string };
export async function inspectPage(bytes: Buffer, url: string): Promise<Page> {
  const host = new URL(url).hostname;
  if (bytes.subarray(0, 5).toString() === "%PDF-") {
    if (!bytes.subarray(-4096).includes("%%EOF")) throw Error("PDF 不完整");
    const { text, totalPages } = await extractText(new Uint8Array(bytes), {
      mergePages: true,
    });
    const body = clean(text);
    const year = url.match(/ACEA-Regulatory-Guide-(\d{4})\.pdf$/)?.[1];
    if (
      year &&
      !body
        .slice(0, 200)
        .replace(/\s/g, "")
        .toLowerCase()
        .includes("regulatoryguidewww.acea.auto" + year)
    )
      throw Error("指南版本不符");
    if (!totalPages) throw Error("PDF 无有效页面");
    return {
      title: "PDF",
      description:
        totalPages +
        " 页 PDF · " +
        (body.length >= 80 ? body.slice(0, 95) : "扫描件，仅比对文件内容"),
      digest: body.length >= 80 ? hash(body) : hash(bytes),
    };
  }
  if (/\.pdf$/i.test(new URL(url).pathname) || url.includes("t=pdf"))
    throw Error("未返回 PDF");
  const html = new TextDecoder(
    /charset\s*=\s*["']?gb/i.test(bytes.subarray(0, 1500).toString())
      ? "gb18030"
      : "utf8",
  ).decode(bytes);
  if (host === "api.regulations.gov") {
    const doc = JSON.parse(html).data;
    if (doc?.id !== "NHTSA-2006-26555-0114" || !doc.attributes?.title)
      throw Error("文件编号不符");
    return {
      title: doc.attributes.title,
      description: doc.id + " · " + doc.attributes.title,
      digest: hash(JSON.stringify(doc.attributes)),
    };
  }
  if (host === "www.federalregister.gov" && url.includes("/api/")) {
    const rows = JSON.parse(html).results.filter(
      (r: { agencies: { name: string }[] }) =>
        r.agencies?.some(
          (a) => a.name === "National Highway Traffic Safety Administration",
        ),
    );
    if (!rows.length) throw Error("未找到 NHTSA 记录");
    return {
      title: "Federal Register",
      description: rows.length + " 条公告 · " + rows[0].title.slice(0, 90),
      digest: hash(
        JSON.stringify(
          rows.map((r: { document_number: string; title: string }) => [
            r.document_number,
            r.title,
          ]),
        ),
      ),
    };
  }
  if (host === "www.bis.gov.in" && url.endsWith("sitemap.xml")) {
    const $ = load(html, { xmlMode: true });
    const links = $("url loc")
      .toArray()
      .map((e) => $(e).text())
      .filter((s) => s.startsWith("https://www.bis.gov.in/"))
      .sort();
    if (!links.length) throw Error("未找到 BIS 公告");
    return {
      title: "BIS",
      description: links.length + " 条公告链接",
      digest: hash(links.join("\n")),
    };
  }
  if (host === "api.nhtsa.gov") {
    const years = JSON.parse(html)
      .Results?.map((row: { ModelYear: number }) => Number(row.ModelYear))
      .filter(Number.isInteger);
    if (!years?.length) throw Error("评级年份列表为空");
    return {
      title: "NHTSA",
      description:
        "可查车型年份 " + Math.min(...years) + "–" + Math.max(...years),
      digest: hash(years.join()),
    };
  }
  if (host === "raw.githubusercontent.com") {
    const date = html.match(/lims:current-date="([\d-]+)"/)?.[1];
    if (
      !date ||
      !html.includes("Motor Vehicle Safety Regulations") ||
      !html.trim().endsWith("</Regulation>")
    )
      throw Error("加拿大法规 XML 校验失败");
    return {
      title: "Motor Vehicle Safety Regulations",
      description: "司法部文件标注截至 " + date,
      digest: hash(html.replace(/lims:current-date="[^"]+"/g, "")),
    };
  }
  if (host === "digitallibrary.un.org") {
    const $ = load(html, { xmlMode: true });
    const records = $("record")
      .toArray()
      .map((r) => clean($(r).find('[tag="191"],[tag="245"]').text()))
      .filter(Boolean)
      .sort();
    if (!records.length) throw Error("未检索到馆藏");
    return {
      title: "联合国数字图书馆",
      description: records.length + " 条馆藏摘要 · " + records[0].slice(0, 80),
      digest: hash(records.join("\n")),
    };
  }
  if (host === "treaties.un.org" && url.includes("Treaties.aspx")) {
    const entries = parseUneceTreatyListing(html, url).filter(
      (i) => Number(i.key.split("-").pop()?.replace("H", "")) <= 20,
    );
    if (entries.length < 21) throw Error("登记目录不完整");
    return {
      title: "UNTC",
      description: entries.length + " 项登记",
      digest: hash(JSON.stringify(entries)),
    };
  }
  if (url.endsWith("sitemap.xml")) {
    const locs = Array.from(html.matchAll(/<loc>([^<]+)<\/loc>/g), (m) => m[1])
      .filter((x) => /standards/i.test(x))
      .sort();
    if (!locs.length) throw Error("无标准链接");
    return {
      title: "SAE",
      description: locs.length + " 个标准链接",
      digest: hash(locs.join("\n")),
    };
  }
  const $ = load(html);
  const title = clean($("title").first().text()).slice(0, 160);
  $(
    "script,style,noscript,svg,template,nav,footer,header,form input,iframe",
  ).remove();
  if (host !== "www.c-ncap.org.cn") $("[hidden]").remove();
  const body = clean($("body").text());
  if (
    /access denied|request access|just a moment|security check|attention required|access blocked|page not found|captcha|checking your browser|azure waf|验证中心|安全验证|页面未找到|404 error|サービス停止|^login\b|^sign in/i.test(
      title + " " + body.slice(0, 180),
    ) ||
    /unblock\.|checkClientConfig/.test(url)
  )
    throw Error("访问验证或错误页");
  const required: Record<string, RegExp> = {
    "single-market-economy.ec.europa.eu": /2019\/2144/,
    "icat.in": /AIS-145/i,
    "www.dinmedia.de": /ISO 1798:2008/i,
  };
  if (
    url.includes("automatedconnected-vehicles") &&
    !required[host]?.test(body)
  )
    throw Error("缺少法规编号");
  if (
    (host === "icat.in" || host === "www.dinmedia.de") &&
    !required[host].test(body)
  )
    throw Error("缺少相关标准");
  if (url.includes("D%204701") && !/4701:1988/.test(title + body))
    throw Error("JIS 标准不符");
  if (host === "autoindex.org.cn" && !/健康指数/.test(body))
    throw Error("缺少健康指数记录");
  if (host === "www.legislation.gov.uk" && !title.includes("2019/2144"))
    throw Error("欧盟法规编号不符");
  if (host === "www.atic-zh.com" && !/NOM-194-SE-2021/i.test(title + body))
    throw Error("墨西哥法规编号不符");
  if (host.endsWith("ciasi.org.cn") && !/C-IASI/i.test(title + body))
    throw Error("未发现 C-IASI 内容");
  if (
    ["www.spc.net.cn", "www.spc.org.cn"].includes(host) &&
    !body.includes("中国标准出版社")
  )
    throw Error("未发现出版社信息");
  if (
    url.includes("art_6a36a7b1ee73495c97ee3ac2051395ac") &&
    !body.includes("中国质量标准出版传媒有限公司")
  )
    throw Error("机构名称不符");
  if (body.length < 75) throw Error("未取得有效正文");
  const main = $("main,article,[role=main]").first();
  const root = clean(main.text()).length >= 75 ? main : $("body");
  const links = root
    .find("a[href]")
    .toArray()
    .map((a) => $(a).attr("href") || "")
    .filter((x) => /\.pdf|\.docx?|\.xlsx?|download|\.zip/i.test(x))
    .sort();
  const content = clean(root.text()).replace(
    /STATUS AS AT[^0-9]*[\d:-]+(?: [\d:]+)?/gi,
    "",
  );
  return {
    title,
    description:
      (title || body.slice(0, 55)) +
      " · " +
      content.length +
      " 字符，" +
      links.length +
      " 个附件链接",
    digest: hash(content + "\n" + links.join("\n")),
  };
}

const dynamic = new Map([
  ["https://www.ciri.ac.cn/", /中国保险汽车安全指数.{0,50}(测评|规程)/],
  [
    "https://www.kncap.org/ncs/common/forward?pageUrl=mobile",
    /KNCAP.{0,220}자동차안전도평가 결과/,
  ],
  ["https://www.catarc-cert.cn/", /CATARC标志/],
  [
    "https://www.miit.gov.cn/jgsj/zbys/qcgy/index.html",
    /汽车工业.{0,400}20\d\d-\d\d-\d\d/,
  ],
  [
    "https://www.hklii.hk/en/legis/reg/374F",
    /CAP 374F Latest Version.{1,24}Version Count/,
  ],
]);
async function renderPublic(url: string, pattern: RegExp): Promise<Page> {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    env: {
      ...Object.fromEntries(
        [
          "PATH",
          "Path",
          "HOME",
          "TMP",
          "TEMP",
          "USERPROFILE",
          "SystemRoot",
          "LOCALAPPDATA",
          "LANG",
        ].map((k) => [k, process.env[k]]),
      ),
    },
  });
  try {
    const p = await browser.newPage({ acceptDownloads: false });
    const res = await p.goto(url, { waitUntil: "commit", timeout: 50000 });
    if (!res?.ok()) throw Error("HTTP " + res?.status());
    await p.waitForFunction(
      (pattern) =>
        new RegExp(pattern).test(
          document.body?.innerText.replace(/\s+/g, " ") ?? "",
        ),
      pattern.source,
      { timeout: 35000 },
    );
    const body = clean(await p.locator("body").innerText()).replace(
      /^\d{4}年\d+月\d+日 星期. /,
      "",
    );
    if (
      !pattern.test(body) ||
      body.length < 120 ||
      new URL(p.url()).hostname !== new URL(url).hostname
    )
      throw Error("动态页面内容不完整");
    const title = (await p.title()) || new URL(url).hostname;
    return {
      title,
      description: body.match(pattern)?.[0].slice(0, 110) || title,
      digest: hash(body),
    };
  } finally {
    await browser.close();
  }
}
async function retrieve(url: string) {
  const pattern = dynamic.get(url);
  for (let attempt = 0; ; attempt++) {
    try {
      if (pattern) return await renderPublic(url, pattern);
      const r = await fetch(url, {
        headers: {
          "User-Agent":
            "SeatScope-M1-Regulation-Radar/0.1 (+https://github.com/SuodunhuangAI2026/Vehicle_Seat_regulation_radar)",
        },
        signal: AbortSignal.timeout(
          /\.pdf$|sitemap.xml$/i.test(url) ? 65000 : 22000,
        ),
      });
      if (!r.ok || !r.body || r.status === 202) {
        await r.body?.cancel();
        throw Error("HTTP " + r.status);
      }
      if (
        r.url.includes("unblock.federalregister.gov") ||
        r.url.includes("/login")
      ) {
        await r.body.cancel();
        throw Error("访问验证或登录页");
      }
      if (!r.url.startsWith("https:")) {
        await r.body.cancel();
        throw Error("跳转至非加密地址");
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
        size += chunk.length;
        if (size > 20000000) throw Error("超过 20 MB");
        chunks.push(Buffer.from(chunk));
      }
      return await inspectPage(Buffer.concat(chunks), url);
    } catch (e) {
      const reason =
        (e as { cause?: { code?: string } }).cause?.code ??
        (e as Error).message;
      if (
        attempt ||
        !/timeout|aborted|timed out|ECONNRESET|UND_ERR_SOCKET|HTTP 50[234]/i.test(
          reason,
        )
      )
        throw Error(reason.split("\n")[0].slice(0, 120));
      await delay(1200);
    }
  }
}
const pending = new Map<string, Promise<Page>>();
export function resetPageCache() {
  pending.clear();
}
function shared(url: string) {
  if (!pending.has(url))
    pending.set(
      url,
      retrieve(url).catch((e) => {
        pending.delete(url);
        throw e;
      }),
    );
  return pending.get(url)!;
}
export async function monitorPage(
  source: SourceRecord,
  failure?: unknown,
): Promise<SourceSnapshot> {
  const backup = alternatives[source.id];
  let reason = failure ? String(failure) : "";
  for (const entry of [
    ...(failure
      ? []
      : [{ url: source.url.replace(/^http:/, "https:"), note: "" }]),
    ...(Array.isArray(backup) ? backup : backup ? [backup] : []),
  ]) {
    try {
      const page = await shared(entry.url);
      return createSnapshot({
        source,
        fetchedAt: new Date().toISOString(),
        items: [
          {
            key: source.id,
            title: page.title || source.name,
            url: entry.url,
            contentHash: page.digest,
          },
        ],
        excerpt: page.description,
        retrievalUrls: entry.url !== source.url ? [entry.url] : undefined,
        coverage: entry.note ? "partial" : undefined,
        warning: [
          entry.note ? "原入口 " + reason + "。备用范围为 " + entry.note : "",
          page.description,
        ]
          .filter(Boolean)
          .join("。"),
      });
    } catch (e) {
      reason = [reason, (e as Error).message]
        .filter(Boolean)
        .join("，备用入口 ");
    }
  }
  throw Error(reason);
}
export const webAdapter: SourceAdapter = {
  id: "web",
  matches: (s) => s.adapterId === "web",
  fetch: (s) => monitorPage(s),
};
