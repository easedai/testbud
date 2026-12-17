/**
 * The pure half of an eval's scoring: per-run metric rows aggregated into an
 * arm's mean / sample std / se / pass^k, and per-run usage into its cost,
 * latency and token totals. No I/O and no harness — the run pipeline in
 * `src/eval.ts` calls these once its trials are in.
 */
import type { ArmUsage, MetricStat } from "./eval-report.js";
import type { RunUsage } from "./eval-driver.js";
import { totalReported } from "./reported.js";

/**
 * What one eval trial measured: a named number or pass/fail flag per metric.
 * Numbers are averaged across trials and booleans become a fraction-true rate
 * in the arm's report.
 *
 * @deprecated Part of the older eval shape; the cases/task/score/report form's report is what its `report` aggregator builds (`abTest` returns `AbReport`).
 * Removed in the major that removes the older eval shape.
 * @public
 */
export type Metrics = Record<string, number | boolean>;

/** Coerce a metric value to a number (booleans → 0/1), or null if absent. */
function numeric(v: number | boolean | undefined): number | null {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  return null;
}

/** Aggregate per-run metrics: mean for numbers, fraction-true (0..1) for booleans. */
export function aggregate(rows: readonly Metrics[]): Record<string, number> {
  const stats = aggregateStats(rows);
  const out: Record<string, number> = {};
  for (const [k, s] of Object.entries(stats)) out[k] = s.mean;
  return out;
}

/**
 * Aggregate per-run metrics with spread: mean, sample std, standard error, and
 * n. The se/std let you judge whether an A/B gap between arms is real or noise —
 * a difference smaller than the combined se is not yet significant.
 */
export function aggregateStats(
  rows: readonly Metrics[],
): Record<string, MetricStat> {
  const keys = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r)) keys.add(k);
  const out: Record<string, MetricStat> = {};
  for (const k of keys) {
    out[k] = statOf(
      rows.map((r) => numeric(r[k])).filter((v): v is number => v !== null),
    );
  }
  return out;
}

/** One metric's {@link MetricStat} from the values its trials reported. */
function statOf(values: readonly number[]): MetricStat {
  const n = values.length;
  const mean = n > 0 ? values.reduce((a, b) => a + b, 0) / n : 0;
  const std =
    n > 1
      ? Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1))
      : 0;
  const passK = n > 0 && values.every((v) => v > 0) ? 1 : 0;
  // Recorded from the observations, never inferred from mean and spread: a
  // sample like [-0.6, 0.4, 0.4, 0.4, 0.4] has the moments of 1 success in 5.
  const binary = n > 0 && values.every((v) => v === 0 || v === 1);
  return {
    mean,
    std,
    se: n > 0 ? std / Math.sqrt(n) : 0,
    n,
    passK,
    ...(binary ? { successes: values.filter((v) => v === 1).length } : {}),
  };
}

/**
 * Aggregate per-run usage into an arm's totals and means. A total sums the runs
 * that REPORTED the value and the matching `…UnreportedRuns` counts the rest,
 * so a total is a floor whenever that count is above 0. The means keep the
 * report's old shape: a mean over no value reads 0, and the count says why.
 */
export function aggregateUsage(usages: readonly RunUsage[]): ArmUsage {
  const cost = totalReported(
    usages.map((u) => u.costUsd),
    (v) => v,
  );
  const tokens = usages.map((u) => u.tokens);
  const cache = usages.map((u) => u.cacheTokens);
  const costRuns = usages.length - cost.unreported;
  const duration = usages.reduce((a, u) => a + u.durationMs, 0);
  return {
    totalCostUsd: cost.total,
    meanCostUsd: costRuns > 0 ? cost.total / costRuns : 0,
    costUnreportedRuns: cost.unreported,
    meanDurationMs: usages.length > 0 ? duration / usages.length : 0,
    totalInputTokens: totalReported(tokens, (t) => t.input).total,
    totalOutputTokens: totalReported(tokens, (t) => t.output).total,
    tokensUnreportedRuns: totalReported(tokens, (t) => t.input).unreported,
    totalCacheCreationTokens: totalReported(cache, (c) => c.creation).total,
    totalCacheReadTokens: totalReported(cache, (c) => c.read).total,
  };
}
