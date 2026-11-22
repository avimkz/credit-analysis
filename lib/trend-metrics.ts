import type { ScoredReport } from "./analysis";
import type { TrendMetric } from "@/components/trend-explorer";

/** Metrics offered in the trend explorer, with their scorecard bands attached. */
export function trendMetrics(report: ScoredReport): TrendMetric[] {
  const { ratios } = report;
  const bandFor = (key: string) => {
    for (const pillar of report.assessment.pillars) {
      const m = pillar.metrics.find((x) => x.key === key);
      if (!m) continue;
      // Two rules only: the investment-grade-ish anchor and the weak anchor.
      return [
        { value: m.thresholds[2], label: "A band" },
        { value: m.thresholds[4], label: "BB band" },
      ];
    }
    return [];
  };

  return [
    {
      key: "debtToEbitda",
      label: "Leverage",
      kind: "x",
      values: ratios.map((r) => r.debtToEbitda),
      references: bandFor("debtToEbitda"),
    },
    {
      key: "ebitdaToInterest",
      label: "Coverage",
      kind: "x",
      values: ratios.map((r) => r.ebitdaToInterest),
      references: bandFor("ebitdaToInterest"),
    },
    {
      key: "ebitdaMargin",
      label: "EBITDA margin",
      kind: "percent",
      values: ratios.map((r) => r.ebitdaMargin),
      references: bandFor("ebitdaMargin"),
    },
    {
      key: "fcfToDebt",
      label: "FCF / debt",
      kind: "percent",
      values: ratios.map((r) => r.fcfToDebt),
      references: bandFor("fcfToDebt"),
    },
    {
      key: "currentRatio",
      label: "Current ratio",
      kind: "x",
      values: ratios.map((r) => r.currentRatio),
      references: bandFor("currentRatio"),
    },
    {
      key: "revenue",
      label: "Revenue",
      kind: "currency",
      values: ratios.map((r) => r.revenue),
      references: [],
    },
  ];
}
