import { resetPageCache } from "./adapters/web.js";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type {
  MonitorMeta,
  SourceHealth,
  RegulationChange,
  ReportRecord,
  SourceRecord,
} from "../../src/types/index.js";
import { sourceAdapters } from "./adapters/index.js";
import { createDeepSeekAnalyzer } from "./deepseek.js";
import {
  materializeReport,
  mergeChangeReviewState,
  readJsonFile,
  updateMeta,
  writeJsonFileAtomic,
} from "./pipeline.js";
import { runMonitor } from "./runner.js";
import { readSnapshotState, writeSnapshotState } from "./state.js";

// Push deployments can include a verified retry from another network.
// Never advance a cached entry's timestamps or reuse a failure.
export function reusableOnPush(
  health: SourceHealth | undefined,
  snapshot: { sourceUrl: string; fetchedAt: string } | undefined,
  url: string,
  now: number,
) {
  if (
    !health ||
    !snapshot ||
    snapshot.sourceUrl !== url ||
    !["unchanged", "changed", "partial"].includes(health.status)
  )
    return false;
  return [health.checkedAt, health.lastSuccessAt, snapshot.fetchedAt].every(
    (time) => {
      const age = now - Date.parse(time ?? "");
      return age >= 0 && age < 30 * 60 * 1000;
    },
  );
}
async function main() {
  const sourcesPath = resolve("src/data/sources.json");
  const changesPath = resolve("src/data/changes.json");
  const reportsPath = resolve("src/data/reports.json");
  const metaPath = resolve("src/data/meta.json");
  const snapshotsPath = resolve("monitor/state/snapshots.json");
  const publicDir = resolve("public");
  const attemptedAt = new Date().toISOString();

  const [sources, existingChanges, existingReports, existingMeta, state] =
    await Promise.all([
      readJsonFile<SourceRecord[]>(sourcesPath),
      readJsonFile<RegulationChange[]>(changesPath),
      readJsonFile<ReportRecord[]>(reportsPath),
      readJsonFile<MonitorMeta>(metaPath),
      readSnapshotState(snapshotsPath),
    ]);

  if (!Array.isArray(sources)) {
    throw new Error("sources.json must contain an array");
  }

  const args = process.argv.slice(2);
  const retry = args.length === 1 && args[0] === "--retry-failed";
  if (!retry && args.length && (args.length !== 2 || args[0] !== "--source")) {
    throw new Error(
      "Usage: npm run monitor -- [--source <automated-source-id> | --retry-failed]",
    );
  }
  const push = process.env.GITHUB_EVENT_NAME === "push" && !args.length;
  const selectedSources = args.length
    ? sources.filter(
        (source) =>
          (retry
            ? existingMeta.sourceHealth?.some(
                (h) => h.sourceId === source.id && h.status === "failed",
              )
            : source.id === args[1]) && source.monitoringMode === "automated",
      )
    : push
      ? sources.filter(
          (source) =>
            !reusableOnPush(
              existingMeta.sourceHealth.find((h) => h.sourceId === source.id),
              state.snapshots[source.id],
              source.url,
              Date.parse(attemptedAt),
            ),
        )
      : sources;
  if ((retry || push) && !selectedSources.length) {
    console.log("No outstanding checks", { push, retry });
    return;
  }
  if (!selectedSources.length)
    throw new Error(`Unknown automated source: ${args[1]}`);

  resetPageCache();
  const analyzer = createDeepSeekAnalyzer();
  const run = await runMonitor({
    sources: selectedSources,
    adapters: sourceAdapters,
    snapshots: state.snapshots,
    scopeSnapshots: state.scopeSnapshots,
    previousHealth: existingMeta.sourceHealth,
    analyze: async (source, snapshot, diff, now, previous) =>
      analyzer(source, snapshot, diff, now, previous),
    rateLimitMs: 500,
    concurrency: 6,
  });

  if (retry)
    for (const h of run.health) {
      const previous = existingMeta.sourceHealth.find(
        (item) => item.sourceId === h.sourceId,
      );
      if (previous && h.status !== "failed")
        h.error = [
          process.env.GITHUB_ACTIONS ? "自动补抓成功" : "本机补抓成功",
          "上次失败 " + previous.checkedAt + " · " + previous.error,
          h.error,
        ]
          .filter(Boolean)
          .join("\n");
    }
  let changes = existingChanges;
  let reports = existingReports;
  const existingById = new Map(changes.map((change) => [change.id, change]));
  const generated: Array<{
    id: string;
    title: string;
    reportPath?: string;
  }> = [];

  for (const candidate of run.changes) {
    const merged = mergeChangeReviewState(
      existingById.get(candidate.id),
      candidate,
    );
    const reportResult = await materializeReport({
      change: merged,
      reports,
      publicDir,
      now: attemptedAt,
    });
    reports = reportResult.reports;
    const finalChange = reportResult.change;
    existingById.set(finalChange.id, finalChange);
    changes = [...existingById.values()];
    generated.push({
      id: finalChange.id,
      title: finalChange.title,
      reportPath: finalChange.reportPath,
    });
  }

  const successful =
    run.health.length === 0 ||
    run.health.some((item) => item.status !== "failed");
  const meta = updateMeta({
    meta: existingMeta,
    health: run.health,
    attemptedAt,
    success: successful,
    model: process.env.DEEPSEEK_MODEL ?? existingMeta.model ?? "deepseek-chat",
  });

  await Promise.all([
    writeSnapshotState(snapshotsPath, {
      version: 1,
      snapshots: run.snapshots,
      scopeSnapshots: run.scopeSnapshots,
    }),
    writeJsonFileAtomic(changesPath, changes),
    writeJsonFileAtomic(
      reportsPath,
      [...reports].sort((a, b) => b.generatedAt.localeCompare(a.generatedAt)),
    ),
    writeJsonFileAtomic(metaPath, meta),
  ]);

  console.log(
    JSON.stringify(
      {
        checkedAt: attemptedAt,
        sources: {
          automated: selectedSources.filter(
            (source) => source.monitoringMode === "automated",
          ).length,
          unchanged: run.health.filter((item) => item.status === "unchanged")
            .length,
          changed: run.health.filter((item) => item.status === "changed")
            .length,
          partial: run.health.filter((item) => item.status === "partial")
            .length,
          failed: run.health.filter((item) => item.status === "failed").length,
          skipped: run.health.filter((item) => item.status === "skipped")
            .length,
        },
        generated,
        deepSeekKeyConfigured: Boolean(process.env.DEEPSEEK_API_KEY),
      },
      null,
      2,
    ),
  );
}

const entry = process.argv[1]
  ? pathToFileURL(resolve(process.argv[1])).href
  : "";

if (import.meta.url === entry) {
  main().catch((error) => {
    console.error("MONITOR_FAILED", error);
    process.exitCode = 1;
  });
}
