import type { Metadata } from "next";
import { IBM_Plex_Sans, IBM_Plex_Mono, Source_Serif_4 } from "next/font/google";
import "./globals.css";

/*
 * Three families, three jobs. Plex Sans runs the interface and every figure
 * (its tabular numerals hold a ratio column straight); Source Serif carries
 * the written credit view so it reads as a document rather than a UI field;
 * Plex Mono is reserved for machine identifiers, where a reader has to
 * compare character by character.
 */
const plexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-plex-sans",
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-plex-mono",
  display: "swap",
});

const sourceSerif = Source_Serif_4({
  subsets: ["latin"],
  variable: "--font-source-serif",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Credit analysis",
  description:
    "An evidence-first corporate credit analysis built from SEC filings, scorecards, and source-linked financials.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body
        className={`${plexSans.variable} ${plexMono.variable} ${sourceSerif.variable} min-h-screen antialiased`}
      >
        {children}
      </body>
    </html>
  );
}
