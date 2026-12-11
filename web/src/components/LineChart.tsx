import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { sig } from '../lib/format';

export type ChartSeries = { key: string; label: string; data: number[]; slot: number; dash?: boolean };

/** "Nice" tick values covering [min, max]. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0];
  if (min === max) { const d = Math.abs(min) * 0.1 || 1; min -= d; max += d; }
  const span = max - min;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const n = step0 / mag;
  const step = (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
  const start = Math.ceil(min / step - 1e-9) * step;
  const out: number[] = [];
  for (let k = 0, v = start; v <= max + step * 1e-9 && k < 100; k++, v = start + k * step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

/** Ticks whose first/last values enclose [min, max] (used as the axis domain). */
function enclosingTicks(min: number, max: number, count: number): number[] {
  const t = niceTicks(min, max, count);
  const step = t.length > 1 ? t[1] - t[0] : Math.abs(t[0]) || 1;
  if (t[0] > min + step * 1e-9) t.unshift(t[0] - step);
  if (t[t.length - 1] < max - step * 1e-9) t.push(t[t.length - 1] + step);
  return t.map((v) => (Math.abs(v) < step * 1e-9 ? 0 : v));
}

function extent(values: number[]): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (lo === Infinity) return [0, 1];
  return [lo, hi];
}

export type LineChartProps = {
  x: number[];
  series: ChartSeries[];
  xLabel: string;
  yLabel: string;
  xFormat?: (v: number) => string;
  yFormat?: (v: number) => string;
  height?: number;
  exportTitle?: string;
  markers?: { x: number; label: string }[];
  includeZero?: boolean;
  /** Minimum y-span, so near-flat profiles do not exaggerate noise. */
  minSpan?: number;
};

export function LineChart(p: LineChartProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [hover, setHover] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const height = p.height ?? 260;
  const xf = p.xFormat ?? ((v: number) => sig(v, 3));
  const yf = p.yFormat ?? ((v: number) => sig(v, 3));

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const visible = p.series.filter((s) => !hidden[s.key]);
  const directLabels = visible.length >= 2 && visible.length <= 4;
  const m = { l: 62, r: directLabels ? 64 : 16, t: 12, b: 40 };
  const iw = width - m.l - m.r;
  const ih = height - m.t - m.b;

  const geom = useMemo(() => {
    const [x0, x1] = extent(p.x);
    let [y0, y1] = extent(visible.flatMap((s) => s.data));
    if (p.includeZero) { y0 = Math.min(0, y0); y1 = Math.max(0, y1); }
    if (p.minSpan && y1 - y0 < p.minSpan) { const c = (y0 + y1) / 2; y0 = c - p.minSpan / 2; y1 = c + p.minSpan / 2; }
    if (y1 - y0 === 0) { const d = Math.abs(y1) * 0.1 || 1; y0 -= d; y1 += d; }
    const yt = enclosingTicks(y0, y1, Math.max(3, Math.round(ih / 55)));
    const ylo = yt[0], yhi = yt[yt.length - 1];
    const xt = niceTicks(x0, x1, Math.max(3, Math.round(iw / 90))).filter((v) => v >= x0 - 1e-12 && v <= x1 + 1e-12);
    const sx = (v: number) => m.l + ((v - x0) / (x1 - x0 || 1)) * iw;
    const sy = (v: number) => m.t + ih - ((v - ylo) / (yhi - ylo || 1)) * ih;
    return { x0, x1, xt, yt: yt.filter((v) => v >= ylo - 1e-12 && v <= yhi + 1e-12), sx, sy };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.x, p.series, hidden, width, height, p.includeZero, p.minSpan]);

  const paths = useMemo(() => visible.map((s) => {
    const step = Math.max(1, Math.floor(p.x.length / (iw * 2)));
    let d = '';
    let pen = false;
    const idx: number[] = [];
    for (let i = 0; i < p.x.length; i += step) idx.push(i);
    if (idx[idx.length - 1] !== p.x.length - 1) idx.push(p.x.length - 1);
    for (const i of idx) {
      const v = s.data[i];
      if (!Number.isFinite(v)) { pen = false; continue; }
      d += `${pen ? 'L' : 'M'}${geom.sx(p.x[i]).toFixed(1)},${geom.sy(v).toFixed(1)}`;
      pen = true;
    }
    return { s, d };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [geom, visible.map((s) => s.key).join()]);

  // End labels nudged apart vertically
  const labels = useMemo(() => {
    if (!directLabels) return [];
    const L = visible.map((s) => ({ s, y: geom.sy(s.data[s.data.length - 1]) })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < L.length; i++) if (L[i].y - L[i - 1].y < 14) L[i].y = L[i - 1].y + 14;
    return L;
  }, [geom, directLabels, visible]);

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const svg = e.currentTarget.ownerSVGElement!;
    const pt = svg.getBoundingClientRect();
    const px = ((e.clientX - pt.left) / pt.width) * width;
    const xv = geom.x0 + ((px - m.l) / iw) * (geom.x1 - geom.x0);
    // binary search on monotonic x
    let lo = 0, hi = p.x.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (p.x[mid] < xv) lo = mid; else hi = mid; }
    setHover(Math.abs(p.x[lo] - xv) <= Math.abs(p.x[hi] - xv) ? lo : hi);
  };

  const hx = hover !== null ? geom.sx(p.x[hover]) : 0;
  const tableRows = useMemo(() => {
    const n = Math.min(40, p.x.length);
    return Array.from({ length: n }, (_, k) => Math.round((k * (p.x.length - 1)) / Math.max(1, n - 1)));
  }, [p.x.length]);

  return (
    <div className="chart" ref={wrap}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        {p.series.length >= 2 ? (
          <div className="legend" role="group" aria-label="Series">
            {p.series.map((s) => (
              <button key={s.key} type="button" aria-pressed={!hidden[s.key]} onClick={() => setHidden({ ...hidden, [s.key]: !hidden[s.key] })} title="Show / hide">
                <span className={'key-line' + (s.dash ? ' dash' : '')} style={{ color: `var(--series-${s.slot})` }} />
                {s.label}
              </button>
            ))}
          </div>
        ) : <span />}
        <button type="button" className="btn ghost sm" onClick={() => setShowTable(!showTable)}>{showTable ? 'Chart' : 'Table'}</button>
      </div>
      {showTable ? (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>{p.xLabel}</th>{visible.map((s) => <th key={s.key}>{s.label}</th>)}</tr></thead>
            <tbody>{tableRows.map((i) => <tr key={i}><td className="num">{xf(p.x[i])}</td>{visible.map((s) => <td key={s.key} className="num">{yf(s.data[i])}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : (
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${p.yLabel} versus ${p.xLabel}`} data-export-title={p.exportTitle}>
          <g className="grid">
            {geom.yt.map((v) => <line key={v} x1={m.l} x2={m.l + iw} y1={geom.sy(v)} y2={geom.sy(v)} />)}
          </g>
          <g className="axis">
            <line x1={m.l} x2={m.l + iw} y1={m.t + ih} y2={m.t + ih} />
            {geom.yt.map((v) => <text key={v} x={m.l - 8} y={geom.sy(v)} textAnchor="end" dominantBaseline="middle">{yf(v)}</text>)}
            {geom.xt.map((v) => <text key={v} x={geom.sx(v)} y={m.t + ih + 16} textAnchor="middle">{xf(v)}</text>)}
            <text className="title" x={m.l + iw / 2} y={height - 4} textAnchor="middle">{p.xLabel}</text>
            <text className="title" transform={`translate(13 ${m.t + ih / 2}) rotate(-90)`} textAnchor="middle">{p.yLabel}</text>
          </g>
          {geom.yt.includes(0) && geom.yt[0] !== 0 ? <line x1={m.l} x2={m.l + iw} y1={geom.sy(0)} y2={geom.sy(0)} stroke="var(--axis)" /> : null}
          {(p.markers ?? []).filter((mk) => mk.x >= geom.x0 && mk.x <= geom.x1).map((mk) => (
            <g key={mk.label}>
              <line x1={geom.sx(mk.x)} x2={geom.sx(mk.x)} y1={m.t} y2={m.t + ih} stroke="var(--text-tertiary)" strokeDasharray="3 4" />
              <text x={geom.sx(mk.x) + 4} y={m.t + 10}>{mk.label}</text>
            </g>
          ))}
          {paths.map(({ s, d }) => (
            <path key={s.key} d={d} fill="none" stroke={`var(--series-${s.slot})`} strokeWidth={2} strokeDasharray={s.dash ? '6 4' : undefined} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {labels.map(({ s, y }) => (
            <text key={s.key} className="end-label" x={m.l + iw + 6} y={y} dominantBaseline="middle">{s.label.replace(/\(t\)$/, '')}</text>
          ))}
          {hover !== null ? (
            <g data-noexport>
              <line x1={hx} x2={hx} y1={m.t} y2={m.t + ih} stroke="var(--text-tertiary)" />
              {visible.map((s) => Number.isFinite(s.data[hover]) ? (
                <circle key={s.key} cx={hx} cy={geom.sy(s.data[hover])} r={4} fill={`var(--series-${s.slot})`} stroke="var(--surface-1)" strokeWidth={2} />
              ) : null)}
            </g>
          ) : null}
          <rect data-noexport x={m.l} y={m.t} width={iw} height={ih} fill="transparent" onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)} />
        </svg>
      )}
      {hover !== null && !showTable ? (
        <div className="tooltip" style={{ left: Math.min(hx + 12, width - 170), top: 34 }}>
          <div className="tt-h">{p.xLabel}: {xf(p.x[hover])}</div>
          {visible.map((s) => (
            <div className="tt-r" key={s.key}>
              <span className={'key-line' + (s.dash ? ' dash' : '')} style={{ color: `var(--series-${s.slot})` }} />
              <b>{yf(s.data[hover])}</b>
              <span className="n">{s.label}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
