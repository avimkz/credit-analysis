/**
 * Turns SEC `companyfacts` XBRL into a set of comparable fiscal years.
 *
 * The raw payload is every fact the filer ever tagged, with overlapping
 * periods, restatements, abandoned tags, and multiple units. The work here:
 *
 *   - keep only annual durations (~365 days from a 10-K) and point-in-time
 *     balances, keyed by period end, preferring the latest filing so
 *     restatements supersede originals
 *   - resolve each financial line *per period*, walking its candidate tags in
 *     priority order until one has a value for that period. Resolving once
 *     globally reads stale tags: Tesla's `LongTermDebtNoncurrent` ends in
 *     2014 but still exists, so a global resolver reports 2014 debt forever
 *   - label fiscal years from the period end date, never from the `fy` field,
 *     which carries the fiscal year of the *filing* and so marks a 10-K's
 *     comparative columns with the current year
 *   - derive the lines filers do not tag directly: EBITDA, total debt, FCF
 */
import { CONCEPTS, applySign, tagSpecs, type ConceptSpec } from "./concepts";
import { padCik, secFetchJson } from "./client";

/* --------------------------------------------------------------- raw types */

interface RawFact {
  start?: string;
  end: string;
  val: number;
  accn?: string;
  fy?: number;
  fp?: string;
  form?: string;
  filed?: string;
  frame?: string;
}

interface RawCompanyFacts {
  cik: number;
  entityName: string;
  facts: Record<string, Record<string, { units: Record<string, RawFact[]> }>>;
}

/* ----------------------------------------------------------- public types */

export interface AnnualPeriod {
  label: string;
  fiscalYear: number;
  start: string;
  end: string;

  revenue: number | null;
  costOfRevenue: number | null;
  grossProfit: number | null;
  operatingIncome: number | null;
  netIncome: number | null;
  interestExpense: number | null;
  taxExpense: number | null;
  depreciation: number | null;
  ebit: number | null;
  ebitda: number | null;
  /** True when no D&A tag resolved, so EBITDA here is really EBIT. */
  ebitdaExcludesDepreciation: boolean;

  totalAssets: number | null;
  currentAssets: number | null;
  totalLiabilities: number | null;
  currentLiabilities: number | null;
  equity: number | null;
  cash: number | null;
  shortTermInvestments: number | null;
  inventory: number | null;
  receivables: number | null;
  payables: number | null;
  goodwill: number | null;
  intangibles: number | null;

  shortTermDebt: number | null;
  longTermDebt: number | null;
  totalDebt: number | null;
  netDebt: number | null;
  operatingLeaseLiability: number | null;

  cfo: number | null;
  capex: number | null;
  freeCashFlow: number | null;
  dividends: number | null;
  buybacks: number | null;
}

export interface FinancialHistory {
  cik: string;
  entityName: string;
  periods: AnnualPeriod[];
  /** Lines no candidate tag could supply for the most recent period. */
  unresolved: string[];
  /** Which us-gaap tag supplied each line in the most recent period. */
  tagsUsed: Record<string, string>;
}

/* ------------------------------------------------------------- extraction */

const DAY = 86_400_000;

function daysBetween(a: string, b: string): number {
  return Math.abs(new Date(b).getTime() - new Date(a).getTime()) / DAY;
}

/** Later `filed` date wins, so a restatement supersedes the original. */
function preferNewer(a: RawFact, b: RawFact): RawFact {
  return (b.filed ?? "") > (a.filed ?? "") ? b : a;
}

const ANNUAL_FORMS = new Set(["10-K", "10-K/A", "20-F", "20-F/A", "40-F", "10-KT"]);

/**
 * Annual duration facts keyed by period end. One 10-K carries two or three
 * comparative years, so a single filing populates several keys.
 */
function annualDurations(facts: RawFact[]): Map<string, RawFact> {
  const out = new Map<string, RawFact>();
  for (const f of facts) {
    if (!f.start || !f.end) continue;
    if (!f.form || !ANNUAL_FORMS.has(f.form)) continue;
    const span = daysBetween(f.start, f.end);
    if (span < 330 || span > 400) continue; // rejects quarters and two-year spans
    const prev = out.get(f.end);
    out.set(f.end, prev ? preferNewer(prev, f) : f);
  }
  return out;
}

/** Point-in-time facts keyed by balance date, from any form. */
function instants(facts: RawFact[]): Map<string, RawFact> {
  const out = new Map<string, RawFact>();
  for (const f of facts) {
    if (f.start || !f.end) continue;
    const prev = out.get(f.end);
    out.set(f.end, prev ? preferNewer(prev, f) : f);
  }
  return out;
}

/** Monetary units only; ignores shares, rates and per-share values. */
function monetaryFacts(raw: RawCompanyFacts, tag: string): RawFact[] | null {
  for (const taxonomy of ["us-gaap", "ifrs-full"]) {
    const usd = raw.facts?.[taxonomy]?.[tag]?.units?.USD;
    if (usd?.length) return usd;
  }
  return null;
}

interface Candidate {
  tag: string;
  sign: "none" | "abs" | "positiveOnly";
  byEnd: Map<string, RawFact>;
}

/** Every candidate tag that has usable rows, in priority order. */
function buildCandidates(raw: RawCompanyFacts, spec: ConceptSpec): Candidate[] {
  const out: Candidate[] = [];
  for (const { tag, sign } of tagSpecs(spec)) {
    const facts = monetaryFacts(raw, tag);
    if (!facts) continue;
    const byEnd = spec.kind === "duration" ? annualDurations(facts) : instants(facts);
    if (byEnd.size === 0) continue;
    out.push({ tag, sign, byEnd });
  }
  return out;
}

interface Resolved {
  value: number;
  tag: string;
}

/**
 * Resolve one line for one period end, tolerating small fiscal-calendar
 * drift: a 52/53-week filer's year end moves a few days between years.
 *
 * Candidates are walked in priority order and the first that produces a
 * usable value for *this* period wins, so an abandoned tag is skipped
 * instead of silently supplying a decade-old figure.
 */
function resolveValue(
  candidates: Candidate[],
  end: string,
  tolerance = 8,
): Resolved | null {
  for (const cand of candidates) {
    let fact = cand.byEnd.get(end);

    if (!fact) {
      let best: { f: RawFact; d: number } | null = null;
      for (const [key, f] of cand.byEnd) {
        const d = daysBetween(key, end);
        if (d <= tolerance && (!best || d < best.d)) best = { f, d };
      }
      fact = best?.f;
    }

    if (!fact || !Number.isFinite(fact.val)) continue;
    const value = applySign(fact.val, cand.sign);
    if (value === null) continue; // e.g. net interest income, not an expense
    return { value, tag: cand.tag };
  }
  return null;
}

function sumDefined(...vals: (number | null)[]): number | null {
  const present = vals.filter((v): v is number => v !== null && Number.isFinite(v));
  return present.length ? present.reduce((a, b) => a + b, 0) : null;
}

/**
 * Fiscal-year label from the period end date.
 *
 * A year ending January to May is conventionally the prior calendar year's
 * fiscal year: Dollar General's year to 30 Jan 2026 is fiscal 2025.
 */
function fiscalYearFor(end: string): number {
  const d = new Date(end);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  return month <= 5 ? year - 1 : year;
}

/** Collapses end dates that are the same fiscal year end under calendar drift. */
function dedupeEnds(ends: string[]): string[] {
  const sorted = [...new Set(ends)].sort().reverse();
  const kept: string[] = [];
  for (const end of sorted) {
    if (kept.some((k) => daysBetween(k, end) < 60)) continue;
    kept.push(end);
  }
  return kept;
}

/* ----------------------------------------------------------------- public */

export async function fetchFinancialHistory(
  cik: string,
  maxYears = 6,
): Promise<FinancialHistory> {
  const padded = padCik(cik);
  const raw = await secFetchJson<RawCompanyFacts>(
    `https://data.sec.gov/api/xbrl/companyfacts/CIK${padded}.json`,
  );
  if (!raw) throw new Error(`No XBRL facts published for CIK ${padded}`);

  const candidates: Record<string, Candidate[]> = {};
  for (const [name, spec] of Object.entries(CONCEPTS)) {
    candidates[name] = buildCandidates(raw, spec);
  }

  // Revenue sets the fiscal calendar. Operating income or cash flow stand in
  // for a filer whose revenue tags did not resolve. Dates are unioned across
  // every candidate so an abandoned revenue tag does not truncate the history.
  const anchorNames = ["revenue", "operatingIncome", "cfo", "netIncome"];
  let anchorEnds: string[] = [];
  let anchorCandidates: Candidate[] = [];
  for (const name of anchorNames) {
    const cands = candidates[name] ?? [];
    const ends = cands.flatMap((c) => [...c.byEnd.keys()]);
    if (ends.length) {
      anchorEnds = ends;
      anchorCandidates = cands;
      break;
    }
  }

  if (anchorEnds.length === 0) {
    throw new Error(
      `Could not establish a fiscal calendar for CIK ${padded}: no annual ` +
        `revenue, operating income, or cash-flow facts found in XBRL.`,
    );
  }

  const ends = dedupeEnds(anchorEnds).slice(0, maxYears);
  const latestEnd = ends[0];
  const tagsUsed: Record<string, string> = {};
  const unresolved: string[] = [];

  const periods: AnnualPeriod[] = ends.map((end) => {
    const isLatest = end === latestEnd;

    /** Resolve a line for this period, recording provenance for the latest. */
    const get = (name: string): number | null => {
      const r = resolveValue(candidates[name] ?? [], end);
      if (isLatest) {
        if (r) tagsUsed[name] = r.tag;
        else unresolved.push(name);
      }
      return r ? r.value : null;
    };

    const revenue = get("revenue");
    const costOfRevenue = get("costOfRevenue");
    const grossProfitTagged = get("grossProfit");
    const grossProfit =
      grossProfitTagged ??
      (revenue !== null && costOfRevenue !== null ? revenue - costOfRevenue : null);

    const operatingIncome = get("operatingIncome");
    const netIncome = get("netIncome");
    const interestExpense = get("interestExpense");
    const taxExpense = get("taxExpense");
    const depreciation = get("depreciation");

    // EBIT: operating income where tagged, otherwise rebuilt from the bottom.
    const ebit =
      operatingIncome ??
      (netIncome !== null
        ? netIncome + (interestExpense ?? 0) + (taxExpense ?? 0)
        : null);

    const ebitdaExcludesDepreciation = ebit !== null && depreciation === null;
    const ebitda =
      ebit !== null && depreciation !== null ? ebit + depreciation : ebit;

    const equity = get("equity");
    const totalAssets = get("totalAssets");
    const totalLiabilitiesTagged = get("totalLiabilities");
    const totalLiabilities =
      totalLiabilitiesTagged ??
      (totalAssets !== null && equity !== null ? totalAssets - equity : null);

    /* ------------------------------------------------------------ debt */

    const debtCurrent = get("debtCurrent");
    const shortTermBorrowings = get("shortTermBorrowings");
    const commercialPaper = get("commercialPaper");
    const longTermDebtCurrent = get("longTermDebtCurrent");

    // Prefer the single aggregate tag; otherwise sum the components.
    //
    // Finance leases are deliberately NOT a fallback here. They are a small
    // slice of a borrower's debt, so standing in for the whole understates
    // leverage catastrophically rather than merely imperfectly: Ford tags no
    // consolidated debt in us-gaap, and falling through to finance leases
    // reported $0.9B against roughly $160B of real debt, turning the most
    // leveraged borrower on the list into an apparent net-cash issuer. A
    // blank is recoverable; a plausible wrong number is not.
    const shortTermDebt =
      debtCurrent ?? sumDefined(shortTermBorrowings, commercialPaper, longTermDebtCurrent);

    const ltNoncurrent = get("longTermDebtNoncurrent");
    const ltTotal = get("longTermDebtTotal");

    // `LongTermDebt` is the all-in figure, so the current slice comes back
    // out. The current portion may only be available as total current debt.
    const currentPortion = longTermDebtCurrent ?? debtCurrent ?? 0;
    const longTermDebt =
      ltNoncurrent ?? (ltTotal !== null ? Math.max(ltTotal - currentPortion, 0) : null);

    const totalDebt = sumDefined(shortTermDebt, longTermDebt);
    const cash = get("cash");
    const shortTermInvestments = get("shortTermInvestments");
    const netDebt =
      totalDebt !== null
        ? totalDebt - (cash ?? 0) - (shortTermInvestments ?? 0)
        : null;

    const cfo = get("cfo");
    const capex = get("capex");

    const anchorFact =
      anchorCandidates
        .map((c) => c.byEnd.get(end))
        .find((f): f is RawFact => f !== undefined) ?? null;

    const fiscalYear = fiscalYearFor(end);

    return {
      label: `FY${fiscalYear}`,
      fiscalYear,
      start: anchorFact?.start ?? end,
      end,

      revenue,
      costOfRevenue,
      grossProfit,
      operatingIncome,
      netIncome,
      interestExpense,
      taxExpense,
      depreciation,
      ebit,
      ebitda,
      ebitdaExcludesDepreciation,

      totalAssets,
      currentAssets: get("currentAssets"),
      totalLiabilities,
      currentLiabilities: get("currentLiabilities"),
      equity,
      cash,
      shortTermInvestments,
      inventory: get("inventory"),
      receivables: get("receivables"),
      payables: get("payables"),
      goodwill: get("goodwill"),
      intangibles: get("intangibles"),

      shortTermDebt,
      longTermDebt,
      totalDebt,
      netDebt,
      operatingLeaseLiability: sumDefined(
        get("operatingLeaseLiability"),
        get("operatingLeaseLiabilityCurrent"),
      ),

      cfo,
      capex,
      freeCashFlow: cfo !== null && capex !== null ? cfo - capex : null,
      dividends: get("dividends"),
      buybacks: get("buybacks"),
    };
  });

  // Oldest first reads naturally in trend charts and tables.
  periods.reverse();

  return {
    cik: padded,
    entityName: raw.entityName,
    periods,
    unresolved: [...new Set(unresolved)],
    tagsUsed,
  };
}
