import { useEffect, useId, useRef, useState, type MouseEvent } from "react";
import { clock } from "../util";

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Area chart in the TailAdmin style (brand gradient, dashed grid). data = [[unix seconds, value]]. */
export function AreaChart({ data, height = 220, max = 100, unit = "%" }: {
  data: [number, number][]; height?: number; max?: number; unit?: string;
}) {
  const id = useId().replace(/:/g, "");
  const [hover, setHover] = useState<number | null>(null);
  const [wrap, width] = useWidth<HTMLDivElement>();
  const W = Math.max(280, width || 640);
  const H = height;
  const pad = { l: 34, r: 10, t: 12, b: 26 };
  if (data.length < 2) {
    return (
      <div ref={wrap} className="relative">
        <div className="flex items-center justify-center text-sm text-gray-400" style={{ height }}>
          Collecting data - one sample every 30 s
        </div>
      </div>
    );
  }
  const t0 = data[0][0];
  const t1 = data[data.length - 1][0];
  const x = (t: number) => pad.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - Math.min(max, Math.max(0, v)) / max) * (H - pad.t - pad.b);
  const line = data.map(([t, v], i) => `${i ? "L" : "M"}${x(t).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const area = `${line}L${x(t1).toFixed(1)},${y(0)}L${x(t0).toFixed(1)},${y(0)}Z`;
  const ticks = [0, 25, 50, 75, 100].map((p) => (p / 100) * max);
  const labels = [data[0], data[Math.floor(data.length / 2)], data[data.length - 1]];
  const hv = hover !== null ? data[hover] : null;

  const onMove = (e: MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    let best = 0;
    for (let i = 1; i < data.length; i++) if (Math.abs(x(data[i][0]) - px) < Math.abs(x(data[best][0]) - px)) best = i;
    setHover(best);
  };

  return (
    <div ref={wrap} className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" style={{ height }} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        <defs>
          <linearGradient id={`g${id}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#465FFF" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#465FFF" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className="stroke-gray-200 dark:stroke-gray-800" strokeDasharray="4 4" />
            <text x={pad.l - 8} y={y(v) + 4} textAnchor="end" className="fill-gray-500 text-[11px] dark:fill-gray-400">
              {v}
            </text>
          </g>
        ))}
        {labels.map(([t], i) => (
          <text key={i} x={x(t)} y={H - 6} textAnchor={i === 0 ? "start" : i === 2 ? "end" : "middle"} className="fill-gray-500 text-[11px] dark:fill-gray-400">
            {clock(t)}
          </text>
        ))}
        <path d={area} fill={`url(#g${id})`} />
        <path d={line} fill="none" stroke="#465FFF" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        {hv && (
          <g>
            <line x1={x(hv[0])} x2={x(hv[0])} y1={pad.t} y2={H - pad.b} className="stroke-gray-300 dark:stroke-gray-700" />
            <circle cx={x(hv[0])} cy={y(hv[1])} r="4.5" fill="#465FFF" stroke="white" strokeWidth="2" />
          </g>
        )}
      </svg>
      {hv && (
        <div
          className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-theme-xs shadow-theme-md dark:border-gray-800 dark:bg-gray-900"
          style={{ left: `${(x(hv[0]) / W) * 100}%` }}
        >
          <span className="font-semibold text-gray-800 dark:text-white/90">
            {hv[1].toFixed(0)}
            {unit}
          </span>
          <span className="ml-2 text-gray-500 dark:text-gray-400">{clock(hv[0])}</span>
        </div>
      )}
    </div>
  );
}

/** Semicircle progress gauge (TailAdmin "Monthly target" style). value 0..100. */
export function RadialGauge({ value, label }: { value: number; label: string }) {
  const v = Math.max(0, Math.min(100, value));
  const R = 80;
  const cx = 100;
  const cy = 96;
  const start = Math.PI * 1.0;
  const pt = (a: number) => [cx + R * Math.cos(a), cy + R * Math.sin(a)];
  const arc = (from: number, to: number) => {
    const [x1, y1] = pt(from);
    const [x2, y2] = pt(to);
    return `M${x1.toFixed(2)},${y1.toFixed(2)} A${R},${R} 0 ${to - from > Math.PI ? 1 : 0} 1 ${x2.toFixed(2)},${y2.toFixed(2)}`;
  };
  const end = start + (Math.PI * v) / 100;
  return (
    <svg viewBox="0 0 200 112" className="mx-auto w-full max-w-[300px]">
      <path d={arc(start, start + Math.PI)} fill="none" strokeWidth="14" strokeLinecap="round" className="stroke-gray-200 dark:stroke-gray-800" />
      {v > 0.5 && <path d={arc(start, end)} fill="none" stroke="#465FFF" strokeWidth="14" strokeLinecap="round" />}
      <text x={cx} y={cy - 18} textAnchor="middle" className="fill-gray-800 text-[34px] font-semibold dark:fill-white/90">
        {Math.round(v)}%
      </text>
      <text x={cx} y={cy + 4} textAnchor="middle" className="fill-gray-500 text-[11px] dark:fill-gray-400">
        {label}
      </text>
    </svg>
  );
}
