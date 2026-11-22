/**
 * The scorecard: ratios in, indicative grade out.
 *
 * Structure follows how bank internal-rating models are usually built:
 *   1. Each metric is scored 0-100 against published thresholds, interpolated
 *      so the score moves continuously rather than jumping at a band edge.
 *   2. Metrics roll up into weighted pillars.
 *   3. Pillars roll up into a financial-profile score.
 *   4. Qualitative notching adjusts for conditions a ratio average hides
 *      (negative equity, a loss year, a sustained cash burn).
 *   5. The adjusted score maps to a grade and an indicative PD band.
 *
 * The thresholds are anchored to the published median ratios the rating
 * agencies associate with each category. They are a starting calibration for
 * a generalist corporate, NOT a validated model: financials, REITs, utilities
 * and project finance all need their own thresholds, and any real deployment
 * has to re-fit these against the bank's own default history.
 */
import type { AnnualPeriod } from "../sec/facts";
import {
  applyProfile,
  GENERALIST,
  type SectorProfile,
} from "./sectors";
import type { RatioSet } from "./ratios";
import { seriesOf, trendOf } from "./ratios";

/* --------------------------------------------------------------- scoring */

/**
 * Score anchors. Each threshold in a metric's band list corresponds
 * positionally to one of these scores.
 */
const ANCHORS = [95, 82, 68, 54, 40, 22] as const;

/**
 * Piecewise-linear interpolation of a value against ordered thresholds.
 *
 * `thresholds` runs best-to-worst. For a higher-is-better metric that means
 * descending; for lower-is-better, ascending.
 */
export function scoreMetric(
  value: number | null,
  thresholds: readonly number[],
  higherIsBetter: boolean,
): number | null {
  if (value === null || !Number.isFinite(value)) return null;

  const best = thresholds[0];
  const worst = thresholds[thresholds.length - 1];

  const atLeastAsGoodAsBest = higherIsBetter ? value >= best : value <= best;
  if (atLeastAsGoodAsBest) {
    // Mild extrapolation above the top anchor, capped at 100.
    const headroom = higherIsBetter ? value / best : best / Math.max(value, 1e-9);
    return Math.min(100, ANCHORS[0] + Math.min(5, (headroom - 1) * 5));
  }

  const worseThanWorst = higherIsBetter ? value <= worst : value >= worst;
  if (worseThanWorst) {
    const shortfall = higherIsBetter
      ? value / Math.max(worst, 1e-9)
      : worst / Math.max(value, 1e-9);
    // Decays from the bottom anchor toward 0 but never quite reaches it.
    return Math.max(0, ANCHORS[ANCHORS.length - 1] * Math.max(0, Math.min(1, shortfall)));
  }

  for (let i = 0; i < thresholds.length - 1; i++) {
    const hi = thresholds[i];
    const lo = thresholds[i + 1];
    const inside = higherIsBetter
      ? value < hi && value >= lo
      : value > hi && value <= lo;
    if (!inside) continue;
    const span = hi - lo;
    if (span === 0) return ANCHORS[i];
    /*
     * `position` already measures closeness to the better edge in both
     * directions, because the sign of `span` flips with the ordering:
     * thresholds[i] pairs with ANCHORS[i] whether the list ascends or
     * descends, so position is 1 at thresholds[i] and 0 at thresholds[i+1]
     * either way. Inverting it for lower-is-better metrics (as this did)
     * mirrors every leverage and capex score about its band: 5.50x against
     * a 5.5x band edge scored 40 instead of 54, and 1.41x against a 1.5x
     * edge scored 94 instead of 83.
     */
    const position = (value - lo) / span; // 0 at the worse edge, 1 at the better
    return ANCHORS[i + 1] + (ANCHORS[i] - ANCHORS[i + 1]) * position;
  }

  return null;
}

/* ----------------------------------------------------------- definitions */

export interface MetricDef {
  key: keyof RatioSet;
  label: string;
  /** How to render the value. */
  format: "x" | "percent" | "currency";
  thresholds: readonly number[];
  higherIsBetter: boolean;
  weight: number;
  /** Shown as the metric's rationale in the UI. */
  note: string;
  /** True when a sector profile re-based this metric's thresholds. */
  sectorAdjusted?: boolean;
}

export interface PillarDef {
  id: string;
  label: string;
  weight: number;
  metrics: MetricDef[];
  blurb: string;
}

export const PILLARS: PillarDef[] = [
  {
    id: "leverage",
    label: "Leverage",
    weight: 0.3,
    blurb: "How much debt sits against earnings and capital.",
    metrics: [
      {
        key: "debtToEbitda",
        label: "Total debt / EBITDA",
        format: "x",
        thresholds: [0.5, 1.5, 2.5, 3.5, 4.5, 6.0],
        higherIsBetter: false,
        weight: 0.35,
        note: "The headline leverage test. Above ~4x a generalist corporate is leveraged-finance territory.",
      },
      {
        key: "netDebtToEbitda",
        label: "Net debt / EBITDA",
        format: "x",
        thresholds: [0.0, 1.0, 2.0, 3.0, 4.0, 5.5],
        higherIsBetter: false,
        weight: 0.25,
        note: "Leverage after netting cash and liquid investments.",
      },
      {
        key: "debtToCapital",
        label: "Debt / capital",
        format: "percent",
        thresholds: [0.15, 0.3, 0.4, 0.5, 0.62, 0.75],
        higherIsBetter: false,
        weight: 0.2,
        note: "Balance-sheet gearing, insensitive to the earnings cycle.",
      },
      {
        key: "cfoToDebt",
        label: "Operating cash flow / debt",
        format: "percent",
        thresholds: [0.6, 0.45, 0.3, 0.2, 0.12, 0.06],
        higherIsBetter: true,
        weight: 0.2,
        note: "Stands in for the agencies' FFO/debt: how fast cash flow could retire the debt.",
      },
    ],
  },
  {
    id: "coverage",
    label: "Coverage",
    weight: 0.25,
    blurb: "Whether earnings comfortably service the interest bill.",
    metrics: [
      {
        key: "ebitdaToInterest",
        label: "EBITDA / interest",
        format: "x",
        thresholds: [20, 13, 8, 5, 3, 1.5],
        higherIsBetter: true,
        weight: 0.4,
        note: "The standard coverage test. Below 2x leaves no room for an earnings miss.",
      },
      {
        key: "ebitToInterest",
        label: "EBIT / interest",
        format: "x",
        thresholds: [15, 10, 6, 3.5, 2.0, 1.0],
        higherIsBetter: true,
        weight: 0.3,
        note: "Coverage after depreciation, so it charges for keeping the asset base intact.",
      },
      {
        key: "ebitdaLessCapexToInterest",
        label: "(EBITDA − capex) / interest",
        format: "x",
        thresholds: [12, 8, 5, 3, 1.5, 0.8],
        higherIsBetter: true,
        weight: 0.3,
        note: "The toughest coverage test: interest out of cash left after capital spending.",
      },
    ],
  },
  {
    id: "cashflow",
    label: "Cash flow",
    weight: 0.15,
    blurb: "Whether the business converts earnings into cash.",
    metrics: [
      {
        key: "fcfToDebt",
        label: "Free cash flow / debt",
        format: "percent",
        thresholds: [0.4, 0.25, 0.15, 0.08, 0.03, 0.0],
        higherIsBetter: true,
        weight: 0.4,
        note: "Deleveraging capacity from internally generated cash.",
      },
      {
        key: "cfoMargin",
        label: "Operating cash flow margin",
        format: "percent",
        thresholds: [0.25, 0.18, 0.12, 0.08, 0.04, 0.0],
        higherIsBetter: true,
        weight: 0.35,
        note: "Cash generated per dollar of revenue.",
      },
      {
        key: "capexToRevenue",
        label: "Capex / revenue",
        format: "percent",
        thresholds: [0.03, 0.05, 0.08, 0.12, 0.18, 0.25],
        higherIsBetter: false,
        weight: 0.25,
        note: "Capital intensity. High spend is not inherently bad, but it is a fixed call on cash.",
      },
    ],
  },
  {
    id: "profitability",
    label: "Profitability",
    weight: 0.15,
    blurb: "Margin level and return on the capital employed.",
    metrics: [
      {
        key: "ebitdaMargin",
        label: "EBITDA margin",
        format: "percent",
        thresholds: [0.3, 0.22, 0.15, 0.1, 0.06, 0.02],
        higherIsBetter: true,
        weight: 0.4,
        note: "Operating profitability before capital structure and tax.",
      },
      {
        key: "returnOnCapitalEmployed",
        label: "Return on capital employed",
        format: "percent",
        thresholds: [0.25, 0.18, 0.12, 0.08, 0.04, 0.0],
        higherIsBetter: true,
        weight: 0.35,
        note: "EBIT against debt plus equity: does the business out-earn its funding cost?",
      },
      {
        key: "netMargin",
        label: "Net margin",
        format: "percent",
        thresholds: [0.15, 0.1, 0.06, 0.03, 0.01, 0.0],
        higherIsBetter: true,
        weight: 0.25,
        note: "Bottom-line profitability after interest and tax.",
      },
    ],
  },
  {
    id: "liquidity",
    label: "Liquidity",
    weight: 0.1,
    blurb: "Capacity to meet obligations falling due inside a year.",
    metrics: [
      {
        key: "currentRatio",
        label: "Current ratio",
        format: "x",
        thresholds: [2.0, 1.6, 1.3, 1.1, 0.9, 0.7],
        higherIsBetter: true,
        weight: 0.35,
        note: "Current assets against current liabilities.",
      },
      {
        key: "quickRatio",
        label: "Quick ratio",
        format: "x",
        thresholds: [1.5, 1.2, 0.9, 0.7, 0.5, 0.35],
        higherIsBetter: true,
        weight: 0.3,
        note: "The same test excluding inventory, which may not convert at book value.",
      },
      {
        key: "cashToShortTermDebt",
        label: "Cash / short-term debt",
        format: "x",
        thresholds: [5, 3, 1.5, 0.8, 0.4, 0.15],
        higherIsBetter: true,
        weight: 0.35,
        note: "Refinancing cushion against debt maturing within the year.",
      },
    ],
  },
  {
    id: "scale",
    label: "Scale",
    weight: 0.05,
    blurb: "Size as a proxy for diversification and market access.",
    metrics: [
      {
        key: "revenue",
        label: "Annual revenue",
        format: "currency",
        thresholds: [50e9, 15e9, 5e9, 1e9, 300e6, 100e6],
        higherIsBetter: true,
        weight: 1,
        note: "Larger issuers absorb shocks better and reach debt markets more reliably.",
      },
    ],
  },
];

/* ------------------------------------------------------------------ grades */

export type Grade =
  | "AAA" | "AA" | "A" | "BBB" | "BB" | "B" | "CCC" | "CC";

export interface GradeBand {
  grade: Grade;
  min: number;
  /** Indicative one-year probability of default, as a decimal. */
  pd: number;
  investmentGrade: boolean;
  summary: string;
}

export const GRADE_BANDS: GradeBand[] = [
  { grade: "AAA", min: 93, pd: 0.0001, investmentGrade: true, summary: "Exceptional capacity to meet obligations." },
  { grade: "AA", min: 87, pd: 0.0003, investmentGrade: true, summary: "Very strong capacity; minimal credit risk." },
  { grade: "A", min: 79, pd: 0.0007, investmentGrade: true, summary: "Strong capacity, modestly exposed to adverse conditions." },
  { grade: "BBB", min: 70, pd: 0.0025, investmentGrade: true, summary: "Adequate capacity; the lowest investment-grade tier." },
  { grade: "BB", min: 59, pd: 0.011, investmentGrade: false, summary: "Speculative. Meets obligations now, vulnerable to a downturn." },
  { grade: "B", min: 46, pd: 0.045, investmentGrade: false, summary: "Highly speculative. Depends on sustained favourable conditions." },
  { grade: "CCC", min: 33, pd: 0.18, investmentGrade: false, summary: "Substantial credit risk; vulnerable to non-payment." },
  { grade: "CC", min: 0, pd: 0.4, investmentGrade: false, summary: "Very high credit risk; default a near-term possibility." },
];

export function gradeFor(score: number): GradeBand {
  return GRADE_BANDS.find((b) => score >= b.min) ?? GRADE_BANDS[GRADE_BANDS.length - 1];
}

/* -------------------------------------------------------------- notching */

export type FlagSeverity = "good" | "warning" | "serious" | "critical";

/**
 * Where the figures came from. The scoring is identical either way; only the
 * wording changes, because "no XBRL tag resolved" is a false explanation for
 * a line the uploader simply did not map.
 */
export type DataSource = "sec" | "upload";

export interface Flag {
  /** Stable identifier, so a sector profile can neutralize this flag. */
  id: string;
  severity: FlagSeverity;
  title: string;
  detail: string;
  /** Score adjustment applied for this condition. */
  notch: number;
  /**
   * Set when the sector profile zeroed this flag's notch. The observation
   * still shows, because the fact is real; it just is not evidence of
   * weakness in this sector.
   */
  sectorNeutralized?: string;
}

/**
 * Conditions a weighted ratio average understates or hides entirely.
 * Negative notches dominate by design — credit analysis is asymmetric.
 */
function buildFlags(
  history: RatioSet[],
  periods: AnnualPeriod[],
  sector: SectorProfile,
  source: DataSource,
): Flag[] {
  const flags: Flag[] = [];
  const latest = history[history.length - 1];
  const latestPeriod = periods[periods.length - 1];
  if (!latest || !latestPeriod) return flags;

  const ebitdaCover = latest.ebitdaToInterest;
  const fcfTrend = trendOf(seriesOf(history, "fcfMargin"), true);
  const revTrend = trendOf(seriesOf(history, "revenue"), true);
  const levSeries = seriesOf(history, "debtToEbitda");

  if (latestPeriod.equity !== null && latestPeriod.equity < 0) {
    flags.push({
      severity: "critical",
      id: "negative-equity",
      title: "Negative shareholders' equity",
      detail:
        "Liabilities exceed assets, so there is no equity cushion beneath the debt. " +
        "Common after large buybacks or accumulated losses, and those two causes carry very different risk.",
      notch: -8,
    });
  }

  if (latestPeriod.ebitda !== null && latestPeriod.ebitda <= 0) {
    flags.push({
      severity: "critical",
      id: "negative-ebitda",
      title: "EBITDA is negative",
      detail:
        "Operations consumed cash at the earnings level, so every leverage and coverage ratio built on EBITDA is undefined rather than merely weak.",
      notch: -10,
    });
  }

  if (latestPeriod.ebitdaExcludesDepreciation) {
    flags.push({
      severity: "warning",
      id: "ebitda-excludes-da",
      title: "EBITDA excludes depreciation",
      detail:
        source === "upload"
          ? "No depreciation and amortisation line was mapped, so EBITDA here equals EBIT. Leverage is overstated and coverage understated against peers. Map the D&A line from the cash flow statement if the file has one."
          : "No depreciation or amortisation tag resolved in the filings, so EBITDA here equals EBIT. Leverage is overstated and coverage understated against peers.",
      notch: 0,
    });
  }

  if (latestPeriod.totalDebt === null) {
    flags.push({
      severity: "serious",
      id: "no-debt-tag",
      title:
        source === "upload"
          ? "No debt line was mapped"
          : "Total debt could not be read from XBRL",
      detail:
        source === "upload"
          ? "Neither short-term nor long-term debt was mapped from the uploaded file, and the company was not marked as having no borrowings. Every leverage ratio is blank as a result."
          : "This filer reports debt under company-specific extension tags rather than standard us-gaap ones, which the SEC's company-facts API does not expose. Every leverage ratio is blank as a result. Read the balance sheet in the 10-K directly.",
      notch: 0,
    });
  }

  if (ebitdaCover !== null && ebitdaCover < 1) {
    flags.push({
      severity: "critical",
      id: "interest-uncovered",
      title: "EBITDA does not cover interest",
      detail: `Interest cover of ${ebitdaCover.toFixed(2)}x means operating earnings alone do not pay the interest bill.`,
      notch: -10,
    });
  } else if (ebitdaCover !== null && ebitdaCover < 2) {
    flags.push({
      severity: "serious",
      id: "thin-interest-cover",
      title: "Thin interest cover",
      detail: `At ${ebitdaCover.toFixed(2)}x, a moderate earnings decline would put debt service at risk.`,
      notch: -4,
    });
  }

  if (fcfTrend.negativeStreak >= 3) {
    flags.push({
      severity: "serious",
      id: "fcf-negative-streak",
      title: `Free cash flow negative ${fcfTrend.negativeStreak} years running`,
      detail: "A sustained cash burn funded externally. Access to funding becomes the binding constraint.",
      notch: -5,
    });
  } else if (fcfTrend.negativeStreak > 0) {
    flags.push({
      severity: "warning",
      id: "fcf-negative-year",
      title: "Negative free cash flow in the latest year",
      detail: "Cash generation did not cover capital spending. Worth separating growth capex from maintenance.",
      notch: -2,
    });
  }

  if (latest.netMargin !== null && latest.netMargin < 0) {
    flags.push({
      severity: "serious",
      id: "net-loss",
      title: "Net loss in the most recent year",
      detail: "Losses erode the equity cushion and, where covenants reference net worth, can tighten them.",
      notch: -4,
    });
  }

  if (revTrend.direction === -1 && revTrend.cagr !== null && revTrend.cagr < -0.03) {
    flags.push({
      severity: "warning",
      id: "revenue-contracting",
      title: "Revenue contracting",
      detail: `Revenue has compounded at ${(revTrend.cagr * 100).toFixed(1)}% a year across the window.`,
      notch: -3,
    });
  }

  const lev = levSeries.filter((v): v is number => v !== null);
  if (lev.length >= 2) {
    const rise = lev[lev.length - 1] - lev[lev.length - 2];
    if (rise > 1) {
      flags.push({
        severity: "warning",
        id: "leverage-rising",
      title: "Leverage rising sharply",
        detail: `Debt/EBITDA increased by ${rise.toFixed(1)}x year on year.`,
        notch: -3,
      });
    }
  }

  if (latest.currentRatio !== null && latest.currentRatio < 1) {
    flags.push({
      severity: "warning",
      id: "current-ratio-below-1",
      title: "Current liabilities exceed current assets",
      detail: `Current ratio of ${latest.currentRatio.toFixed(2)}x. Normal for some business models, a working-capital strain in others.`,
      notch: -3,
    });
  }

  if (latest.goodwillToAssets !== null && latest.goodwillToAssets > 0.5) {
    flags.push({
      severity: "warning",
      id: "goodwill-heavy",
      title: "Balance sheet is majority intangible",
      detail: `Goodwill and intangibles are ${(latest.goodwillToAssets * 100).toFixed(0)}% of assets, so recovery value in a stress case is limited and impairment risk is live.`,
      notch: -3,
    });
  }

  if (latest.netCashPosition === true) {
    flags.push({
      severity: "good",
      id: "net-cash",
      title: "Net cash position",
      detail: "Cash and liquid investments exceed total debt.",
      notch: 4,
    });
  }

  if (fcfTrend.negativeStreak === 0 && revTrend.direction === 1 && history.length >= 3) {
    flags.push({
      severity: "good",
      id: "self-funding-growth",
      title: "Growing with positive free cash flow",
      detail: "Revenue is expanding while free cash flow stays positive — self-funding growth.",
      notch: 3,
    });
  }

  /*
   * Sector neutralization.
   *
   * Without this the calibration double-counts. A utility's sub-1x current
   * ratio and its years of negative free cash flow are structural, and the
   * profile already rebased both metrics to say so; letting the same two
   * facts also fire a penalty notch charges the borrower twice for being a
   * utility. The observation is kept, because it is still true and an
   * analyst should see it. Only the notch goes to zero.
   */
  const neutralized = new Set(sector.neutralizedFlags ?? []);
  return flags.map((f) =>
    neutralized.has(f.id) && f.notch !== 0
      ? {
          ...f,
          notch: 0,
          severity: f.severity === "good" ? f.severity : "warning",
          sectorNeutralized: `Normal for ${sector.label.toLowerCase()}, so this carries no score penalty here.`,
        }
      : f,
  );
}

/* -------------------------------------------------------------- assembly */

export interface MetricScore {
  key: string;
  label: string;
  format: MetricDef["format"];
  note: string;
  value: number | null;
  score: number | null;
  weight: number;
  higherIsBetter: boolean;
  thresholds: readonly number[];
  /** The series across all available years, oldest first. */
  series: (number | null)[];
  direction: -1 | 0 | 1;
  /** True when the sector profile re-based this metric's thresholds. */
  sectorAdjusted: boolean;
}

export interface PillarScore {
  id: string;
  label: string;
  blurb: string;
  weight: number;
  score: number | null;
  /** Share of this pillar's weight that had data behind it. */
  coverage: number;
  metrics: MetricScore[];
}

export interface Assessment {
  /** Weighted financial-profile score before notching. */
  financialScore: number;
  /** Score after qualitative notching, which is what maps to the grade. */
  adjustedScore: number;
  /** Notching from the flags. */
  totalNotch: number;
  /** Sector business-risk adjustment, shown separately from the flags. */
  businessRiskNotch: number;
  grade: GradeBand;
  pillars: PillarScore[];
  flags: Flag[];
  /** Share of total scorecard weight backed by real data, 0-1. */
  dataCoverage: number;
  /**
   * False when no grade is published. Three things suppress it: too little
   * of the scorecard resolved, leverage could not be scored at all, or the
   * borrower's sector is one this framework does not describe.
   */
  graded: boolean;
  /** Why no grade was published, when none was. */
  noGradeReason: string | null;
  /** Short heading for the no-grade state, naming the actual cause. */
  noGradeHeading: string | null;
  /** The sector calibration applied. */
  sector: SectorProfile;
}

/** Below this share of scorecard weight, no grade is published. */
export const COVERAGE_FLOOR = 0.5;

export function assess(
  history: RatioSet[],
  periods: AnnualPeriod[],
  sector: SectorProfile = GENERALIST,
  source: DataSource = "sec",
): Assessment {
  const latest = history[history.length - 1];
  if (!latest) throw new Error("Cannot assess an empty financial history.");

  // Sector thresholds, weights and exclusions replace the generalist ones
  // before anything is scored. PILLARS itself is never mutated.
  const definitions = applyProfile(PILLARS, sector);

  const pillars: PillarScore[] = definitions.map((pillar) => {
    const metrics: MetricScore[] = pillar.metrics.map((def) => {
      const raw = latest[def.key];
      const value = typeof raw === "number" ? raw : null;
      const series = seriesOf(history, def.key);
      return {
        key: String(def.key),
        label: def.label,
        format: def.format,
        note: def.note,
        value,
        score: scoreMetric(value, def.thresholds, def.higherIsBetter),
        weight: def.weight,
        higherIsBetter: def.higherIsBetter,
        thresholds: def.thresholds,
        series,
        direction: trendOf(series, def.higherIsBetter).direction,
        sectorAdjusted: Boolean(def.sectorAdjusted),
      };
    });

    // Re-weight across the metrics that have data, so one missing line does
    // not silently drag a pillar toward zero.
    const scored = metrics.filter((m) => m.score !== null);
    const availableWeight = scored.reduce((sum, m) => sum + m.weight, 0);
    const totalWeight = metrics.reduce((sum, m) => sum + m.weight, 0);
    const score =
      availableWeight > 0
        ? scored.reduce((sum, m) => sum + m.score! * m.weight, 0) / availableWeight
        : null;

    return {
      id: pillar.id,
      label: pillar.label,
      blurb: pillar.blurb,
      weight: pillar.weight,
      score,
      coverage: totalWeight > 0 ? availableWeight / totalWeight : 0,
      metrics,
    };
  });

  const scoredPillars = pillars.filter((p) => p.score !== null);
  const availablePillarWeight = scoredPillars.reduce((s, p) => s + p.weight, 0);
  const financialScore =
    availablePillarWeight > 0
      ? scoredPillars.reduce((s, p) => s + p.score! * p.weight, 0) / availablePillarWeight
      : 0;

  const flags = buildFlags(history, periods, sector, source);
  // Cap the downside so a pile-up of correlated flags cannot alone drive the
  // grade; cap the upside tighter, since good news rarely deserves notches.
  const rawNotch = flags.reduce((s, f) => s + f.notch, 0);
  const totalNotch = Math.max(-20, Math.min(6, rawNotch));

  /*
   * Business risk is applied separately from the flags and reported
   * separately, so a reader can see the ratio verdict and the sector
   * adjustment as two numbers rather than one blended one.
   */
  const businessRiskNotch = sector.businessRiskNotch ?? 0;

  const adjustedScore = Math.max(
    0,
    Math.min(100, financialScore + totalNotch + businessRiskNotch),
  );

  const dataCoverage =
    pillars.reduce((s, p) => s + p.coverage * p.weight, 0) /
    pillars.reduce((s, p) => s + p.weight, 0);

  /*
   * Leverage is a required pillar, separately from overall coverage.
   *
   * It is 30% of the scorecard and the single most important credit
   * dimension, and its absence is not symmetric with other gaps: a borrower
   * whose debt cannot be read would otherwise grade on profitability and
   * liquidity alone, producing a confident letter that ignores the debt
   * entirely. Coverage being absent is different — for a borrower with no
   * funded debt that is a fact about the credit, not a hole in the data.
   */
  const leverage = pillars.find((p) => p.id === "leverage");
  const leverageUnscored = !leverage || leverage.score === null;

  /*
   * Sector mismatch is checked first. For a bank or an insurer the ratios
   * are not weak, they are undefined, so a data-coverage explanation would
   * misdescribe the problem.
   */
  let noGradeReason: string | null = null;
  let noGradeHeading: string | null = null;
  if (sector.applicability === "outOfModel") {
    noGradeReason = sector.outOfModelReason ?? null;
    noGradeHeading = "Outside this model";
  } else if (leverageUnscored) {
    noGradeReason =
      "No leverage ratio could be computed, so a grade would rest on " +
      "profitability and liquidity while ignoring the borrower's debt.";
    noGradeHeading = "Debt not readable";
  } else if (dataCoverage < COVERAGE_FLOOR) {
    noGradeReason =
      source === "upload"
        ? "Too few scorecard lines were mapped from the uploaded statements " +
          "for a grade to carry meaning."
        : "Too little of the scorecard resolved from the filings for a grade " +
          "to carry meaning.";
    noGradeHeading = source === "upload" ? "Too little mapped data" : "Too little filed data";
  }

  return {
    financialScore,
    adjustedScore,
    totalNotch,
    businessRiskNotch,
    grade: gradeFor(adjustedScore),
    pillars,
    flags,
    dataCoverage,
    graded: noGradeReason === null,
    noGradeReason,
    noGradeHeading,
    sector,
  };
}
