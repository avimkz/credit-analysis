"use client";

import { useRef, useState } from "react";
import type { LendingContext } from "@/lib/lending/context";
import type { AgentEvent, Recommendation, ToolStep } from "@/lib/lending/agent";
import { money, multiple } from "@/lib/format";

/**
 * The lending agent, run on demand.
 *
 * Unlike the rest of the tear sheet this is model-written, so it is kept to
 * its own section, labelled as such, and shows every calculation the model
 * leaned on. The numbers come from the calculators; the judgement about
 * structure and protections is the model's.
 */

const TOOL_LABEL: Record<string, string> = {
  size_debt_capacity: "Sized debt capacity",
  price_facility: "Priced the facility",
  build_repayment_schedule: "Built a repayment schedule",
  stress_test: "Ran a stress test",
};

const DECISION: Record<Recommendation["decision"], { label: string; color: string }> = {
  approve: { label: "Approve", color: "var(--good)" },
  approve_with_conditions: { label: "Approve with conditions", color: "var(--warning)" },
  refer: { label: "Refer for manual review", color: "var(--serious)" },
  decline: { label: "Decline", color: "var(--critical)" },
};

const STRUCTURE: Record<string, string> = {
  level_amortizing: "level amortizing",
  straight_line: "straight-line amortizing",
  balloon: "amortizing with balloon",
  bullet: "bullet at maturity",
};

const FREQUENCY: Record<number, string> = { 1: "annual", 4: "quarterly", 12: "monthly" };

/** Accepts 10000000, 10,000,000, $10m, 2.5M, 750k. */
function parseAmount(s: string): number | null {
  const m = s.trim().toLowerCase().replace(/[$,\s]/g, "").match(/^(\d+(?:\.\d+)?)([kmb])?$/);
  if (!m) return null;
  const mult = m[2] === "k" ? 1e3 : m[2] === "m" ? 1e6 : m[2] === "b" ? 1e9 : 1;
  return parseFloat(m[1]) * mult;
}

export function LendingPanel({ context }: { context: LendingContext }) {
  const [amount, setAmount] = useState("");
  const [purpose, setPurpose] = useState("");
  const [baseRate, setBaseRate] = useState("");
  const [steps, setSteps] = useState<ToolStep[]>([]);
  const [result, setResult] = useState<{ rec: Recommendation; model: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const amountValue = amount.trim() ? parseAmount(amount) : null;
  const rateValue = baseRate.trim() === "" ? NaN : Number(baseRate);
  const amountInvalid = amount.trim() !== "" && amountValue === null;
  const rateInvalid = !Number.isFinite(rateValue) || rateValue < 0 || rateValue > 25;

  async function run() {
    setRunning(true);
    setSteps([]);
    setResult(null);
    setError(null);
    abort.current = new AbortController();

    try {
      const res = await fetch("/api/lending-agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: abort.current.signal,
        body: JSON.stringify({
          context,
          request: { requestedAmount: amountValue, purpose: purpose.trim(), baseRatePct: rateValue },
        }),
      });
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error ?? `The agent could not start (${res.status}).`);
      }

      // Newline-delimited JSON: one event per line, as the agent works.
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line) continue;
          const event = JSON.parse(line) as AgentEvent;
          if (event.type === "step") setSteps((s) => [...s, event.step]);
          else if (event.type === "result") setResult({ rec: event.recommendation, model: event.model });
          else if (event.type === "error") setError(event.message);
        }
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setError(err instanceof Error ? err.message : "The agent failed.");
      }
    } finally {
      setRunning(false);
    }
  }

  const inputClass =
    "border-line bg-surface text-ink w-full rounded-md border px-3 py-2 text-sm outline-none";

  return (
    <div>
      <h2 className="text-ink text-xl font-semibold tracking-[-0.01em]">Lending recommendation</h2>
      <p className="text-ink-2 mt-1 max-w-2xl text-sm">
        An AI credit agent sizes, prices and structures a facility from the figures above,
        then stress-tests it. It does the arithmetic through fixed calculators, listed
        below its answer, and writes the judgement around them.
      </p>

      <div className="mt-5 grid gap-4 sm:grid-cols-[1fr_1fr_160px]">
        <label className="block">
          <span className="text-muted mb-1 block text-xs">Requested amount (optional)</span>
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="e.g. $10m. Blank lets the agent size it."
            className={inputClass}
            aria-invalid={amountInvalid}
          />
          {amountInvalid && <span className="text-critical mt-1 block text-xs">Use a figure like 10000000, $10m or 750k.</span>}
        </label>
        <label className="block">
          <span className="text-muted mb-1 block text-xs">Purpose (optional)</span>
          <input
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            placeholder="e.g. equipment purchase, refinancing, working capital"
            className={inputClass}
            maxLength={500}
          />
        </label>
        <label className="block">
          <span className="text-muted mb-1 block text-xs">Base rate, %</span>
          <input
            value={baseRate}
            onChange={(e) => setBaseRate(e.target.value)}
            inputMode="decimal"
            placeholder="SOFR or your own"
            className={inputClass}
          />
        </label>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-4">
        <button
          type="button"
          onClick={run}
          disabled={running || amountInvalid || rateInvalid}
          className="rounded-md px-5 py-2.5 text-sm font-semibold disabled:opacity-40"
          style={{ background: "var(--stamp)", color: "var(--stamp-ink)" }}
        >
          {running ? "Working…" : result ? "Run again" : "Run the lending agent"}
        </button>
        {running && (
          <button type="button" onClick={() => abort.current?.abort()} className="text-ink text-sm underline">
            Stop
          </button>
        )}
        <span className="text-muted max-w-md text-xs leading-snug">
          {rateInvalid && !running
            ? "Enter the reference rate the facility would price over."
            : context.source === "upload"
              ? "Running it sends the mapped figures to this app's server and to Anthropic's API. The file itself is not sent, and nothing is stored."
              : "Runs on Claude through Anthropic's API. A run takes a minute or two."}
        </span>
      </div>

      {running && (
        <ol className="mt-5 space-y-1.5">
          {steps.map((s, i) => (
            <li key={i} className="text-ink-2 text-sm">
              {TOOL_LABEL[s.tool] ?? s.tool}
              {s.error && <span className="text-muted">: input rejected, retrying</span>}
            </li>
          ))}
          <li className="text-muted text-sm">Thinking…</li>
        </ol>
      )}

      {error && (
        <p role="alert" className="text-critical mt-5 text-sm">
          {error}
        </p>
      )}

      {result && <RecommendationView rec={result.rec} model={result.model} steps={steps} />}
    </div>
  );
}

/* ---------------------------------------------------------------- result */

function RecommendationView({ rec, model, steps }: { rec: Recommendation; model: string; steps: ToolStep[] }) {
  const d = DECISION[rec.decision];
  return (
    <div className="mt-7">
      <div className="border-line rounded-md border p-5" style={{ borderLeft: `4px solid ${d.color}` }}>
        <p className="text-ink text-lg font-semibold">{d.label}</p>
        <p className="prose-credit text-ink mt-1.5">{rec.headline}</p>
      </div>

      {(rec.facility || rec.pricing || rec.repayment) && (
        <div className="mt-6 grid gap-8 lg:grid-cols-3">
          {rec.facility && (
            <Block title="Facility">
              <Facts
                rows={[
                  ["Type", rec.facility.type],
                  ["Amount", money(rec.facility.amount)],
                  ["Tenor", `${rec.facility.tenor_years} years`],
                  [
                    "Repayment",
                    `${FREQUENCY[rec.facility.payments_per_year]}, ${STRUCTURE[rec.facility.structure]}` +
                      (rec.facility.structure === "balloon" ? ` (${rec.facility.balloon_pct}% balloon)` : ""),
                  ],
                  ["Security", rec.facility.secured ? rec.facility.collateral || "Secured" : "Unsecured"],
                ]}
              />
              <p className="text-ink-2 mt-3 text-sm leading-snug">{rec.facility.sizing_rationale}</p>
            </Block>
          )}
          {rec.pricing && (
            <Block title="Pricing">
              <Facts
                rows={[
                  ["Spread", `${rec.pricing.spread_bps} bps`],
                  ["All-in rate", `${rec.pricing.all_in_rate_pct.toFixed(2)}%`],
                  ["Upfront fee", `${rec.pricing.upfront_fee_bps} bps`],
                ]}
              />
              <p className="text-ink-2 mt-3 text-sm leading-snug">{rec.pricing.rationale}</p>
            </Block>
          )}
          {rec.repayment && (
            <Block title="Payments">
              <Facts
                rows={[
                  ["Each payment", money(rec.repayment.periodic_payment)],
                  ["Year 1 debt service", money(rec.repayment.year1_debt_service)],
                  ["Final year", money(rec.repayment.final_year_payment)],
                  ["Lowest DSCR", multiple(rec.repayment.min_dscr_before_maturity)],
                ]}
              />
              <p className="text-ink-2 mt-3 text-sm leading-snug">{rec.repayment.summary}</p>
            </Block>
          )}
        </div>
      )}

      {rec.covenants.length > 0 && (
        <Block title="Covenants" className="mt-8">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-line border-b">
                  <th scope="col" className="text-muted py-1.5 pr-4 text-left text-xs font-medium">Test</th>
                  <th scope="col" className="text-muted py-1.5 pr-4 text-left text-xs font-medium">Threshold</th>
                  <th scope="col" className="text-muted py-1.5 pr-4 text-left text-xs font-medium">Today</th>
                  <th scope="col" className="text-muted py-1.5 text-left text-xs font-medium">Why</th>
                </tr>
              </thead>
              <tbody>
                {rec.covenants.map((c) => (
                  <tr key={c.name} className="border-line border-t align-top">
                    <td className="text-ink py-2 pr-4">{c.name}</td>
                    <td className="tnum text-ink py-2 pr-4 whitespace-nowrap">{c.threshold}</td>
                    <td className="tnum text-ink-2 py-2 pr-4 whitespace-nowrap">{c.current_value}</td>
                    <td className="text-ink-2 py-2 leading-snug">{c.rationale}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Block>
      )}

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        {rec.risks.length > 0 && (
          <Block title="Risks and mitigants">
            <ul className="space-y-2.5">
              {rec.risks.map((r) => (
                <li key={r.risk} className="text-sm leading-snug">
                  <span className="text-ink">{r.risk}</span>
                  <span className="text-ink-2 block">{r.mitigant}</span>
                </li>
              ))}
            </ul>
          </Block>
        )}
        <Block title="Under stress">
          <p className="text-ink-2 text-sm leading-snug">{rec.stress_summary}</p>
        </Block>
        <List title="Conditions before funding" items={rec.conditions} />
        <List title="Ongoing monitoring" items={rec.monitoring} />
        <List title="Questions for the borrower" items={rec.questions_for_borrower} />
      </div>

      <details className="border-line mt-8 border-t pt-4">
        <summary className="text-ink cursor-pointer text-sm font-semibold">
          Calculations behind this ({steps.filter((s) => !s.error).length})
        </summary>
        <ol className="mt-3 space-y-4">
          {steps
            .filter((s) => !s.error)
            .map((s, i) => (
              <li key={i}>
                <p className="text-ink text-sm font-medium">{TOOL_LABEL[s.tool] ?? s.tool}</p>
                <pre className="ident text-ink-2 bg-plane mt-1 max-h-72 overflow-auto rounded p-3 text-xs leading-relaxed whitespace-pre-wrap">
                  {"Inputs  " + JSON.stringify(s.input) + "\n\nResult  " + JSON.stringify(s.output, null, 1)}
                </pre>
              </li>
            ))}
        </ol>
      </details>

      <p className="text-muted mt-6 max-w-3xl text-xs leading-relaxed">
        Written by {model} from this page&rsquo;s figures. The pricing grid is an indicative
        placeholder, not a market quote. This is a starting point for a credit officer, not a
        credit decision, a commitment to lend, or an offer.
      </p>
    </div>
  );
}

function Block({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <h3 className="text-ink text-sm font-semibold">{title}</h3>
      <div className="mt-2">{children}</div>
    </div>
  );
}

function Facts({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="border-line flex justify-between gap-4 border-t py-1.5">
          <dt className="text-ink-2">{k}</dt>
          <dd className="tnum text-ink text-right">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <Block title={title}>
      <ul className="space-y-1.5">
        {items.map((x) => (
          <li key={x} className="text-ink-2 text-sm leading-snug">
            {x}
          </li>
        ))}
      </ul>
    </Block>
  );
}
