/** Composes the full credit assessment for one borrower. */
import { fetchCompanyProfile, type CompanyProfile } from "./sec/company";
import { fetchFinancialHistory, type AnnualPeriod } from "./sec/facts";
import { computeRatios, type RatioSet } from "./credit/ratios";
import { assess, type Assessment, type DataSource } from "./credit/scorecard";
import { profileForSic } from "./credit/sectors";
import { buildCommentary, type Commentary } from "./credit/commentary";
import { displayName } from "./format";

/**
 * What every report section needs, whichever way the figures arrived. The
 * scorecard, flags, written view and ratio table render from this alone.
 */
export interface ScoredReport {
  source: DataSource;
  periods: AnnualPeriod[];
  ratios: RatioSet[];
  assessment: Assessment;
  commentary: Commentary;
  generatedAt: string;
}

/** A report built from a filer's SEC EDGAR submissions. */
export interface CreditReport extends ScoredReport {
  source: "sec";
  profile: CompanyProfile;
  /** Lines no candidate tag could supply, surfaced for transparency. */
  unresolved: string[];
  tagsUsed: Record<string, string>;
}

export async function buildCreditReport(cik: string): Promise<CreditReport> {
  // Both calls hit different SEC hosts and neither depends on the other.
  const [profile, history] = await Promise.all([
    fetchCompanyProfile(cik),
    fetchFinancialHistory(cik),
  ]);

  if (history.periods.length === 0) {
    throw new Error(
      `${profile.name} has an EDGAR record but no annual XBRL figures we could ` +
        `assemble into fiscal years. Pre-2009 filers and some foreign issuers ` +
        `tag too little to score.`,
    );
  }

  const ratios = history.periods.map(computeRatios);

  // The filer's own SIC classification picks the threshold set. EDGAR
  // assigns it, so it reflects how the SEC classifies the registrant rather
  // than how an analyst would, which is why the calibration is shown on the
  // tear sheet rather than applied silently.
  const sector = profileForSic(profile.sic);
  const assessment = assess(ratios, history.periods, sector);
  const commentary = buildCommentary(
    displayName(profile.name),
    profile.sicDescription,
    ratios,
    history.periods,
    assessment,
  );

  return {
    source: "sec",
    profile,
    periods: history.periods,
    ratios,
    assessment,
    commentary,
    unresolved: history.unresolved,
    tagsUsed: history.tagsUsed,
    generatedAt: new Date().toISOString(),
  };
}

/** A compact result used for peer rows, where the full report is overkill. */
export interface PeerSummary {
  cik: string;
  name: string;
  ticker: string;
  grade: string;
  score: number;
  investmentGrade: boolean;
  revenue: number | null;
  debtToEbitda: number | null;
  ebitdaToInterest: number | null;
  ebitdaMargin: number | null;
  currentRatio: number | null;
  fiscalYear: number;
  error?: string;
}

export async function buildPeerSummary(
  cik: string,
  ticker: string,
): Promise<PeerSummary> {
  try {
    const report = await buildCreditReport(cik);
    const latest = report.ratios[report.ratios.length - 1];
    return {
      cik: report.profile.cik,
      name: displayName(report.profile.name),
      ticker: ticker || report.profile.tickers[0] || "",
      grade: report.assessment.graded ? report.assessment.grade.grade : "n/g",
      score: report.assessment.adjustedScore,
      investmentGrade: report.assessment.grade.investmentGrade,
      revenue: latest.revenue,
      debtToEbitda: latest.debtToEbitda,
      ebitdaToInterest: latest.ebitdaToInterest,
      ebitdaMargin: latest.ebitdaMargin,
      currentRatio: latest.currentRatio,
      fiscalYear: latest.fiscalYear,
    };
  } catch (err) {
    return {
      cik,
      name: ticker || cik,
      ticker,
      grade: "n/a",
      score: 0,
      investmentGrade: false,
      revenue: null,
      debtToEbitda: null,
      ebitdaToInterest: null,
      ebitdaMargin: null,
      currentRatio: null,
      fiscalYear: 0,
      error: err instanceof Error ? err.message : "Could not assess this company.",
    };
  }
}
