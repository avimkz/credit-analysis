/**
 * Matches uploaded rows to statement lines, and checks the result adds up.
 *
 * Auto-mapping is conservative on purpose. A row whose label equals a known
 * synonym is mapped as a match. A row whose label only starts with one is
 * mapped as a guess and marked for checking. Anything looser is left for the
 * uploader, because a wrong row produces a confident wrong grade, and an
 * unmapped one produces a visible dash.
 */
import { LINES, LINE_BY_KEY, type UploadLine } from "./lines";
import type { ParsedStatements, SourceRow } from "./parse";

export type MatchQuality = "exact" | "partial" | "manual";

export interface LineMapping {
  rowIds: string[];
  quality: MatchQuality | null;
}

export type Mapping = Record<UploadLine, LineMapping>;

/** Words that mean a row is a different line that happens to share a prefix. */
const DISQUALIFIERS = [
  "per share", "margin", "percent", "growth", "ratio", "and equity",
  "and shareholders", "and stockholders", "attributable to non", "noncontrolling",
  "non controlling", "discontinued", "before", "other comprehensive", "income tax",
];

/** Rows in a sheet named for one statement are preferred for that statement's lines. */
const SHEET_HINTS: Record<string, RegExp> = {
  income: /income|p\s*&?\s*l|profit|loss|operations|earnings|\bis\b/i,
  balance: /balance|financial position|\bbs\b|position/i,
  cashflow: /cash/i,
};

function sheetBonus(row: SourceRow, line: UploadLine): number {
  return SHEET_HINTS[LINE_BY_KEY[line].statement]?.test(row.sheet) ? 1 : 0;
}

/** Two rows that are the same line repeated (on two tabs, say). */
function sameFigures(a: SourceRow, b: SourceRow): boolean {
  const keys = new Set([...Object.keys(a.values), ...Object.keys(b.values)]);
  for (const k of keys) {
    if ((a.values[+k] ?? null) !== (b.values[+k] ?? null)) return false;
  }
  return true;
}

export function emptyMapping(): Mapping {
  return Object.fromEntries(
    LINES.map((l) => [l.key, { rowIds: [], quality: null }]),
  ) as unknown as Mapping;
}

export function autoMap(parsed: ParsedStatements): Mapping {
  const mapping = emptyMapping();
  const taken = new Set<string>();

  // Pass one: exact label matches, best synonym first.
  for (const line of LINES) {
    const hits: { row: SourceRow; rank: number }[] = [];
    for (const row of parsed.rows) {
      if (taken.has(row.id)) continue;
      const rank = line.synonyms.indexOf(row.norm);
      if (rank >= 0) hits.push({ row, rank: rank - sheetBonus(row, line.key) * 0.5 });
    }
    if (!hits.length) continue;
    hits.sort((a, b) => a.rank - b.rank);

    let chosen: SourceRow[] = [hits[0].row];
    if (line.summable) {
      // Components such as a revolver and a current term-loan portion add
      // up; the same row repeated on a second tab does not.
      for (const h of hits.slice(1)) {
        if (!chosen.some((c) => c.norm === h.row.norm || sameFigures(c, h.row))) {
          chosen.push(h.row);
        }
      }
    }
    for (const r of chosen) taken.add(r.id);
    // A repeat of a chosen row elsewhere in the workbook is not a candidate
    // for any other line either.
    for (const h of hits) if (chosen.some((c) => c.norm === h.row.norm)) taken.add(h.row.id);
    mapping[line.key] = { rowIds: chosen.map((r) => r.id), quality: "exact" };
  }

  // Pass two: prefix matches for lines still empty, flagged for review.
  for (const line of LINES) {
    if (mapping[line.key].rowIds.length) continue;
    let best: { row: SourceRow; rank: number } | null = null;
    for (const row of parsed.rows) {
      if (taken.has(row.id)) continue;
      if (DISQUALIFIERS.some((d) => row.norm.includes(d) && !line.synonyms.some((s) => s.includes(d)))) {
        continue;
      }
      const rank = line.synonyms.findIndex(
        (s) => s.length >= 4 && row.norm.startsWith(s + " "),
      );
      if (rank < 0) continue;
      const score = rank - sheetBonus(row, line.key) * 0.5;
      if (!best || score < best.rank) best = { row, rank: score };
    }
    if (best) {
      taken.add(best.row.id);
      mapping[line.key] = { rowIds: [best.row.id], quality: "partial" };
    }
  }

  return mapping;
}

/* ---------------------------------------------------------- resolution */

export type LineValues = Record<UploadLine, (number | null)[]>;

/**
 * The mapped figures, in dollars, aligned to `parsed.periods`. Summable lines
 * add their rows; a year where every mapped row is blank stays blank.
 */
export function resolveValues(
  parsed: ParsedStatements,
  mapping: Mapping,
  unit: number,
): LineValues {
  const byId = new Map(parsed.rows.map((r) => [r.id, r]));
  const out = {} as LineValues;

  for (const line of LINES) {
    const rows = mapping[line.key].rowIds
      .map((id) => byId.get(id))
      .filter((r): r is SourceRow => r !== undefined);

    out[line.key] = parsed.periods.map(({ fiscalYear }) => {
      const vals = rows
        .map((r) => r.values[fiscalYear])
        .filter((v): v is number => v !== null && v !== undefined);
      if (!vals.length) return null;
      const adjusted = line.absolute ? vals.map(Math.abs) : vals;
      return adjusted.reduce((a, b) => a + b, 0) * unit;
    });
  }
  return out;
}

/* ------------------------------------------------------------- checks */

export interface Check {
  severity: "error" | "warning";
  message: string;
}

const close = (a: number, b: number, tol: number) =>
  Math.abs(a - b) <= Math.max(Math.abs(a), Math.abs(b)) * tol + 1;

/**
 * Tie-outs that catch a mis-mapped row before it reaches the scorecard. A
 * balance sheet that does not balance is the single most reliable sign that
 * the wrong "Total" was picked.
 */
export function checkValues(
  parsed: ParsedStatements,
  v: LineValues,
  noDebt: boolean,
  fmt: (n: number) => string,
): Check[] {
  const checks: Check[] = [];
  const last = parsed.periods.length - 1;

  if (last < 0) return [{ severity: "error", message: "No fiscal years were read from the file." }];

  const latestLabel = `FY${parsed.periods[last].fiscalYear}`;
  const hasEarnings =
    v.revenue[last] !== null || v.operatingIncome[last] !== null || v.netIncome[last] !== null;
  if (!hasEarnings) {
    checks.push({
      severity: "error",
      message: `${latestLabel} has no revenue, operating income or net income mapped. The scorecard needs at least one earnings line for the latest year.`,
    });
  }

  if (!noDebt && !v.shortTermDebt.some((x) => x !== null) && !v.longTermDebt.some((x) => x !== null)) {
    checks.push({
      severity: "warning",
      message:
        "No debt is mapped. Leverage is 30% of the scorecard and no grade is published without it. Map the borrowing rows, or tick that the company has no borrowings.",
    });
  }

  parsed.periods.forEach(({ fiscalYear }, i) => {
    const fy = `FY${fiscalYear}`;
    const assets = v.totalAssets[i];
    const liabs = v.totalLiabilities[i];
    const equity = v.equity[i];

    if (assets !== null && liabs !== null && equity !== null && !close(assets, liabs + equity, 0.005)) {
      checks.push({
        severity: "warning",
        message: `${fy}: total assets of ${fmt(assets)} do not equal liabilities plus equity of ${fmt(liabs + equity)}. A total row is probably mapped wrong, or equity leaves out non-controlling interests.`,
      });
    }

    const rev = v.revenue[i];
    const cost = v.costOfRevenue[i];
    const gp = v.grossProfit[i];
    if (rev !== null && cost !== null && gp !== null && !close(rev - cost, gp, 0.01)) {
      checks.push({
        severity: "warning",
        message: `${fy}: revenue less cost of revenue is ${fmt(rev - cost)}, but gross profit is ${fmt(gp)}.`,
      });
    }

    if (rev !== null && rev < 0) {
      checks.push({ severity: "error", message: `${fy}: revenue is negative (${fmt(rev)}). Check the mapped row.` });
    }

    const ca = v.currentAssets[i];
    if (ca !== null && assets !== null && ca > assets * 1.001) {
      checks.push({
        severity: "warning",
        message: `${fy}: current assets (${fmt(ca)}) exceed total assets (${fmt(assets)}).`,
      });
    }
    const cl = v.currentLiabilities[i];
    if (cl !== null && liabs !== null && cl > liabs * 1.001) {
      checks.push({
        severity: "warning",
        message: `${fy}: current liabilities (${fmt(cl)}) exceed total liabilities (${fmt(liabs)}).`,
      });
    }
    const cash = v.cash[i];
    if (cash !== null && ca !== null && cash > ca * 1.001) {
      checks.push({
        severity: "warning",
        message: `${fy}: cash (${fmt(cash)}) exceeds total current assets (${fmt(ca)}).`,
      });
    }
  });

  return checks;
}
