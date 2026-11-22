"use client";

import { Fragment, useMemo, useRef, useState } from "react";
import { LINES, STATEMENT_LABEL, type LineDef, type Statement, type UploadLine } from "@/lib/upload/lines";
import { readStatementsFile, UploadError, type ParsedStatements } from "@/lib/upload/parse";
import {
  autoMap,
  checkValues,
  resolveValues,
  type Mapping,
} from "@/lib/upload/mapping";
import { buildUploadReport, type UploadReport } from "@/lib/upload/report";
import { ALL_PROFILES } from "@/lib/credit/sectors";
import { money } from "@/lib/format";
import { UploadReportView } from "./upload-report";

/**
 * Upload, check, score. Three steps, all in the browser.
 *
 * The middle step is the one that matters. A spreadsheet row label is a
 * preparer's choice of words, and the wrong "Total" row produces a confident
 * wrong grade. So nothing is scored until the uploader has seen which row
 * fed each line, what figures came out, and whether the balance sheet ties.
 */

const UNITS: { value: number; label: string }[] = [
  { value: 1, label: "Dollars" },
  { value: 1e3, label: "Thousands" },
  { value: 1e6, label: "Millions" },
];

const STATEMENTS: Statement[] = ["income", "balance", "cashflow"];

type Stage =
  | { kind: "pick" }
  | { kind: "map"; parsed: ParsedStatements }
  | { kind: "report"; parsed: ParsedStatements; report: UploadReport };

export function UploadFlow() {
  const [stage, setStage] = useState<Stage>({ kind: "pick" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Mapping-step state survives a trip to the report and back.
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [companyName, setCompanyName] = useState("");
  const [sectorId, setSectorId] = useState("generalist");
  const [unit, setUnit] = useState(1);
  const [noDebt, setNoDebt] = useState(false);

  async function load(file: File) {
    setBusy(true);
    setError(null);
    try {
      const parsed = await readStatementsFile(file);
      setMapping(autoMap(parsed));
      setUnit(parsed.detectedUnit);
      setNoDebt(false);
      setCompanyName((prev) => prev || file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "));
      setStage({ kind: "map", parsed });
    } catch (err) {
      setError(
        err instanceof UploadError
          ? err.message
          : "The file could not be read. Check that it is an Excel workbook or CSV export.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function loadSample() {
    const res = await fetch("/sample-statements.csv");
    const blob = await res.blob();
    setCompanyName("Northfield Fabrication");
    await load(new File([blob], "sample-statements.csv", { type: "text/csv" }));
  }

  if (stage.kind === "pick") {
    return <PickStep onFile={load} onSample={loadSample} busy={busy} error={error} />;
  }

  if (stage.kind === "map" && mapping) {
    return (
      <MapStep
        parsed={stage.parsed}
        mapping={mapping}
        setMapping={setMapping}
        companyName={companyName}
        setCompanyName={setCompanyName}
        sectorId={sectorId}
        setSectorId={setSectorId}
        unit={unit}
        setUnit={setUnit}
        noDebt={noDebt}
        setNoDebt={setNoDebt}
        onRestart={() => setStage({ kind: "pick" })}
        onScore={() => {
          const report = buildUploadReport({
            companyName: companyName.trim() || "This company",
            sectorId,
            unit,
            noDebt,
            parsed: stage.parsed,
            mapping,
          });
          setStage({ kind: "report", parsed: stage.parsed, report });
          window.scrollTo({ top: 0 });
        }}
      />
    );
  }

  if (stage.kind === "report") {
    return (
      <UploadReportView
        report={stage.report}
        onAdjust={() => {
          setStage({ kind: "map", parsed: stage.parsed });
          window.scrollTo({ top: 0 });
        }}
        onRestart={() => setStage({ kind: "pick" })}
      />
    );
  }

  return null;
}

/* ------------------------------------------------------------------ pick */

function PickStep({
  onFile,
  onSample,
  busy,
  error,
}: {
  onFile: (f: File) => void;
  onSample: () => void;
  busy: boolean;
  error: string | null;
}) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  return (
    <div className="max-w-2xl">
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files[0];
          if (f) onFile(f);
        }}
        className="bg-surface flex cursor-pointer flex-col items-center justify-center rounded-md border border-dashed px-6 py-14 text-center"
        style={{
          borderColor: over ? "var(--s1)" : "var(--baseline)",
          background: over ? "color-mix(in oklab, var(--s1) 6%, var(--surface))" : undefined,
        }}
      >
        <span className="text-ink text-[15px] font-medium">
          {busy ? "Reading the file…" : "Drop the statements here, or choose a file"}
        </span>
        <span className="text-muted mt-1.5 text-sm">
          Excel (.xlsx) or CSV, up to 5 MB. Income statement, balance sheet and cash
          flow, one column per year.
        </span>
        <input
          ref={input}
          type="file"
          accept=".xlsx,.xlsm,.csv,.tsv,.txt"
          className="sr-only"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onFile(f);
            if (input.current) input.current.value = "";
          }}
        />
      </label>

      {error && (
        <p role="alert" className="text-critical mt-3 text-sm">
          {error}
        </p>
      )}

      <div className="text-ink-2 mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <button type="button" onClick={onSample} disabled={busy} className="text-ink font-medium underline">
          Try it with a sample company
        </button>
        <a href="/sample-statements.csv" download className="text-ink underline">
          Download the sample as a template
        </a>
      </div>

      <p className="text-muted mt-8 max-w-xl text-sm leading-relaxed">
        The file is read in your browser and is never uploaded or stored; closing the
        tab discards it. The mapped figures leave the browser only if you run the
        lending agent on the report. Statements from more than one tab of a
        workbook are combined, and columns marked as budget or forecast are ignored.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------- map */

interface MapStepProps {
  parsed: ParsedStatements;
  mapping: Mapping;
  setMapping: (m: Mapping) => void;
  companyName: string;
  setCompanyName: (s: string) => void;
  sectorId: string;
  setSectorId: (s: string) => void;
  unit: number;
  setUnit: (n: number) => void;
  noDebt: boolean;
  setNoDebt: (b: boolean) => void;
  onRestart: () => void;
  onScore: () => void;
}

function MapStep(props: MapStepProps) {
  const { parsed, mapping, setMapping, unit, noDebt } = props;

  const values = useMemo(() => resolveValues(parsed, mapping, unit), [parsed, mapping, unit]);
  const checks = useMemo(
    () => checkValues(parsed, values, noDebt, (n) => money(n)),
    [parsed, values, noDebt],
  );
  const blocking = checks.some((c) => c.severity === "error");

  const rowsBySheet = useMemo(() => {
    const groups = new Map<string, typeof parsed.rows>();
    for (const r of parsed.rows) {
      if (!groups.has(r.sheet)) groups.set(r.sheet, []);
      groups.get(r.sheet)!.push(r);
    }
    return [...groups.entries()];
  }, [parsed]);
  const rowById = useMemo(() => new Map(parsed.rows.map((r) => [r.id, r])), [parsed]);

  const setLine = (key: UploadLine, rowIds: string[]) =>
    setMapping({ ...mapping, [key]: { rowIds, quality: rowIds.length ? "manual" : null } });

  const mappedCount = LINES.filter((l) => mapping[l.key].rowIds.length).length;
  const toCheck = LINES.filter((l) => mapping[l.key].quality === "partial").length;
  const debtMapped = mapping.shortTermDebt.rowIds.length + mapping.longTermDebt.rowIds.length > 0;
  const sector = ALL_PROFILES.find((p) => p.id === props.sectorId);

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h2 className="text-ink text-xl font-semibold tracking-[-0.01em]">
            Check what was read
          </h2>
          <p className="text-ink-2 mt-1 max-w-2xl text-sm">
            {parsed.fileName}: {parsed.periods.length} fiscal year
            {parsed.periods.length === 1 ? "" : "s"} across{" "}
            {parsed.sheetsRead.length === 1 ? "one sheet" : `${parsed.sheetsRead.length} sheets`}.{" "}
            {mappedCount} of {LINES.length} lines matched
            {toCheck > 0 && `, ${toCheck} of them guessed and marked for checking`}.
          </p>
        </div>
        <button type="button" onClick={props.onRestart} className="text-ink text-sm underline">
          Use a different file
        </button>
      </div>

      {/* Identity, calibration, units. */}
      <div className="mt-6 grid gap-5 sm:grid-cols-3">
        <Field label="Company name">
          <input
            value={props.companyName}
            onChange={(e) => props.setCompanyName(e.target.value)}
            className="border-line bg-surface text-ink w-full rounded-md border px-3 py-2 text-sm outline-none"
          />
        </Field>
        <Field
          label="Sector"
          note={sector?.applicability === "outOfModel" ? "Outside this model: no grade is published." : sector?.rationale}
        >
          <select
            value={props.sectorId}
            onChange={(e) => props.setSectorId(e.target.value)}
            className="border-line bg-surface text-ink w-full rounded-md border px-2.5 py-2 text-sm"
          >
            {ALL_PROFILES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Figures in the file are in"
          note={
            parsed.unitEvidence
              ? `Read from “${parsed.unitEvidence}”.`
              : "No unit note found in the file. Check this: it scales every figure."
          }
        >
          <select
            value={unit}
            onChange={(e) => props.setUnit(Number(e.target.value))}
            className="border-line bg-surface text-ink w-full rounded-md border px-2.5 py-2 text-sm"
          >
            {UNITS.map((u) => (
              <option key={u.value} value={u.value}>
                {u.label}
              </option>
            ))}
          </select>
        </Field>
      </div>

      {parsed.warnings.length > 0 && (
        <ul className="mt-6 space-y-1.5">
          {parsed.warnings.map((w) => (
            <li key={w} className="text-ink-2 flex gap-2 text-sm leading-snug">
              <Glyph kind="note" />
              <span>{w}</span>
            </li>
          ))}
        </ul>
      )}

      {/* The mapping itself. */}
      <div className="mt-8 overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <caption className="sr-only">Statement lines and the rows of the file mapped to them</caption>
          <thead>
            <tr className="border-line border-b">
              <th scope="col" className="text-muted w-[30%] py-2 pr-4 text-left text-xs font-medium">Line</th>
              <th scope="col" className="text-muted py-2 pr-4 text-left text-xs font-medium">Row in your file</th>
              {parsed.periods.map((p) => (
                <th key={p.fiscalYear} scope="col" className="text-ink py-2 pl-3 text-right text-xs font-semibold whitespace-nowrap">
                  FY{p.fiscalYear}
                  <span className="text-muted block font-normal">{p.header}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {STATEMENTS.map((st) => (
              <Fragment key={st}>
                <tr>
                  <th
                    scope="colgroup"
                    colSpan={parsed.periods.length + 2}
                    className="text-ink-2 border-line border-t pt-5 pb-1 text-left text-xs font-semibold"
                  >
                    {STATEMENT_LABEL[st]}
                  </th>
                </tr>
                {LINES.filter((l) => l.statement === st).map((line) => (
                  <Fragment key={line.key}>
                    <MapRow
                      line={line}
                      rowIds={mapping[line.key].rowIds}
                      quality={mapping[line.key].quality}
                      values={values[line.key]}
                      rowsBySheet={rowsBySheet}
                      rowLabel={(id) => rowById.get(id)?.label ?? id}
                      onChange={(ids) => setLine(line.key, ids)}
                      zeroed={noDebt && !debtMapped && (line.key === "shortTermDebt" || line.key === "longTermDebt")}
                    />
                    {line.key === "longTermDebt" && !debtMapped && (
                      <tr>
                        <td colSpan={parsed.periods.length + 2} className="pb-3">
                          <label className="text-ink-2 flex items-center gap-2 text-sm">
                            <input
                              type="checkbox"
                              checked={noDebt}
                              onChange={(e) => props.setNoDebt(e.target.checked)}
                            />
                            The company has no borrowings. Score debt as zero rather than unknown.
                          </label>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {/* Tie-outs and the action. */}
      <div className="border-line mt-8 border-t pt-6">
        <h3 className="text-ink text-sm font-semibold">Checks</h3>
        {checks.length === 0 ? (
          <p className="text-ink-2 mt-2 flex gap-2 text-sm">
            <Glyph kind="ok" />
            The balance sheet ties and the mapped totals are consistent.
          </p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {checks.map((c) => (
              <li key={c.message} className="text-ink-2 flex gap-2 text-sm leading-snug">
                <Glyph kind={c.severity === "error" ? "error" : "warn"} />
                <span>{c.message}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-6 flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={props.onScore}
            disabled={blocking}
            className="rounded-md px-5 py-2.5 text-sm font-semibold disabled:opacity-40"
            style={{ background: "var(--stamp)", color: "var(--stamp-ink)" }}
          >
            Score these statements
          </button>
          {blocking ? (
            <span className="text-muted text-sm">Fix the errors above first.</span>
          ) : (
            checks.length > 0 && (
              <span className="text-muted text-sm">
                Warnings do not block scoring, but each one is a likely mis-mapped row.
              </span>
            )
          )}
        </div>
      </div>
    </div>
  );
}

function MapRow({
  line,
  rowIds,
  quality,
  values,
  rowsBySheet,
  rowLabel,
  onChange,
  zeroed,
}: {
  line: LineDef;
  rowIds: string[];
  quality: Mapping[UploadLine]["quality"];
  values: (number | null)[];
  rowsBySheet: [string, ParsedStatements["rows"]][];
  rowLabel: (id: string) => string;
  onChange: (ids: string[]) => void;
  zeroed: boolean;
}) {
  const multiSheet = rowsBySheet.length > 1;
  const options = (exclude: string[]) =>
    rowsBySheet.map(([sheet, rows]) => {
      const opts = rows
        .filter((r) => !exclude.includes(r.id))
        .map((r) => (
          <option key={r.id} value={r.id}>
            {r.label}
          </option>
        ));
      return multiSheet ? (
        <optgroup key={sheet} label={sheet}>
          {opts}
        </optgroup>
      ) : (
        opts
      );
    });

  const status = zeroed
    ? { kind: "ok" as const, text: "Zero: no borrowings" }
    : quality === "exact"
      ? { kind: "ok" as const, text: "Matched" }
      : quality === "partial"
        ? { kind: "warn" as const, text: "Guessed from a similar label. Check it." }
        : quality === "manual"
          ? { kind: "ok" as const, text: "Set by you" }
          : line.important
            ? { kind: "warn" as const, text: "Not mapped. The scorecard uses this line." }
            : { kind: "none" as const, text: "Not mapped" };

  const selectClass =
    "border-line bg-surface text-ink w-full max-w-[18rem] rounded border px-2 py-1 text-sm";

  return (
    <tr className="border-line/60 border-t align-top">
      <th scope="row" className="py-2 pr-4 text-left font-normal">
        <span className="text-ink">{line.label}</span>
        <span className="text-muted mt-0.5 flex items-start gap-1.5 text-xs leading-snug">
          <Glyph kind={status.kind} />
          {status.text}
        </span>
        {line.hint && <span className="text-muted mt-0.5 block text-xs leading-snug">{line.hint}</span>}
      </th>
      <td className="py-2 pr-4">
        <div className="space-y-1">
          {rowIds.map((id, i) => (
            <div key={id} className="flex items-center gap-1.5">
              <select
                aria-label={`${line.label}: mapped row`}
                value={id}
                onChange={(e) => {
                  const next = [...rowIds];
                  next[i] = e.target.value;
                  onChange(next);
                }}
                className={selectClass}
              >
                <option value={id}>{rowLabel(id)}</option>
                {options([...rowIds])}
              </select>
              <button
                type="button"
                aria-label={`Remove ${rowLabel(id)} from ${line.label}`}
                onClick={() => onChange(rowIds.filter((x) => x !== id))}
                className="text-muted hover:text-ink px-1 text-base leading-none"
              >
                ×
              </button>
            </div>
          ))}
          {(rowIds.length === 0 || line.summable) && (
            <select
              aria-label={rowIds.length ? `${line.label}: add another row` : `${line.label}: choose a row`}
              value=""
              onChange={(e) => e.target.value && onChange([...rowIds, e.target.value])}
              className={selectClass}
              style={{ color: "var(--muted)" }}
            >
              <option value="">{rowIds.length ? "Add another row to the sum…" : "Choose a row…"}</option>
              {options(rowIds)}
            </select>
          )}
        </div>
      </td>
      {values.map((v, i) => (
        <td key={i} className="tnum text-ink py-2 pl-3 text-right whitespace-nowrap">
          {zeroed ? money(0) : money(v)}
        </td>
      ))}
    </tr>
  );
}

function Field({ label, note, children }: { label: string; note?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-muted mb-1 block text-xs">{label}</span>
      {children}
      {note && <span className="text-muted mt-1 block text-xs leading-snug">{note}</span>}
    </label>
  );
}

/** Status glyphs pair shape with colour, as on the tear sheet. */
function Glyph({ kind }: { kind: "ok" | "warn" | "error" | "note" | "none" }) {
  const color =
    kind === "ok" ? "var(--good)" : kind === "warn" ? "var(--warning)" : kind === "error" ? "var(--critical)" : "var(--muted)";
  return (
    <svg width={12} height={12} viewBox="0 0 14 14" aria-hidden="true" className="mt-[3px] shrink-0">
      {kind === "ok" && (
        <path d="M2.5 7.5l3 3 6-6.5" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      )}
      {kind === "warn" && (
        <>
          <path d="M7 1.8l5.6 10H1.4z" fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round" />
          <path d="M7 5.6v2.8" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
        </>
      )}
      {kind === "error" && (
        <>
          <circle cx={7} cy={7} r={6} fill="none" stroke={color} strokeWidth={2} />
          <path d="M4.6 4.6l4.8 4.8M9.4 4.6l-4.8 4.8" stroke={color} strokeWidth={2} strokeLinecap="round" />
        </>
      )}
      {(kind === "note" || kind === "none") && (
        <line x1={3} y1={7} x2={11} y2={7} stroke={color} strokeWidth={2} strokeLinecap="round" />
      )}
    </svg>
  );
}
