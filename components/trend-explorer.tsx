"use client";

import { useState } from "react";
import { LineChart } from "./charts";
import { formatByKind } from "@/lib/format";

export interface TrendMetric {
  key: string;
  label: string;
  kind: "x" | "percent" | "currency";
  values: (number | null)[];
  /** Threshold lines from the scorecard, so the chart shows what it is judged against. */
  references: { value: number; label: string }[];
}

/**
 * One metric at a time, chosen by the analyst. Showing six ratios at once
 * would need six scales, and a shared axis across them would be meaningless.
 */
export function TrendExplorer({
  metrics,
  labels,
}: {
  metrics: TrendMetric[];
  labels: string[];
}) {
  const [active, setActive] = useState(metrics[0]?.key ?? "");
  const metric = metrics.find((m) => m.key === active) ?? metrics[0];

  if (!metric) return null;

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-3">
        <div>
          <h2 className="text-ink text-xl font-semibold tracking-[-0.01em]">Trend</h2>
          <p className="text-muted mt-1 text-sm">
            Grey rules mark the scorecard bands this metric is graded against.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Choose a metric to plot"
          className="border-line flex flex-wrap gap-0 overflow-hidden rounded-md border"
        >
          {metrics.map((m) => {
            const on = m.key === metric.key;
            return (
              <button
                key={m.key}
                role="tab"
                aria-selected={on}
                type="button"
                onClick={() => setActive(m.key)}
                className="px-3 py-1.5 text-[13px] whitespace-nowrap"
                style={{
                  background: on ? "var(--s1)" : "transparent",
                  color: on ? "#ffffff" : "var(--ink-2)",
                  fontWeight: on ? 600 : 400,
                }}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-6">
        <h3 className="text-ink text-[15px] font-medium">{metric.label}</h3>
        <div className="mt-2">
          <LineChart
            values={metric.values}
            labels={labels}
            format={(v) => formatByKind(v, metric.kind)}
            references={metric.references}
            title={metric.label}
            height={210}
          />
        </div>
        <p className="text-muted mt-2 text-xs">
          Full figures for every year are in the ratio history table below.
        </p>
      </div>
    </div>
  );
}
