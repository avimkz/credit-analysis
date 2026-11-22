import Link from "next/link";
import type { Metadata } from "next";
import { UploadFlow } from "@/components/upload-flow";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Score submitted statements",
  description:
    "Upload a company's financial statements and score them on the same credit scorecard used for SEC filers.",
};

/**
 * For borrowers that do not file with the SEC: private companies, or anyone
 * whose own management accounts are more current than their last 10-K.
 */
export default function UploadPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 pb-24">
      <div className="print:hidden">
        <SiteHeader>
          <Link href="/" className="header-cta">
            Search public companies <span aria-hidden="true">↗</span>
          </Link>
        </SiteHeader>
      </div>

      <section className="border-line border-t pt-8">
        <h1 className="text-ink max-w-2xl text-[2rem] leading-[1.1] font-semibold tracking-[-0.025em]">
          Score a company&rsquo;s own financial statements
        </h1>
        <p className="text-ink-2 mt-3 mb-9 max-w-2xl text-[15px] leading-relaxed">
          For borrowers that do not file with the SEC. Upload the income statement,
          balance sheet and cash flow, confirm which row is which, and they are scored
          on the same scorecard as a public filer.
        </p>
        <UploadFlow />
      </section>
    </div>
  );
}
