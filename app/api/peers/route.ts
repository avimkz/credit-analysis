import { NextResponse } from "next/server";
import { buildPeerSummary } from "@/lib/analysis";
import { resolveTicker } from "@/lib/sec/company";

export const runtime = "nodejs";

/** POST { tickers: string[] } -> one scorecard summary per ticker. */
export async function POST(request: Request) {
  let tickers: string[] = [];
  try {
    const body = (await request.json()) as { tickers?: unknown };
    if (Array.isArray(body.tickers)) {
      tickers = body.tickers.filter((t): t is string => typeof t === "string").slice(0, 5);
    }
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }

  const refs = await Promise.all(tickers.map((t) => resolveTicker(t)));

  // Sequential: each report can pull a multi-megabyte companyfacts payload,
  // and the SEC throttle serializes the requests anyway.
  const peers = [];
  for (let i = 0; i < refs.length; i++) {
    const ref = refs[i];
    if (!ref) {
      peers.push({
        cik: "",
        name: tickers[i],
        ticker: tickers[i],
        grade: "n/a",
        score: 0,
        investmentGrade: false,
        revenue: null,
        debtToEbitda: null,
        ebitdaToInterest: null,
        ebitdaMargin: null,
        currentRatio: null,
        fiscalYear: 0,
        error: `No SEC filer matches the ticker ${tickers[i]}.`,
      });
      continue;
    }
    peers.push(await buildPeerSummary(ref.cik, ref.ticker));
  }

  return NextResponse.json({ peers });
}
