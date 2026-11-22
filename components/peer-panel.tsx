"use client";

import { useState } from "react";
import { PeerBars } from "./charts";
import { money, multiple, percent, DASH } from "@/lib/format";
import type { PeerSummary } from "@/lib/analysis";

type MetricKey = "debtToEbitda" | "ebitdaToInterest" | "ebitdaMargin" | "revenue" | "score";

const METRICS: { key: MetricKey; label: string; format: (v: number | null) => string }[] = [
  { key: "score", label: "Scorecard", format: (v) => (v === null ? DASH : v.toFixed(0)) },
  { key: "debtToEbitda", label: "Debt / EBITDA", format: (v) => multiple(v) },
  { key: "ebitdaToInterest", label: "EBITDA / interest", format: (v) => multiple(v) },
  { key: "ebitdaMargin", label: "EBITDA margin", format: (v) => percent(v) },
  { key: "revenue", label: "Revenue", format: (v) => money(v) },
];

/**
 * Comparables are chosen by the analyst, not inferred.
 *
 * Automatic SIC-based peer sets look authoritative and are usually wrong:
 * a four-digit code puts a regional grocer beside a global retailer. Picking
 * the comparables is the analyst's judgement call, so the tool asks.
 */
export function PeerPanel({ subject }: { subject: PeerSummary }) {
  const [input, setInput] = useState("");
  const [peers, setPeers] = useState<PeerSummary[]>([]);
  const [metric, setMetric] = useState<MetricKey>("score");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function addPeers(e: React.FormEvent) {
    e.preventDefault();
    const tickers = input
      .split(/[\s,]+/)
      .map((t) => t.trim().toUpperCase())
      .filter(Boolean)
      .filter((t) => t !== subject.ticker.toUpperCase())
      .slice(0, 5);

    if (!tickers.length) return;

    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/peers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tickers }),
      });
      const data = (await res.json()) as { peers?: PeerSummary[]; error?: string };
      if (data.error) {
        setError(data.error);
      } else {
        const incoming = data.peers ?? [];
        setPeers((prev) => {
          const seen = new Set(prev.map((p) => p.cik));
          return [...prev, ...incoming.filter((p) => !seen.has(p.cik) || !p.cik)];
        });
        setInput("");
      }
    } catch {
      setError("Could not reach the server to build the comparison.");
    } finally {
      setLoading(false);
    }
  }

  const active = METRICS.find((m) => m.key === metric)!;
  const rows = [
    { ...subject, isSubject: true },
    ...peers.map((p) => ({ ...p, isSubject: false })),
  ];

  const chartData = rows.map((r) => ({
    label: r.ticker || r.name,
    value: (r[active.key] as number | null) ?? null,
    isSubject: r.isSubject,
  }));

  return (
    <div>
      <h2 className="text-ink text-xl font-semibold tracking-[-0.01em]">Comparables</h2>
      <p className="text-ink-2 mt-1 max-w-2xl text-sm">
        Add the borrowers you would actually benchmark against. Each one runs
        through the same scorecard, so the comparison is like for like.
      </p>

      <form onSubmit={addPeers} className="mt-4 flex flex-wrap items-center gap-2">
        <label htmlFor="peer-input" className="sr-only">
          Peer tickers
        </label>
        <input
          id="peer-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="GM, STLA, TM"
          className="border-line bg-surface text-ink placeholder:text-muted w-56 rounded-md border px-3 py-2 text-sm outline-none"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="rounded-md px-3.5 py-2 text-sm font-medium disabled:opacity-45"
          style={{ background: "var(--s1)", color: "#ffffff" }}
        >
          {loading ? "Scoring" : "Add comparables"}
        </button>
        {peers.length > 0 && (
          <button
            type="button"
            onClick={() => setPeers([])}
            className="text-ink-2 px-2 py-2 text-sm underline"
          >
            Clear
          </button>
        )}
      </form>

      {loading && (
        <p className="text-muted mt-3 text-sm">
          Pulling filings from EDGAR. Requests are throttled to SEC&rsquo;s limit, so
          several names take a few seconds.
        </p>
      )}
      {error && <p className="text-critical mt-3 text-sm">{error}</p>}

      {peers.some((p) => p.error) && (
        <ul className="mt-3 space-y-1">
          {peers
            .filter((p) => p.error)
            .map((p) => (
              <li key={p.ticker} className="text-serious text-sm">
                {p.ticker}: {p.error}
              </li>
            ))}
        </ul>
      )}

      {peers.filter((p) => !p.error).length > 0 && (
        <>
          <div
            role="tablist"
            aria-label="Choose a comparison metric"
            className="border-line mt-6 flex flex-wrap overflow-hidden rounded-md border"
          >
            {METRICS.map((m) => {
              const on = m.key === metric;
              return (
                <button
                  key={m.key}
                  role="tab"
                  aria-selected={on}
                  type="button"
                  onClick={() => setMetric(m.key)}
                  className="px-3 py-1.5 text-[13px] whitespace-nowrap"
                  style={{
                    background: on ? "var(--s1)" : "transparent",
                    color: on ? "#ffffff" : "var(--ink-2)",
                    fontWeight: on ? 600 : 400,
                  }}
                >
                  {m.label}
                </button>
              );
            })}
          </div>

          <div className="mt-5">
            <h3 className="text-ink text-[15px] font-medium">{active.label}</h3>
            <p className="text-muted mt-0.5 text-xs">
              {subject.ticker || subject.name} in blue.
            </p>
            <div className="mt-2">
              <PeerBars
                data={chartData}
                format={active.format}
                title={`${active.label} across comparables`}
              />
            </div>
          </div>

          <div className="mt-6 overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <caption className="sr-only">Comparable borrowers scored on the same scorecard</caption>
              <thead>
                <tr className="border-line border-b text-xs">
                  <th scope="col" className="text-muted py-2 pr-4 text-left font-medium">
                    Borrower
                  </th>
                  <th scope="col" className="text-muted py-2 pl-4 text-right font-medium">
                    Grade
                  </th>
                  <th scope="col" className="text-muted py-2 pl-4 text-right font-medium">
                    Score
                  </th>
                  <th scope="col" className="text-muted py-2 pl-4 text-right font-medium">
                    Debt / EBITDA
                  </th>
                  <th scope="col" className="text-muted py-2 pl-4 text-right font-medium">
                    EBITDA / int
                  </th>
                  <th scope="col" className="text-muted py-2 pl-4 text-right font-medium">
                    Revenue
                  </th>
                  <th scope="col" className="text-muted py-2 pl-4 text-right font-medium">
                    FY
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows
                  .filter((r) => !r.error)
                  .map((r) => (
                    <tr key={r.cik + r.ticker} className="border-line border-t">
                      <th scope="row" className="py-2 pr-4 text-left font-normal">
                        <span className={r.isSubject ? "text-ink font-semibold" : "text-ink-2"}>
                          {r.name}
                        </span>
                        <span className="ident text-muted ml-2">{r.ticker}</span>
                      </th>
                      <td className="tnum text-ink py-2 pl-4 text-right font-medium">
                        {r.grade}
                      </td>
                      <td className="tnum text-ink py-2 pl-4 text-right">
                        {r.score.toFixed(0)}
                      </td>
                      <td className="tnum text-ink-2 py-2 pl-4 text-right">
                        {multiple(r.debtToEbitda)}
                      </td>
                      <td className="tnum text-ink-2 py-2 pl-4 text-right">
                        {multiple(r.ebitdaToInterest)}
                      </td>
                      <td className="tnum text-ink-2 py-2 pl-4 text-right">
                        {money(r.revenue)}
                      </td>
                      <td className="tnum text-muted py-2 pl-4 text-right">
                        {r.fiscalYear || DASH}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
