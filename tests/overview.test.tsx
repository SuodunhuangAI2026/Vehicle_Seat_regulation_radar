import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OverviewPage } from "../src/pages/OverviewPage";
import {
  sampleChanges,
  sampleImportReport,
  sampleMeta,
  sampleReport,
  sampleSources,
  sampleStandards,
} from "./fixtures/empty-data";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderHeadlines(changes = sampleChanges) {
  render(
    <MemoryRouter>
      <OverviewPage
        standards={sampleStandards}
        sources={sampleSources}
        changes={changes}
        reports={[sampleReport]}
        importReport={sampleImportReport}
        meta={sampleMeta}
        knowledge={[]}
        newsfeed={[]}
      />
    </MemoryRouter>,
  );
  return screen.getByRole("region", { name: "变化报告头条轮播" });
}

it("keeps a draft report visibly awaiting review in the headline", () => {
  render(
    <MemoryRouter>
      <OverviewPage
        standards={sampleStandards}
        sources={sampleSources}
        changes={[{ ...sampleChanges[0], reportPath: "reports/draft.html" }]}
        reports={[sampleReport]}
        importReport={sampleImportReport}
        meta={sampleMeta}
        knowledge={[]}
        newsfeed={[]}
      />
    </MemoryRouter>,
  );
  const headlines = screen.getByRole("region", { name: "变化报告头条轮播" });
  expect(within(headlines).queryByText(/已完成审核稿/)).not.toBeInTheDocument();
  expect(within(headlines).getByText("待人工复核")).toBeInTheDocument();
});

it("keeps superseded report headlines visibly replaced rather than awaiting review", () => {
  const headlines = renderHeadlines([
    {
      ...sampleChanges[0],
      reviewStatus: "superseded",
      reportPath: "reports/archived.html",
    },
  ]);
  expect(within(headlines).queryByText("待人工复核")).not.toBeInTheDocument();
  expect(within(headlines).getByText("已被替代")).toBeInTheDocument();
});

it("distinguishes an approved report from its unassessed engineering impact", () => {
  const headlines = renderHeadlines([
    {
      ...sampleChanges[0],
      reviewStatus: "approved",
      severity: "unassessed",
      reportPath: "reports/approved.html",
    },
  ]);
  expect(within(headlines).getByText("已审核")).toHaveClass("status-positive");
  expect(within(headlines).getByText("影响等级：未评估")).toBeInTheDocument();
  expect(
    within(headlines).queryByText("未评估", { exact: true }),
  ).not.toBeInTheDocument();
});

it("discloses partial official backup coverage and links its checked source", () => {
  const backupUrl =
    "https://treaties.un.org/Pages/Treaties.aspx?id=11&subid=B&lang=_en&clang=_en";
  render(
    <MemoryRouter>
      <OverviewPage
        standards={sampleStandards}
        sources={sampleSources}
        changes={sampleChanges}
        reports={[sampleReport]}
        importReport={sampleImportReport}
        knowledge={[]}
        newsfeed={[]}
        meta={{
          ...sampleMeta,
          sourceHealth: [
            {
              sourceId: sampleSources[0].id,
              status: "partial",
              checkedAt: "2026-12-17T08:03:07.790Z",
              error: "UNECE HTTP 403；已读取官方登记目录，技术原文覆盖有限。",
              retrievalUrls: [backupUrl],
            },
          ],
        }}
      />
    </MemoryRouter>,
  );
  const health = screen.getByRole("region", { name: "信源健康" });
  expect(within(health).getByText("官方备用")).toHaveClass("status-warning");
  expect(
    within(health).getByText("检查于 2026/12/17 16:03"),
  ).toBeInTheDocument();
  fireEvent.click(within(health).getByText("来源说明"));
  expect(
    within(health).getByRole("link", { name: "打开官方备用目录" }),
  ).toHaveAttribute("href", backupUrl);
});

it("pauses automatic headlines while hovered and resumes when the pointer leaves", () => {
  vi.useFakeTimers();
  const headlines = renderHeadlines();
  fireEvent.mouseEnter(headlines);
  act(() => vi.advanceTimersByTime(6000));
  expect(
    within(headlines).getByRole("heading", { name: sampleChanges[0].title }),
  ).toBeInTheDocument();
  fireEvent.mouseLeave(headlines);
  act(() => vi.advanceTimersByTime(5000));
  expect(
    within(headlines).getByRole("heading", { name: sampleChanges[1].title }),
  ).toBeInTheDocument();
});

it("lets readers pause automatic headlines explicitly", () => {
  vi.useFakeTimers();
  const headlines = renderHeadlines();
  fireEvent.click(
    within(headlines).getByRole("button", { name: "暂停自动切换" }),
  );
  act(() => vi.advanceTimersByTime(15000));
  expect(
    within(headlines).getByRole("heading", { name: sampleChanges[0].title }),
  ).toBeInTheDocument();
  fireEvent.click(
    within(headlines).getByRole("button", { name: "继续自动切换" }),
  );
  act(() => vi.advanceTimersByTime(5000));
  expect(
    within(headlines).getByRole("heading", { name: sampleChanges[1].title }),
  ).toBeInTheDocument();
});

it("keeps a focused headline still until keyboard focus leaves the carousel", () => {
  vi.useFakeTimers();
  const headlines = renderHeadlines();
  fireEvent.focusIn(within(headlines).getByRole("link", { name: "阅读本条" }));
  act(() => vi.advanceTimersByTime(6000));
  expect(
    within(headlines).getByRole("heading", { name: sampleChanges[0].title }),
  ).toBeInTheDocument();
});

it("lets touch readers swipe to the next headline", () => {
  const headlines = renderHeadlines();
  fireEvent.touchStart(headlines, { touches: [{ clientX: 260 }] });
  fireEvent.touchEnd(headlines, { changedTouches: [{ clientX: 100 }] });
  expect(
    within(headlines).getByRole("heading", { name: sampleChanges[1].title }),
  ).toBeInTheDocument();
});

it("honors reduced motion while keeping manual headline navigation available", () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  const headlines = renderHeadlines();
  act(() => vi.advanceTimersByTime(15000));
  expect(
    within(headlines).getByRole("heading", { name: sampleChanges[0].title }),
  ).toBeInTheDocument();
  fireEvent.click(
    within(headlines).getByRole("button", { name: "下一条变化报告" }),
  );
  expect(
    within(headlines).getByRole("heading", { name: sampleChanges[1].title }),
  ).toBeInTheDocument();
});

it("renders metrics, source health, and the latest change", () => {
  render(
    <MemoryRouter>
      <OverviewPage
        standards={sampleStandards}
        sources={sampleSources}
        changes={sampleChanges}
        reports={[sampleReport]}
        importReport={sampleImportReport}
        meta={sampleMeta}
        knowledge={[]}
        newsfeed={[]}
      />
    </MemoryRouter>,
  );

  expect(screen.getByText("标准记录")).toBeInTheDocument();
  expect(screen.getAllByText("待审核").length).toBeGreaterThan(0);
  expect(screen.getAllByText("UN R17 头枕要求更新观察").length).toBeGreaterThan(
    0,
  );
  expect(screen.getByText(/监控数据已载入/)).toBeInTheDocument();
});

it("shows one active change headline and clickable dots for up to five items", () => {
  const changes = Array.from({ length: 5 }, (_, index) => ({
    ...sampleChanges[0],
    id: `change-${index}`,
    title: `变化报告 ${index + 1}`,
    detectedAt: `2026-11-0${index + 1}T00:00:00.000Z`,
  }));
  const { container } = render(
    <MemoryRouter>
      <OverviewPage
        standards={sampleStandards}
        sources={sampleSources}
        changes={changes}
        reports={[]}
        importReport={sampleImportReport}
        meta={sampleMeta}
        knowledge={[]}
        newsfeed={[]}
      />
    </MemoryRouter>,
  );

  expect(container.querySelectorAll(".hero-carousel")).toHaveLength(1);
  expect(container.querySelectorAll(".hero-carousel-dots button")).toHaveLength(
    5,
  );
  const heading =
    within(container)
      .getAllByRole("heading")
      .find((item) => /^变化报告 [1-5]$/.test(item.textContent ?? ""))
      ?.textContent ?? "";
  expect(/^变化报告 [1-5]$/.test(heading)).toBe(true);
});

it("shows the report with the newest generatedAt in the review desk", () => {
  const olderReport = {
    ...sampleReport,
    id: "report-older",
    title: "旧审核稿",
    generatedAt: "2026-11-10T00:00:00.000Z",
  };
  const newestReport = {
    ...sampleReport,
    id: "report-gb-15083",
    title: "GB 15083 最新审核稿",
    generatedAt: "2026-11-11T00:00:00.000Z",
  };

  render(
    <MemoryRouter>
      <OverviewPage
        standards={sampleStandards}
        sources={sampleSources}
        changes={sampleChanges}
        reports={[olderReport, newestReport]}
        importReport={sampleImportReport}
        meta={sampleMeta}
        knowledge={[]}
        newsfeed={[]}
      />
    </MemoryRouter>,
  );

  expect(screen.getByText("GB 15083 最新审核稿")).toBeInTheDocument();
  expect(screen.queryByText("旧审核稿")).not.toBeInTheDocument();
});

it("links approved overview headlines to the completed report", () => {
  const approvedChange = {
    ...sampleChanges[0],
    id: "change-approved-report",
    title: "Approved report headline",
    reviewStatus: "approved" as const,
    reportPath: "reports/approved-report.html",
  };

  const { container } = render(
    <MemoryRouter>
      <OverviewPage
        standards={sampleStandards}
        sources={sampleSources}
        changes={[approvedChange]}
        reports={[sampleReport]}
        importReport={sampleImportReport}
        meta={sampleMeta}
        knowledge={[]}
        newsfeed={[]}
      />
    </MemoryRouter>,
  );

  for (const link of within(container).getAllByRole("link", {
    name: "Approved report headline",
  })) {
    expect(link).toHaveAttribute("href", "/reports/approved-report.html");
  }
  expect(
    within(container).getByRole("link", { name: "阅读本条" }),
  ).toHaveAttribute("href", "/reports/approved-report.html");
});

it("prioritizes the latest completed report in overview headlines", () => {
  const completedChange = {
    ...sampleChanges[0],
    id: "change-completed-report",
    title: "Completed report headline",
    detectedAt: "2026-11-01T00:00:00.000Z",
    reviewStatus: "approved" as const,
    reportPath: "reports/completed-report.html",
  };
  const newerDraft = {
    ...sampleChanges[1],
    id: "change-newer-draft",
    title: "Newer draft headline",
    detectedAt: "2026-11-10T00:00:00.000Z",
    reviewStatus: "draft" as const,
    reportPath: undefined,
  };
  const completedReport = {
    ...sampleReport,
    id: "report-completed",
    changeIds: [completedChange.id],
    generatedAt: "2026-11-11T00:00:00.000Z",
    reviewStatus: "approved" as const,
  };

  const { container } = render(
    <MemoryRouter>
      <OverviewPage
        standards={sampleStandards}
        sources={sampleSources}
        changes={[newerDraft, completedChange]}
        reports={[completedReport]}
        importReport={sampleImportReport}
        meta={sampleMeta}
        knowledge={[]}
        newsfeed={[]}
      />
    </MemoryRouter>,
  );

  expect(
    within(
      within(container).getByRole("region", { name: "变化报告头条轮播" }),
    ).getByRole("heading", { name: "Completed report headline" }),
  ).toBeInTheDocument();
  expect(container.querySelector(".hero-carousel-title")).toHaveAttribute(
    "href",
    "/reports/completed-report.html",
  );
});
