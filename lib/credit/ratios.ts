/**
 * Credit ratios, computed per fiscal year.
 *
 * Conventions used throughout:
 *   - A ratio is null when any input is missing. Nulls propagate rather than
 *     defaulting to zero, because a zero reads as a real (and alarming) value.
 *   - Coverage ratios return null when interest expense is zero or absent.
 *     A debt-free borrower has undefined coverage, not infinite coverage; the
 *     scorecard handles that case separately.
 */
import type { AnnualPeriod } from "../sec/facts";

export interface RatioSet {
  label: string;
  fiscalYear: number;
  end: string;

  /* leverage */
  debtToEbitda: number | null;
  netDebtToEbitda: number | null;
  debtToCapital: number | null;
  debtToEquity: number | null;
  liabilitiesToAssets: number | null;
  cfoToDebt: number | null;

  /* coverage */
  ebitdaToInterest: number | null;
  ebitToInterest: number | null;
  ebitdaLessCapexToInterest: number | null;

  /* liquidity */
  currentRatio: number | null;
  quickRatio: number | null;
  cashToShortTermDebt: number | null;

  /* profitability */
  grossMargin: number | null;
  ebitdaMargin: number | null;
  operatingMargin: number | null;
  netMargin: number | null;
  returnOnAssets: number | null;
  returnOnEquity: number | null;
  returnOnCapitalEmployed: number | null;

  /* cash flow */
  cfoMargin: number | null;
  fcfMargin: number | null;
  fcfToDebt: number | null;
  capexToRevenue: number | null;

  /* structure */
  goodwillToAssets: number | null;
  revenue: number | null;
  netCashPosition: boolean | null;
}

/** Division yielding null unless both sides exist and the denominator is non-zero. */
function div(num: number | null, den: number | null): number | null {
  if (num === null || den === null) return null;
  if (!Number.isFinite(num) || !Number.isFinite(den)) return null;
  if (den === 0) return null;
  return num / den;
}

/** Coverage denominators must be strictly positive to mean anything. */
function cover(num: number | null, interest: number | null): number | null {
  if (interest === null || interest <= 0) return null;
  if (num === null) return null;
  return num / interest;
}

export function computeRatios(p: AnnualPeriod): RatioSet {
  const capital =
    p.totalDebt !== null && p.equity !== null ? p.totalDebt + p.equity : null;

  const quickAssets =
    p.currentAssets !== null ? p.currentAssets - (p.inventory ?? 0) : null;

  const ebitdaLessCapex =
    p.ebitda !== null && p.capex !== null ? p.ebitda - p.capex : null;

  // Leverage against negative EBITDA is not a number an analyst can use; the
  // scorecard treats missing-because-negative as a worst-case flag instead.
  const positiveEbitda = p.ebitda !== null && p.ebitda > 0 ? p.ebitda : null;

  return {
    label: p.label,
    fiscalYear: p.fiscalYear,
    end: p.end,

    debtToEbitda: div(p.totalDebt, positiveEbitda),
    netDebtToEbitda: div(
      p.netDebt === null ? null : Math.max(p.netDebt, 0),
      positiveEbitda,
    ),
    debtToCapital: div(p.totalDebt, capital !== null && capital > 0 ? capital : null),
    debtToEquity: div(p.totalDebt, p.equity !== null && p.equity > 0 ? p.equity : null),
    liabilitiesToAssets: div(p.totalLiabilities, p.totalAssets),
    cfoToDebt: div(p.cfo, p.totalDebt !== null && p.totalDebt > 0 ? p.totalDebt : null),

    ebitdaToInterest: cover(p.ebitda, p.interestExpense),
    ebitToInterest: cover(p.ebit, p.interestExpense),
    ebitdaLessCapexToInterest: cover(ebitdaLessCapex, p.interestExpense),

    currentRatio: div(p.currentAssets, p.currentLiabilities),
    quickRatio: div(quickAssets, p.currentLiabilities),
    cashToShortTermDebt: div(
      p.cash !== null ? p.cash + (p.shortTermInvestments ?? 0) : null,
      p.shortTermDebt !== null && p.shortTermDebt > 0 ? p.shortTermDebt : null,
    ),

    grossMargin: div(p.grossProfit, p.revenue),
    ebitdaMargin: div(p.ebitda, p.revenue),
    operatingMargin: div(p.operatingIncome ?? p.ebit, p.revenue),
    netMargin: div(p.netIncome, p.revenue),
    returnOnAssets: div(p.netIncome, p.totalAssets),
    returnOnEquity: div(p.netIncome, p.equity !== null && p.equity > 0 ? p.equity : null),
    returnOnCapitalEmployed: div(p.ebit, capital !== null && capital > 0 ? capital : null),

    cfoMargin: div(p.cfo, p.revenue),
    fcfMargin: div(p.freeCashFlow, p.revenue),
    fcfToDebt: div(p.freeCashFlow, p.totalDebt !== null && p.totalDebt > 0 ? p.totalDebt : null),
    capexToRevenue: div(p.capex, p.revenue),

    goodwillToAssets: div(
      p.goodwill !== null ? p.goodwill + (p.intangibles ?? 0) : null,
      p.totalAssets,
    ),
    revenue: p.revenue,
    netCashPosition: p.netDebt === null ? null : p.netDebt < 0,
  };
}

/* ------------------------------------------------------------------ trends */

export interface Trend {
  /** Compound annual growth rate across the window, or null if unusable. */
  cagr: number | null;
  /** Change from the prior year, in the metric's own units. */
  yoyChange: number | null;
  /** Direction of the latest move: +1 improving, -1 deteriorating, 0 flat. */
  direction: -1 | 0 | 1;
  /** Consecutive most-recent years the value was negative. */
  negativeStreak: number;
}

export function seriesOf(ratios: RatioSet[], key: keyof RatioSet): (number | null)[] {
  return ratios.map((r) => {
    const v = r[key];
    return typeof v === "number" ? v : null;
  });
}

/** Trend of a series read oldest-to-newest. `higherIsBetter` sets the sign. */
export function trendOf(values: (number | null)[], higherIsBetter: boolean): Trend {
  const present = values
    .map((v, i) => ({ v, i }))
    .filter((e): e is { v: number; i: number } => e.v !== null);

  if (present.length < 2) {
    return { cagr: null, yoyChange: null, direction: 0, negativeStreak: 0 };
  }

  const first = present[0];
  const last = present[present.length - 1];
  const prev = present[present.length - 2];

  const years = Math.max(1, last.i - first.i);
  const cagr = first.v > 0 && last.v > 0 ? (last.v / first.v) ** (1 / years) - 1 : null;
  const yoyChange = last.v - prev.v;

  // 2% of the prior level, so rounding wobble does not read as a trend.
  const threshold = Math.abs(prev.v) * 0.02;
  const raw = Math.abs(yoyChange) <= threshold ? 0 : yoyChange > 0 ? 1 : -1;
  const direction = (raw === 0 ? 0 : higherIsBetter ? raw : -raw) as -1 | 0 | 1;

  let negativeStreak = 0;
  for (let i = values.length - 1; i >= 0; i--) {
    const v = values[i];
    if (v === null) break;
    if (v < 0) negativeStreak++;
    else break;
  }

  return { cagr, yoyChange, direction, negativeStreak };
}
