/**
 * Company identity: ticker/name search, SIC classification, and the filing
 * index that gives an analyst somewhere to read the primary source.
 */
import { padCik, secFetchJson } from "./client";

export interface CompanyRef {
  cik: string;
  ticker: string;
  name: string;
  exchange?: string;
}

interface TickerRow {
  cik_str: number;
  ticker: string;
  title: string;
}

interface ExchangeFile {
  fields: string[];
  data: (string | number | null)[][];
}

let directoryCache: { at: number; rows: CompanyRef[] } | null = null;
const DIRECTORY_TTL = 24 * 60 * 60 * 1000;

/**
 * The full ticker directory (~10k rows). `company_tickers_exchange.json`
 * carries the listing venue too, which is useful context on a credit screen.
 */
export async function loadDirectory(): Promise<CompanyRef[]> {
  if (directoryCache && Date.now() - directoryCache.at < DIRECTORY_TTL) {
    return directoryCache.rows;
  }

  const withExchange = await secFetchJson<ExchangeFile>(
    "https://www.sec.gov/files/company_tickers_exchange.json",
    { optional: true },
  );

  let rows: CompanyRef[];

  if (withExchange?.data?.length) {
    const idx = (f: string) => withExchange.fields.indexOf(f);
    const iCik = idx("cik");
    const iName = idx("name");
    const iTicker = idx("ticker");
    const iExchange = idx("exchange");
    rows = withExchange.data
      .map((row) => ({
        cik: padCik(Number(row[iCik])),
        name: String(row[iName] ?? ""),
        ticker: String(row[iTicker] ?? ""),
        exchange: row[iExchange] ? String(row[iExchange]) : undefined,
      }))
      .filter((r) => r.ticker && r.name);
  } else {
    const plain = await secFetchJson<Record<string, TickerRow>>(
      "https://www.sec.gov/files/company_tickers.json",
    );
    rows = Object.values(plain ?? {}).map((r) => ({
      cik: padCik(r.cik_str),
      name: r.title,
      ticker: r.ticker,
    }));
  }

  directoryCache = { at: Date.now(), rows };
  return rows;
}

/**
 * Ranked search over ticker and name.
 *
 * Ranking matters more than it looks: typing "ford" should surface Ford Motor
 * Co ahead of every company with "ford" inside a longer word.
 */
export async function searchCompanies(query: string, limit = 12): Promise<CompanyRef[]> {
  const q = query.trim().toLowerCase();
  if (q.length < 1) return [];

  // Company names run words together ("UnitedHealth"), so a squashed form is
  // matched alongside the literal one: "united health" has to find it.
  const squash = (s: string) => s.replace(/[^a-z0-9]/g, "");
  const qSquashed = squash(q);
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const wordStart = new RegExp(`\\b${escaped}`);

  const rows = await loadDirectory();
  const scored: { row: CompanyRef; score: number }[] = [];

  for (const row of rows) {
    const ticker = row.ticker.toLowerCase();
    const name = row.name.toLowerCase();
    const nameSquashed = squash(name);
    let score = -1;

    if (ticker === q) score = 1000;
    else if (name === q) score = 900;
    else if (ticker.startsWith(q)) score = 800 - ticker.length;
    else if (name.startsWith(q)) score = 700 - name.length / 100;
    else if (wordStart.test(name)) score = 600 - name.length / 100;
    else if (qSquashed.length >= 3 && nameSquashed.startsWith(qSquashed)) {
      score = 580 - name.length / 100;
    } else if (name.includes(q)) score = 400 - name.length / 100;
    else if (qSquashed.length >= 4 && nameSquashed.includes(qSquashed)) {
      score = 380 - name.length / 100;
    } else if (ticker.includes(q)) score = 300;

    // A hyphenated ticker is a preferred series or warrant on the same filer.
    // Keep it findable by its own symbol, but never let it outrank the common.
    if (score > 0 && row.ticker.includes("-")) score -= 50;

    if (score > 0) scored.push({ row, score });
  }

  scored.sort((a, b) => b.score - a.score);

  // One row per filer. Several listed securities share a CIK, and a credit
  // assessment is of the issuer, so the duplicates are noise here.
  const seen = new Set<string>();
  const unique: CompanyRef[] = [];
  for (const { row } of scored) {
    if (seen.has(row.cik)) continue;
    seen.add(row.cik);
    unique.push(row);
    if (unique.length >= limit) break;
  }

  return unique;
}

export async function resolveTicker(ticker: string): Promise<CompanyRef | null> {
  const t = ticker.trim().toUpperCase();
  const rows = await loadDirectory();
  return rows.find((r) => r.ticker.toUpperCase() === t) ?? null;
}

/* --------------------------------------------------------------- profile */

export interface Filing {
  form: string;
  filingDate: string;
  reportDate: string;
  accessionNumber: string;
  primaryDocument: string;
  url: string;
}

export interface CompanyProfile {
  cik: string;
  name: string;
  tickers: string[];
  exchanges: string[];
  sic: string;
  sicDescription: string;
  fiscalYearEnd: string;
  stateOfIncorporation: string;
  /** Business address, flattened for display. */
  address: string;
  filings: Filing[];
  edgarUrl: string;
}

interface RawSubmissions {
  cik: string;
  name: string;
  tickers?: string[];
  exchanges?: string[];
  sic?: string;
  sicDescription?: string;
  fiscalYearEnd?: string;
  stateOfIncorporation?: string;
  addresses?: {
    business?: Record<string, string | null>;
  };
  filings?: {
    recent?: {
      form?: string[];
      filingDate?: string[];
      reportDate?: string[];
      accessionNumber?: string[];
      primaryDocument?: string[];
    };
  };
}

/** Forms a credit analyst actually opens. */
const FORMS_OF_INTEREST = new Set([
  "10-K",
  "10-K/A",
  "10-Q",
  "8-K",
  "20-F",
  "40-F",
  "S-1",
  "424B2",
  "424B5",
]);

export async function fetchCompanyProfile(cik: string): Promise<CompanyProfile> {
  const padded = padCik(cik);
  const raw = await secFetchJson<RawSubmissions>(
    `https://data.sec.gov/submissions/CIK${padded}.json`,
  );
  if (!raw) throw new Error(`No EDGAR submissions record for CIK ${padded}`);

  const r = raw.filings?.recent;
  const filings: Filing[] = [];

  if (r?.form) {
    for (let i = 0; i < r.form.length && filings.length < 40; i++) {
      const form = r.form[i];
      if (!FORMS_OF_INTEREST.has(form)) continue;
      const accn = (r.accessionNumber?.[i] ?? "").replace(/-/g, "");
      const doc = r.primaryDocument?.[i] ?? "";
      filings.push({
        form,
        filingDate: r.filingDate?.[i] ?? "",
        reportDate: r.reportDate?.[i] ?? "",
        accessionNumber: r.accessionNumber?.[i] ?? "",
        primaryDocument: doc,
        url: `https://www.sec.gov/Archives/edgar/data/${Number(padded)}/${accn}/${doc}`,
      });
    }
  }

  const addr = raw.addresses?.business ?? {};
  const address = [addr.street1, addr.city, addr.stateOrCountry, addr.zipCode]
    .filter(Boolean)
    .join(", ");

  return {
    cik: padded,
    name: raw.name,
    tickers: raw.tickers ?? [],
    exchanges: raw.exchanges ?? [],
    sic: raw.sic ?? "",
    sicDescription: raw.sicDescription ?? "Not classified",
    fiscalYearEnd: raw.fiscalYearEnd ?? "",
    stateOfIncorporation: raw.stateOfIncorporation ?? "",
    address,
    filings,
    edgarUrl: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${padded}&type=10-K&dateb=&owner=include&count=40`,
  };
}
