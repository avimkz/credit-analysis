/**
 * Generated credit commentary.
 *
 * Deterministic and template-driven, not a language model. Every sentence is
 * tied to a computed number, so the write-up cannot assert anything the
 * ratios do not support. The tone is deliberately flat: this is the paragraph
 * a credit officer skims before reading the filings themselves.
 */
import type { AnnualPeriod } from "../sec/facts";
import type { RatioSet } from "./ratios";
import { seriesOf, trendOf } from "./ratios";
import type { Assessment, DataSource, PillarScore } from "./scorecard";
import { money, multiple, percent } from "../format";

export interface Commentary {
  /** One-line verdict. */
  headline: string;
  /** The opening paragraph: scale, leverage, coverage. */
  profile: string;
  strengths: string[];
  concerns: string[];
  /** What an analyst should go check in the filings. */
  diligence: string[];
}

function strongest(pillars: PillarScore[]): PillarScore | null {
  const scored = pillars.filter((p) => p.score !== null);
  if (!scored.length) return null;
  return scored.reduce((a, b) => (b.score! > a.score! ? b : a));
}

function weakest(pillars: PillarScore[]): PillarScore | null {
  const scored = pillars.filter((p) => p.score !== null);
  if (!scored.length) return null;
  return scored.reduce((a, b) => (b.score! < a.score! ? b : a));
}

export function buildCommentary(
  name: string,
  sector: string,
  history: RatioSet[],
  periods: AnnualPeriod[],
  assessment: Assessment,
  source: DataSource = "sec",
): Commentary {
  const uploaded = source === "upload";
  const latest = history[history.length - 1];
  const latestPeriod = periods[periods.length - 1];
  const { grade } = assessment;

  const revTrend = trendOf(seriesOf(history, "revenue"), true);
  const levTrend = trendOf(seriesOf(history, "debtToEbitda"), false);
  const marginTrend = trendOf(seriesOf(history, "ebitdaMargin"), true);

  /* ------------------------------------------------------------ headline */

  const tier = grade.investmentGrade ? "investment grade" : "sub-investment grade";
  const headline = !assessment.graded
    ? `Not graded. ${assessment.noGradeReason}`
    : `Indicative ${grade.grade} (${tier}) on ${periods.length} years of ${uploaded ? "submitted" : "filed"} accounts.`;

  /* ------------------------------------------------------------- profile */

  const parts: string[] = [];

  parts.push(
    `${name} ${uploaded ? "reported" : "filed"} revenue of ${money(latest.revenue)} for ${latest.label}` +
      (sector ? `, operating in ${sector.toLowerCase()}` : "") +
      ".",
  );

  if (revTrend.cagr !== null && history.length >= 3) {
    const verb = revTrend.cagr >= 0 ? "grown" : "declined";
    parts.push(
      `The top line has ${verb} at ${percent(Math.abs(revTrend.cagr))} a year over the window.`,
    );
  }

  if (latest.debtToEbitda !== null) {
    parts.push(
      `Total debt of ${money(latestPeriod.totalDebt)} sits at ${multiple(latest.debtToEbitda)} EBITDA` +
        (latest.netDebtToEbitda !== null
          ? ` (${multiple(latest.netDebtToEbitda)} net of cash)`
          : "") +
        ".",
    );
  } else if (latestPeriod.totalDebt !== null) {
    parts.push(
      `Total debt stands at ${money(latestPeriod.totalDebt)}; leverage against EBITDA is not computable from the ${uploaded ? "submitted" : "filed"} figures.`,
    );
  }

  if (latest.ebitdaToInterest !== null) {
    parts.push(`EBITDA covers interest ${multiple(latest.ebitdaToInterest)}.`);
  } else if (latestPeriod.interestExpense === null) {
    parts.push(
      uploaded
        ? "No interest expense line was mapped, so coverage could not be tested."
        : "No interest expense was tagged, so coverage could not be tested.",
    );
  }

  if (levTrend.direction !== 0 && latest.debtToEbitda !== null) {
    parts.push(
      levTrend.direction === 1
        ? "Leverage has been moving down."
        : "Leverage has been moving up.",
    );
  }

  const profile = parts.join(" ");

  /* ----------------------------------------------------------- strengths */

  const strengths: string[] = [];
  const best = strongest(assessment.pillars);

  if (best && best.score! >= 65) {
    strengths.push(`${best.label} scores ${best.score!.toFixed(0)}/100, the strongest pillar.`);
  }
  if (latest.netCashPosition) {
    strengths.push(
      `Net cash of ${money(Math.abs(latestPeriod.netDebt ?? 0))} — liquid assets exceed all debt.`,
    );
  }
  if (latest.ebitdaToInterest !== null && latest.ebitdaToInterest >= 8) {
    strengths.push(`Interest cover of ${multiple(latest.ebitdaToInterest)} leaves substantial headroom.`);
  }
  if (latest.fcfMargin !== null && latest.fcfMargin > 0.08) {
    strengths.push(`Free cash flow margin of ${percent(latest.fcfMargin)} funds the business internally.`);
  }
  if (marginTrend.direction === 1 && latest.ebitdaMargin !== null) {
    strengths.push(`EBITDA margin is widening, at ${percent(latest.ebitdaMargin)} in ${latest.label}.`);
  }
  if (latest.currentRatio !== null && latest.currentRatio >= 1.6) {
    strengths.push(`Current ratio of ${multiple(latest.currentRatio)} gives a comfortable liquidity buffer.`);
  }

  /* ------------------------------------------------------------ concerns */

  const concerns: string[] = [];
  const worst = weakest(assessment.pillars);

  for (const flag of assessment.flags) {
    if (flag.severity === "good") continue;
    concerns.push(`${flag.title}. ${flag.detail}`);
  }
  if (worst && worst.score! < 45 && !concerns.some((c) => c.includes(worst.label))) {
    concerns.push(
      `${worst.label} is the weakest pillar at ${worst.score!.toFixed(0)}/100. ${worst.blurb}`,
    );
  }
  if (assessment.sector.applicability === "adjusted") {
    concerns.push(
      `Scored on the ${assessment.sector.label.toLowerCase()} threshold set rather than the generalist one. ${assessment.sector.rationale} Check the rebased metrics in the scorecard agree with how you read the sector.`,
    );
  }
  if (assessment.dataCoverage < 0.75) {
    concerns.push(
      `Only ${percent(assessment.dataCoverage, 0)} of the scorecard had ${uploaded ? "submitted" : "filed"} data behind it, so the grade rests on a partial picture.`,
    );
  }

  /* ----------------------------------------------------------- diligence */

  const diligence: string[] = [
    uploaded
      ? "Get the debt maturity schedule from the notes to the accounts. The scorecard sees total debt, not when it comes due."
      : "Pull the debt maturity schedule from the latest 10-K footnotes. The scorecard sees total debt, not when it comes due.",
    "Read the covenant terms in the credit agreement. Headroom against the tested ratio matters more than the ratio itself.",
  ];

  if (uploaded) {
    // Self-submitted figures are the borrower's own claim. Nothing here has
    // checked them against an auditor's opinion or a regulator's copy.
    diligence.unshift(
      "Establish what these statements are: audited, reviewed, compiled, or management accounts. The figures were supplied by the uploader and this tool has not verified them against any independent source.",
    );
  }

  if (latestPeriod.operatingLeaseLiability !== null && latestPeriod.totalDebt !== null) {
    const leaseShare = latestPeriod.operatingLeaseLiability / Math.max(latestPeriod.totalDebt, 1);
    if (leaseShare > 0.15) {
      diligence.push(
        `Operating lease liabilities of ${money(latestPeriod.operatingLeaseLiability)} are ${percent(leaseShare, 0)} of reported debt and are excluded from the leverage ratios above. Decide whether to capitalise them.`,
      );
    }
  }
  if (latest.goodwillToAssets !== null && latest.goodwillToAssets > 0.3) {
    diligence.push(
      `Check the goodwill impairment testing disclosure; intangibles are ${percent(latest.goodwillToAssets, 0)} of assets.`,
    );
  }
  if (revTrend.direction === -1) {
    diligence.push("Read MD&A on the revenue decline: separate price, volume, and divestiture effects.");
  }
  if (latestPeriod.shortTermDebt !== null && latestPeriod.cash !== null && latestPeriod.shortTermDebt > latestPeriod.cash) {
    diligence.push(
      `Short-term debt of ${money(latestPeriod.shortTermDebt)} exceeds cash of ${money(latestPeriod.cash)}. Confirm undrawn revolver capacity.`,
    );
  }
  diligence.push(
    "Compare against the agency ratings if the issuer carries them; a wide gap to this scorecard usually means a sector adjustment is missing.",
  );

  return { headline, profile, strengths, concerns, diligence };
}
