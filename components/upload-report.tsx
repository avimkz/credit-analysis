"use client";

import type { UploadReport } from "@/lib/upload/report";
import { trendMetrics } from "@/lib/trend-metrics";
import { compactDate, money } from "@/lib/format";
import { TrendExplorer } from "./trend-explorer";
import { PeerPanel } from "./peer-panel";
import { LendingPanel } from "./lending-panel";
import { lendingContextFrom } from "@/lib/lending/context";
import {
  DeterminationStamp,
  HeadlineFigures,
  ScorecardView,
  FlagList,
  WrittenView,
  RatioTable,
} from "./tear-sheet";

const UNIT_NAME: Record<number, string> = { 1: "dollars", 1000: "thousands", 1000000: "millions" };

/** The tear sheet for statements the uploader supplied, section for section. */
export function UploadReportView({
  report,
  onAdjust,
  onRestart,
}: {
  report: UploadReport;
  onAdjust: () => void;
  onRestart: () => void;
}) {
  const { assessment, ratios, periods } = report;
  const latest = ratios[ratios.length - 1];
  const first = periods[0];
  const last = periods[periods.length - 1];

  // Public comparables run through the same scorecard. Only their tickers
  // go to the server; the uploaded figures stay in the browser.
  const subject = {
    cik: "",
    name: report.companyName,
    ticker: "",
    grade: assessment.graded ? assessment.grade.grade : "n/g",
    score: assessment.adjustedScore,
    investmentGrade: assessment.grade.investmentGrade,
    revenue: latest.revenue,
    debtToEbitda: latest.debtToEbitda,
    ebitdaToInterest: latest.ebitdaToInterest,
    ebitdaMargin: latest.ebitdaMargin,
    currentRatio: latest.currentRatio,
    fiscalYear: latest.fiscalYear,
  };

  return (
    <div>
      <div className="flex flex-wrap gap-x-5 gap-y-2 pb-6 text-sm print:hidden">
        <button type="button" onClick={onAdjust} className="text-ink font-medium underline">
          Adjust the mapping
        </button>
        <button type="button" onClick={onRestart} className="text-ink underline">
          Score another file
        </button>
        <button type="button" onClick={() => window.print()} className="text-ink underline">
          Print or save as PDF
        </button>
      </div>

      <section className="border-line grid gap-7 border-t pt-8 lg:grid-cols-[minmax(260px,320px)_1fr]">
        <DeterminationStamp report={report} />

        <div className="flex flex-col justify-between">
          <div>
            <h1 className="text-ink text-[2rem] leading-[1.1] font-semibold tracking-[-0.025em]">
              {report.companyName}
            </h1>
            <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2.5 text-sm">
              <div>
                <dt className="text-muted text-xs">Source</dt>
                <dd className="text-ink mt-0.5">Submitted statements</dd>
              </div>
              <div>
                <dt className="text-muted text-xs">Calibration</dt>
                <dd className="text-ink mt-0.5">{assessment.sector.label}</dd>
              </div>
              <div>
                <dt className="text-muted text-xs">Years</dt>
                <dd className="text-ink mt-0.5">
                  {first.label === last.label ? last.label : `${first.label} to ${last.label}`}
                </dd>
              </div>
            </dl>
            <p className="prose-credit text-ink mt-6">{report.commentary.headline}</p>
            <p className="text-muted mt-3 text-sm">
              Read from {report.fileName}, figures in {UNIT_NAME[report.unit] ?? "dollars"}. Not
              verified against audited or filed accounts.
            </p>
          </div>
          <div className="mt-8">
            <HeadlineFigures report={report} />
          </div>
        </div>
      </section>

      <section className="band mt-12 pt-9">
        <ScorecardView report={report} />
      </section>

      <section className="band mt-12 pt-9">
        <h2 className="text-ink text-xl font-semibold tracking-[-0.01em]">Flags applied to the grade</h2>
        <p className="text-muted mt-1 max-w-2xl text-sm">
          Conditions a weighted ratio average understates. Each one moved the score by the
          amount shown.
        </p>
        <div className="mt-4">
          <FlagList flags={assessment.flags} />
        </div>
      </section>

      {ratios.length > 1 && (
        <section className="band mt-12 pt-9">
          <TrendExplorer metrics={trendMetrics(report)} labels={ratios.map((r) => r.label)} />
        </section>
      )}

      <section className="band mt-12 pt-9">
        <WrittenView report={report} />
      </section>

      <section className="band mt-12 pt-9 print:break-inside-avoid">
        <LendingPanel context={lendingContextFrom(report, report.companyName)} />
      </section>

      <section className="band mt-12 pt-9 print:hidden">
        <PeerPanel subject={subject} />
      </section>

      <section className="band mt-12 pt-9">
        <RatioTable report={report} />
      </section>

      <section className="band mt-12 pt-9">
        <UploadSources report={report} />
      </section>

      <footer className="band text-muted mt-12 pt-6 text-xs leading-relaxed">
        <p className="max-w-3xl">
          Generated {compactDate(report.generatedAt)} from statements supplied by the uploader.
          The scorecard is the same one applied to SEC filers, calibrated to published agency
          median ratios. It is a starting view for an analyst, not a validated internal rating
          model, a credit rating, or investment advice.
        </p>
      </footer>
    </div>
  );
}

function UploadSources({ report }: { report: UploadReport }) {
  return (
    <div>
      <h2 className="text-ink text-xl font-semibold tracking-[-0.01em]">
        Where these numbers came from
      </h2>
      <p className="text-ink-2 mt-1 max-w-2xl text-sm">
        Every figure is a row of {report.fileName}, scaled from{" "}
        {UNIT_NAME[report.unit] ?? "dollars"}. Lines built from several rows are their sum.
        {report.noDebt && " Debt is scored as zero because the uploader marked the company as having no borrowings."}
      </p>

      <div className="mt-6 grid gap-10 lg:grid-cols-2">
        <dl>
          {report.provenance.map((p) => (
            <div key={p.line} className="border-line flex items-baseline justify-between gap-4 border-t py-1.5">
              <dt className="text-ink-2 text-sm">
                {p.label}
                {p.quality === "partial" && <span className="text-muted ml-2 text-xs">guessed</span>}
                {p.quality === "manual" && <span className="text-muted ml-2 text-xs">set by hand</span>}
              </dt>
              <dd className="text-muted text-right text-xs">
                {p.rows.map((r) => r.label).join(" + ")}
              </dd>
            </div>
          ))}
        </dl>

        <div>
          {report.unmapped.length > 0 && (
            <>
              <h3 className="text-ink text-sm font-semibold">Lines not mapped</h3>
              <p className="text-ink-2 mt-1 text-sm leading-snug">
                {report.unmapped.join(", ")}. Any ratio depending on these shows a dash
                rather than a substituted zero.
              </p>
            </>
          )}
          <h3 className="text-ink mt-6 text-sm font-semibold">Latest year, as scored</h3>
          <dl className="mt-2 text-sm">
            {(
              [
                ["EBITDA", report.periods.at(-1)!.ebitda],
                ["Total debt", report.periods.at(-1)!.totalDebt],
                ["Net debt", report.periods.at(-1)!.netDebt],
                ["Free cash flow", report.periods.at(-1)!.freeCashFlow],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="border-line flex justify-between border-t py-1.5">
                <dt className="text-ink-2">{k}</dt>
                <dd className="tnum text-ink">{money(v)}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  );
}
