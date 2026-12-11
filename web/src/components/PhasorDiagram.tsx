import { useState } from 'react';
import type { Complex } from '../lib/complex';
import { polarEng } from '../lib/format';

export type Phasor = { label: string; z: Complex; unit: 'V' | 'A' | 'VA' | string; slot: number; dash?: boolean };

/**
 * Phasor diagram. Each unit group (V, A, …) is scaled to its own largest magnitude —
 * standard practice, stated in the caption so lengths are only compared within a group.
 */
export function PhasorDiagram({ phasors, exportTitle, size = 340 }: { phasors: Phasor[]; exportTitle?: string; size?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const S = size;
  const c = S / 2;
  const R = S / 2 - 34;
  const maxBy: Record<string, number> = {};
  for (const p of phasors) maxBy[p.unit] = Math.max(maxBy[p.unit] ?? 0, p.z.abs());
  const groups = Object.keys(maxBy);
  const pts = phasors.map((p) => {
    const k = maxBy[p.unit] > 0 ? (R * p.z.abs()) / maxBy[p.unit] : 0;
    const a = p.z.arg();
    return { ...p, x: c + k * Math.cos(a), y: c - k * Math.sin(a), a };
  });
  const slots = [...new Set(phasors.map((p) => p.slot))];
  // Label positions just beyond each tip, nudged apart vertically when they would collide.
  const lab = pts.map((p) => ({ x: p.x + 10 * Math.cos(p.a), y: p.y - 10 * Math.sin(p.a), right: Math.cos(p.a) >= 0 }));
  const order = lab.map((_, i) => i).sort((i, j) => lab[i].y - lab[j].y);
  for (let a = 0; a < order.length; a++) {
    for (let b = 0; b < a; b++) {
      const A = lab[order[a]], B = lab[order[b]];
      if (A.right === B.right && Math.abs(A.x - B.x) < 46 && A.y - B.y < 14) A.y = B.y + 14;
    }
  }

  return (
    <div className="chart" style={{ maxWidth: S + 20, margin: '0 auto' }}>
      <svg viewBox={`0 0 ${S} ${S}`} width={S} height={S} role="img" aria-label="Phasor diagram" data-export-title={exportTitle}>
        <defs>
          {slots.map((s) => (
            <marker key={s} id={`arrow-${s}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill={`var(--series-${s})`} />
            </marker>
          ))}
        </defs>
        <g className="grid">
          {[0.25, 0.5, 0.75, 1].map((f) => <circle key={f} cx={c} cy={c} r={R * f} fill="none" stroke="var(--grid)" />)}
          {[30, 60, 120, 150].map((d) => {
            const a = (d * Math.PI) / 180;
            return <line key={d} x1={c - R * Math.cos(a)} y1={c + R * Math.sin(a)} x2={c + R * Math.cos(a)} y2={c - R * Math.sin(a)} />;
          })}
        </g>
        <line x1={c - R - 10} x2={c + R + 10} y1={c} y2={c} stroke="var(--axis)" />
        <line y1={c - R - 10} y2={c + R + 10} x1={c} x2={c} stroke="var(--axis)" />
        <text x={c + R + 6} y={c + 14} textAnchor="end">Re</text>
        <text x={c + 6} y={c - R + 4}>Im</text>
        {[90, 180, -90].map((d) => {
          const a = (d * Math.PI) / 180;
          return <text key={d} x={c + (R + 18) * Math.cos(a)} y={c - (R + 18) * Math.sin(a)} textAnchor="middle" dominantBaseline="middle" style={{ fontSize: 10 }}>{d}°</text>;
        })}
        {pts.map((p, i) => (
          <g key={i} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} style={{ cursor: 'default' }}>
            <line x1={c} y1={c} x2={p.x} y2={p.y} stroke="transparent" strokeWidth={14} />
            <line x1={c} y1={c} x2={p.x} y2={p.y} stroke={`var(--series-${p.slot})`} strokeWidth={hover === i ? 3 : 2} strokeDasharray={p.dash ? '6 4' : undefined} markerEnd={`url(#arrow-${p.slot})`} />
            <text className="end-label" x={lab[i].x} y={lab[i].y} textAnchor={lab[i].right ? 'start' : 'end'} dominantBaseline="middle">{p.label}</text>
          </g>
        ))}
      </svg>
      {hover !== null ? (
        <div className="tooltip" style={{ left: Math.min(pts[hover].x + 10, S - 150), top: Math.max(0, pts[hover].y - 40) }}>
          <div className="tt-r"><span className={'key-line' + (pts[hover].dash ? ' dash' : '')} style={{ color: `var(--series-${pts[hover].slot})` }} /><b>{polarEng(pts[hover].z, pts[hover].unit)}</b><span className="n">{pts[hover].label}</span></div>
        </div>
      ) : null}
      {groups.length > 1 ? <div className="small muted" style={{ textAlign: 'center' }}>Each quantity type ({groups.join(', ')}) is drawn to its own scale.</div> : null}
    </div>
  );
}

export function PhasorTable({ phasors }: { phasors: Phasor[] }) {
  return (
    <div className="table-wrap" style={{ maxHeight: 280 }}>
      <table className="data">
        <thead><tr><th>Phasor</th><th>Polar</th><th>Rectangular</th></tr></thead>
        <tbody>
          {phasors.map((p, i) => (
            <tr key={i}>
              <td><span className={'key-line' + (p.dash ? ' dash' : '')} style={{ color: `var(--series-${p.slot})`, marginRight: 6 }} />{p.label}</td>
              <td className="num">{polarEng(p.z, p.unit)}</td>
              <td className="num">{p.z.re.toPrecision(5)} {p.z.im < 0 ? '−' : '+'} j{Math.abs(p.z.im).toPrecision(5)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
