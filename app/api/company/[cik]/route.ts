import { NextResponse } from "next/server";
import { buildCreditReport } from "@/lib/analysis";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ cik: string }> },
) {
  const { cik } = await params;
  try {
    const report = await buildCreditReport(cik);
    return NextResponse.json(report);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Assessment failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
