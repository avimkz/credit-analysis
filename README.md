# Credit tear sheet

A corporate credit analysis tool for US public companies. Enter a borrower, and it pulls six years of audited figures from SEC EDGAR, scores them on a credit scorecard, and shows the filing behind every number.

Built for credit analysts and credit officers: people who will go read the 10-K anyway and want a defensible starting view before they do.

## Running it

You need Node 20 or later.

```bash
npm install
cp .env.local.example .env.local
```

Open `.env.local` and put a real contact address in `SEC_USER_AGENT`. SEC requires a descriptive User-Agent with contact details on every request and throttles traffic it cannot attribute. The checked-in default has a placeholder address, which works for local poking around but should not go anywhere shared.

```bash
npm run dev
```

The app runs on http://localhost:3100.

Browsers cannot set a User-Agent header, which is why every SEC call goes through the server. There is no path where the browser talks to EDGAR directly.

## What it produces

For each borrower:

- An indicative grade from AAA to CC, with a probability of default band, or an explicit refusal to grade when the filings do not support one.
- A scorecard across six weighted pillars: leverage (30%), coverage (25%), cash flow (15%), profitability (15%), liquidity (10%), and scale (5%), with thresholds and weights re-based by sector. Each metric scores 0 to 100 against thresholds anchored to published agency median ratios, interpolated so the score moves continuously instead of jumping at a band edge.
- Flags for conditions a weighted average hides, such as negative equity, a sustained cash burn, or a balance sheet that is mostly goodwill. Each one carries the notch it applied.
- A written view generated from the computed ratios, with no language model involved. Every sentence is tied to a number, so it cannot assert something the ratios do not support.
- Comparables you pick yourself, each run through the same scorecard.
- The XBRL tag that supplied each line, and links to the filings.

## The part that was harder than expected

Reading XBRL correctly is most of the work. The SEC's `companyfacts` endpoint returns every fact a company ever tagged, including tags it abandoned years ago, and it keeps serving them forever.

Tesla's `LongTermDebtNoncurrent` stops in 2014. UnitedHealth's `StockholdersEquity` stops in 2015. Both still come back in the API. A resolver that picks the first candidate tag with any data will read Tesla's 2014 debt and call it current, which is what the first version of this did. Tag resolution therefore runs per period: for each fiscal year, candidate tags are walked in priority order until one has a value for that year.

Fiscal year labels come from the period end date, never from the `fy` field. That field carries the fiscal year of the *filing*, so a 10-K's comparative columns all inherit the current year. Dollar General's years ending February 2024, January 2025 and January 2026 are all stamped `fy: 2025`. A year ending between January and May is treated as the prior calendar year's fiscal year, which is how Dollar General's year to 30 January 2026 becomes FY2025.

Finance leases are deliberately not used as a fallback for total debt. Ford reports no consolidated debt under standard us-gaap tags at all; it uses company-specific extension tags, which `companyfacts` does not expose. With finance leases in the fallback chain, Ford came back with $0.9B of debt against roughly $160B of real debt, and the most leveraged borrower on the test list rendered as a net cash issuer with 0.13x leverage. It now returns a blank and says why. A missing number is recoverable. A plausible wrong one is not.

Related: when a ratio input is missing, the ratio is null and renders as a dash. Nothing defaults to zero, because a zero reads as a real and usually alarming value.

## When it refuses to grade

Two conditions suppress the grade:

Leverage is a required pillar. If no leverage ratio can be computed, there is no grade, regardless of how much else resolved. A borrower whose debt cannot be read would otherwise grade on profitability and liquidity alone, which produces a confident letter that ignores the debt entirely. Ford hits this.

Below 50% data coverage there is no grade either. Coverage being absent is treated differently: for a borrower with no funded debt, an undefined interest coverage ratio is a fact about the credit, not a hole in the data. Chipotle grades normally.

In both cases the pillar scores still display for whatever did resolve, and no composite is published.

## Sector calibration

A single threshold set misreads whole industries. A regulated utility at 5x leverage is investment grade; a health insurer's 5% EBITDA margin is normal; a software company's 25% margin is weak. The borrower's SIC code selects a profile, and each profile re-bases only the metrics whose norms actually differ.

Profiles fall into two kinds. Most are `adjusted`: the ratio framework describes the business, the bands just sit elsewhere. Banks, insurance carriers and investment vehicles are `outOfModel`, and no grade is published for them at all. A bank funds itself with deposits, so total debt to EBITDA is not a weak number, it is a meaningless one, and bank credit runs on capital adequacy, asset quality and liquidity coverage instead. JPMorgan returns a refusal that says this rather than a letter.

Three mechanisms do the work:

Thresholds are re-based per metric. Utility leverage bands follow agency regulated-utility medians, roughly A at 3.5x to 4.5x and BBB at 4.5x to 5.5x, against 1.5x to 3.5x for an industrial. Each re-based metric is marked in the scorecard with the reason.

Flags are neutralized where the trait is structural. This matters more than it sounds. A utility's sub-1x current ratio and its years of negative free cash flow are normal, and the profile already re-bases both metrics to say so. Letting the same two facts also fire a penalty notch charges the borrower twice for being a utility. The observation still displays, because it is still true; only its notch goes to zero.

A business-risk notch covers what ratios cannot see. Agency methodology combines a financial risk profile with a business risk profile, and this scorecard computes only the first. Two borrowers with identical ratios are not identical credits when one holds a legislated monopoly and the other sells into a commodity market. Regulated utilities get +6, REITs +3, managed care +2, oil and gas -3, transport -2. It is deliberately small and reported as its own line rather than blended into the ratio scores.

Where it currently lands, against actual agency ratings:

| Borrower | Profile | Scorecard | Actual |
|---|---|---|---|
| Microsoft | Software | AAA | AAA |
| Apple | Software | AA | AA+ |
| Dollar General | Retail | A | BBB |
| Simon Property | REIT | A | A- |
| Delta Air Lines | Transport | BBB | BBB |
| UnitedHealth | Managed care | BB | A+ |
| Duke Energy | Utilities | BB | BBB+ |
| JPMorgan | Banks | not graded | A- |

Most sit within a notch. The two that do not, UnitedHealth and Duke, are both cases where the remaining gap is business position rather than ratios: a regulated monopoly and a dominant managed-care franchise are worth more than their financial profiles show, and the fixed business-risk notch only partly closes that. Tuning the numbers until those two matched would be fitting the model to eight names, which is worse than a disclosed gap.

The thresholds are informed judgement about where agency medians sit by sector, not a fitted model. They are a better starting point than one set for everything, which is the bar they need to clear, and nothing more than that.

A borrower misclassified by its SIC code gets the wrong thresholds, which is why the calibration is printed on the tear sheet rather than applied silently. SIC is assigned by EDGAR and reflects how the SEC classifies the registrant, not how an analyst would.

## Companies that do not file with the SEC

`/upload` scores a company's own financial statements on the same scorecard. Drop in an Excel workbook or a CSV with line items down the left and one column per year, and it reads the income statement, balance sheet and cash flow, whether they sit on one sheet or three tabs. There is a sample company at `public/sample-statements.csv` that doubles as a template.

Everything happens in the browser. The file is parsed client-side and the scorecard is plain arithmetic, so the statements never reach the server and nothing is stored. The only request the page makes is the peer lookup, and that sends tickers, not figures.

Reading the file is easy. Knowing which row is which is not. XBRL gives every number a tag, but a spreadsheet gives it whatever the preparer typed, and "Total liabilities" sits one row above "Total liabilities and equity". So nothing is scored until the uploader has seen a mapping step that shows, for every line the scorecard uses, the row it came from and the figures it produced:

- A row whose label matches a known synonym exactly is mapped and marked as matched. One that only starts with a synonym is mapped as a guess and marked for checking. Anything looser is left blank for the uploader.
- Debt lines can take several rows and sum them, because a revolver and the current portion of a term loan are usually separate rows.
- A company with no borrowings has to say so with a checkbox. Otherwise unmapped debt stays unknown and the grade is withheld, for the same reason Ford's is.
- Tie-outs run live as the mapping changes: assets against liabilities plus equity, revenue less cost of sales against gross profit, current totals against totals. A balance sheet that does not balance is the most reliable sign the wrong "Total" row was picked.

Columns headed as a budget, forecast or with a trailing E (`2025E`) are dropped, since only reported results should be scored. The units note ("in thousands", "USD millions", "$000") is read from the top of the sheet and can be overridden, because getting it wrong moves every figure by a factor of a thousand while the ratios stay put. Only the scale pillar and the dollar amounts give it away, which makes it easy to miss.

One problem only showed up in testing. A workbook whose balance sheet is dated 31 March 2024 and whose cash flow tab is headed just "2024" put the two a fiscal year apart, so every ratio mixing them was wrong. Bare years now borrow the year end dated elsewhere in the file, and the page says it did.

There is no SIC code, so the uploader picks the sector calibration. The written view says "reported" where the EDGAR version says "filed", and its first diligence item asks what kind of statements these are: audited, reviewed, compiled, or management accounts. The tool cannot tell, and a borrower's own numbers deserve that question before anything else.

Not handled yet: PDF statements, old `.xls` workbooks (re-save as `.xlsx`), quarterly or trailing-twelve-month figures, and any way to save a result or share it with a lender. That last one needs accounts and storage, and is a different product decision from scoring.

## The lending agent

Below the written view on both report pages is an optional lending recommendation. The analyst gives a base rate and, if they have them, a requested amount and a purpose. An agent running on Claude (`claude-opus-5-5`) comes back with a decision, a facility size and structure, pricing, the payment schedule, covenants, conditions, risks, a stress result, and questions to put to the borrower.

This is the one place the app uses a language model, and it is set up so the model never does arithmetic. It works through four calculators in `lib/lending/tools.ts`: debt capacity under leverage, interest cover and DSCR limits; pricing from a grade-based grid; a year-by-year repayment schedule; and a stress test. It has to quote their results, and every call it made is listed under the recommendation with its inputs and outputs. The model chooses which structures to try and writes the reasoning. The numbers come from code.

Things to know before relying on it:

- The pricing grid in `tools.ts` is a placeholder. The spreads are set roughly where senior bank loans of each grade tend to price, and they need replacing with your own book's grid. Uploaded statements get 25 bps added for being unverified.
- DSCR counts the borrower's existing interest but not repayments on its existing debt, because neither the filings nor a typical upload shows a repayment schedule. The schedule output says so, and the DSCR it reports is higher than the real one by that amount.
- Running it sends the report's figures to Anthropic's API. For an uploaded file that is the only time anything leaves the browser, and the button says so. The app stores nothing.
- You need `ANTHROPIC_API_KEY` in `.env.local`. Without it the panel shows the setup error instead of a result.
- A run is several model turns at high effort. Expect a minute or two, with token cost depending on how many structures it tries.

The agent loop is in `lib/lending/agent.ts` and runs on the Messages API directly. A private company's statements are confidential and the job is one report, so nothing here needs a hosted agent session or a stored transcript.

## Known limits

The scorecard still computes a financial risk profile only. Business position, management, country risk, group support and parent-subsidiary linkage are all absent, and they are most of what separates a BBB from an A at the top of the scale.

Sectors without a profile fall back to the generalist thresholds. The profiles cover utilities, REITs, managed care, retail, software, pharmaceuticals, energy, transport, and the three out-of-model financial categories. Everything else, including most industrials and capital goods, is scored on the default set, which is where those thresholds were aimed anyway.

Any real deployment has to re-fit the bands against the lender's own default history. The probability of default figures are indicative anchors from published agency studies, not an estimate from this tool.

Other gaps worth knowing about:

- Debt maturity schedules, covenant terms, guarantees and off-balance-sheet exposure live in the footnotes and are not tagged in a way this can read. The written view links out to the relevant filings instead of guessing.
- Operating leases sit outside the leverage ratios. Where they are material, the written view says so with the number. Dollar General's are 243% of reported debt.
- Ford's EBITDA uses `DepreciationDepletionAndAmortization`, which includes Ford Credit's operating lease depreciation. The tag is reported correctly; whether it belongs in an industrial EBITDA is a judgement call the tool does not make for you.
- Only US filers tagging in us-gaap are covered. Foreign private issuers filing 20-F under IFRS mostly will not resolve.
- Peer sets are chosen by the analyst rather than inferred from SIC codes. A four-digit SIC puts a regional grocer beside a global retailer, and an automatic peer set looks authoritative while being wrong.
- Company names come from EDGAR in capitals and are title-cased for display, so intercapped brands render wrong: UNITEDHEALTH becomes Unitedhealth. Fixing it properly needs a brand dictionary that would be incomplete from the first day.

## Layout

```
app/
  page.tsx                  search and starting points
  company/[cik]/page.tsx    the tear sheet
  upload/page.tsx           scoring uploaded statements
  api/search                ticker and name lookup
  api/company/[cik]         full assessment as JSON
  api/peers                 batch scorecard for comparables
  api/lending-agent         streams the lending agent's run
lib/
  sec/client.ts             throttled, cached SEC fetch
  sec/concepts.ts           candidate tag lists per financial line
  sec/facts.ts              XBRL to comparable fiscal years
  sec/company.ts            search, profile, filing index
  credit/ratios.ts          ratio computation
  credit/scorecard.ts       scoring, notching, grade bands
  credit/sectors.ts         per-sector thresholds and weights
  credit/commentary.ts      generated written view
  upload/parse.ts           Excel and CSV to rows by fiscal year
  upload/lines.ts           statement lines and their usual labels
  upload/mapping.ts         auto-mapping and tie-out checks
  upload/report.ts          mapped rows to the scorecard
  lending/context.ts        the report slice the agent sees
  lending/tools.ts          capacity, pricing, schedule, stress calculators
  lending/agent.ts          the Claude tool-use loop
components/
  charts.tsx                SVG primitives
  tear-sheet.tsx            report sections
  upload-flow.tsx           upload, mapping and checks
  upload-report.tsx         tear sheet for uploaded statements
  lending-panel.tsx         runs the agent, renders its recommendation
```

Responses are cached on disk under `.cache/sec` for 12 hours, since filings change at most daily. Delete that directory to force a refetch. Requests are serialized to roughly 6 per second against SEC's published ceiling of 10.

## Not investment advice

This produces an indicative internal view for credit analysis. It is not a credit rating, not a recommendation, and not investment advice.
