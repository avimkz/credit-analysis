/** Display formatting. Every function tolerates null and renders an em dash. */

export const DASH = "—";

export function money(v: number | null, decimals = 1): string {
  if (v === null || !Number.isFinite(v)) return DASH;
  const sign = v < 0 ? "-" : "";
  const n = Math.abs(v);
  if (n >= 1e12) return `${sign}$${(n / 1e12).toFixed(decimals)}T`;
  if (n >= 1e9) return `${sign}$${(n / 1e9).toFixed(decimals)}B`;
  if (n >= 1e6) return `${sign}$${(n / 1e6).toFixed(decimals)}M`;
  if (n >= 1e3) return `${sign}$${(n / 1e3).toFixed(0)}K`;
  return `${sign}$${n.toFixed(0)}`;
}

export function multiple(v: number | null, decimals = 2): string {
  if (v === null || !Number.isFinite(v)) return DASH;
  return `${v.toFixed(decimals)}x`;
}

export function percent(v: number | null, decimals = 1): string {
  if (v === null || !Number.isFinite(v)) return DASH;
  return `${(v * 100).toFixed(decimals)}%`;
}

export function basisPoints(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return DASH;
  if (v < 0.0001) return "< 1 bp";
  return `${Math.round(v * 10_000)} bp`;
}

export function formatByKind(
  v: number | null,
  kind: "x" | "percent" | "currency",
): string {
  if (kind === "x") return multiple(v);
  if (kind === "percent") return percent(v);
  return money(v);
}

export function compactDate(iso: string): string {
  if (!iso) return DASH;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function signed(v: number | null, decimals = 1): string {
  if (v === null || !Number.isFinite(v)) return DASH;
  const s = v > 0 ? "+" : "";
  return `${s}${v.toFixed(decimals)}`;
}

/**
 * EDGAR stores many company names in all caps ("DOLLAR GENERAL CORP"), while
 * others arrive properly cased ("UnitedHealth Group Incorporated"). Setting
 * the raw value as a page heading turns the uppercase ones into a shouting
 * display treatment, so those are title-cased; anything already mixed-case is
 * left exactly as filed.
 */
const NAME_PARTICLES = new Set(["of", "and", "the", "for", "de", "da", "von", "van"]);
const NAME_ACRONYMS = new Set([
  "USA", "US", "UK", "LLC", "LP", "PLC", "NV", "SA", "AG", "AB", "ETF",
  "REIT", "HVAC", "IT", "AI", "TV", "III", "II", "IV",
]);

export function displayName(raw: string): string {
  if (!raw) return raw;

  // EDGAR appends a re-registration marker to some names
  // ("Costco Wholesale Corp /New", "... /DE"). It identifies a filing
  // record, not the company, so it is dropped from display.
  const cleaned = raw.replace(/\s*\/[A-Za-z]{2,5}\/?\s*$/, "").trim();

  // Mixed-case names are the filer's own, but EDGAR often leaves the legal
  // form shouting on the end ("Duke Energy CORP"). Fix just that token.
  if (/[a-z]/.test(cleaned)) return fixTrailingLegalForm(cleaned);

  return fixTrailingLegalForm(
    cleaned
    .toLowerCase()
    .split(/(\s+|\/|-)/)
    .map((token) => {
      if (/^\s+$/.test(token) || token === "/" || token === "-") return token;
      const upper = token.toUpperCase().replace(/[.,]/g, "");
      if (NAME_ACRONYMS.has(upper)) return upper;
      if (NAME_PARTICLES.has(token)) return token;
      return token.charAt(0).toUpperCase() + token.slice(1);
    })
    .join(""),
  );
}

const LEGAL_FORMS: Record<string, string> = {
  CORP: "Corp",
  INC: "Inc",
  CO: "Co",
  LTD: "Ltd",
  HOLDINGS: "Holdings",
  GROUP: "Group",
  COMPANY: "Company",
  TRUST: "Trust",
  PARTNERS: "Partners",
  INCORPORATED: "Incorporated",
};

function fixTrailingLegalForm(name: string): string {
  return name.replace(/\b([A-Z]{2,12})\b\.?$/, (match, word: string) =>
    LEGAL_FORMS[word] ? LEGAL_FORMS[word] : match,
  );
}
