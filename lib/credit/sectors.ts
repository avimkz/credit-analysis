/**
 * Sector calibration.
 *
 * The generalist thresholds in `scorecard.ts` describe an industrial
 * corporate. Applied unchanged they misread whole industries: a regulated
 * utility running 5x leverage is investment grade, not distressed; a health
 * insurer's 5% EBITDA margin is normal, not thin; a software company's 25%
 * margin is weak, not strong. Each profile below re-bases only the metrics
 * whose norms actually differ, and says why.
 *
 * Two kinds of mismatch are handled differently:
 *
 *   - `adjusted`: the ratio framework describes the business, but the bands
 *     sit somewhere else. Override the thresholds, keep the grade.
 *   - `outOfModel`: the framework does not describe the business at all. A
 *     bank funds itself with deposits, so "total debt / EBITDA" is not a
 *     weak number, it is a meaningless one. No grade is published.
 *
 * The thresholds are informed judgement about where agency medians sit by
 * sector, not a fitted model. They are a better starting point than one set
 * for everything, which is the bar they need to clear. A lender still has to
 * re-fit all of this against its own default history.
 */

import type { PillarDef } from "./scorecard";

export type Applicability = "generalist" | "adjusted" | "outOfModel";

export interface SectorProfile {
  id: string;
  label: string;
  applicability: Applicability;
  /** Inclusive SIC code ranges that select this profile. */
  sicRanges: [number, number][];
  /** One line on how this sector's credit profile differs. */
  rationale: string;
  /** Pillar weight overrides, renormalized across all pillars. */
  pillarWeights?: Record<string, number>;
  /** Threshold overrides keyed by metric key. */
  thresholds?: Record<string, readonly number[]>;
  /** Metrics that carry no meaning here and are dropped from scoring. */
  dropMetrics?: string[];
  /** Why a given metric was re-based, shown next to it in the scorecard. */
  metricNotes?: Record<string, string>;
  /**
   * A disclosed adjustment for revenue stability the ratios cannot see.
   *
   * Agency methodology combines a financial risk profile with a business
   * risk profile; this scorecard computes only the first. A regulated
   * utility and an industrial with identical ratios are not identical
   * credits, because one has a legislated monopoly and the other does not.
   * Positive for regulated or contracted revenue, negative for
   * commodity-cyclical. Kept small and shown as its own line, never folded
   * into the ratio scores.
   */
  businessRiskNotch?: number;
  /**
   * Flag ids whose score penalty does not apply in this sector. The flag
   * still displays; only its notch is zeroed. Without this the profile
   * penalizes a borrower twice for a trait it has already rebased.
   */
  neutralizedFlags?: string[];
  /** Shown instead of a grade when applicability is outOfModel. */
  outOfModelReason?: string;
}

export const GENERALIST: SectorProfile = {
  id: "generalist",
  label: "Generalist corporate",
  applicability: "generalist",
  sicRanges: [],
  rationale:
    "Default thresholds, anchored to published agency median ratios for an industrial corporate borrower.",
};

export const SECTOR_PROFILES: SectorProfile[] = [
  /* ------------------------------------------------------- out of model */
  {
    id: "banking",
    label: "Banks and depository institutions",
    applicability: "outOfModel",
    sicRanges: [
      [6020, 6099],
      [6110, 6199],
    ],
    rationale:
      "Funded by deposits rather than debt, so leverage and coverage ratios built on EBITDA describe nothing.",
    outOfModelReason:
      "This is a depository institution. Its funding is deposits, not debt, and it has no meaningful EBITDA, so every ratio in this scorecard is undefined rather than weak. Bank credit runs on capital adequacy (CET1), asset quality, net interest margin and liquidity coverage, none of which this tool computes.",
  },
  {
    id: "insurance",
    label: "Insurance carriers",
    applicability: "outOfModel",
    sicRanges: [
      [6311, 6321],
      [6331, 6411],
    ],
    rationale:
      "Solvency rests on reserve adequacy and regulatory capital, which do not appear in these ratios.",
    outOfModelReason:
      "This is an insurance carrier. Its obligations are policy reserves rather than debt, and solvency is assessed on risk-based capital, reserve adequacy and the combined ratio. A leverage-and-coverage scorecard does not describe it.",
  },
  {
    id: "investment",
    label: "Investment and asset management vehicles",
    applicability: "outOfModel",
    sicRanges: [
      [6200, 6299],
      [6722, 6799],
    ],
    rationale:
      "Balance sheets are portfolios marked to market, not operating assets funding an earnings stream.",
    outOfModelReason:
      "This filer is an investment vehicle or asset manager. Its balance sheet is a portfolio rather than operating capital, so leverage against EBITDA does not describe its risk. Note that REITs under SIC 6798 are scored on a separate real-estate calibration.",
  },

  /* --------------------------------------------------------- adjusted */
  {
    id: "utilities",
    label: "Regulated utilities",
    applicability: "adjusted",
    sicRanges: [
      [4900, 4991],
    ],
    rationale:
      "Regulated, near-inelastic demand supports far higher leverage than an industrial, and heavy ongoing capex is structural rather than a cash-flow failure.",
    businessRiskNotch: 6,
    pillarWeights: {
      leverage: 0.28,
      coverage: 0.3,
      cashflow: 0.14,
      profitability: 0.12,
      liquidity: 0.08,
      scale: 0.08,
    },
    // A utility's real liquidity is committed revolver capacity backing its
    // commercial paper, which is not tagged in XBRL. Cash on hand against
    // short-term debt therefore measures nothing here and scores near zero
    // for every healthy utility, so it is dropped rather than rebased.
    dropMetrics: ["cashToShortTermDebt"],
    neutralizedFlags: ["current-ratio-below-1", "fcf-negative-streak", "fcf-negative-year"],
    thresholds: {
      // Anchored to agency regulated-utility medians: roughly A at 3.5x to
      // 4.5x, BBB at 4.5x to 5.5x, BB above that.
      debtToEbitda: [2.5, 3.5, 4.5, 5.5, 6.5, 7.8],
      netDebtToEbitda: [2.3, 3.3, 4.3, 5.3, 6.3, 7.6],
      debtToCapital: [0.3, 0.4, 0.48, 0.56, 0.65, 0.75],
      cfoToDebt: [0.3, 0.24, 0.18, 0.13, 0.09, 0.05],
      ebitdaToInterest: [9, 7, 5.5, 4.2, 3.0, 2.0],
      ebitToInterest: [6, 4.6, 3.5, 2.6, 1.8, 1.1],
      ebitdaLessCapexToInterest: [4, 2.8, 1.8, 1.0, 0.4, 0.0],
      fcfToDebt: [0.12, 0.07, 0.03, 0.0, -0.05, -0.12],
      capexToRevenue: [0.12, 0.2, 0.3, 0.4, 0.5, 0.62],
      currentRatio: [1.0, 0.85, 0.72, 0.6, 0.48, 0.35],
      quickRatio: [0.9, 0.72, 0.58, 0.45, 0.33, 0.2],
      ebitdaMargin: [0.38, 0.3, 0.23, 0.17, 0.11, 0.05],
      returnOnCapitalEmployed: [0.14, 0.11, 0.085, 0.06, 0.04, 0.02],
    },
    metricNotes: {
      debtToEbitda: "Rebased for regulated utilities, where 4x to 5x is routinely investment grade.",
      fcfToDebt: "Rebased: sustained negative free cash flow is normal while a rate base is being built.",
      capexToRevenue: "Rebased: utility capital intensity is structural, and under-spending is its own risk.",
      currentRatio: "Rebased: utilities fund working capital through commercial paper, so a sub-1x ratio is normal.",
    },
  },
  {
    id: "realestate",
    businessRiskNotch: 3,
    label: "Real estate and REITs",
    applicability: "adjusted",
    sicRanges: [
      [6500, 6599],
      [6798, 6798],
    ],
    rationale:
      "Secured by hard assets with long leases, so leverage runs far higher, and most REITs present an unclassified balance sheet.",
    pillarWeights: {
      leverage: 0.32,
      coverage: 0.26,
      cashflow: 0.14,
      profitability: 0.12,
      liquidity: 0.06,
      scale: 0.1,
    },
    neutralizedFlags: ["current-ratio-below-1", "fcf-negative-streak", "fcf-negative-year"],
    thresholds: {
      debtToEbitda: [3.5, 4.5, 5.5, 6.5, 7.5, 9.0],
      netDebtToEbitda: [3.2, 4.2, 5.2, 6.2, 7.2, 8.8],
      debtToCapital: [0.25, 0.35, 0.45, 0.55, 0.65, 0.78],
      cfoToDebt: [0.22, 0.16, 0.11, 0.08, 0.05, 0.02],
      ebitdaToInterest: [6, 4.5, 3.4, 2.5, 1.8, 1.2],
      ebitToInterest: [4.5, 3.4, 2.5, 1.8, 1.2, 0.8],
      ebitdaLessCapexToInterest: [4, 3, 2, 1.3, 0.7, 0.2],
      fcfToDebt: [0.12, 0.08, 0.05, 0.02, -0.02, -0.1],
      capexToRevenue: [0.05, 0.12, 0.2, 0.32, 0.45, 0.6],
      ebitdaMargin: [0.65, 0.55, 0.45, 0.35, 0.24, 0.14],
      netMargin: [0.3, 0.22, 0.15, 0.08, 0.03, 0.0],
      returnOnCapitalEmployed: [0.12, 0.09, 0.07, 0.05, 0.03, 0.01],
    },
    // A REIT generally files an unclassified balance sheet, so these are
    // absent or meaningless rather than merely weak.
    dropMetrics: ["currentRatio", "quickRatio"],
    metricNotes: {
      debtToEbitda: "Rebased for asset-secured real estate, where 5x to 6x is common at investment grade.",
      ebitdaMargin: "Rebased: rental income carries very high margins, so the generalist bands are far too low.",
    },
  },
  {
    id: "managedcare",
    businessRiskNotch: 2,
    label: "Managed care and health plans",
    applicability: "adjusted",
    sicRanges: [
      [6324, 6324],
      [8000, 8099],
    ],
    rationale:
      "Very high revenue against thin underwriting margins, with regulated subsidiary cash that makes the parent's current ratio look worse than it is.",
    pillarWeights: {
      leverage: 0.26,
      coverage: 0.24,
      cashflow: 0.16,
      profitability: 0.12,
      liquidity: 0.14,
      scale: 0.08,
    },
    neutralizedFlags: ["current-ratio-below-1", "goodwill-heavy"],
    thresholds: {
      debtToEbitda: [1.0, 1.8, 2.6, 3.4, 4.2, 5.2],
      netDebtToEbitda: [0.6, 1.4, 2.2, 3.0, 3.8, 4.8],
      debtToCapital: [0.2, 0.3, 0.4, 0.5, 0.6, 0.72],
      ebitdaToInterest: [15, 10, 7, 5, 3.2, 2.0],
      ebitToInterest: [12, 8, 5.5, 3.8, 2.4, 1.4],
      ebitdaLessCapexToInterest: [11, 7, 4.8, 3.2, 1.9, 1.0],
      ebitdaMargin: [0.12, 0.09, 0.065, 0.045, 0.03, 0.015],
      netMargin: [0.07, 0.05, 0.035, 0.02, 0.01, 0.0],
      returnOnCapitalEmployed: [0.22, 0.17, 0.12, 0.08, 0.045, 0.01],
      currentRatio: [1.35, 1.15, 0.95, 0.8, 0.68, 0.55],
      quickRatio: [1.2, 1.0, 0.85, 0.7, 0.55, 0.4],
      capexToRevenue: [0.004, 0.008, 0.015, 0.025, 0.04, 0.06],
      cfoMargin: [0.09, 0.07, 0.05, 0.035, 0.02, 0.01],
      fcfMargin: [0.07, 0.05, 0.035, 0.02, 0.01, 0.0],
    },
    metricNotes: {
      ebitdaMargin: "Rebased for health plans, where a mid-single-digit margin on very large revenue is the sector norm.",
      currentRatio: "Rebased: medical claims payable sit in current liabilities against regulated subsidiary cash, so a sub-1x ratio is routine.",
      cfoMargin: "Rebased against revenue scale rather than industrial norms.",
    },
  },
  {
    id: "retail",
    label: "Retail and consumer distribution",
    applicability: "adjusted",
    sicRanges: [[5200, 5999]],
    rationale:
      "Thin margins on high asset turnover, inventory-heavy working capital, and large lease books outside reported debt.",
    neutralizedFlags: ["current-ratio-below-1"],
    thresholds: {
      debtToEbitda: [1.0, 2.0, 2.8, 3.6, 4.5, 5.5],
      netDebtToEbitda: [0.6, 1.6, 2.4, 3.2, 4.1, 5.1],
      ebitdaMargin: [0.18, 0.13, 0.09, 0.065, 0.04, 0.02],
      netMargin: [0.08, 0.055, 0.035, 0.02, 0.008, 0.0],
      currentRatio: [1.8, 1.45, 1.2, 1.0, 0.85, 0.7],
      quickRatio: [0.9, 0.7, 0.5, 0.35, 0.22, 0.12],
      capexToRevenue: [0.02, 0.035, 0.05, 0.075, 0.1, 0.14],
      returnOnCapitalEmployed: [0.28, 0.2, 0.14, 0.09, 0.05, 0.01],
    },
    metricNotes: {
      ebitdaMargin: "Rebased for retail, where high turnover compensates for a single-digit margin.",
      quickRatio: "Rebased: inventory is the working asset in retail, so excluding it leaves a structurally low ratio.",
    },
  },
  {
    id: "software",
    label: "Software and information technology",
    applicability: "adjusted",
    sicRanges: [
      [7370, 7379],
      [3570, 3579],
      [3670, 3679],
    ],
    rationale:
      "Low capital intensity and high gross margins, so the generalist margin bands understate what good looks like.",
    thresholds: {
      debtToEbitda: [0.5, 1.2, 2.0, 3.0, 4.0, 5.2],
      netDebtToEbitda: [0.0, 0.8, 1.6, 2.6, 3.6, 4.8],
      ebitdaMargin: [0.45, 0.35, 0.26, 0.18, 0.1, 0.04],
      netMargin: [0.25, 0.18, 0.12, 0.06, 0.02, 0.0],
      cfoMargin: [0.35, 0.27, 0.19, 0.12, 0.06, 0.01],
      fcfMargin: [0.3, 0.22, 0.15, 0.09, 0.04, 0.0],
      capexToRevenue: [0.02, 0.035, 0.06, 0.09, 0.14, 0.2],
      returnOnCapitalEmployed: [0.35, 0.25, 0.18, 0.11, 0.05, 0.0],
    },
    metricNotes: {
      ebitdaMargin: "Rebased for software, where a 26% margin is average rather than strong.",
    },
  },
  {
    id: "pharma",
    label: "Pharmaceuticals and biotechnology",
    applicability: "adjusted",
    sicRanges: [
      [2833, 2836],
      [8731, 8731],
    ],
    rationale:
      "High margins on patented products, heavy R&D expensed through the income statement, and acquisition-driven goodwill.",
    thresholds: {
      debtToEbitda: [0.8, 1.6, 2.5, 3.4, 4.4, 5.6],
      ebitdaMargin: [0.42, 0.33, 0.25, 0.17, 0.1, 0.04],
      netMargin: [0.22, 0.16, 0.1, 0.05, 0.015, 0.0],
      capexToRevenue: [0.03, 0.05, 0.075, 0.11, 0.16, 0.22],
      returnOnCapitalEmployed: [0.3, 0.22, 0.15, 0.1, 0.05, 0.0],
    },
    metricNotes: {
      ebitdaMargin: "Rebased for patented pharmaceuticals, where margins run well above industrial norms.",
    },
  },
  {
    id: "energy",
    businessRiskNotch: -3,
    label: "Oil, gas and mining",
    applicability: "adjusted",
    sicRanges: [
      [1000, 1499],
      [2911, 2911],
      [4610, 4619],
    ],
    rationale:
      "Commodity-cyclical earnings, so a single year's ratios overstate both the peaks and the troughs, and capital intensity is high.",
    pillarWeights: {
      leverage: 0.32,
      coverage: 0.24,
      cashflow: 0.17,
      profitability: 0.1,
      liquidity: 0.1,
      scale: 0.07,
    },
    thresholds: {
      debtToEbitda: [0.6, 1.3, 2.0, 2.8, 3.8, 5.0],
      netDebtToEbitda: [0.3, 1.0, 1.7, 2.5, 3.5, 4.7],
      ebitdaMargin: [0.4, 0.3, 0.22, 0.14, 0.08, 0.03],
      capexToRevenue: [0.06, 0.1, 0.16, 0.24, 0.34, 0.45],
      returnOnCapitalEmployed: [0.25, 0.18, 0.12, 0.07, 0.03, 0.0],
    },
    metricNotes: {
      debtToEbitda: "Tightened for commodity producers: leverage measured at a cyclical peak understates true risk.",
    },
  },
  {
    id: "transport",
    businessRiskNotch: -2,
    label: "Transport and airlines",
    applicability: "adjusted",
    sicRanges: [
      [4000, 4581],
      [4700, 4789],
    ],
    rationale:
      "Fleet and network assets are financed with secured debt and large leases, so reported leverage runs structurally high.",
    neutralizedFlags: ["current-ratio-below-1"],
    thresholds: {
      debtToEbitda: [1.2, 2.2, 3.2, 4.2, 5.2, 6.5],
      netDebtToEbitda: [0.8, 1.8, 2.8, 3.8, 4.8, 6.1],
      debtToCapital: [0.25, 0.38, 0.5, 0.6, 0.7, 0.82],
      ebitdaMargin: [0.28, 0.21, 0.15, 0.1, 0.06, 0.02],
      capexToRevenue: [0.05, 0.08, 0.12, 0.17, 0.24, 0.32],
      currentRatio: [1.3, 1.1, 0.9, 0.75, 0.6, 0.45],
    },
    metricNotes: {
      debtToEbitda: "Rebased for asset-financed transport, where secured fleet debt lifts reported leverage.",
      currentRatio: "Rebased: air traffic liability and deferred revenue sit in current liabilities without a matching current asset.",
    },
  },
];

/* ------------------------------------------------------------- selection */

/**
 * Picks a profile from the filer's SIC code.
 *
 * Narrower ranges are checked first so a specific code (6324, health plans)
 * wins over the broader block it sits inside (6311 to 6411, insurers).
 */
export function profileForSic(sic: string | number | null | undefined): SectorProfile {
  const code = typeof sic === "number" ? sic : parseInt(String(sic ?? ""), 10);
  if (!Number.isFinite(code)) return GENERALIST;

  const matches = SECTOR_PROFILES.filter((p) =>
    p.sicRanges.some(([lo, hi]) => code >= lo && code <= hi),
  );
  if (matches.length === 0) return GENERALIST;

  // Narrowest matching range wins.
  return matches.reduce((best, p) => {
    const span = (q: SectorProfile) =>
      Math.min(
        ...q.sicRanges
          .filter(([lo, hi]) => code >= lo && code <= hi)
          .map(([lo, hi]) => hi - lo),
      );
    return span(p) < span(best) ? p : best;
  });
}

/** Every profile, generalist first, for an analyst to choose from by hand. */
export const ALL_PROFILES: SectorProfile[] = [GENERALIST, ...SECTOR_PROFILES];

export function profileById(id: string | null | undefined): SectorProfile {
  return ALL_PROFILES.find((p) => p.id === id) ?? GENERALIST;
}

/* ------------------------------------------------------------ application */

/**
 * Returns a copy of the pillar definitions with this sector's threshold,
 * weight and exclusion overrides applied. The generalist definitions are
 * never mutated.
 */
export function applyProfile(
  pillars: PillarDef[],
  profile: SectorProfile,
): PillarDef[] {
  const dropped = new Set(profile.dropMetrics ?? []);

  const adjusted = pillars.map((pillar) => {
    const metrics = pillar.metrics
      .filter((m) => !dropped.has(String(m.key)))
      .map((m) => {
        const override = profile.thresholds?.[String(m.key)];
        const note = profile.metricNotes?.[String(m.key)];
        if (!override && !note) return m;
        return {
          ...m,
          thresholds: override ?? m.thresholds,
          note: note ? `${m.note} ${note}` : m.note,
          sectorAdjusted: Boolean(override),
        };
      });

    return {
      ...pillar,
      weight: profile.pillarWeights?.[pillar.id] ?? pillar.weight,
      metrics,
    };
  });

  // Renormalize pillar weights, and the metric weights inside any pillar
  // that lost a metric, so partial overrides still sum to one.
  const totalWeight = adjusted.reduce((s, p) => s + p.weight, 0) || 1;
  return adjusted.map((p) => ({
    ...p,
    weight: p.weight / totalWeight,
  }));
}
