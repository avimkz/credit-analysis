import Link from "next/link";
import { SearchBox } from "@/components/search-box";
import { SiteHeader } from "@/components/site-header";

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
    <>
      <div className="home-container">
        <SiteHeader>
          <Link href="/upload" className="header-cta">
            Score statements <span aria-hidden="true">↗</span>
          </Link>
        </SiteHeader>

        <main>
          <section className="home-hero">
            <div className="hero-copy">
              <p className="eyebrow"><span className="eyebrow-dot" /> CREDIT RESEARCH, GROUNDED IN FILINGS</p>
              <h1>See the credit story behind the numbers.</h1>
              <p className="hero-description">
                A thoughtful first read on corporate credit, built from reported
                financials and linked back to the source.
              </p>

              <div className="hero-search">
                <label htmlFor="borrower-search" className="search-label">
                  Start with a public company
                </label>
                <SearchBox autoFocus inputId="borrower-search" />
                <p className="search-hint">Search by company name or ticker. No account needed.</p>
              </div>

              <Link href="/upload" className="private-link">
                Working with a private company? <span>Score its statements <span aria-hidden="true">→</span></span>
              </Link>
            </div>

            <div className="hero-visual" aria-label="How a filing becomes an analyst-ready credit view">
              <div className="visual-orbit orbit-one" />
              <div className="visual-orbit orbit-two" />
              <div className="analysis-card">
                <div className="analysis-card-top">
                  <span className="analysis-card-icon" aria-hidden="true">
                    <svg viewBox="0 0 20 20" fill="none">
                      <path d="M4 3.5h8l4 4v9H4v-13Z" stroke="currentColor" strokeWidth="1.4" />
                      <path d="M12 3.8v4h3.8M7 11h6M7 14h4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                    </svg>
                  </span>
                  <span className="source-tag">SEC EDGAR</span>
                </div>
                <p className="analysis-overline">A clearer path from source to signal</p>
                <div className="analysis-flow">
                  <div className="flow-step">
                    <span className="flow-number">01</span>
                    <span><strong>Reported figures</strong><small>Six years of filed financials</small></span>
                    <span className="flow-check" aria-hidden="true">✓</span>
                  </div>
                  <div className="flow-connector" />
                  <div className="flow-step">
                    <span className="flow-number">02</span>
                    <span><strong>Credit scorecard</strong><small>Ratios, sector context, flags</small></span>
                    <span className="flow-check" aria-hidden="true">✓</span>
                  </div>
                  <div className="flow-connector" />
                  <div className="flow-step">
                    <span className="flow-number">03</span>
                    <span><strong>Source-linked view</strong><small>Trace each figure to its filing</small></span>
                    <span className="flow-check" aria-hidden="true">↗</span>
                  </div>
                </div>
                <div className="analysis-card-foot">
                  <span className="foot-pulse" />
                  <span>Built for a closer read, not a black box</span>
                </div>
              </div>
              <span className="visual-note">From filing to first view</span>
            </div>
          </section>

          <section className="proof-strip" aria-label="Analysis overview">
            <div><strong>6 years</strong><span>of reported financials</span></div>
            <div><strong>6 pillars</strong><span>in the credit scorecard</span></div>
            <div><strong>Every figure</strong><span>traced to its source</span></div>
            <p>ANALYST-READY, EVIDENCE-FIRST</p>
          </section>

          <section className="starting-section">
            <div className="section-heading">
              <div>
                <p className="eyebrow">EXPLORE THE SCORECARD</p>
                <h2>Every balance sheet tells a different story.</h2>
              </div>
              <p>Start with a company where the context matters as much as the ratios.</p>
            </div>
            <ul className="company-grid">
              {STARTING_POINTS.map((c, i) => (
                <li key={c.cik}>
                  <Link href={`/company/${c.cik}`} className="company-card">
                    <span className="company-card-top">
                      <span className="company-index">0{i + 1}</span>
                      <span className="ident company-ticker">{c.ticker}</span>
                    </span>
                    <span className="company-name">{c.name}</span>
                    <span className="company-why">{c.why}</span>
                    <span className="company-arrow" aria-hidden="true">↗</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          <section className="private-banner">
            <div className="private-banner-mark" aria-hidden="true">
              <svg viewBox="0 0 40 40" fill="none">
                <rect x="4" y="4" width="32" height="32" rx="8" stroke="currentColor" />
                <path d="M12 26V14h4v8h5v4h-9ZM23 14h5v4h-2v8h-4v-8h-2v-4h3Z" fill="currentColor" />
              </svg>
            </div>
            <div>
              <p className="eyebrow">FOR PRIVATE BORROWERS</p>
              <h2>Bring your own statements.</h2>
              <p>Map the rows, check the tie-outs, and run the same scorecard. Your file stays in your browser.</p>
            </div>
            <Link href="/upload" className="banner-button">Score statements <span aria-hidden="true">→</span></Link>
          </section>

          <section className="method-note">
            <span className="method-icon" aria-hidden="true">i</span>
            <p>
              This is an indicative starting view, not a credit rating or investment advice.
              The scorecard is calibrated to published agency medians and should be
              considered alongside the filings, footnotes, and an analyst&rsquo;s judgment.
            </p>
            <span className="method-label">READ WITH CONTEXT</span>
          </section>
        </main>

        <footer className="home-footer">
          <Link href="/" className="footer-brand">Credit analysis</Link>
          <span>Independent analysis. Traceable inputs.</span>
          <Link href="/upload">Analyze private-company statements <span aria-hidden="true">↗</span></Link>
        </footer>
      </div>
    </>
  );
}
