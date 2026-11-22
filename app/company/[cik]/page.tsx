import Link from "next/link";
import type { Metadata } from "next";
import { buildCreditReport } from "@/lib/analysis";
import { SearchBox } from "@/components/search-box";
import { TrendExplorer, type TrendMetric } from "@/components/trend-explorer";
import { PeerPanel } from "@/components/peer-panel";
import {
  DeterminationStamp,
  HeadlineFigures,
  ScorecardView,
  FlagList,
  WrittenView,
  RatioTable,
  SourcesPanel,
} from "@/components/tear-sheet";
import { compactDate, displayName } from "@/lib/format";

export const revalidate = 3600;

interface PageProps {
  params: Promise<{ cik: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { cik } = await params;
  try {
    const report = await buildCreditReport(cik);
    const name = displayName(report.profile.name);
    return {
      title: report.assessment.graded
        ? `${name} — indicative ${report.assessment.grade.grade}`
        : `${name} — not graded`,
      description: report.commentary.headline,
    };
  } catch {
    return { title: "Credit tear sheet" };
  }
}

/** Metrics offered in the trend explorer, with their scorecard bands attached. */
function trendMetrics(report: Awaited<ReturnType<typeof buildCreditReport>>): TrendMetric[] {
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

export default async function CompanyPage({ params }: PageProps) {
  const { cik } = await params;

  let report: Awaited<ReturnType<typeof buildCreditReport>>;
  try {
    report = await buildCreditReport(cik);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Assessment failed.";
    return (
      <main className="mx-auto max-w-3xl px-6 py-20">
        <h1 className="text-ink text-2xl font-semibold">
          This borrower could not be assessed
        </h1>
        <p className="text-ink-2 mt-3 text-[15px] leading-relaxed">{message}</p>
        <div className="mt-8 max-w-md">
          <SearchBox />
        </div>
        <Link href="/" className="text-ink mt-6 inline-block text-sm underline">
          Back to search
        </Link>
      </main>
    );
  }

  const { profile, assessment, ratios } = report;
  const latest = ratios[ratios.length - 1];
  const labels = ratios.map((r) => r.label);
  const latestFiling = profile.filings[0];

  const subject = {
    cik: profile.cik,
    name: displayName(profile.name),
    ticker: profile.tickers[0] ?? "",
    grade: assessment.grade.grade,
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
    <div className="mx-auto max-w-6xl px-6 pb-24">
      <header className="flex flex-wrap items-center justify-between gap-4 py-5">
        <Link href="/" className="text-ink text-sm font-semibold tracking-[-0.01em]">
          Credit tear sheet
        </Link>
        <div className="w-full max-w-sm sm:w-80">
          <SearchBox />
        </div>
      </header>

      {/* Determination and identity, side by side. */}
      <section className="border-line grid gap-7 border-t pt-8 lg:grid-cols-[minmax(260px,320px)_1fr]">
        <DeterminationStamp report={report} />

        <div className="flex flex-col justify-between">
          <div>
            <h1 className="text-ink text-[2rem] leading-[1.1] font-semibold tracking-[-0.025em]">
              {displayName(profile.name)}
            </h1>

            <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2.5 text-sm">
              <div>
                <dt className="text-muted text-xs">Listing</dt>
                <dd className="text-ink mt-0.5">
                  <span className="ident">{profile.tickers[0] ?? "unlisted"}</span>
                  {profile.exchanges[0] && (
                    <span className="text-ink-2 ml-2">{profile.exchanges[0]}</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-muted text-xs">Industry</dt>
                <dd className="text-ink mt-0.5">
                  {profile.sicDescription}
                  {profile.sic && (
                    <span className="ident text-muted ml-2">SIC {profile.sic}</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-muted text-xs">CIK</dt>
                <dd className="ident text-ink mt-0.5">{profile.cik}</dd>
              </div>
              {profile.stateOfIncorporation && (
                <div>
                  <dt className="text-muted text-xs">Incorporated</dt>
                  <dd className="text-ink mt-0.5">{profile.stateOfIncorporation}</dd>
                </div>
              )}
            </dl>

            <p className="prose-credit text-ink mt-6">{report.commentary.headline}</p>

            {latestFiling && (
              <p className="text-muted mt-3 text-sm">
                Most recent filing read: {latestFiling.form} covering{" "}
                {compactDate(latestFiling.reportDate)}, filed{" "}
                {compactDate(latestFiling.filingDate)}.
              </p>
            )}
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
        <h2 className="text-ink text-xl font-semibold tracking-[-0.01em]">
          Flags applied to the grade
        </h2>
        <p className="text-muted mt-1 max-w-2xl text-sm">
          Conditions a weighted ratio average understates. Each one moved the score
          by the amount shown.
        </p>
        <div className="mt-4">
          <FlagList flags={assessment.flags} />
        </div>
      </section>

      <section className="band mt-12 pt-9">
        <TrendExplorer metrics={trendMetrics(report)} labels={labels} />
      </section>

      <section className="band mt-12 pt-9">
        <WrittenView report={report} />
      </section>

      <section className="band mt-12 pt-9">
        <PeerPanel subject={subject} />
      </section>

      <section className="band mt-12 pt-9">
        <RatioTable report={report} />
      </section>

      <section className="band mt-12 pt-9">
        <SourcesPanel report={report} />
      </section>

      <footer className="band text-muted mt-12 pt-6 text-xs leading-relaxed">
        <p className="max-w-3xl">
          Generated {compactDate(report.generatedAt)} from SEC EDGAR XBRL company
          facts. The scorecard is calibrated to published agency median ratios for a
          generalist corporate borrower and is a starting view for an analyst, not a
          validated internal rating model, a credit rating, or investment advice.
        </p>
      </footer>
    </div>
  );
}
