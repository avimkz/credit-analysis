/**
 * The statement lines an uploaded file can supply, and the row labels that
 * usually carry them.
 *
 * This is the upload counterpart of `sec/concepts.ts`. XBRL gives every
 * figure a machine-readable tag; a spreadsheet gives it whatever words the
 * preparer typed. Matching on those words is a guess, so every match is
 * shown to the uploader before anything is scored, and a guess that is not
 * an exact label match is marked as one.
 */

export type Statement = "income" | "balance" | "cashflow";

export interface LineDef {
  key: UploadLine;
  label: string;
  statement: Statement;
  /**
   * Labels that match outright once normalized. Ordered by preference: when
   * a file has two candidate rows, the earlier synonym wins.
   */
  synonyms: string[];
  /** Expense or outflow lines that some preparers show negative. */
  absolute?: boolean;
  /**
   * Lines a preparer often splits across rows (a revolver plus the current
   * portion of a term loan), so the uploader may map several and sum them.
   */
  summable?: boolean;
  /** Shown under the line in the mapping step. */
  hint?: string;
  /** Lines the scorecard leans on; an unmapped one is called out. */
  important?: boolean;
}

export type UploadLine =
  | "revenue"
  | "costOfRevenue"
  | "grossProfit"
  | "operatingIncome"
  | "depreciation"
  | "interestExpense"
  | "taxExpense"
  | "netIncome"
  | "cash"
  | "shortTermInvestments"
  | "receivables"
  | "inventory"
  | "currentAssets"
  | "goodwill"
  | "intangibles"
  | "totalAssets"
  | "payables"
  | "shortTermDebt"
  | "currentLiabilities"
  | "longTermDebt"
  | "operatingLeaseLiability"
  | "totalLiabilities"
  | "equity"
  | "cfo"
  | "capex"
  | "dividends"
  | "buybacks";

export const LINES: LineDef[] = [
  /* ------------------------------------------------------ income statement */
  {
    key: "revenue",
    label: "Revenue",
    statement: "income",
    important: true,
    synonyms: [
      "total revenue", "total revenues", "revenue", "revenues", "net revenue",
      "net revenues", "total net revenue", "net sales", "total net sales",
      "sales", "turnover", "total sales", "operating revenue", "operating revenues",
    ],
  },
  {
    key: "costOfRevenue",
    label: "Cost of revenue",
    statement: "income",
    absolute: true,
    synonyms: [
      "cost of revenue", "cost of revenues", "cost of sales", "cost of goods sold",
      "cogs", "total cost of revenue", "total cost of sales", "cost of goods sold cogs",
    ],
  },
  {
    key: "grossProfit",
    label: "Gross profit",
    statement: "income",
    synonyms: ["gross profit", "gross margin", "gross income"],
  },
  {
    key: "operatingIncome",
    label: "Operating income (EBIT)",
    statement: "income",
    important: true,
    synonyms: [
      "operating income", "income from operations", "operating profit",
      "operating income loss", "income loss from operations", "ebit",
      "operating profit loss", "profit from operations",
    ],
  },
  {
    key: "depreciation",
    label: "Depreciation and amortization",
    statement: "income",
    absolute: true,
    important: true,
    hint: "Often only on the cash flow statement. Without it, EBITDA falls back to EBIT.",
    synonyms: [
      "depreciation and amortization", "depreciation and amortisation",
      "depreciation amortization", "depreciation depletion and amortization",
      "d and a", "da", "depreciation", "depreciation expense",
    ],
  },
  {
    key: "interestExpense",
    label: "Interest expense",
    statement: "income",
    absolute: true,
    important: true,
    synonyms: [
      "interest expense", "interest expense net", "net interest expense",
      "finance costs", "finance cost", "interest", "interest paid",
    ],
  },
  {
    key: "taxExpense",
    label: "Income tax expense",
    statement: "income",
    synonyms: [
      "income tax expense", "provision for income taxes", "income taxes",
      "income tax", "tax expense", "income tax expense benefit",
      "provision for benefit from income taxes",
    ],
  },
  {
    key: "netIncome",
    label: "Net income",
    statement: "income",
    important: true,
    synonyms: [
      "net income", "net income loss", "net profit", "net earnings", "net loss",
      "profit for the year", "profit for the period", "net profit loss",
      "profit after tax", "net earnings loss",
    ],
  },

  /* --------------------------------------------------------- balance sheet */
  {
    key: "cash",
    label: "Cash and equivalents",
    statement: "balance",
    important: true,
    synonyms: [
      "cash and cash equivalents", "cash and equivalents", "cash",
      "cash and bank balances", "cash at bank", "cash and cash equivalent",
    ],
  },
  {
    key: "shortTermInvestments",
    label: "Short-term investments",
    statement: "balance",
    synonyms: ["short term investments", "marketable securities", "short term deposits"],
  },
  {
    key: "receivables",
    label: "Accounts receivable",
    statement: "balance",
    synonyms: [
      "accounts receivable", "accounts receivable net", "trade receivables",
      "trade and other receivables", "receivables", "trade accounts receivable",
    ],
  },
  {
    key: "inventory",
    label: "Inventory",
    statement: "balance",
    synonyms: ["inventory", "inventories", "inventory net", "stock"],
  },
  {
    key: "currentAssets",
    label: "Total current assets",
    statement: "balance",
    important: true,
    synonyms: ["total current assets", "current assets"],
  },
  {
    key: "goodwill",
    label: "Goodwill",
    statement: "balance",
    synonyms: ["goodwill"],
  },
  {
    key: "intangibles",
    label: "Intangible assets",
    statement: "balance",
    synonyms: [
      "intangible assets", "intangible assets net", "other intangible assets",
      "intangibles", "other intangible assets net",
    ],
  },
  {
    key: "totalAssets",
    label: "Total assets",
    statement: "balance",
    important: true,
    synonyms: ["total assets"],
  },
  {
    key: "payables",
    label: "Accounts payable",
    statement: "balance",
    synonyms: [
      "accounts payable", "trade payables", "trade and other payables",
      "trade accounts payable",
    ],
  },
  {
    key: "shortTermDebt",
    label: "Short-term debt",
    statement: "balance",
    summable: true,
    important: true,
    hint: "Revolver draws, short-term borrowings and the current portion of long-term debt. Map each row that applies.",
    synonyms: [
      "short term debt", "short term borrowings", "current portion of long term debt",
      "current portion of debt", "current maturities of long term debt",
      "line of credit", "revolving credit facility", "bank overdraft",
      "bank overdrafts", "notes payable current", "current borrowings",
      "borrowings current", "notes payable",
    ],
  },
  {
    key: "currentLiabilities",
    label: "Total current liabilities",
    statement: "balance",
    important: true,
    synonyms: ["total current liabilities", "current liabilities"],
  },
  {
    key: "longTermDebt",
    label: "Long-term debt",
    statement: "balance",
    summable: true,
    important: true,
    hint: "The non-current portion only. Leases are a separate line below.",
    synonyms: [
      "long term debt", "long term debt net", "long term debt net of current portion",
      "long term debt less current portion", "long term debt excluding current portion",
      "long term borrowings", "non current borrowings", "borrowings non current",
      "term loan", "notes payable non current", "senior notes", "bonds payable",
    ],
  },
  {
    key: "operatingLeaseLiability",
    label: "Operating lease liabilities",
    statement: "balance",
    summable: true,
    hint: "Kept outside the leverage ratios and reported separately, as on the EDGAR tear sheet.",
    synonyms: [
      "operating lease liabilities", "operating lease liability",
      "operating lease liabilities non current", "operating lease liabilities current",
      "lease liabilities",
    ],
  },
  {
    key: "totalLiabilities",
    label: "Total liabilities",
    statement: "balance",
    synonyms: ["total liabilities"],
  },
  {
    key: "equity",
    label: "Total equity",
    statement: "balance",
    important: true,
    synonyms: [
      "total equity", "total stockholders equity", "total shareholders equity",
      "stockholders equity", "shareholders equity", "total members equity",
      "members equity", "partners capital", "total partners capital",
      "owners equity", "total owners equity", "net assets", "total net assets",
      "shareholders funds", "total shareholders funds",
    ],
  },

  /* ----------------------------------------------------------- cash flow */
  {
    key: "cfo",
    label: "Operating cash flow",
    statement: "cashflow",
    important: true,
    synonyms: [
      "net cash provided by operating activities",
      "net cash provided by used in operating activities",
      "net cash from operating activities", "net cash generated from operating activities",
      "cash generated from operations", "cash flow from operations",
      "cash from operations", "operating cash flow", "net cash from operations",
      "net cash flows from operating activities", "cash flows from operating activities",
    ],
  },
  {
    key: "capex",
    label: "Capital expenditure",
    statement: "cashflow",
    absolute: true,
    important: true,
    synonyms: [
      "capital expenditures", "capital expenditure", "capex",
      "purchases of property and equipment", "purchase of property and equipment",
      "purchases of property plant and equipment", "purchase of property plant and equipment",
      "additions to property and equipment", "additions to property plant and equipment",
      "payments for property plant and equipment",
    ],
  },
  {
    key: "dividends",
    label: "Dividends and distributions",
    statement: "cashflow",
    absolute: true,
    synonyms: [
      "dividends paid", "cash dividends paid", "dividends", "distributions to members",
      "distributions to shareholders", "distributions paid", "distributions",
    ],
  },
  {
    key: "buybacks",
    label: "Share repurchases",
    statement: "cashflow",
    absolute: true,
    synonyms: [
      "repurchases of common stock", "repurchase of common stock", "share repurchases",
      "purchases of treasury stock", "purchase of treasury stock", "share buybacks",
    ],
  },
];

export const LINE_BY_KEY: Record<UploadLine, LineDef> = Object.fromEntries(
  LINES.map((l) => [l.key, l]),
) as Record<UploadLine, LineDef>;

export const STATEMENT_LABEL: Record<Statement, string> = {
  income: "Income statement",
  balance: "Balance sheet",
  cashflow: "Cash flow statement",
};
