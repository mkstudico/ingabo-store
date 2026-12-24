import { formatAmount, formatDateOnly } from "@/lib/format";

export type ChartPoint = { date: string; amount: string };

function toNumeric(amount: string): number | null {
  const n = Number(amount);
  return Number.isFinite(n) ? n : null;
}

/**
 * Compact inline SVG sparkline of a single homogeneous series. Coordinates
 * are derived for drawing only; every displayed value uses the exact decimal
 * string. No axes or trends are shown when numeric parsing is not possible.
 */
export function Sparkline({
  points,
  width = 240,
  height = 64,
  label,
}: {
  points: ChartPoint[];
  width?: number;
  height?: number;
  label: string;
}) {
  const numeric = points
    .map((p) => ({ ...p, value: toNumeric(p.amount) }))
    .filter((p): p is ChartPoint & { value: number } => p.value !== null);
  if (numeric.length < 2) {
    return <div className="chart-empty small muted">Not enough numeric observations to chart.</div>;
  }
  const padX = 4;
  const padY = 6;
  const values = numeric.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const stepX = (width - padX * 2) / (numeric.length - 1);
  const coords = numeric.map((p, i) => ({
    x: padX + i * stepX,
    y: padY + (1 - (p.value - min) / span) * (height - padY * 2),
    point: p,
  }));
  const path = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(2)},${c.y.toFixed(2)}`).join(" ");
  const area = `${path} L${coords[coords.length - 1].x.toFixed(2)},${height - 1} L${coords[0].x.toFixed(2)},${height - 1} Z`;
  const last = coords[coords.length - 1];
  return (
    <svg
      className="sparkline"
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      height={height}
      role="img"
      aria-label={`${label}: ${numeric.length} observations from ${formatDateOnly(numeric[0].date)} to ${formatDateOnly(
        numeric[numeric.length - 1].date,
      )}, lowest ${formatAmount(String(min))}, highest ${formatAmount(String(max))}`}
      preserveAspectRatio="none"
    >
      <title>{label}</title>
      <path d={area} className="sparkline-area" />
      <path d={path} className="sparkline-line" fill="none" vectorEffect="non-scaling-stroke" />
      <circle cx={last.x} cy={last.y} r="2.5" className="sparkline-dot" />
      {coords.map((c) => (
        <circle key={`${c.point.date}-${c.x}`} cx={c.x} cy={c.y} r="7" className="sparkline-hit">
          <title>
            {formatDateOnly(c.point.date)} · {formatAmount(c.point.amount)}
          </title>
        </circle>
      ))}
    </svg>
  );
}

/**
 * Larger responsive line chart for the analytics page, with y-axis min/mid/max
 * gridlines and first/last date labels. Same single-series contract as Sparkline.
 */
export function LineChart({
  points,
  label,
  unit,
  height = 220,
}: {
  points: ChartPoint[];
  label: string;
  unit: string;
  height?: number;
}) {
  const numeric = points
    .map((p) => ({ ...p, value: toNumeric(p.amount) }))
    .filter((p): p is ChartPoint & { value: number } => p.value !== null);
  if (numeric.length < 2) {
    return <div className="chart-empty small muted">Not enough numeric observations to chart.</div>;
  }
  const width = 640;
  const padL = 58;
  const padR = 14;
  const padT = 12;
  const padB = 26;
  const values = numeric.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const stepX = plotW / (numeric.length - 1);
  const coords = numeric.map((p, i) => ({
    x: padL + i * stepX,
    y: padT + (1 - (p.value - min) / span) * plotH,
    point: p,
  }));
  const path = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(2)},${c.y.toFixed(2)}`).join(" ");
  const area = `${path} L${coords[coords.length - 1].x.toFixed(2)},${padT + plotH} L${coords[0].x.toFixed(2)},${padT + plotH} Z`;
  const mid = min + span / 2;
  const ticks = [
    { y: padT, value: max },
    { y: padT + plotH / 2, value: mid },
    { y: padT + plotH, value: min },
  ];
  const showDots = numeric.length <= 14;
  return (
    <svg
      className="line-chart"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`${label}: ${numeric.length} observations from ${formatDateOnly(numeric[0].date)} to ${formatDateOnly(
        numeric[numeric.length - 1].date,
      )}; range ${formatAmount(String(min))} to ${formatAmount(String(max))} ${unit}`}
    >
      <title>{label}</title>
      {ticks.map((t) => (
        <g key={t.y}>
          <line x1={padL} x2={width - padR} y1={t.y} y2={t.y} className="chart-grid" />
          <text x={padL - 8} y={t.y + 4} textAnchor="end" className="chart-axis-label">
            {formatAmount(t.value.toFixed(2))}
          </text>
        </g>
      ))}
      <path d={area} className="sparkline-area" />
      <path d={path} className="sparkline-line" fill="none" vectorEffect="non-scaling-stroke" />
      {showDots
        ? coords.map((c) => (
            <circle key={c.point.date} cx={c.x} cy={c.y} r="3" className="sparkline-dot">
              <title>
                {formatDateOnly(c.point.date)} · {formatAmount(c.point.amount)} {unit}
              </title>
            </circle>
          ))
        : coords.map((c) => (
            <circle key={c.point.date} cx={c.x} cy={c.y} r="8" className="sparkline-hit">
              <title>
                {formatDateOnly(c.point.date)} · {formatAmount(c.point.amount)} {unit}
              </title>
            </circle>
          ))}
      <text x={padL} y={height - 6} textAnchor="start" className="chart-axis-label">
        {formatDateOnly(numeric[0].date)}
      </text>
      <text x={width - padR} y={height - 6} textAnchor="end" className="chart-axis-label">
        {formatDateOnly(numeric[numeric.length - 1].date)}
      </text>
    </svg>
  );
}
