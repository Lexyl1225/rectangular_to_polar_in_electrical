import type { ReactNode } from 'react';
import type { Complex } from '../lib/complex';
import { eng, sig } from '../lib/format';

type P = [number, number];

/** Short impedance text: rectangular with engineering prefix on the larger part. */
export function zShort(z: Complex | undefined, unit = 'Ω'): string {
  if (!z || !z.isFinite()) return '—';
  if (Math.abs(z.im) < 1e-12 * Math.max(1, Math.abs(z.re))) return eng(z.re, unit, 4);
  if (Math.abs(z.re) < 1e-12 * Math.max(1, Math.abs(z.im))) return `j${eng(z.im, unit, 4)}`.replace('j-', '−j').replace('j−', '−j');
  return `${sig(z.re, 4)} ${z.im < 0 ? '−' : '+'} j${sig(Math.abs(z.im), 4)} ${unit}`;
}

/** An impedance box between two points with wires to each end and a label offset perpendicular. */
export function ZElem({ a, b, label, value, side = 1, len = 44, w = 14 }: { a: P; b: P; label: string; value?: string; side?: 1 | -1; len?: number; w?: number }) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = Math.hypot(dx, dy);
  const ux = dx / L, uy = dy / L;
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
  const p1: P = [mx - (ux * len) / 2, my - (uy * len) / 2];
  const p2: P = [mx + (ux * len) / 2, my + (uy * len) / 2];
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  const nx = -uy * side, ny = ux * side;
  const off = w / 2 + 8;
  const tx = mx + nx * off, ty = my + ny * off;
  const anchor = Math.abs(nx) < 0.3 ? 'middle' : nx > 0 ? 'start' : 'end';
  return (
    <g>
      <line className="wire" x1={a[0]} y1={a[1]} x2={p1[0]} y2={p1[1]} />
      <line className="wire" x1={p2[0]} y1={p2[1]} x2={b[0]} y2={b[1]} />
      <rect className="elem-fill" x={mx - len / 2} y={my - w / 2} width={len} height={w} rx={3} transform={`rotate(${ang} ${mx} ${my})`} />
      <text className="lbl" x={tx} y={ty + (ny > 0.3 ? 4 : ny < -0.3 ? -10 : -4)} textAnchor={anchor}>{label}</text>
      {value ? <text className="val" x={tx} y={ty + (ny > 0.3 ? 18 : ny < -0.3 ? 4 : 10)} textAnchor={anchor}>{value}</text> : null}
    </g>
  );
}

export const Node = ({ p, label, dx = 0, dy = -10 }: { p: P; label?: string; dx?: number; dy?: number }) => (
  <g>
    <circle className="node" cx={p[0]} cy={p[1]} r={3.5} />
    {label ? <text className="lbl" x={p[0] + dx} y={p[1] + dy} textAnchor="middle">{label}</text> : null}
  </g>
);

export function Svg({ w, h, children, title }: { w: number; h: number; children: ReactNode; title?: string }) {
  return (
    <svg className="schem" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={title} data-export-title={title} style={{ maxWidth: w * 1.4 }}>
      {children}
    </svg>
  );
}

/* --------------------------------------------------------------------- Δ ↔ Y */
export function DeltaWyeSchematic(props: { delta: [Complex?, Complex?, Complex?]; wye: [Complex?, Complex?, Complex?]; unit: string; direction: 'd2y' | 'y2d' }) {
  const [zab, zbc, zca] = props.delta;
  const [za, zb, zc] = props.wye;
  const u = props.unit;
  // Δ on the left, Y on the right
  const A: P = [150, 40], B: P = [40, 230], Cn: P = [260, 230];
  const off = 340;
  const A2: P = [A[0] + off, A[1]], B2: P = [B[0] + off, B[1]], C2: P = [Cn[0] + off, Cn[1]];
  const N: P = [150 + off, 165];
  return (
    <Svg w={640} h={290} title="Delta and Wye networks">
      <text x={150} y={276} textAnchor="middle" className="lbl">Δ (delta){props.direction === 'd2y' ? ' — given' : ' — result'}</text>
      <ZElem a={A} b={B} label="Zab" value={zShort(zab, u)} side={1} />
      <ZElem a={B} b={Cn} label="Zbc" value={zShort(zbc, u)} side={1} len={50} />
      <ZElem a={Cn} b={A} label="Zca" value={zShort(zca, u)} side={1} />
      <Node p={A} label="a" dy={-10} />
      <Node p={B} label="b" dx={-12} dy={4} />
      <Node p={Cn} label="c" dx={12} dy={4} />

      <path d="M300 140 h28 m-8 -6 l8 6 l-8 6" className="wire" />
      <path d="M328 152 h-28 m8 -6 l-8 6 l8 6" className="wire" />

      <text x={150 + off} y={276} textAnchor="middle" className="lbl">Y (wye / star){props.direction === 'y2d' ? ' — given' : ' — result'}</text>
      <ZElem a={A2} b={N} label="Za" value={zShort(za, u)} side={-1} len={40} />
      <ZElem a={B2} b={N} label="Zb" value={zShort(zb, u)} side={-1} len={40} />
      <ZElem a={C2} b={N} label="Zc" value={zShort(zc, u)} side={1} len={40} />
      <polygon points={`${A2} ${B2} ${C2}`} className="ghost" />
      <Node p={A2} label="a" dy={-10} />
      <Node p={B2} label="b" dx={-12} dy={4} />
      <Node p={C2} label="c" dx={12} dy={4} />
      <Node p={N} label="n" dx={0} dy={22} />
    </Svg>
  );
}

/* --------------------------------------------------------------------- bridge */
export function BridgeSchematic({ z, values, showY }: { z: string[]; values: { ya?: Complex; yc?: Complex; yd?: Complex }; showY: boolean }) {
  const A: P = [60, 140], Cn: P = [220, 50], D: P = [220, 230], B: P = [380, 140];
  return (
    <Svg w={470} h={290} title="Bridge network">
      {/* source */}
      <line className="wire" x1={20} y1={140} x2={A[0]} y2={A[1]} />
      <line className="wire" x1={20} y1={140} x2={20} y2={270} />
      <line className="wire" x1={20} y1={270} x2={440} y2={270} />
      <line className="wire" x1={440} y1={270} x2={440} y2={140} />
      <line className="wire" x1={440} y1={140} x2={B[0]} y2={B[1]} />
      <circle cx={20} cy={205} r={13} className="elem" />
      <text x={20} y={209} textAnchor="middle" className="lbl">V</text>
      <ZElem a={A} b={Cn} label="Z1" value={z[0]} side={-1} />
      <ZElem a={A} b={D} label="Z2" value={z[1]} side={1} />
      <ZElem a={Cn} b={D} label="Z3" value={z[2]} side={1} len={40} />
      <ZElem a={Cn} b={B} label="Z4" value={z[3]} side={-1} />
      <ZElem a={D} b={B} label="Z5" value={z[4]} side={1} />
      <Node p={A} label="A" dx={-6} dy={-10} />
      <Node p={B} label="B" dx={6} dy={-10} />
      <Node p={Cn} label="C" dy={-10} />
      <Node p={D} label="D" dy={20} />
      {showY ? (
        <g opacity={0.9}>
          <circle cx={150} cy={140} r={4} fill="var(--series-2)" />
          {[A, Cn, D].map((p, i) => <line key={i} x1={150} y1={140} x2={p[0]} y2={p[1]} stroke="var(--series-2)" strokeDasharray="5 4" strokeWidth={1.6} />)}
          <text x={150} y={160} textAnchor="middle" className="val">N</text>
          <text x={96} y={122} className="val" textAnchor="middle">{zShort(values.ya)}</text>
          <text x={176} y={100} className="val">{zShort(values.yc)}</text>
          <text x={176} y={190} className="val">{zShort(values.yd)}</text>
        </g>
      ) : null}
    </Svg>
  );
}

/* --------------------------------------------------------------------- transient circuit */
export function TransientSchematic({ topology, excitation, values }: { topology: string; excitation: string; values: { R: string; L: string; C: string } }) {
  const src = excitation === 'ac' ? '~' : excitation === 'impulse' ? 'δ' : 'DC';
  const Sw = ({ x, y }: { x: number; y: number }) => (
    <g>
      <circle className="node" cx={x} cy={y} r={3} />
      <circle className="node" cx={x + 30} cy={y} r={3} />
      <line className="wire" x1={x} y1={y} x2={x + 27} y2={y - 14} />
      <text x={x + 15} y={y - 18} className="val" textAnchor="middle">t = 0</text>
    </g>
  );
  if (topology === 'RLC_PARALLEL') {
    return (
      <Svg w={460} h={210} title="Parallel RLC circuit">
        <line className="wire" x1={50} y1={40} x2={400} y2={40} />
        <line className="wire" x1={50} y1={180} x2={400} y2={180} />
        <line className="wire" x1={50} y1={40} x2={50} y2={180} />
        <circle className="elem" cx={50} cy={110} r={16} />
        <text x={50} y={114} textAnchor="middle" className="lbl">{src}</text>
        <path d="M50 102 v16 m-5 -10 l5 -6 l5 6" className="wire" />
        <text x={18} y={70} className="val">iₛ</text>
        <ZElem a={[170, 40]} b={[170, 180]} label="R" value={values.R} side={-1} />
        <ZElem a={[280, 40]} b={[280, 180]} label="L" value={values.L} side={-1} />
        <ZElem a={[390, 40]} b={[390, 180]} label="C" value={values.C} side={-1} />
        <text x={420} y={115} className="lbl">v</text>
      </Svg>
    );
  }
  const parts: { k: 'R' | 'L' | 'C'; v: string }[] = [];
  parts.push({ k: 'R', v: values.R });
  if (topology !== 'RC') parts.push({ k: 'L', v: values.L });
  if (topology !== 'RL') parts.push({ k: 'C', v: values.C });
  const x0 = 130, x1 = 420;
  const seg = (x1 - x0) / parts.length;
  return (
    <Svg w={460} h={210} title="Series circuit">
      <line className="wire" x1={50} y1={40} x2={60} y2={40} />
      <Sw x={60} y={40} />
      <line className="wire" x1={90} y1={40} x2={x0} y2={40} />
      {parts.map((p, i) => <ZElem key={p.k} a={[x0 + i * seg, 40]} b={[x0 + (i + 1) * seg, 40]} label={p.k} value={p.v} side={-1} />)}
      <line className="wire" x1={x1} y1={40} x2={x1} y2={180} />
      <line className="wire" x1={50} y1={180} x2={x1} y2={180} />
      <line className="wire" x1={50} y1={40} x2={50} y2={94} />
      <line className="wire" x1={50} y1={126} x2={50} y2={180} />
      <circle className="elem" cx={50} cy={110} r={16} />
      <text x={50} y={114} textAnchor="middle" className="lbl">{src}</text>
      <text x={74} y={100} className="val">+</text>
      <text x={250} y={120} className="val" textAnchor="middle">i(t) →</text>
    </Svg>
  );
}
