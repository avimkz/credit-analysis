/**
 * US-GAAP tag resolution.
 *
 * Every financial line is a *priority list* of candidate tags, because filers
 * tag the same economic line differently and abandon tags between years
 * without warning. Tesla's `LongTermDebtNoncurrent` stops in 2014;
 * UnitedHealth's `StockholdersEquity` stops in 2015. Both still appear in
 * `companyfacts`, so a resolver that takes the first tag with *any* data
 * silently reads a decade-old number. Resolution is therefore per period:
 * see `resolveValue` in facts.ts.
 */

export type Kind = "duration" | "instant";

/**
 * How to handle the sign of a reported value.
 *   - `none` (the default): take the value as filed. Required for anything
 *     whose negative is meaningful — a net loss, negative equity, a cash
 *     outflow from operations.
 *   - `abs`: always an outflow or expense; some filers sign it negative.
 *   - `positiveOnly`: a *net* figure. Positive means net expense and is
 *     usable; negative means net income and must be discarded, not flipped.
 *     Taking the absolute value here would turn net interest income into an
 *     interest expense and wreck coverage for any net-cash borrower.
 */
export type SignRule = "none" | "abs" | "positiveOnly";

export interface TagSpec {
  tag: string;
  sign?: SignRule;
}

export interface ConceptSpec {
  tags: (string | TagSpec)[];
  kind: Kind;
  /** Default sign rule for tags that do not override it. */
  sign?: SignRule;
}

export const CONCEPTS: Record<string, ConceptSpec> = {
  /* ---------------------------------------------------- income statement */
  revenue: {
    kind: "duration",
    tags: [
      "RevenueFromContractWithCustomerExcludingAssessedTax",
      "RevenueFromContractWithCustomerIncludingAssessedTax",
      "Revenues",
      "SalesRevenueNet",
      "SalesRevenueGoodsNet",
      "RevenuesNetOfInterestExpense",
      "TotalRevenuesAndOtherIncome",
    ],
  },
  costOfRevenue: {
    kind: "duration",
    tags: [
      "CostOfRevenue",
      "CostOfGoodsAndServicesSold",
      "CostOfGoodsSold",
      "CostOfServices",
      "CostOfRevenueExcludingDepreciationDepletionAndAmortization",
    ],
  },
  grossProfit: { kind: "duration", tags: ["GrossProfit"] },
  operatingIncome: {
    kind: "duration",
    tags: [
      "OperatingIncomeLoss",
      "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
    ],
  },
  netIncome: {
    kind: "duration",
    tags: [
      "NetIncomeLoss",
      "ProfitLoss",
      "NetIncomeLossAvailableToCommonStockholdersBasic",
    ],
  },
  interestExpense: {
    kind: "duration",
    sign: "abs",
    tags: [
      "InterestExpense",
      "InterestExpenseNonoperating",
      "InterestExpenseDebt",
      "InterestAndDebtExpense",
      "InterestExpenseBorrowings",
      "InterestExpenseOperating",
      // Net figures: usable only when they represent a net expense.
      { tag: "InterestIncomeExpenseNonoperatingNet", sign: "positiveOnly" },
      { tag: "InterestIncomeExpenseNet", sign: "positiveOnly" },
      // Last resort. Cash interest paid is not interest expense, but it is a
      // far better coverage denominator than nothing.
      "InterestPaidNet",
    ],
  },
  taxExpense: {
    kind: "duration",
    tags: ["IncomeTaxExpenseBenefit", "IncomeTaxExpenseBenefitContinuingOperations"],
  },
  depreciation: {
    kind: "duration",
    tags: [
      "DepreciationDepletionAndAmortization",
      "DepreciationAmortizationAndAccretionNet",
      "DepreciationAndAmortization",
      "Depreciation",
      "AmortizationOfIntangibleAssets",
    ],
  },

  /* ------------------------------------------------------- balance sheet */
  totalAssets: { kind: "instant", tags: ["Assets"] },
  currentAssets: { kind: "instant", tags: ["AssetsCurrent"] },
  totalLiabilities: { kind: "instant", tags: ["Liabilities"] },
  currentLiabilities: { kind: "instant", tags: ["LiabilitiesCurrent"] },
  equity: {
    kind: "instant",
    tags: [
      "StockholdersEquity",
      "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest",
    ],
  },
  cash: {
    kind: "instant",
    tags: [
      "CashAndCashEquivalentsAtCarryingValue",
      "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents",
      "CashAndCashEquivalentsIncludingRestrictedCash",
    ],
  },
  shortTermInvestments: {
    kind: "instant",
    tags: [
      "ShortTermInvestments",
      "AvailableForSaleSecuritiesDebtSecuritiesCurrent",
      "MarketableSecuritiesCurrent",
    ],
  },
  inventory: { kind: "instant", tags: ["InventoryNet", "InventoryGross"] },
  receivables: {
    kind: "instant",
    tags: [
      "AccountsReceivableNetCurrent",
      "ReceivablesNetCurrent",
      "AccountsAndOtherReceivablesNetCurrent",
    ],
  },
  payables: {
    kind: "instant",
    tags: ["AccountsPayableCurrent", "AccountsPayableAndAccruedLiabilitiesCurrent"],
  },
  goodwill: { kind: "instant", tags: ["Goodwill"] },
  intangibles: {
    kind: "instant",
    tags: [
      "FiniteLivedIntangibleAssetsNet",
      "IntangibleAssetsNetExcludingGoodwill",
    ],
  },

  /* ---------------------------------------------------------------- debt */
  /** Total current debt. The cleanest single tag when a filer uses it. */
  debtCurrent: { kind: "instant", tags: ["DebtCurrent"] },
  shortTermBorrowings: {
    kind: "instant",
    tags: [
      "ShortTermBorrowings",
      "OtherShortTermBorrowings",
      "ShortTermNonBankLoansAndNotesPayable",
    ],
  },
  commercialPaper: { kind: "instant", tags: ["CommercialPaper"] },
  longTermDebtCurrent: {
    kind: "instant",
    tags: [
      "LongTermDebtCurrent",
      "LongTermDebtAndCapitalLeaseObligationsCurrent",
      "LongTermDebtAndFinanceLeaseLiabilityCurrent",
    ],
  },
  longTermDebtNoncurrent: {
    kind: "instant",
    tags: [
      "LongTermDebtNoncurrent",
      "LongTermDebtAndCapitalLeaseObligations",
      "LongTermDebtAndFinanceLeaseLiabilityNoncurrent",
      "LongTermNotesPayable",
    ],
  },
  /** Total long-term debt *including* the current portion. */
  longTermDebtTotal: {
    kind: "instant",
    tags: ["LongTermDebt", "DebtLongtermAndShorttermCombinedAmount"],
  },
  /**
   * Finance leases, reported for disclosure only. They are NOT folded into
   * total debt: the `...AndCapitalLeaseObligations` tags already include
   * them where a filer uses those, so adding them would double-count, and
   * substituting them when no debt tag resolves understates leverage badly
   * (see the note in facts.ts).
   */
  financeLeaseNoncurrent: { kind: "instant", tags: ["FinanceLeaseLiabilityNoncurrent"] },
  financeLeaseCurrent: { kind: "instant", tags: ["FinanceLeaseLiabilityCurrent"] },

  operatingLeaseLiability: {
    kind: "instant",
    tags: ["OperatingLeaseLiabilityNoncurrent"],
  },
  operatingLeaseLiabilityCurrent: {
    kind: "instant",
    tags: ["OperatingLeaseLiabilityCurrent"],
  },

  /* ------------------------------------------------------------ cashflow */
  cfo: {
    kind: "duration",
    tags: [
      "NetCashProvidedByUsedInOperatingActivities",
      "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
    ],
  },
  capex: {
    kind: "duration",
    sign: "abs",
    tags: [
      "PaymentsToAcquirePropertyPlantAndEquipment",
      "PaymentsToAcquireProductiveAssets",
      "PaymentsForCapitalImprovements",
      "PaymentsToAcquireOtherPropertyPlantAndEquipment",
    ],
  },
  dividends: {
    kind: "duration",
    sign: "abs",
    tags: [
      "PaymentsOfDividends",
      "PaymentsOfDividendsCommonStock",
      "PaymentsOfDistributionsToAffiliates",
    ],
  },
  buybacks: {
    kind: "duration",
    sign: "abs",
    tags: ["PaymentsForRepurchaseOfCommonStock"],
  },
};

export type ConceptName = keyof typeof CONCEPTS;

/** Normalizes the mixed string / object tag list into objects. */
export function tagSpecs(spec: ConceptSpec): { tag: string; sign: SignRule }[] {
  const fallback: SignRule = spec.sign ?? "none";
  return spec.tags.map((t) =>
    typeof t === "string"
      ? { tag: t, sign: fallback }
      : { tag: t.tag, sign: t.sign ?? fallback },
  );
}

/** Applies a sign rule, returning null when the value must be discarded. */
export function applySign(value: number, sign: SignRule): number | null {
  if (sign === "abs") return Math.abs(value);
  if (sign === "positiveOnly") return value > 0 ? value : null;
  return value;
}
