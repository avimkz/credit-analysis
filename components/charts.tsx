"use client";

/**
 * Chart primitives, hand-rolled in SVG.
 *
 * Mark specs held constant across every chart here: 2px lines with round
 * caps, markers at r>=4 carrying a 2px ring in the surface colour, bars
 * capped at 24px with a 4px radius on the data end and square at the
 * baseline, hairline solid gridlines one step off the surface, and a 2px
 * surface gap between adjacent bars. Text never wears a series colour.
 */
import { useId, useState } from "react";
import { formatByKind } from "@/lib/format";

/* ------------------------------------------------------------- geometry */

/** Bar path with a rounded data end and a square baseline end. */
function barPath(
  x: number,
  y: number,
  w: number,
  h: number,
  r = 4,
): string {
  const radius = Math.max(0, Math.min(r, w, h / 2));
  if (w <= 0) return "";
  if (radius === 0) return `M${x},${y}h${w}v${h}h${-w}Z`;
  return [
    `M${x},${y}`,
    `H${x + w - radius}`,
    `Q${x + w},${y} ${x + w},${y + radius}`,
    `V${y + h - radius}`,
    `Q${x + w},${y + h} ${x + w - radius},${y + h}`,
    `H${x}`,
    "Z",
  ].join("");
}

function niceTicks(min: number, max: number, count = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) return [min];
  const span = max - min;
  const rawStep = span / count;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;
  const step =
    (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) * magnitude;
  const start = Math.ceil(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 0.001; v += step) ticks.push(v);
  return ticks;
}

/* ------------------------------------------------------------ sparkline */

export interface SparklineProps {
  values: (number | null)[];
  labels: string[];
  /**
   * A format *descriptor*, not a function. Sparklines are rendered from
   * server components, and a function prop cannot cross that boundary.
   */
  kind: "x" | "percent" | "currency";
  width?: number;
  height?: number;
  title: string;
}

/**
 * Trend inside a stat tile: one series, so no legend box — the tile's own
 * label says what is plotted. The current period carries the accent.
 */
export function Sparkline({
  values,
  labels,
  kind,
  width = 104,
  height = 28,
  title,
}: SparklineProps) {
  const format = (v: number | null) => formatByKind(v, kind);
  const points = values
    .map((v, i) => ({ v, i }))
    .filter((p): p is { v: number; i: number } => p.v !== null);

  if (points.length < 2) {
    return (
      <div
        className="text-muted text-xs"
        style={{ width, height, lineHeight: `${height}px` }}
      >
        Not enough history
      </div>
    );
  }

  const xs = values.length - 1 || 1;
  const vs = points.map((p) => p.v);
  const min = Math.min(...vs);
  const max = Math.max(...vs);
  const span = max - min || Math.abs(max) || 1;
  const pad = 5;

  const px = (i: number) => (i / xs) * (width - pad * 2) + pad;
  const py = (v: number) => height - pad - ((v - min) / span) * (height - pad * 2);

  const d = points
    .map((p, idx) => `${idx === 0 ? "M" : "L"}${px(p.i).toFixed(1)},${py(p.v).toFixed(1)}`)
    .join(" ");

  const last = points[points.length - 1];
  const summary = points.map((p) => `${labels[p.i]} ${format(p.v)}`).join("; ");

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`${title}. ${summary}`}
      style={{ overflow: "visible" }}
    >
      <title>{`${title}. ${summary}`}</title>
      <path
        d={d}
        fill="none"
        stroke="var(--muted)"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Surface ring keeps the end marker legible where it meets the line. */}
      <circle cx={px(last.i)} cy={py(last.v)} r={6} fill="var(--surface)" />
      <circle cx={px(last.i)} cy={py(last.v)} r={4} fill="var(--s1)" />
    </svg>
  );
}

/* ----------------------------------------------------------- line chart */

export interface LineChartProps {
  values: (number | null)[];
  labels: string[];
  format: (v: number | null) => string;
  /** Horizontal reference lines, e.g. a threshold the metric is judged against. */
  references?: { value: number; label: string }[];
  height?: number;
  title: string;
}

/**
 * Single-series trend with a crosshair and tooltip. One series means no
 * legend box; the heading above the chart names the metric.
 */
export function LineChart({
  values,
  labels,
  format,
  references = [],
  height = 180,
  title,
}: LineChartProps) {
  const [active, setActive] = useState<number | null>(null);
  const clipId = useId();

  const points = values
    .map((v, i) => ({ v, i }))
    .filter((p): p is { v: number; i: number } => p.v !== null);

  if (points.length < 2) {
    return (
      <p className="text-muted px-1 py-6 text-sm">
        {title} needs at least two reported years to plot.
      </p>
    );
  }

  const width = 640;
  const padLeft = 54;
  const padRight = 56;
  const padTop = 14;
  // Reserve the x-axis band inside the viewBox so labels are never clipped.
  const axisBand = 26;
  const plotH = height - padTop - axisBand;

  const vs = points.map((p) => p.v);
  const refVals = references.map((r) => r.value);
  const rawMin = Math.min(...vs, ...refVals, 0);
  const rawMax = Math.max(...vs, ...refVals);
  const headroom = (rawMax - rawMin) * 0.1 || Math.abs(rawMax) * 0.1 || 1;
  const min = rawMin < 0 ? rawMin - headroom : 0;
  const max = rawMax + headroom;
  const span = max - min || 1;

  const xs = values.length - 1 || 1;
  const px = (i: number) => padLeft + (i / xs) * (width - padLeft - padRight);
  const py = (v: number) => padTop + plotH - ((v - min) / span) * plotH;

  const d = points
    .map((p, idx) => `${idx === 0 ? "M" : "L"}${px(p.i).toFixed(1)},${py(p.v).toFixed(1)}`)
    .join(" ");

  const areaD =
    `${d} L${px(points[points.length - 1].i).toFixed(1)},${(padTop + plotH).toFixed(1)}` +
    ` L${px(points[0].i).toFixed(1)},${(padTop + plotH).toFixed(1)} Z`;

  const ticks = niceTicks(min, max, 4);
  const last = points[points.length - 1];
  const activePoint = active === null ? null : points.find((p) => p.i === active) ?? null;

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full"
        role="img"
        aria-label={`${title}. ${points.map((p) => `${labels[p.i]} ${format(p.v)}`).join("; ")}`}
        onMouseLeave={() => setActive(null)}
      >
        <title>{title}</title>
        <clipPath id={clipId}>
          <rect x={padLeft} y={padTop} width={width - padLeft - padRight} height={plotH} />
        </clipPath>

        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={padLeft}
              x2={width - padRight}
              y1={py(t)}
              y2={py(t)}
              stroke="var(--grid)"
              strokeWidth={1}
            />
            <text
              x={padLeft - 8}
              y={py(t) + 4}
              textAnchor="end"
              className="tnum"
              fontSize={11}
              fill="var(--muted)"
            >
              {format(t)}
            </text>
          </g>
        ))}

        {references.map((r) => (
          <g key={r.label}>
            <line
              x1={padLeft}
              x2={width - padRight}
              y1={py(r.value)}
              y2={py(r.value)}
              stroke="var(--baseline)"
              strokeWidth={1}
            />
            <text
              x={width - padRight + 6}
              y={py(r.value) + 4}
              fontSize={10}
              fill="var(--muted)"
            >
              {r.label}
            </text>
          </g>
        ))}

        <path d={areaD} fill="var(--s1)" opacity={0.1} clipPath={`url(#${clipId})`} />
        <path
          d={d}
          fill="none"
          stroke="var(--s1)"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Crosshair for the hovered period. */}
        {activePoint && (
          <line
            x1={px(activePoint.i)}
            x2={px(activePoint.i)}
            y1={padTop}
            y2={padTop + plotH}
            stroke="var(--baseline)"
            strokeWidth={1}
          />
        )}

        {points.map((p) => (
          <g key={p.i}>
            <circle cx={px(p.i)} cy={py(p.v)} r={5.5} fill="var(--surface)" />
            <circle
              cx={px(p.i)}
              cy={py(p.v)}
              r={active === p.i ? 5 : 3.5}
              fill="var(--s1)"
            />
          </g>
        ))}

        {/* Hit targets are wider than the marks. */}
        {values.map((_, i) => (
          <rect
            key={i}
            x={px(i) - (width - padLeft - padRight) / (xs * 2)}
            y={padTop}
            width={(width - padLeft - padRight) / xs}
            height={plotH}
            fill="transparent"
            onMouseEnter={() => setActive(i)}
          />
        ))}

        {/* Only the endpoint is directly labelled. */}
        <text
          x={px(last.i) + 10}
          y={py(last.v) + 4}
          fontSize={12}
          fontWeight={600}
          className="tnum"
          fill="var(--ink)"
        >
          {format(last.v)}
        </text>

        {labels.map((label, i) => (
          <text
            key={label + i}
            x={px(i)}
            y={height - 8}
            textAnchor="middle"
            fontSize={11}
            fill="var(--muted)"
          >
            {label}
          </text>
        ))}
      </svg>

      {activePoint && (
        <div
          className="border-line bg-surface pointer-events-none absolute top-0 rounded-md border px-2.5 py-1.5 text-xs shadow-sm"
          style={{ left: `${(px(activePoint.i) / width) * 100}%`, transform: "translateX(-50%)" }}
        >
          <div className="text-ink-2">{labels[activePoint.i]}</div>
          <div className="tnum text-ink font-semibold">{format(activePoint.v)}</div>
        </div>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- meter */

export interface ScoreMeterProps {
  /** 0-100. */
  score: number | null;
  severity: "good" | "warning" | "serious" | "critical" | "neutral";
  height?: number;
}

/**
 * Meter: the fill carries severity, and the unfilled track is a light step
 * of the same hue, so the state reads across the whole bar.
 */
export function ScoreMeter({ score, severity, height = 8 }: ScoreMeterProps) {
  const fill =
    severity === "neutral" ? "var(--s1)" : `var(--${severity})`;
  const pct = score === null ? 0 : Math.max(0, Math.min(100, score));

  return (
    <div
      className="relative w-full overflow-hidden"
      style={{
        height,
        borderRadius: height / 2,
        background: `color-mix(in oklab, ${fill} 16%, var(--surface))`,
      }}
      role="img"
      aria-label={score === null ? "No score available" : `${Math.round(pct)} out of 100`}
    >
      {score !== null && (
        <div
          className="absolute inset-y-0 left-0"
          style={{ width: `${pct}%`, background: fill, borderRadius: height / 2 }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------ peer bars */

export interface PeerBarDatum {
  label: string;
  value: number | null;
  /** The borrower under assessment, highlighted against greyed peers. */
  isSubject?: boolean;
}

export interface PeerBarsProps {
  data: PeerBarDatum[];
  format: (v: number | null) => string;
  /** Lower values are better, so the scale inverts for reading. */
  lowerIsBetter?: boolean;
  title: string;
}

/**
 * Ranked horizontal bars, one series. Emphasis carries the story: the
 * subject takes the accent, peers stay muted, so no legend is needed.
 */
export function PeerBars({ data, format, title }: PeerBarsProps) {
  const present = data.filter((d) => d.value !== null) as (PeerBarDatum & { value: number })[];
  if (!present.length) {
    return <p className="text-muted text-sm">No comparable figures available.</p>;
  }

  // Ranked, so the comparison can be read down the column. Colour still
  // follows the entity (subject vs peer), never the row's rank, so
  // re-sorting never repaints a borrower.
  const rows = [...data].sort((a, b) => {
    if (a.value === null) return 1;
    if (b.value === null) return -1;
    return b.value - a.value;
  });

  const max = Math.max(...present.map((d) => d.value));
  const rowH = 30;
  const barH = Math.min(24, rowH - 8);
  const labelW = 132;
  const valueW = 72;
  const width = 560;
  const plotW = width - labelW - valueW;
  const height = rows.length * rowH + 4;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full"
      role="img"
      aria-label={`${title}. ${present.map((d) => `${d.label} ${format(d.value)}`).join("; ")}`}
    >
      <title>{title}</title>
      {rows.map((d, i) => {
        const y = i * rowH + 2;
        // 2px surface gap between adjacent bars comes from barH < rowH.
        const w = d.value === null || max === 0 ? 0 : (d.value / max) * plotW;
        return (
          <g key={d.label + i}>
            <text
              x={0}
              y={y + barH / 2 + 4}
              fontSize={12}
              fill={d.isSubject ? "var(--ink)" : "var(--ink-2)"}
              fontWeight={d.isSubject ? 600 : 400}
            >
              {d.label.length > 18 ? `${d.label.slice(0, 17)}…` : d.label}
            </text>
            {d.value === null ? (
              <text x={labelW} y={y + barH / 2 + 4} fontSize={11} fill="var(--muted)">
                not available
              </text>
            ) : (
              <path
                d={barPath(labelW, y, Math.max(w, 2), barH, 4)}
                fill={
                  d.isSubject
                    ? "var(--s1)"
                    : "color-mix(in oklab, var(--ink) 26%, var(--surface))"
                }
              />
            )}
            <text
              x={width}
              y={y + barH / 2 + 4}
              textAnchor="end"
              fontSize={12}
              className="tnum"
              fill={d.isSubject ? "var(--ink)" : "var(--ink-2)"}
              fontWeight={d.isSubject ? 600 : 400}
            >
              {format(d.value)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
