/**
 * Scores uploaded statements with the same scorecard the EDGAR path uses.
 *
 * Only the front end differs. Once the mapped figures are shaped into
 * `AnnualPeriod`s, ratios, thresholds, flags, notching and the written view
 * are the identical code, so a private borrower and a public one graded
 * side by side are graded the same way.
 */
import type { ScoredReport } from "../analysis";
import type { AnnualPeriod } from "../sec/facts";
import { computeRatios } from "../credit/ratios";
import { assess } from "../credit/scorecard";
import { profileById } from "../credit/sectors";
import { buildCommentary } from "../credit/commentary";
import { LINES, type UploadLine } from "./lines";
import { resolveValues, type Mapping } from "./mapping";
import type { ParsedStatements } from "./parse";

export interface UploadInput {
  companyName: string;
  sectorId: string;
  /** Multiplier from the figures as written to dollars. */
  unit: number;
  /** The uploader confirmed there are no borrowings, so debt is zero, not unknown. */
  noDebt: boolean;
  parsed: ParsedStatements;
  mapping: Mapping;
}

export interface LineProvenance {
  line: UploadLine;
  label: string;
  rows: { sheet: string; label: string }[];
  quality: Mapping[UploadLine]["quality"];
}

export interface UploadReport extends ScoredReport {
  source: "upload";
  companyName: string;
  fileName: string;
  unit: number;
  noDebt: boolean;
  provenance: LineProvenance[];
  /** Lines nothing was mapped to. */
  unmapped: string[];
}

function sumDefined(...vals: (number | null)[]): number | null {
  const present = vals.filter((v): v is number => v !== null && Number.isFinite(v));
  return present.length ? present.reduce((a, b) => a + b, 0) : null;
}

/** Mirrors the derivations in `sec/facts.ts`, so both paths define EBITDA alike. */
function toPeriods(input: UploadInput): AnnualPeriod[] {
  const { parsed, mapping, unit, noDebt } = input;
  const v = resolveValues(parsed, mapping, unit);
  const debtMapped =
    mapping.shortTermDebt.rowIds.length > 0 || mapping.longTermDebt.rowIds.length > 0;

  const periods = parsed.periods.map(({ fiscalYear, end }, i): AnnualPeriod => {
    const g = (k: UploadLine) => v[k][i];

    const revenue = g("revenue");
    const costOfRevenue = g("costOfRevenue");
    const grossProfit =
      g("grossProfit") ??
      (revenue !== null && costOfRevenue !== null ? revenue - costOfRevenue : null);

    const operatingIncome = g("operatingIncome");
    const netIncome = g("netIncome");
    const interestExpense = g("interestExpense");
    const taxExpense = g("taxExpense");
    const depreciation = g("depreciation");

    const ebit =
      operatingIncome ??
      (netIncome !== null ? netIncome + (interestExpense ?? 0) + (taxExpense ?? 0) : null);
    const ebitdaExcludesDepreciation = ebit !== null && depreciation === null;
    const ebitda = ebit !== null && depreciation !== null ? ebit + depreciation : ebit;

    const totalAssets = g("totalAssets");
    const equity = g("equity");
    const totalLiabilities =
      g("totalLiabilities") ??
      (totalAssets !== null && equity !== null ? totalAssets - equity : null);

    // "No borrowings" turns an unmapped debt line into a real zero. A mapped
    // line always wins, so ticking the box cannot hide debt that is there.
    const zeroDebt = noDebt && !debtMapped;
    const shortTermDebt = zeroDebt ? 0 : g("shortTermDebt");
    const longTermDebt = zeroDebt ? 0 : g("longTermDebt");
    const totalDebt = sumDefined(shortTermDebt, longTermDebt);
    const cash = g("cash");
    const shortTermInvestments = g("shortTermInvestments");
    const netDebt =
      totalDebt !== null ? totalDebt - (cash ?? 0) - (shortTermInvestments ?? 0) : null;

    const cfo = g("cfo");
    const capex = g("capex");
    const start = new Date(end);
    start.setUTCFullYear(start.getUTCFullYear() - 1);
    start.setUTCDate(start.getUTCDate() + 1);

    return {
      label: `FY${fiscalYear}`,
      fiscalYear,
      start: start.toISOString().slice(0, 10),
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
      currentAssets: g("currentAssets"),
      totalLiabilities,
      currentLiabilities: g("currentLiabilities"),
      equity,
      cash,
      shortTermInvestments,
      inventory: g("inventory"),
      receivables: g("receivables"),
      payables: g("payables"),
      goodwill: g("goodwill"),
      intangibles: g("intangibles"),
      shortTermDebt,
      longTermDebt,
      totalDebt,
      netDebt,
      operatingLeaseLiability: g("operatingLeaseLiability"),
      cfo,
      capex,
      freeCashFlow: cfo !== null && capex !== null ? cfo - capex : null,
      dividends: g("dividends"),
      buybacks: g("buybacks"),
    };
  });

  // A column with almost nothing mapped (a partial year, or a stray date)
  // would otherwise become the "latest" year and drive the grade.
  return periods.filter(
    (p) =>
      [p.revenue, p.operatingIncome, p.netIncome, p.cfo, p.totalAssets].some(
        (x) => x !== null,
      ),
  );
}

export function buildUploadReport(input: UploadInput): UploadReport {
  const periods = toPeriods(input);
  if (periods.length === 0) {
    throw new Error("None of the fiscal years has an earnings, cash flow or balance sheet total mapped.");
  }

  const ratios = periods.map(computeRatios);
  const sector = profileById(input.sectorId);
  const assessment = assess(ratios, periods, sector, "upload");
  const commentary = buildCommentary(
    input.companyName,
    sector.id === "generalist" ? "" : sector.label,
    ratios,
    periods,
    assessment,
    "upload",
  );

  const byId = new Map(input.parsed.rows.map((r) => [r.id, r]));
  const provenance: LineProvenance[] = [];
  const unmapped: string[] = [];
  for (const line of LINES) {
    const m = input.mapping[line.key];
    if (!m.rowIds.length) {
      unmapped.push(line.label);
      continue;
    }
    provenance.push({
      line: line.key,
      label: line.label,
      quality: m.quality,
      rows: m.rowIds
        .map((id) => byId.get(id))
        .filter((r) => r !== undefined)
        .map((r) => ({ sheet: r.sheet, label: r.label })),
    });
  }

  return {
    source: "upload",
    companyName: input.companyName,
    fileName: input.parsed.fileName,
    unit: input.unit,
    noDebt: input.noDebt,
    periods,
    ratios,
    assessment,
    commentary,
    provenance,
    unmapped,
    generatedAt: new Date().toISOString(),
  };
}
