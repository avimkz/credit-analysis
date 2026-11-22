/**
 * Reads an uploaded workbook or CSV into labelled rows of figures by fiscal
 * year.
 *
 * Runs in the browser. The file is never sent anywhere: a borrower's
 * management accounts are confidential, and the scorecard is pure
 * arithmetic, so there is nothing a server would add except a copy.
 *
 * Financial statements arrive in roughly one shape: line items down the
 * left, one column per year, a title block above the header row, and blank
 * or heading rows between sections. Each sheet is read independently, so a
 * workbook with the income statement, balance sheet and cash flow on
 * separate tabs works the same as one long sheet. A sheet laid out the other
 * way, years down the rows, is detected and transposed.
 */

export type Cell = string | number | Date | null;

export interface RawSheet {
  name: string;
  rows: Cell[][];
}

export interface ParsedPeriod {
  fiscalYear: number;
  /** ISO period end. A bare year header is taken as a December year end. */
  end: string;
  /** The header text it was read from, shown so the uploader can check it. */
  header: string;
}

export interface SourceRow {
  id: string;
  sheet: string;
  /** Row label as written in the file. */
  label: string;
  /** Lowercased, punctuation-free label used for matching. */
  norm: string;
  /** Figures as written (before the unit multiplier), keyed by fiscal year. */
  values: Record<number, number | null>;
}

export interface ParsedStatements {
  fileName: string;
  /** Oldest first, matching the EDGAR report. */
  periods: ParsedPeriod[];
  rows: SourceRow[];
  /** Multiplier implied by an "in thousands" style note, if one was found. */
  detectedUnit: number;
  unitEvidence: string | null;
  sheetsRead: string[];
  warnings: string[];
}

export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/* ------------------------------------------------------------- cell parsing */

const NULL_TOKENS = new Set(["", "-", "–", "—", "n/a", "na", "nm", "n.m.", "nil", "x"]);

/**
 * A statement figure from a cell. Parentheses and a leading minus are both
 * negatives; dashes and "n/a" are blanks, never zero. Percentages and ratios
 * are not monetary figures and come back null.
 */
export function parseAmount(cell: Cell): number | null {
  if (cell === null || cell instanceof Date) return null;
  if (typeof cell === "number") return Number.isFinite(cell) ? cell : null;

  let s = cell.trim().toLowerCase();
  if (NULL_TOKENS.has(s)) return null;
  if (s.endsWith("%") || s.endsWith("x")) return null;

  let negative = false;
  if (s.startsWith("(") && s.endsWith(")")) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[$€£¥\s,]/g, "").replace(/^(usd|eur|gbp|cad|aud)/, "");
  if (s.startsWith("-") || s.startsWith("−")) {
    negative = !negative;
    s = s.slice(1);
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = parseFloat(s);
  return negative ? -n : n;
}

/**
 * Same convention as the EDGAR path: a year ending January to May belongs
 * to the prior fiscal year, so a 31 March 2025 year end is FY2024.
 */
function fiscalYearFor(d: Date): number {
  const month = d.getUTCMonth() + 1;
  return month <= 5 ? d.getUTCFullYear() - 1 : d.getUTCFullYear();
}

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** Columns that are forecasts, not results, and must never be scored. */
const PROJECTION = /\b(budget|forecast|projected|projection|plan|estimate|pro ?forma)\b|^\s*(fy)?\s*'?\d{2,4}\s*[efpb]\s*$/i;

interface PeriodRead {
  fiscalYear: number;
  end: string;
  header: string;
  projected: boolean;
  /** A year with no month or day, so its year end is an assumption. */
  bare?: boolean;
}

/** Reads a header cell as a fiscal period, or returns null. */
export function parsePeriod(cell: Cell): PeriodRead | null {
  if (cell === null) return null;

  if (cell instanceof Date) {
    if (Number.isNaN(cell.getTime())) return null;
    return {
      fiscalYear: fiscalYearFor(cell),
      end: iso(cell),
      header: iso(cell),
      projected: false,
    };
  }

  if (typeof cell === "number") {
    if (Number.isInteger(cell) && cell >= 1990 && cell <= 2100) {
      return { fiscalYear: cell, end: `${cell}-12-31`, header: String(cell), projected: false, bare: true };
    }
    return null;
  }

  const header = cell.trim();
  // A long string with a year in it is a title ("For the year ended..."),
  // not a column header.
  if (header.length === 0 || header.length > 32) return null;
  const projected = PROJECTION.test(header);
  const s = header
    .toLowerCase()
    .replace(/\b(fiscal year|fiscal|year ended|years ended|year ending|period ended|as of|as at|ended|ending)\b/g, " ")
    .replace(/[,.]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // FY2024, 2024, 2024A, CY 2024, "2024 restated", 2024E (projected).
  let m = s.match(/^(?:fy|cy|year)?\s*'?(\d{4})\s*(?:[aefpb]|actual|audited|restated|unaudited)?$/);
  if (m) {
    const y = parseInt(m[1], 10);
    if (y < 1990 || y > 2100) return null;
    return { fiscalYear: y, end: `${y}-12-31`, header, projected, bare: true };
  }

  // FY24, FY'24
  m = s.match(/^fy\s*'?(\d{2})\s*[aefpb]?$/);
  if (m) {
    const y = 2000 + parseInt(m[1], 10);
    return { fiscalYear: y, end: `${y}-12-31`, header, projected, bare: true };
  }

  // 2024-12-31, 2024/12/31
  m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (m) return fromParts(+m[1], +m[2] - 1, +m[3], header, projected);

  // 12/31/2024 or 31/12/2024. Ambiguous pairs are read US-style.
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (m) {
    const a = +m[1];
    const b = +m[2];
    return a > 12
      ? fromParts(+m[3], b - 1, a, header, projected)
      : fromParts(+m[3], a - 1, b, header, projected);
  }

  // Dec 31 2024, December 31 2024, 31 Dec 2024, Dec 2024, Dec-24
  m = s.match(/^([a-z]{3})[a-z]*\s+(\d{1,2})\s+(\d{4})$/);
  if (m && m[1] in MONTHS) return fromParts(+m[3], MONTHS[m[1]], +m[2], header, projected);
  m = s.match(/^(\d{1,2})\s+([a-z]{3})[a-z]*\s+(\d{4})$/);
  if (m && m[2] in MONTHS) return fromParts(+m[3], MONTHS[m[2]], +m[1], header, projected);
  // A two-digit year needs a hyphen or apostrophe: "Dec 31" is a day.
  m = s.match(/^([a-z]{3})[a-z]*(?:\s+(\d{4})|\s*[-']\s*(\d{2}))$/);
  if (m && m[1] in MONTHS) {
    const y = m[2] ? +m[2] : 2000 + +m[3];
    const lastDay = new Date(Date.UTC(y, MONTHS[m[1]] + 1, 0)).getUTCDate();
    return fromParts(y, MONTHS[m[1]], lastDay, header, projected);
  }

  return null;
}

function fromParts(
  y: number,
  monthIndex: number,
  day: number,
  header: string,
  projected: boolean,
): PeriodRead | null {
  if (y < 1990 || y > 2100 || monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) {
    return null;
  }
  const d = new Date(Date.UTC(y, monthIndex, day));
  return { fiscalYear: fiscalYearFor(d), end: iso(d), header, projected };
}

/** Lowercased, punctuation-free label for matching against synonyms. */
export function normalizeLabel(label: string): string {
  return label
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/^(less|add|plus|minus)\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/* ------------------------------------------------------------- unit hints */

// Matched against short cells near the top: "(in thousands)", "USD millions",
// "$000s", "£'000". The uploader can override whatever is found.
const UNIT_PATTERNS: [RegExp, number][] = [
  [/\bmillions?\b|\b(?:usd|us\$|\$|eur|€|gbp|£)\s*(?:m|mm|mn)\b|\(\s*(?:m|mm|mn)\s*\)/i, 1e6],
  [/\bthousands?\b|(?:\$|£|€|['’])\s*0{3}s?\b|\(\s*0{3}s?\s*\)|\b(?:usd|gbp|eur)\s*0{3}s?\b|\b(?:usd|us\$|\$)\s*k\b/i, 1e3],
];

function detectUnit(sheets: RawSheet[]): { multiplier: number; evidence: string | null } {
  for (const sheet of sheets) {
    for (const row of sheet.rows.slice(0, 40)) {
      for (const cell of row) {
        if (typeof cell !== "string" || cell.length > 80) continue;
        for (const [re, mult] of UNIT_PATTERNS) {
          if (re.test(cell)) return { multiplier: mult, evidence: cell.trim().slice(0, 80) };
        }
      }
    }
  }
  return { multiplier: 1, evidence: null };
}

/* ------------------------------------------------------- sheet extraction */

interface SheetRead {
  periods: Map<number, PeriodRead>;
  rows: SourceRow[];
  warnings: string[];
}

function transpose(rows: Cell[][]): Cell[][] {
  const width = Math.max(0, ...rows.map((r) => r.length));
  return Array.from({ length: width }, (_, c) => rows.map((r) => r[c] ?? null));
}

/** The row with the most period headers in the top of the sheet. */
function findHeaderRow(rows: Cell[][]): { index: number; count: number } {
  let best = { index: -1, count: 0 };
  rows.slice(0, 30).forEach((row, i) => {
    const count = row.filter((c) => parsePeriod(c) !== null).length;
    if (count > best.count) best = { index: i, count };
  });
  return best;
}

function readSheet(sheet: RawSheet, idPrefix: string): SheetRead | null {
  let grid = sheet.rows;
  let header = findHeaderRow(grid);

  // Years running down the first column instead of across the top.
  const flipped = transpose(grid);
  const flippedHeader = findHeaderRow(flipped);
  if (flippedHeader.count > header.count && flippedHeader.count >= 2) {
    grid = flipped;
    header = flippedHeader;
  }
  if (header.index < 0) return null;

  const headerRow = grid[header.index];
  const periodCols: { col: number; period: PeriodRead }[] = [];
  headerRow.forEach((cell, col) => {
    const p = parsePeriod(cell);
    if (p) periodCols.push({ col, period: p });
  });

  // The first column holds labels. A header there ("Year ended 2024") is a
  // caption for the figures beside it, not a column of figures itself.
  if (periodCols.length > 1 && periodCols[0].col === 0) periodCols.shift();
  if (periodCols.length === 0) return null;

  const warnings: string[] = [];
  const firstPeriodCol = Math.min(...periodCols.map((p) => p.col));
  const body = grid.slice(header.index + 1);

  // The label column is whichever column left of the figures holds the most
  // text. Usually the first, but some templates lead with a note number.
  let labelCol = 0;
  let bestText = -1;
  for (let c = 0; c < firstPeriodCol; c++) {
    const text = body.filter((r) => typeof r[c] === "string" && /[a-z]/i.test(r[c] as string)).length;
    if (text > bestText) {
      bestText = text;
      labelCol = c;
    }
  }
  if (firstPeriodCol === 0) return null; // no room for labels

  // Forecast columns are dropped outright, and the uploader is told.
  const projected = periodCols.filter((p) => p.period.projected);
  if (projected.length) {
    warnings.push(
      `${sheet.name}: ignored ${projected.map((p) => `"${p.period.header}"`).join(", ")}, which look like projections. Only reported results are scored.`,
    );
  }

  // One column per fiscal year. A second column for the same year (a
  // restatement, or a stray quarter) is ignored with a note.
  const used = new Map<number, { col: number; period: PeriodRead }>();
  for (const pc of periodCols) {
    if (pc.period.projected) continue;
    if (used.has(pc.period.fiscalYear)) {
      warnings.push(
        `${sheet.name}: two columns read as FY${pc.period.fiscalYear} ("${used.get(pc.period.fiscalYear)!.period.header}" and "${pc.period.header}"). Used the first.`,
      );
      continue;
    }
    used.set(pc.period.fiscalYear, pc);
  }
  if (used.size === 0) return null;

  const rows: SourceRow[] = [];
  body.forEach((r, i) => {
    const raw = r[labelCol];
    if (typeof raw !== "string" && typeof raw !== "number") return;
    const label = String(raw).trim();
    if (!/[a-z]/i.test(label)) return;

    const values: Record<number, number | null> = {};
    let any = false;
    for (const [fy, { col }] of used) {
      const v = parseAmount(r[col] ?? null);
      values[fy] = v;
      if (v !== null) any = true;
    }
    // Section headings ("Current assets:") carry no figures.
    if (!any) return;

    rows.push({
      id: `${idPrefix}:${i}`,
      sheet: sheet.name,
      label,
      norm: normalizeLabel(label),
      values,
    });
  });

  const periods = new Map<number, PeriodRead>();
  for (const [fy, { period }] of used) periods.set(fy, period);
  return { periods, rows, warnings };
}

/** Turns raw sheets into rows and periods, shared by the CSV and Excel paths. */
export function extractStatements(fileName: string, sheets: RawSheet[]): ParsedStatements {
  const warnings: string[] = [];
  const reads: SheetRead[] = [];
  const sheetsRead: string[] = [];

  sheets.forEach((sheet, s) => {
    const read = readSheet(sheet, `s${s}`);
    if (!read || read.rows.length === 0) {
      if (sheet.rows.some((r) => r.some((c) => c !== null && c !== ""))) {
        warnings.push(
          `${sheet.name}: no row of year or date headers found, so the sheet was skipped.`,
        );
      }
      return;
    }
    sheetsRead.push(sheet.name);
    warnings.push(...read.warnings);
    reads.push(read);
  });

  /*
   * A header of "2024" says nothing about when the year ends. If another
   * sheet carries real dates, borrow its year end: a workbook whose balance
   * sheet is dated 31 March 2024 means the year to March 2024 when its cash
   * flow tab says "2024". Without this the two tabs land a year apart and
   * every ratio mixing them is wrong.
   */
  const dated = reads
    .flatMap((r) => [...r.periods.values()])
    .filter((p) => !p.bare)
    .sort((a, b) => b.end.localeCompare(a.end))[0];
  const fye = dated ? new Date(dated.end) : null;
  if (fye && !(fye.getUTCMonth() === 11 && fye.getUTCDate() === 31)) {
    let shifted = false;
    for (const read of reads) {
      const remap = new Map<number, PeriodRead>();
      for (const [fy, p] of read.periods) {
        if (!p.bare) continue;
        const end = new Date(Date.UTC(fy, fye.getUTCMonth(), fye.getUTCDate()));
        remap.set(fy, { ...p, end: iso(end), fiscalYear: fiscalYearFor(end), bare: false });
      }
      if (!remap.size) continue;
      shifted = true;
      const periods = new Map<number, PeriodRead>();
      for (const [fy, p] of read.periods) {
        const q = remap.get(fy) ?? p;
        periods.set(q.fiscalYear, q);
      }
      read.periods = periods;
      for (const row of read.rows) {
        const values: Record<number, number | null> = {};
        for (const [fy, v] of Object.entries(row.values)) {
          values[remap.get(+fy)?.fiscalYear ?? +fy] = v;
        }
        row.values = values;
      }
    }
    if (shifted) {
      warnings.push(
        `Columns headed with a bare year were read as years ending ${fye.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" })}, the year end dated elsewhere in the file.`,
      );
    }
  }

  const allPeriods = new Map<number, PeriodRead>();
  for (const read of reads) {
    for (const [fy, p] of read.periods) {
      const prev = allPeriods.get(fy);
      // A dated header is more informative than a bare year.
      if (!prev || (prev.bare && !p.bare)) allPeriods.set(fy, p);
    }
  }

  const { multiplier, evidence } = detectUnit(sheets);
  const periods = [...allPeriods.values()]
    .sort((a, b) => a.fiscalYear - b.fiscalYear)
    .map(({ fiscalYear, end, header }) => ({ fiscalYear, end, header }));

  return {
    fileName,
    periods,
    rows: reads.flatMap((r) => r.rows),
    detectedUnit: multiplier,
    unitEvidence: evidence,
    sheetsRead,
    warnings,
  };
}

/* ------------------------------------------------------------ file readers */

/** RFC 4180 CSV, with the delimiter sniffed from the first lines. */
export function parseCsv(text: string): Cell[][] {
  const sample = text.slice(0, 4000);
  const counts = [",", ";", "\t"].map((d) => [d, sample.split(d).length] as const);
  const delimiter = counts.reduce((a, b) => (b[1] > a[1] ? b : a))[0];

  const rows: Cell[][] = [];
  let row: Cell[] = [];
  let field = "";
  let quoted = false;

  const pushField = () => {
    row.push(field.trim() === "" ? null : field);
    field = "";
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      pushField();
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      pushField();
      rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length) {
    pushField();
    rows.push(row);
  }
  return rows;
}

/** Excel cell values come in several wrapped shapes; flatten to a Cell. */
function flattenExcelValue(v: unknown): Cell {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" || typeof v === "number") return v;
  if (v instanceof Date) return v;
  if (typeof v === "boolean") return null;
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("result" in o) return flattenExcelValue(o.result); // formula
    if ("richText" in o && Array.isArray(o.richText)) {
      return (o.richText as { text: string }[]).map((t) => t.text).join("");
    }
    if ("text" in o) return flattenExcelValue(o.text); // hyperlink
    if ("error" in o) return null;
  }
  return null;
}

async function readXlsx(buffer: ArrayBuffer): Promise<RawSheet[]> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const sheets: RawSheet[] = [];
  wb.eachSheet((ws) => {
    if (ws.state && ws.state !== "visible") return; // hidden working tabs
    const rows: Cell[][] = [];
    ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      const values = row.values as unknown[]; // 1-indexed
      rows[rowNumber - 1] = values.slice(1).map(flattenExcelValue);
    });
    for (let i = 0; i < rows.length; i++) rows[i] ??= [];
    sheets.push({ name: ws.name, rows });
  });
  return sheets;
}

export class UploadError extends Error {}

export async function readStatementsFile(file: File): Promise<ParsedStatements> {
  if (file.size > MAX_FILE_BYTES) {
    throw new UploadError("That file is over 5 MB. Financial statements rarely are; check it is the right file.");
  }
  const name = file.name.toLowerCase();

  let sheets: RawSheet[];
  if (name.endsWith(".xlsx") || name.endsWith(".xlsm")) {
    try {
      sheets = await readXlsx(await file.arrayBuffer());
    } catch {
      throw new UploadError("The workbook could not be opened. Re-save it as .xlsx or export the statements as CSV.");
    }
  } else if (name.endsWith(".csv") || name.endsWith(".tsv") || name.endsWith(".txt")) {
    sheets = [{ name: file.name, rows: parseCsv(await file.text()) }];
  } else if (name.endsWith(".xls")) {
    throw new UploadError("Older .xls workbooks are not supported. Open it in Excel and save as .xlsx, or export CSV.");
  } else if (name.endsWith(".pdf")) {
    throw new UploadError("PDF statements are not supported yet. Export the statements from your accounting system as Excel or CSV.");
  } else {
    throw new UploadError("Upload an Excel workbook (.xlsx) or a CSV file.");
  }

  const parsed = extractStatements(file.name, sheets);
  if (parsed.periods.length === 0 || parsed.rows.length === 0) {
    throw new UploadError(
      "No statement columns were found. The file needs a header row of years or period-end dates, with line items in a column to the left.",
    );
  }
  return parsed;
}
