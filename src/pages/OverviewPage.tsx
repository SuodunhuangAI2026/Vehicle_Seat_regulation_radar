import { Link } from "react-router-dom";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChangeCard } from "../components/ChangeCard";
import { Icon } from "../components/Icon";
import { MetricCard } from "../components/MetricCard";
import { ReportCard } from "../components/ReportCard";
import { StatusBadge } from "../components/StatusBadge";
import { groupStandards } from "../lib/filters";
import {
  formatDate,
  formatDateTime,
  publicAssetPath,
  relativeRunLabel,
  severityLabels,
} from "../lib/format";
import type {
  ImportReport,
  KnowledgeItem,
  MonitorMeta,
  NewsFeedItem,
  RegulationChange,
  ReportRecord,
  ReviewStatus,
  SourceHealth,
  SourceRecord,
  StandardRecord,
} from "../types";

type HeadlineItem = NewsFeedItem & {
  opensReport?: boolean;
  reportPriority?: number;
  reviewStatus?: ReviewStatus;
  summary?: string;
};

function HeadlineLink({
  item,
  className,
  children,
  onClick,
}: {
  item: HeadlineItem;
  className?: string;
  children: ReactNode;
  onClick?: () => void;
}) {
  return item.opensReport ? (
    <a
      className={className}
      href={item.href}
      target="_blank"
      rel="noreferrer noopener"
      onClick={onClick}
    >
      {children}
    </a>
  ) : (
    <Link className={className} to={item.href} onClick={onClick}>
      {children}
    </Link>
  );
}

function sourceStatusCounts(health: SourceHealth[]) {
  return health.reduce(
    (counts, item) => {
      counts[item.status] += 1;
      return counts;
    },
    { unchanged: 0, changed: 0, partial: 0, failed: 0, skipped: 0 },
  );
}

export function OverviewPage({
  standards,
  sources,
  changes,
  reports,
  meta,
  knowledge,
  newsfeed,
}: {
  standards: StandardRecord[];
  sources: SourceRecord[];
  changes: RegulationChange[];
  reports: ReportRecord[];
  importReport: ImportReport;
  meta: Partial<MonitorMeta>;
  knowledge: KnowledgeItem[];
  newsfeed: NewsFeedItem[];
}) {
  const pending = changes.filter((change) => change.reviewStatus === "draft");
  const highImpact = pending.filter((change) =>
    ["critical", "high"].includes(change.severity),
  );
  const health = meta.sourceHealth ?? [];
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const distinctEntrances = new Set(
    health
      .filter((h) => h.status !== "failed" && h.status !== "skipped")
      .map(
        (h) =>
          h.retrievalUrls?.[0] ?? sources.find((s) => s.id === h.sourceId)?.url,
      )
      .filter(Boolean),
  ).size;
  const visibleHealth = health.filter((item) => {
    const source = sources.find((s) => s.id === item.sourceId);
    return (
      (!filter ||
        (filter === "changed"
          ? item.contentChanged || item.status === "changed"
          : item.status === filter)) &&
      [
        source?.name,
        source?.category,
        source?.url,
        ...(item.retrievalUrls ?? []),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase())
    );
  });
  const healthCounts = sourceStatusCounts(health);
  const checkedSources =
    healthCounts.unchanged + healthCounts.changed + healthCounts.partial;
  const latestReport = [...reports].sort((a, b) =>
    b.generatedAt.localeCompare(a.generatedAt),
  )[0];
  const reportByChangeId = new Map<string, ReportRecord>();
  for (const report of reports) {
    for (const changeId of report.changeIds) {
      const current = reportByChangeId.get(changeId);
      if (!current || report.generatedAt > current.generatedAt)
        reportByChangeId.set(changeId, report);
    }
  }
  const systemCounts = standards.reduce<Record<string, number>>((acc, item) => {
    acc[item.system] = (acc[item.system] ?? 0) + 1;
    return acc;
  }, {});
  const dominantSystems = Object.entries(systemCounts).sort(
    (a, b) => b[1] - a[1],
  );
  const recentChanges = [...changes]
    .sort((a, b) => b.detectedAt.localeCompare(a.detectedAt))
    .slice(0, 3);
  const changeNews: HeadlineItem[] = [...changes]
    .filter((change) => change.reviewStatus !== "rejected")
    .map((change) => {
      const report = reportByChangeId.get(change.id);
      const reportHref = change.reportPath
        ? publicAssetPath(change.reportPath)
        : undefined;
      return {
        id: change.id,
        title: change.title,
        href: reportHref ?? `/changes/${change.id}`,
        opensReport: Boolean(reportHref),
        severity: change.severity,
        updatedAt:
          reportHref && report ? report.generatedAt : change.detectedAt,
        reportPriority: reportHref ? 1 : 0,
        reviewStatus: change.reviewStatus,
        summary: report?.summary ?? change.summaryZh,
      };
    })
    .sort(
      (a, b) =>
        (b.reportPriority ?? 0) - (a.reportPriority ?? 0) ||
        b.updatedAt.localeCompare(a.updatedAt),
    )
    .slice(0, 5);
  const topNews: HeadlineItem[] =
    changeNews.length > 0
      ? changeNews
      : [...newsfeed]
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .slice(0, 5);
  const [activeNews, setActiveNews] = useState(0);
  const [autoPlaying, setAutoPlaying] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(
    () =>
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const touchStart = useRef<number | null>(null);
  const activeIndex = topNews.length ? activeNews % topNews.length : 0;
  const currentNews = topNews[activeIndex];

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(preference.matches);
    sync();
    preference.addEventListener("change", sync);
    return () => preference.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (
      !autoPlaying ||
      hovered ||
      focusWithin ||
      reducedMotion ||
      topNews.length < 2
    )
      return;
    const timer = window.setInterval(
      () => setActiveNews((current) => (current + 1) % topNews.length),
      5000,
    );
    return () => window.clearInterval(timer);
  }, [autoPlaying, hovered, focusWithin, reducedMotion, topNews.length]);

  function selectNews(index: number) {
    if (!topNews.length) return;
    setActiveNews((index + topNews.length) % topNews.length);
    setAutoPlaying(false);
  }

  const topKnowledge = [...knowledge]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 6);

  return (
    <div className="overview-page">
      <header className="dashboard-heading">
        <div>
          <h1>
            法规总览<span className="workspace-tag">M1 座椅</span>
          </h1>
          <p>关注法规变化，让每一次工程判断有据可循。</p>
        </div>
        <Link className="button button-primary" to="/changes?review=draft">
          查看待审核
          <Icon name="arrow" size={16} />
        </Link>
      </header>

      <section className="metric-grid" aria-label="核心指标">
        <MetricCard
          label="待审核"
          value={pending.length}
          detail={`${highImpact.length} 条高影响待审核`}
          index={0}
          accent="orange"
        />
        <MetricCard
          label="标准记录"
          value={standards.length}
          detail={`${groupStandards(standards).length} 个标准族 · ${dominantSystems.length} 个体系`}
          index={1}
        />
        <MetricCard
          label="信源目录"
          value={sources.length}
          detail={`${sources.filter((source) => source.monitoringMode === "automated").length} 个已接自动适配器`}
          index={2}
        />
        <MetricCard
          label="审核报告"
          value={reports.length}
          detail={`${reports.filter((report) => report.reviewStatus === "approved").length} 份已批准`}
          index={3}
        />
      </section>

      <div className="monitor-status-strip">
        <span>
          <Icon name="clock" size={15} />
          {meta.lastSuccessfulRun ? "监控数据已载入" : "等待首次监控运行"}
        </span>
        <span>
          最近成功{" "}
          <time dateTime={meta.lastSuccessfulRun}>
            {formatDateTime(meta.lastSuccessfulRun)}
          </time>
          <span className="run-age">
            {relativeRunLabel(meta.lastSuccessfulRun)}
          </span>
        </span>
        <span
          className={healthCounts.failed ? "monitor-issue" : "monitor-neutral"}
        >
          {health.length
            ? `${health.length} 个信源已检查${healthCounts.failed ? ` · ${healthCounts.failed} 个抓取失败` : ""}`
            : "尚无信源检查记录"}
        </span>
      </div>

      {currentNews ? (
        <section
          className="hero-carousel"
          aria-roledescription="carousel"
          aria-label="变化报告头条轮播"
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onFocusCapture={() => setFocusWithin(true)}
          onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget))
              setFocusWithin(false);
          }}
          onTouchStart={(event) => {
            touchStart.current = event.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(event) => {
            const end = event.changedTouches[0]?.clientX;
            if (
              touchStart.current !== null &&
              end !== undefined &&
              Math.abs(end - touchStart.current) > 48
            ) {
              selectNews(activeIndex + (end < touchStart.current ? 1 : -1));
            }
            touchStart.current = null;
          }}
        >
          <div className="hero-carousel-main">
            <div className="hero-carousel-topline">
              <span className="headline-label">
                <Icon name="file" size={16} />
                变化报告
              </span>
              {currentNews.reviewStatus && (
                <StatusBadge
                  value={currentNews.reviewStatus}
                  label={
                    currentNews.reviewStatus === "approved"
                      ? "已审核"
                      : undefined
                  }
                />
              )}
              <StatusBadge
                value={currentNews.severity}
                label={`影响等级：${severityLabels[currentNews.severity]}`}
              />
            </div>
            <div
              className="headline-content"
              aria-live={
                autoPlaying && !hovered && !focusWithin && !reducedMotion
                  ? "off"
                  : "polite"
              }
              aria-atomic="true"
            >
              <HeadlineLink className="hero-carousel-title" item={currentNews}>
                <h2>{currentNews.title}</h2>
              </HeadlineLink>
              {currentNews.summary && (
                <p className="headline-summary">{currentNews.summary}</p>
              )}
              <p className="hero-carousel-date">
                <time dateTime={currentNews.updatedAt}>
                  {formatDateTime(currentNews.updatedAt)}
                </time>
                <span aria-hidden="true">·</span>
                <span>
                  {currentNews.opensReport
                    ? currentNews.reviewStatus === "approved"
                      ? "已完成审核稿"
                      : currentNews.reviewStatus &&
                          currentNews.reviewStatus !== "draft"
                        ? "归档审核稿"
                        : "待人工复核"
                    : "官方信源监测"}
                </span>
              </p>
            </div>
            <div className="headline-footer">
              <HeadlineLink
                className="text-link headline-read"
                item={currentNews}
              >
                阅读本条
                <Icon name="arrow" size={16} />
              </HeadlineLink>
              <div className="carousel-controls" aria-label="变化报告切换">
                <span className="carousel-position">
                  {String(activeIndex + 1).padStart(2, "0")}
                  <span> / {String(topNews.length).padStart(2, "0")}</span>
                </span>
                <div className="hero-carousel-dots" aria-label="轮播指示器">
                  {topNews.map((item, index) => (
                    <button
                      key={item.id}
                      type="button"
                      className={index === activeIndex ? "is-active" : ""}
                      aria-label={`显示第 ${index + 1} 条变化报告`}
                      aria-current={index === activeIndex ? "true" : undefined}
                      onClick={() => selectNews(index)}
                    />
                  ))}
                </div>
                {topNews.length > 1 && (
                  <>
                    <button
                      className="icon-button"
                      type="button"
                      aria-label="上一条变化报告"
                      onClick={() => selectNews(activeIndex - 1)}
                    >
                      <Icon name="previous" size={16} />
                    </button>
                    {!reducedMotion && (
                      <button
                        className="icon-button"
                        type="button"
                        aria-label={
                          autoPlaying ? "暂停自动切换" : "继续自动切换"
                        }
                        onClick={() => setAutoPlaying((current) => !current)}
                      >
                        <Icon name={autoPlaying ? "pause" : "play"} size={14} />
                      </button>
                    )}
                    <button
                      className="icon-button"
                      type="button"
                      aria-label="下一条变化报告"
                      onClick={() => selectNews(activeIndex + 1)}
                    >
                      <Icon name="next" size={16} />
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
          <aside className="hero-carousel-side" aria-label="其他变化报告">
            <span className="hero-carousel-side-label">
              报告目录<span>{topNews.length} 条</span>
            </span>
            {topNews.map((item, index) => (
              <HeadlineLink
                key={item.id}
                className={
                  index === activeIndex
                    ? "headline-index-link is-current"
                    : "headline-index-link"
                }
                item={item}
                onClick={() => selectNews(index)}
              >
                <span className="headline-index" aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <b>{item.title}</b>
                <Icon name="external" size={13} />
              </HeadlineLink>
            ))}
            <Link className="hero-carousel-all" to="/changes">
              查看全部变化
              <Icon name="arrow" size={14} />
            </Link>
          </aside>
        </section>
      ) : (
        <section className="dashboard-empty-headline" aria-label="变化报告">
          <Icon name="radar" size={28} />
          <div>
            <h2>暂无可滚动变化报告</h2>
            <p>监测到法规变化后，报告会显示在这里。</p>
          </div>
          <Link className="button button-quiet" to="/standards">
            浏览标准库
            <Icon name="arrow" size={16} />
          </Link>
        </section>
      )}

      <div className="overview-main-grid">
        <div className="overview-work">
          <section
            className="panel panel-large change-queue"
            aria-labelledby="recent-changes-heading"
          >
            <div className="section-heading">
              <div className="section-title">
                <Icon name="radar" size={18} />
                <h2 id="recent-changes-heading">变更雷达</h2>
                <span className="panel-count">{changes.length}</span>
              </div>
              <Link className="text-link" to="/changes">
                全部变化
                <Icon name="arrow" size={14} />
              </Link>
            </div>
            <div className="queue-column-labels" aria-hidden="true">
              <span>最新变更与工程影响</span>
              <span>检测日期</span>
            </div>
            <div className="change-list">
              {recentChanges.map((change) => (
                <ChangeCard key={change.id} change={change} compact />
              ))}
              {changes.length === 0 && (
                <div className="queue-empty">
                  <Icon name="check" size={24} />
                  <p>本次周期未记录到可展示变化。</p>
                  <Link className="text-link" to="/standards">
                    查看标准库
                    <Icon name="arrow" size={14} />
                  </Link>
                </div>
              )}
            </div>
          </section>

          <section
            className="panel latest-report-panel"
            aria-labelledby="latest-report-heading"
          >
            <div className="section-heading">
              <div className="section-title">
                <Icon name="file" size={18} />
                <h2 id="latest-report-heading">最新审核稿</h2>
              </div>
              <Link className="text-link" to="/reports">
                审核档案
                <Icon name="arrow" size={14} />
              </Link>
            </div>
            {latestReport ? (
              <ReportCard report={latestReport} changes={changes} />
            ) : (
              <div className="report-placeholder">
                <StatusBadge value="draft" label="待生成" />
                <h3>尚未生成 HTML 审核稿</h3>
                <p>完成法规变化对比后，生成的审核稿将在这里归档。</p>
              </div>
            )}
          </section>
        </div>

        <aside className="overview-side">
          <section
            className="panel source-health-panel"
            aria-labelledby="source-health-heading"
          >
            <div className="section-heading">
              <div className="section-title">
                <Icon name="overview" size={17} />
                <h2 id="source-health-heading">信源健康</h2>
              </div>
              <span className="panel-count">最近检测</span>
            </div>
            {health.length > 0 ? (
              <>
                <div className="health-summary">
                  <div>
                    <strong>
                      {checkedSources}
                      <small> / {health.length}</small>
                    </strong>
                    <span>
                      条取得资料 · 主入口去重后 {distinctEntrances} 个
                    </span>
                  </div>
                  <Icon
                    name={
                      healthCounts.failed || healthCounts.partial
                        ? "alert"
                        : "check"
                    }
                    size={22}
                  />
                </div>
                <div className="health-segments" aria-hidden="true">
                  {(
                    [
                      "unchanged",
                      "changed",
                      "partial",
                      "failed",
                      "skipped",
                    ] as const
                  )
                    .filter((status) => healthCounts[status] > 0)
                    .map((status) => (
                      <span
                        className={`health-segment-${status}`}
                        key={status}
                        style={{ flex: healthCounts[status] }}
                      />
                    ))}
                </div>
                <div className="health-legend">
                  <span>
                    <i className="health-dot-success" />
                    直连 {healthCounts.unchanged + healthCounts.changed}
                  </span>

                  {healthCounts.partial > 0 && (
                    <span>
                      <i className="health-dot-change" />
                      备用 {healthCounts.partial}
                    </span>
                  )}
                  <span>
                    <i className="health-dot-failure" />
                    失败 {healthCounts.failed}
                  </span>
                  <span>
                    <i className="health-dot-skipped" />
                    跳过 {healthCounts.skipped}
                  </span>
                </div>
                <p className="quiet-note">
                  其中{" "}
                  {
                    health.filter(
                      (h) => h.status === "changed" || h.contentChanged,
                    ).length
                  }{" "}
                  条内容有变化。备用资料可能仅含相关目录，页面变化需核对原文。
                </p>
                <div className="source-tools">
                  <input
                    aria-label="搜索信源"
                    type="search"
                    placeholder="名称、地区或网址"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  <select
                    aria-label="筛选信源"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  >
                    <option value="">全部 {health.length}</option>
                    <option value="failed">失败</option>
                    <option value="partial">备用</option>
                    <option value="changed">有变化</option>
                    <option value="unchanged">直连未变或初次</option>
                  </select>
                </div>
                {!visibleHealth.length && (
                  <p className="quiet-note">没有匹配的信源</p>
                )}
                <ul key={filter + query} className="health-source-list">
                  {visibleHealth.map((item) => {
                    const source = sources.find(
                      (entry) => entry.id === item.sourceId,
                    );
                    return (
                      <li key={item.sourceId}>
                        <div className="health-source-line">
                          {source ? (
                            <a
                              href={source.url}
                              target="_blank"
                              rel="noreferrer noopener"
                            >
                              {source.name}
                            </a>
                          ) : (
                            <span>{item.sourceId}</span>
                          )}
                          <StatusBadge
                            value={item.status}
                            label={
                              item.status === "partial" &&
                              item.retrievalUrls?.[0]?.includes(
                                "samr.gov.cn/jg/zsdw/",
                              )
                                ? "仅机构资料"
                                : item.status === "partial" &&
                                    item.contentChanged
                                  ? "备用有变化"
                                  : item.status === "partial" &&
                                      source?.adapterId === "web"
                                    ? "备用资料"
                                    : item.baseline &&
                                        item.status === "unchanged"
                                      ? "已建基线"
                                      : undefined
                            }
                          />
                        </div>
                        <time
                          className="health-checked-at"
                          dateTime={item.checkedAt}
                        >
                          检查于 {formatDateTime(item.checkedAt)}
                        </time>
                        {item.error && (
                          <details className="health-source-detail">
                            <summary>
                              {item.status === "failed"
                                ? "抓取失败详情"
                                : "来源说明"}
                            </summary>
                            <p>{item.error}</p>
                            {item.status === "failed" && item.lastSuccessAt && (
                              <p>
                                上次取得数据{" "}
                                {formatDateTime(item.lastSuccessAt)}
                              </p>
                            )}
                            {item.retrievalUrls?.[0] && (
                              <a
                                href={item.retrievalUrls[0]}
                                target="_blank"
                                rel="noreferrer noopener"
                              >
                                {source?.adapterId === "web" ||
                                source?.adapterId === "transport-canada"
                                  ? "打开实际来源"
                                  : "打开官方备用目录"}{" "}
                                <Icon name="external" size={12} />
                              </a>
                            )}
                          </details>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <p className="quiet-note">
                尚未生成来源检查状态。首次监测完成后，这里会显示信源的检查结果。
              </p>
            )}
          </section>

          <section
            className="panel coverage-panel"
            aria-labelledby="coverage-heading"
          >
            <div className="section-heading">
              <div className="section-title">
                <Icon name="library" size={17} />
                <h2 id="coverage-heading">库内体系</h2>
              </div>
              <span className="panel-count">{dominantSystems.length} 类</span>
            </div>
            <div className="system-bars">
              {dominantSystems.map(([system, count]) => (
                <div className="system-bar" key={system}>
                  <span>{system}</span>
                  <span className="system-bar-track">
                    <i
                      style={{ width: `${(count / standards.length) * 100}%` }}
                    />
                  </span>
                  <b>{count}</b>
                </div>
              ))}
            </div>
            {standards.length === 0 && (
              <p className="quiet-note">标准库暂无记录。</p>
            )}
          </section>
        </aside>
      </div>

      {topKnowledge.length > 0 && (
        <section className="knowledge-panel" aria-label="法规小知识">
          <div className="section-heading">
            <div className="section-title">
              <Icon name="info" size={18} />
              <h2>法规小知识</h2>
            </div>
            <span className="panel-count">工程参考</span>
          </div>
          <div className="knowledge-grid">
            {topKnowledge.map((item) => (
              <article key={item.id} className="knowledge-card">
                <h3>{item.title}</h3>
                <p>{item.body}</p>
                <footer>
                  <span>来源：{item.source || "来源待确认"}</span>
                  <time dateTime={item.updatedAt}>
                    {formatDate(item.updatedAt)}
                  </time>
                </footer>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
