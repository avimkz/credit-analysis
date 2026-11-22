import Link from "next/link";
import type { ReactNode } from "react";

export function SiteHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="site-header">
      <Link href="/" className="site-brand" aria-label="Credit analysis home">
        <span className="site-brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none">
            <path d="M5 18V6h3v9h5v3H5Z" fill="currentColor" />
            <path d="M12 6h7v3h-4v3h4v3h-4v3h-3V6Z" fill="currentColor" opacity=".58" />
          </svg>
        </span>
        <span className="site-brand-copy">
          <span className="site-brand-name">Credit analysis</span>
          <span className="site-brand-caption">Evidence before opinion</span>
        </span>
      </Link>

      <nav className="site-nav" aria-label="Main navigation">
        <Link href="/">Public companies</Link>
        <Link href="/upload">Private companies</Link>
      </nav>

      <div className="site-header-action">{children}</div>
    </header>
  );
}
