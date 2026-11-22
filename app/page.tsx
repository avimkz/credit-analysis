import Link from "next/link";
import { SearchBox } from "@/components/search-box";

/**
 * The opening screen is the search itself. An analyst arrives with a borrower
 * name in mind, so the hero is the field that takes it, not a description of
 * the product.
 */

const STARTING_POINTS: { cik: string; ticker: string; name: string; why: string }[] = [
  {
    cik: "0000037996",
    ticker: "F",
    name: "Ford Motor Company",
    why: "Captive finance arm inflates leverage. Shows why a sector view matters.",
  },
  {
    cik: "0000320193",
    ticker: "AAPL",
    name: "Apple Inc.",
    why: "Large net cash, heavy buybacks, thin equity. Strong credit, odd balance sheet.",
  },
  {
    cik: "0001318605",
    ticker: "TSLA",
    name: "Tesla, Inc.",
    why: "Deleveraged through growth. Leverage and coverage moved fast.",
  },
  {
    cik: "0000029534",
    ticker: "DG",
    name: "Dollar General Corporation",
    why: "Large operating lease book sitting outside reported debt.",
  },
  {
    cik: "0000731766",
    ticker: "UNH",
    name: "UnitedHealth Group",
    why: "Goodwill-heavy from acquisitions, so recovery value needs a closer look.",
  },
  {
    cik: "0001058090",
    ticker: "CMG",
    name: "Chipotle Mexican Grill",
    why: "No funded debt. Coverage ratios are undefined rather than excellent.",
  },
];

export default function Home() {
  return (
    <main className="mx-auto max-w-5xl px-6 py-16 sm:py-24">
      <header className="max-w-2xl">
        <h1 className="text-ink text-[2.5rem] leading-[1.08] font-semibold tracking-[-0.02em] sm:text-[3.25rem]">
          Read a borrower&rsquo;s credit
          <br />
          out of its own filings.
        </h1>
        <p className="text-ink-2 mt-5 max-w-xl text-[17px] leading-relaxed">
          Enter a US public company. This pulls its last six years of audited figures
          from SEC EDGAR, scores them on a corporate credit scorecard, and shows the
          filing behind every number.
        </p>
      </header>

      <div className="mt-9 max-w-xl">
        <SearchBox autoFocus />
      </div>

      <p className="text-ink-2 mt-4 text-sm">
        Not an SEC filer?{" "}
        <Link href="/upload" className="text-ink font-medium underline">
          Upload its financial statements
        </Link>{" "}
        and score them on the same scorecard.
      </p>

      <section className="mt-16">
        <h2 className="text-ink-2 text-sm font-medium">
          Six borrowers that each break the scorecard in a different way
        </h2>
        <ul className="mt-4 grid gap-x-10 gap-y-0 sm:grid-cols-2">
          {STARTING_POINTS.map((c) => (
            <li key={c.cik} className="border-line border-t">
              <Link
                href={`/company/${c.cik}`}
                className="group block py-4"
              >
                <span className="flex items-baseline gap-2.5">
                  <span className="text-ink text-[15px] font-medium group-hover:underline">
                    {c.name}
                  </span>
                  <span className="ident text-muted">{c.ticker}</span>
                </span>
                <span className="text-ink-2 mt-1 block text-sm leading-snug">
                  {c.why}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="border-line mt-16 border-t pt-6">
        <h2 className="text-ink text-sm font-semibold">What this is and is not</h2>
        <div className="prose-credit text-ink-2 mt-3">
          <p>
            The scorecard is calibrated to published agency median ratios for a
            generalist corporate borrower. It is a starting view for an analyst, not a
            validated internal rating model and not investment advice. Banks,
            insurers, REITs, utilities and project finance borrowers each need their
            own thresholds, and any real deployment has to re-fit the bands against
            the lender&rsquo;s own default history.
          </p>
          <p>
            It also sees only what a filer tags in XBRL. Debt maturity schedules,
            covenant terms, guarantees, and off-balance-sheet exposure are in the
            footnotes, and the tear sheet links out to them rather than guessing.
          </p>
        </div>
      </section>
    </main>
  );
}
