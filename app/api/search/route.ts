import { NextResponse } from "next/server";
import { searchCompanies } from "@/lib/sec/company";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q") ?? "";
  if (q.trim().length < 1) return NextResponse.json({ results: [] });

  try {
    const results = await searchCompanies(q, 12);
    return NextResponse.json({ results });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Search failed.";
    return NextResponse.json({ results: [], error: message }, { status: 502 });
  }
}
