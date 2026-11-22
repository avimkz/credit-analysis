import { Fragment } from "react";
import type { CreditReport, ScoredReport } from "@/lib/analysis";
import type { Flag, FlagSeverity, PillarScore } from "@/lib/credit/scorecard";
import { Sparkline, ScoreMeter } from "./charts";
import { compactDate, formatByKind, money, multiple, percent, DASH } from "@/lib/format";

/* ------------------------------------------------------------- severity */

export type Severity = FlagSeverity | "neutral";

/** Band edges track the grade scale: 70 is the investment-grade floor. */
export function severityForScore(score: number | null): Severity {
  if (score === null) return "neutral";
  if (score >= 70) return "good";
  if (score >= 59) return "warning";
  if (score >= 46) return "serious";
  return "critical";
}

const SEVERITY_LABEL: Record<Severity, string> = {
  good: "Satisfactory",
  warning: "Monitor",
  serious: "Weak",
  critical: "Critical",
  neutral: "Not scored",
};

/** Status colour never carries meaning alone; every use pairs it with a glyph. */
function SeverityGlyph({ severity }: { severity: Severity }) {
  const color = severity === "neutral" ? "var(--muted)" : `var(--${severity})`;
  if (severity === "good") {
    return (
      <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true">
        <path
          d="M2.5 7.5l3 3 6-6.5"
          fill="none"
          stroke={color}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (severity === "critical") {
    return (
      <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true">
        <circle cx={7} cy={7} r={6} fill="none" stroke={color} strokeWidth={2} />
        <path d="M4.6 4.6l4.8 4.8M9.4 4.6l-4.8 4.8" stroke={color} strokeWidth={2} strokeLinecap="round" />
      </svg>
    );
  }
  if (severity === "neutral") {
    return (
      <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true">
        <line x1={3} y1={7} x2={11} y2={7} stroke={color} strokeWidth={2} strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true">
      <path d="M7 1.8l5.6 10H1.4z" fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round" />
      <path d="M7 5.6v2.8" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
      <circle cx={7} cy={10.3} r={0.9} fill={color} />
    </svg>
  );
}

/* ---------------------------------------------------------------- stamp */

/**
 * The determination block: the hero of the page.
 *
 * A grade is a claim, so the uncertainty behind it sits in the same block —
 * the notch applied, and how much of the scorecard had data behind it.
 */
export function DeterminationStamp({ report }: { report: ScoredReport }) {
  const { assessment } = report;
  const { grade } = assessment;
  const notch = assessment.totalNotch;

  return (
    <div
      className="stamp-in flex flex-col justify-between p-6 sm:p-7"
      style={{
        background: "var(--stamp)",
        border: "1px solid var(--stamp-edge)",
        borderRadius: 2,
        color: "var(--stamp-ink)",
      }}
    >
      <div>
        <p style={{ color: "var(--stamp-ink-2)" }} className="text-xs font-medium">
          {assessment.graded ? "Indicative grade" : "Not graded"}
        </p>

        {!assessment.graded ? (
          <>
            <p className="mt-1 text-[2.25rem] leading-[1.05] font-semibold tracking-[-0.02em]">
              {assessment.noGradeHeading}
            </p>
            <p className="mt-2.5 text-sm leading-snug" style={{ color: "var(--stamp-ink-2)" }}>
              {assessment.noGradeReason}
            </p>
          </>
        ) : (
          <>
            <p className="mt-1 text-[4rem] leading-none font-semibold tracking-[-0.03em]">
              {grade.grade}
            </p>
            <p className="mt-2 text-sm" style={{ color: "var(--stamp-ink-2)" }}>
              {grade.investmentGrade ? "Investment grade" : "Sub-investment grade"}
            </p>
          </>
        )}
      </div>

      <dl className="mt-7 space-y-2.5 text-sm">
        <div className="flex items-baseline justify-between gap-4">
          <dt style={{ color: "var(--stamp-ink-2)" }}>Scorecard</dt>
          {/* A composite built by re-weighting around a missing pillar reads
              as a grade equivalent, which is the thing being withheld. */}
          <dd className="tnum font-semibold">
            {!assessment.graded ? (
              DASH
            ) : (
              <>
                {assessment.adjustedScore.toFixed(0)}
                <span className="font-normal" style={{ color: "var(--stamp-ink-2)" }}>
                  /100
                </span>
              </>
            )}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <dt style={{ color: "var(--stamp-ink-2)" }}>Indicative 1-yr PD</dt>
          <dd className="tnum font-semibold">
            {assessment.graded
              ? percent(grade.pd, grade.pd < 0.01 ? 2 : 1)
              : DASH}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <dt style={{ color: "var(--stamp-ink-2)" }}>Flag notch</dt>
          <dd className="tnum font-semibold">
            {notch === 0 ? "none" : `${notch > 0 ? "+" : ""}${notch}`}
          </dd>
        </div>
        {assessment.businessRiskNotch !== 0 && (
          <div className="flex items-baseline justify-between gap-4">
            <dt style={{ color: "var(--stamp-ink-2)" }}>Business risk</dt>
            <dd className="tnum font-semibold">
              {assessment.businessRiskNotch > 0 ? "+" : ""}
              {assessment.businessRiskNotch}
            </dd>
          </div>
        )}
        <div className="flex items-baseline justify-between gap-4">
          <dt style={{ color: "var(--stamp-ink-2)" }}>Calibration</dt>
          <dd className="text-right font-semibold">{assessment.sector.label}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <dt style={{ color: "var(--stamp-ink-2)" }}>Data coverage</dt>
          <dd className="tnum font-semibold">{percent(assessment.dataCoverage, 0)}</dd>
        </div>
      </dl>

      <p
        className="mt-6 border-t pt-4 text-[13px] leading-snug"
        style={{ borderColor: "var(--stamp-edge)", color: "var(--stamp-ink-2)" }}
      >
        {assessment.graded
          ? grade.summary
          : "The pillar scores below still hold for whatever did resolve. Treat them as partial evidence, not a rating."}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------ stat tiles */

export function HeadlineFigures({ report }: { report: ScoredReport }) {
  const { ratios, periods } = report;
  const latest = ratios[ratios.length - 1];
  const labels = ratios.map((r) => r.label);
  const missing = report.source === "upload" ? "mapped" : "tagged";

  const tiles: {
    label: string;
    value: string;
    series: (number | null)[];
    kind: "x" | "percent" | "currency";
    footnote: string;
  }[] = [
    {
      label: "Revenue",
      value: money(latest.revenue),
      series: ratios.map((r) => r.revenue),
      kind: "currency",
      footnote: latest.label,
    },
    {
      label: "Total debt / EBITDA",
      value: multiple(latest.debtToEbitda),
      series: ratios.map((r) => r.debtToEbitda),
      kind: "x",
      footnote:
        periods[periods.length - 1].totalDebt !== null
          ? `${money(periods[periods.length - 1].totalDebt)} debt`
          : `debt not ${missing}`,
    },
    {
      label: "EBITDA / interest",
      value: multiple(latest.ebitdaToInterest),
      series: ratios.map((r) => r.ebitdaToInterest),
      kind: "x",
      footnote:
        latest.ebitdaToInterest === null
          ? `no interest expense ${missing}`
          : "cover on operating earnings",
    },
    {
      label: "Free cash flow margin",
      value: percent(latest.fcfMargin),
      series: ratios.map((r) => r.fcfMargin),
      kind: "percent",
      footnote:
        periods[periods.length - 1].freeCashFlow !== null
          ? `${money(periods[periods.length - 1].freeCashFlow)} generated`
          : `cash flow not ${missing}`,
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-x-8 gap-y-7 lg:grid-cols-4">
      {tiles.map((t) => (
        <div key={t.label}>
          <p className="text-ink-2 text-[13px]">{t.label}</p>
          <p className="text-ink mt-1 text-[1.75rem] leading-none font-semibold tracking-[-0.02em]">
            {t.value}
          </p>
          <p className="text-muted mt-1.5 text-xs">{t.footnote}</p>
          <div className="mt-2.5">
            <Sparkline
              values={t.series}
              labels={labels}
              kind={t.kind}
              title={t.label}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------- scorecard */

function PillarRow({ pillar }: { pillar: PillarScore }) {
  // Band off the same rounded figure the badge prints, so a pillar shown as
  // 59 is never labelled with the band that 58.6 falls into.
  const shown = pillar.score === null ? null : Math.round(pillar.score);
  const severity = severityForScore(shown);

  return (
    <div className="border-line border-t py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex items-baseline gap-2.5">
          <h3 className="text-ink text-[15px] font-semibold">{pillar.label}</h3>
          <span className="text-muted tnum text-xs">
            {percent(pillar.weight, 0)} of scorecard
          </span>
        </div>
        <div className="flex items-center gap-2">
          <SeverityGlyph severity={severity} />
          <span className="text-ink-2 text-xs">{SEVERITY_LABEL[severity]}</span>
          <span className="tnum text-ink ml-1 text-[15px] font-semibold">
            {shown === null ? DASH : shown}
          </span>
        </div>
      </div>

      <p className="text-ink-2 mt-1 text-sm">{pillar.blurb}</p>

      <div className="mt-3 max-w-md">
        <ScoreMeter score={shown} severity={severity} />
      </div>

      <table className="mt-4 w-full text-sm">
        <caption className="sr-only">{pillar.label} component metrics</caption>
        <thead>
          <tr className="text-muted text-left text-xs">
            <th scope="col" className="pb-1.5 font-medium">
              Metric
            </th>
            <th scope="col" className="pb-1.5 text-right font-medium">
              {pillar.metrics[0] ? "Latest" : ""}
            </th>
            <th scope="col" className="pb-1.5 text-right font-medium">
              Score
            </th>
            <th scope="col" className="pb-1.5 text-right font-medium">
              Weight
            </th>
          </tr>
        </thead>
        <tbody>
          {pillar.metrics.map((m) => {
            const metricShown = m.score === null ? null : Math.round(m.score);
            const sev = severityForScore(metricShown);
            return (
              <tr key={m.key} className="border-line border-t align-top">
                <th scope="row" className="py-2 pr-4 text-left font-normal">
                  <span className="text-ink">{m.label}</span>
                  {m.sectorAdjusted && (
                    <span
                      className="text-ink-2 ml-2 rounded px-1.5 py-0.5 text-[11px] align-middle"
                      style={{ background: "color-mix(in oklab, var(--s1) 14%, var(--surface))" }}
                    >
                      rebased
                    </span>
                  )}
                  <span className="text-muted mt-0.5 block max-w-sm text-xs leading-snug">
                    {m.note}
                  </span>
                </th>
                <td className="tnum text-ink py-2 text-right whitespace-nowrap">
                  {formatByKind(m.value, m.format)}
                  {m.direction !== 0 && (
                    <span
                      className="text-muted ml-1.5 text-xs"
                      title={m.direction === 1 ? "Improving" : "Deteriorating"}
                      aria-label={m.direction === 1 ? "Improving" : "Deteriorating"}
                    >
                      {m.direction === 1 ? "↑" : "↓"}
                    </span>
                  )}
                </td>
                <td className="tnum py-2 text-right whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5">
                    <SeverityGlyph severity={sev} />
                    <span className="text-ink">{metricShown ?? DASH}</span>
                  </span>
                </td>
                <td className="tnum text-ink-2 py-2 text-right">
                  {percent(m.weight, 0)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function ScorecardView({ report }: { report: ScoredReport }) {
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-ink text-xl font-semibold tracking-[-0.01em]">Scorecard</h2>
        {!report.assessment.graded ? (
          <p className="text-ink-2 max-w-md text-sm">
            No composite is published. The pillar scores below cover only the
            lines that resolved.
          </p>
        ) : (
        <p className="text-ink-2 max-w-md text-sm">
          Financial profile{" "}
          <span className="tnum text-ink font-semibold">
            {report.assessment.financialScore.toFixed(0)}
          </span>
          {report.assessment.totalNotch !== 0 && (
            <>
              , flags{" "}
              <span className="tnum text-ink font-semibold">
                {report.assessment.totalNotch > 0 ? "+" : ""}
                {report.assessment.totalNotch}
              </span>
            </>
          )}
          {report.assessment.businessRiskNotch !== 0 && (
            <>
              , business risk{" "}
              <span className="tnum text-ink font-semibold">
                {report.assessment.businessRiskNotch > 0 ? "+" : ""}
                {report.assessment.businessRiskNotch}
              </span>
            </>
          )}
          {report.assessment.totalNotch === 0 &&
            report.assessment.businessRiskNotch === 0 &&
            ", no adjustments"}
          , giving{" "}
          <span className="tnum text-ink font-semibold">
            {report.assessment.adjustedScore.toFixed(0)}
          </span>
        </p>
        )}
      </div>
      <CalibrationNote report={report} />

      <div className="mt-2">
        {report.assessment.pillars.map((p) => (
          <PillarRow key={p.id} pillar={p} />
        ))}
      </div>
    </div>
  );
}

/**
 * The thresholds a borrower is judged against are a modelling choice, so
 * they are stated rather than applied silently. An analyst who disagrees
 * with the classification needs to see it to disagree with it.
 */
function CalibrationNote({ report }: { report: ScoredReport }) {
  const { sector, businessRiskNotch } = report.assessment;
  const rebased = report.assessment.pillars.flatMap((p) =>
    p.metrics.filter((m) => m.sectorAdjusted).map((m) => m.label),
  );

  const generalist = sector.applicability === "generalist";

  return (
    <div
      className="mt-5 rounded-md p-4"
      style={{ background: "color-mix(in oklab, var(--s1) 7%, var(--surface))" }}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-ink text-sm font-semibold">
          Calibration: {sector.label}
        </h3>
        <p className="text-muted text-xs">
          {generalist
            ? "Default thresholds"
            : `${rebased.length} metric${rebased.length === 1 ? "" : "s"} rebased from the generalist set`}
        </p>
      </div>

      <p className="text-ink-2 mt-1.5 max-w-3xl text-sm leading-snug">
        {sector.rationale}
      </p>

      {businessRiskNotch !== 0 && (
        <p className="text-ink-2 mt-2 max-w-3xl text-sm leading-snug">
          A business-risk adjustment of {businessRiskNotch > 0 ? "+" : ""}
          {businessRiskNotch} is applied for revenue stability the ratios cannot
          measure. This scorecard computes a financial risk profile only, and two
          borrowers with identical ratios are not identical credits when one has a
          regulated monopoly and the other sells into a commodity market.
        </p>
      )}

      {rebased.length > 0 && (
        <p className="text-muted mt-2 max-w-3xl text-xs leading-snug">
          Rebased: {rebased.join(", ")}. Each is marked in the tables below with
          the reason. If this borrower is misclassified
          {report.source === "upload" ? " by the sector chosen at upload" : " by its SIC code"},
          these thresholds are the wrong ones and the grade moves.
        </p>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- flags */

const SEVERITY_ORDER: Record<FlagSeverity, number> = {
  critical: 0,
  serious: 1,
  warning: 2,
  good: 3,
};

export function FlagList({ flags }: { flags: Flag[] }) {
  if (flags.length === 0) {
    return (
      <p className="text-ink-2 text-sm">
        No scorecard flags triggered. The grade rests on the ratio profile alone.
      </p>
    );
  }

  const sorted = [...flags].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
  );

  return (
    <ul className="space-y-0">
      {sorted.map((f) => (
        <li key={f.title} className="border-line flex gap-3 border-t py-4">
          <span className="mt-0.5 shrink-0">
            <SeverityGlyph severity={f.severity} />
          </span>
          <div>
            <p className="text-ink text-[15px] font-medium">
              {f.title}
              {f.notch !== 0 ? (
                <span className="text-muted tnum ml-2 text-xs font-normal">
                  {f.notch > 0 ? "+" : ""}
                  {f.notch} to score
                </span>
              ) : (
                <span className="text-muted ml-2 text-xs font-normal">
                  no score effect
                </span>
              )}
            </p>
            <p className="text-ink-2 mt-0.5 max-w-2xl text-sm leading-snug">{f.detail}</p>
            {f.sectorNeutralized && (
              <p className="text-muted mt-1 max-w-2xl text-xs leading-snug">
                {f.sectorNeutralized}
              </p>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

/* ---------------------------------------------------------- written view */

export function WrittenView({ report }: { report: ScoredReport }) {
  const { commentary } = report;
  return (
    <div>
      <h2 className="text-ink text-xl font-semibold tracking-[-0.01em]">
        The written view
      </h2>
      <p className="text-muted mt-1 text-sm">
        Generated from the computed ratios. Every sentence traces to a figure above.
      </p>

      <div className="prose-credit text-ink mt-5">
        <p>{commentary.profile}</p>
      </div>

      <div className="mt-8 grid gap-10 lg:grid-cols-2">
        <div>
          <h3 className="text-ink text-sm font-semibold">Credit strengths</h3>
          {commentary.strengths.length === 0 ? (
            <p className="text-ink-2 mt-2 text-sm">
              Nothing in the ratio profile stands out as a strength.
            </p>
          ) : (
            <ul className="mt-2 space-y-2">
              {commentary.strengths.map((s) => (
                <li key={s} className="text-ink-2 flex gap-2.5 text-sm leading-snug">
                  <span className="mt-0.5 shrink-0">
                    <SeverityGlyph severity="good" />
                  </span>
                  <span>{s}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <h3 className="text-ink text-sm font-semibold">Credit concerns</h3>
          {commentary.concerns.length === 0 ? (
            <p className="text-ink-2 mt-2 text-sm">
              No concerns triggered at the thresholds in use.
            </p>
          ) : (
            <ul className="mt-2 space-y-2">
              {commentary.concerns.map((c) => (
                <li key={c} className="text-ink-2 flex gap-2.5 text-sm leading-snug">
                  <span className="mt-0.5 shrink-0">
                    <SeverityGlyph severity="serious" />
                  </span>
                  <span>{c}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="mt-9">
        <h3 className="text-ink text-sm font-semibold">Go read these before deciding</h3>
        <p className="text-ink-2 mt-1 max-w-2xl text-sm">
          The scorecard sees tagged financial statements. These are the things that
          change a credit view and are not in them.
        </p>
        <ol className="mt-3 space-y-2.5">
          {commentary.diligence.map((d, i) => (
            <li key={d} className="flex gap-3 text-sm leading-snug">
              <span className="tnum text-muted shrink-0">{i + 1}</span>
              <span className="text-ink-2 max-w-2xl">{d}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- ratio table */

interface Row {
  label: string;
  kind: "x" | "percent" | "currency";
  get: (i: number) => number | null;
  group?: string;
}

/**
 * The full history, and the table view that backs every chart on the page.
 */
export function RatioTable({ report }: { report: ScoredReport }) {
  const { ratios, periods } = report;

  const rows: Row[] = [
    { group: "Income statement", label: "Revenue", kind: "currency", get: (i) => periods[i].revenue },
    { label: "Gross profit", kind: "currency", get: (i) => periods[i].grossProfit },
    { label: "EBITDA", kind: "currency", get: (i) => periods[i].ebitda },
    { label: "EBIT", kind: "currency", get: (i) => periods[i].ebit },
    { label: "Net income", kind: "currency", get: (i) => periods[i].netIncome },
    { label: "Interest expense", kind: "currency", get: (i) => periods[i].interestExpense },

    { group: "Balance sheet", label: "Total assets", kind: "currency", get: (i) => periods[i].totalAssets },
    { label: "Cash and equivalents", kind: "currency", get: (i) => periods[i].cash },
    { label: "Total debt", kind: "currency", get: (i) => periods[i].totalDebt },
    { label: "Net debt", kind: "currency", get: (i) => periods[i].netDebt },
    { label: "Shareholders' equity", kind: "currency", get: (i) => periods[i].equity },
    { label: "Operating lease liability", kind: "currency", get: (i) => periods[i].operatingLeaseLiability },

    { group: "Cash flow", label: "Operating cash flow", kind: "currency", get: (i) => periods[i].cfo },
    { label: "Capital expenditure", kind: "currency", get: (i) => periods[i].capex },
    { label: "Free cash flow", kind: "currency", get: (i) => periods[i].freeCashFlow },

    { group: "Leverage", label: "Total debt / EBITDA", kind: "x", get: (i) => ratios[i].debtToEbitda },
    { label: "Net debt / EBITDA", kind: "x", get: (i) => ratios[i].netDebtToEbitda },
    { label: "Debt / capital", kind: "percent", get: (i) => ratios[i].debtToCapital },
    { label: "Operating cash flow / debt", kind: "percent", get: (i) => ratios[i].cfoToDebt },

    { group: "Coverage", label: "EBITDA / interest", kind: "x", get: (i) => ratios[i].ebitdaToInterest },
    { label: "EBIT / interest", kind: "x", get: (i) => ratios[i].ebitToInterest },
    { label: "(EBITDA − capex) / interest", kind: "x", get: (i) => ratios[i].ebitdaLessCapexToInterest },

    { group: "Liquidity", label: "Current ratio", kind: "x", get: (i) => ratios[i].currentRatio },
    { label: "Quick ratio", kind: "x", get: (i) => ratios[i].quickRatio },
    { label: "Cash / short-term debt", kind: "x", get: (i) => ratios[i].cashToShortTermDebt },

    { group: "Returns", label: "EBITDA margin", kind: "percent", get: (i) => ratios[i].ebitdaMargin },
    { label: "Operating margin", kind: "percent", get: (i) => ratios[i].operatingMargin },
    { label: "Net margin", kind: "percent", get: (i) => ratios[i].netMargin },
    { label: "Return on capital employed", kind: "percent", get: (i) => ratios[i].returnOnCapitalEmployed },
    { label: "Return on equity", kind: "percent", get: (i) => ratios[i].returnOnEquity },
  ];

  return (
    <div>
      <h2 className="text-ink text-xl font-semibold tracking-[-0.01em]">Ratio history</h2>
      <p className="text-muted mt-1 text-sm">
        {report.source === "upload"
          ? "As submitted, oldest year first. A dash means no row was mapped to the figure, not a zero."
          : "As filed, oldest year first. A dash means no candidate XBRL tag carried the figure, not a zero."}
      </p>

      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <caption className="sr-only">
            Financial figures and credit ratios by fiscal year
          </caption>
          <thead>
            <tr className="border-line border-b">
              <th scope="col" className="text-muted py-2 pr-4 text-left text-xs font-medium">
                Fiscal year
              </th>
              {ratios.map((r) => (
                <th
                  key={r.label}
                  scope="col"
                  className="text-ink py-2 pl-4 text-right text-xs font-semibold"
                >
                  {r.label}
                  <span className="text-muted block font-normal">
                    {compactDate(r.end)}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Fragment key={row.label}>
                {row.group && (
                  <tr>
                    <th
                      scope="colgroup"
                      colSpan={ratios.length + 1}
                      className="text-ink-2 border-line border-t pt-4 pb-1 text-left text-xs font-semibold"
                    >
                      {row.group}
                    </th>
                  </tr>
                )}
                <tr className="border-line/60 border-t">
                  <th scope="row" className="text-ink-2 py-1.5 pr-4 text-left font-normal">
                    {row.label}
                  </th>
                  {ratios.map((r, i) => (
                    <td
                      key={r.label}
                      className="tnum text-ink py-1.5 pl-4 text-right whitespace-nowrap"
                    >
                      {formatByKind(row.get(i), row.kind)}
                    </td>
                  ))}
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- sources */

export function SourcesPanel({ report }: { report: CreditReport }) {
  const { profile, unresolved, tagsUsed } = report;
  const tagEntries = Object.entries(tagsUsed).sort(([a], [b]) => a.localeCompare(b));

  return (
    <div>
      <h2 className="text-ink text-xl font-semibold tracking-[-0.01em]">
        Where these numbers came from
      </h2>
      <p className="text-ink-2 mt-1 max-w-2xl text-sm">
        Every figure is read from this filer&rsquo;s own XBRL submissions. Nothing is
        estimated, and nothing comes from a third-party data vendor.
      </p>

      <div className="mt-6 grid gap-10 lg:grid-cols-2">
        <div>
          <h3 className="text-ink text-sm font-semibold">Recent filings</h3>
          <ul className="mt-2">
            {profile.filings.slice(0, 10).map((f) => (
              <li key={f.accessionNumber + f.form} className="border-line border-t py-2">
                <a
                  href={f.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-baseline justify-between gap-4 text-sm hover:underline"
                >
                  <span className="text-ink font-medium">{f.form}</span>
                  <span className="text-ink-2">
                    period {compactDate(f.reportDate)}
                  </span>
                  <span className="text-muted text-xs">
                    filed {compactDate(f.filingDate)}
                  </span>
                </a>
              </li>
            ))}
          </ul>
          <a
            href={profile.edgarUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-ink mt-3 inline-block text-sm font-medium underline"
          >
            All filings on EDGAR
          </a>
        </div>

        <div>
          <h3 className="text-ink text-sm font-semibold">
            XBRL tags behind each line
          </h3>
          <p className="text-muted mt-1 text-xs">
            Filers tag the same economic line differently, so each line resolves
            against a priority list. This is what matched.
          </p>
          <dl className="mt-3 max-h-80 overflow-y-auto pr-2">
            {tagEntries.map(([line, tag]) => (
              <div
                key={line}
                className="border-line flex items-baseline justify-between gap-4 border-t py-1.5"
              >
                <dt className="text-ink-2 text-sm">{line}</dt>
                <dd className="ident text-muted text-right">{tag}</dd>
              </div>
            ))}
          </dl>

          {unresolved.length > 0 && (
            <div className="mt-5">
              <h4 className="text-ink text-sm font-semibold">
                Lines no tag could supply
              </h4>
              <p className="text-ink-2 mt-1 text-sm leading-snug">
                {unresolved.join(", ")}. Any ratio depending on these shows a dash
                rather than a substituted zero.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
