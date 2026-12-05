import { useMemo, useRef, useState, type MouseEvent } from "react";

export interface LineSeries {
  name: string;
  color: string;
  values: (number | null)[];
  dashed?: boolean;
  band?: { low: (number | null)[]; high: (number | null)[] };
}

/** Courbes simples en SVG : axe discret, légende, ligne de repère et info-bulle au survol. */
export function LineChart({
  labels,
  series,
  height = 260,
  divider,
  format = (v) => Math.round(v).toLocaleString("fr-FR"),
}: {
  labels: string[];
  series: LineSeries[];
  height?: number;
  divider?: number; // index séparant historique et prévision
  format?: (v: number) => string;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = 1000;
  const pad = { l: 56, r: 16, t: 12, b: 28 };

  const { min, max } = useMemo(() => {
    const all = series.flatMap((s) => [...s.values, ...(s.band?.low ?? []), ...(s.band?.high ?? [])]).filter((v): v is number => v != null);
    const lo = Math.min(...all), hi = Math.max(...all);
    const m = (hi - lo) * 0.08 || 1;
    return { min: lo - m, max: hi + m };
  }, [series]);

  const x = (i: number) => pad.l + (i / Math.max(1, labels.length - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - min) / (max - min)) * (height - pad.t - pad.b);
  const path = (vals: (number | null)[]) =>
    vals.reduce((acc, v, i) => (v == null ? acc : `${acc}${acc && vals[i - 1] != null ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`), "");
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => min + f * (max - min));
  const step = Math.ceil(labels.length / 10);

  function onMove(e: MouseEvent<SVGSVGElement>) {
    const r = ref.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (labels.length - 1));
    setHover(i >= 0 && i < labels.length ? i : null);
  }

  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-wrap gap-4 text-xs text-ink-2">
        {series.map((s) => (
          <li key={s.name} className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded" style={{ background: s.color, opacity: s.dashed ? 0.7 : 1 }} aria-hidden="true" />
            {s.name}
          </li>
        ))}
      </ul>
      <div className="relative">
        <svg ref={ref} viewBox={`0 0 ${W} ${height}`} className="w-full" role="img" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#EEF0F3" />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#5A6474">{format(t)}</text>
            </g>
          ))}
          {labels.map((l, i) => (i % step === 0 || i === labels.length - 1) && (
            <text key={i} x={x(i)} y={height - 8} textAnchor="middle" fontSize="11" fill="#5A6474">{l}</text>
          ))}
          {divider != null && (
            <g>
              <rect x={x(divider)} y={pad.t} width={W - pad.r - x(divider)} height={height - pad.t - pad.b} fill="#F7F8FA" />
              <text x={x(divider) + 6} y={pad.t + 14} fontSize="11" fill="#5A6474">Prévision</text>
            </g>
          )}
          {series.map((s) => s.band && (
            <path
              key={`${s.name}-band`}
              d={`${path(s.band.high)}${s.band.low.map((v, i) => ({ v, i })).filter((p) => p.v != null).reverse()
                .map((p) => `L${x(p.i).toFixed(1)},${y(p.v!).toFixed(1)}`).join("")}Z`}
              fill={s.color}
              opacity={0.12}
            />
          ))}
          {series.map((s) => (
            <path key={s.name} d={path(s.values)} fill="none" stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? "6 5" : undefined} />
          ))}
          {hover != null && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={height - pad.b} stroke="#0F1F3D" strokeOpacity={0.25} />
              {series.map((s) => s.values[hover] != null && (
                <circle key={s.name} cx={x(hover)} cy={y(s.values[hover]!)} r={4} fill={s.color} stroke="#fff" strokeWidth={2} />
              ))}
            </g>
          )}
        </svg>
        {hover != null && (
          <div
            role="tooltip"
            className="pointer-events-none absolute top-2 z-10 rounded-xl bg-navy px-3 py-2 text-xs text-white shadow-lg"
            style={{ left: `min(${(x(hover) / W) * 100}% + 12px, calc(100% - 200px))` }}
          >
            <b className="block">{labels[hover]}</b>
            {series.map((s) => s.values[hover] != null && (
              <span key={s.name} className="flex items-center gap-1.5">
                <span className="size-2 rounded-full" style={{ background: s.color }} />
                {s.name} : {format(s.values[hover]!)}
                {s.band && s.band.low[hover] != null && (
                  <span className="text-white/60"> ({format(s.band.low[hover]!)} – {format(s.band.high[hover]!)})</span>
                )}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
