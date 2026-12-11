import { useMemo, useState } from 'react';
import { Complex } from '../lib/complex';
import { both, eng, polar, polarEng, sig } from '../lib/format';
import type { Report, Row } from '../lib/report';
import { MODEL_LABEL, solveTransmissionLine, type EndState, type LineModel, type LoadSpec, type TLineResult, type TransformerSpec, type Winding } from '../lib/tline';
import { q, type QtyInput } from '../lib/units';
import { Check, ComplexField, QtyField, Reader, Segmented, SelectField, TextField } from '../components/fields';
import { Errors, Kpi, StepsCard, Table, Warnings } from '../components/results';
import { LineChart, niceTicks } from '../components/LineChart';
import { PhasorDiagram, type Phasor } from '../components/PhasorDiagram';
import { Svg, ZElem, zShort } from '../components/schematics';
import { usePublishReport } from '../state/store';
import type { CalcProps, CalculatorDef } from './types';

type XfState = { enabled: boolean; mva: string; kvHV: string; kvLV: string; conn: 'YY' | 'YD' | 'DY' | 'DD'; zPct: string; xr: string };

type S = {
  freq: QtyInput;
  length: QtyInput;
  r: QtyInput;
  l: QtyInput;
  c: QtyInput;
  g: QtyInput;
  model: LineModel | 'auto';
  vR: QtyInput;
  loadKind: LoadSpec['kind'];
  p: QtyInput;
  qv: QtyInput;
  s: QtyInput;
  pf: string;
  lagging: boolean;
  zLoad: QtyInput;
  zConn: Winding;
  recv: XfState;
  send: XfState;
};

const xfDefault = (mva: string, hv: string, lv: string, conn: XfState['conn']): XfState => ({ enabled: false, mva, kvHV: hv, kvLV: lv, conn, zPct: '10', xr: '30' });

const defaultState: S = {
  freq: q('60', 'Hz'),
  length: q('300', 'km'),
  r: q('0.032', 'Ω/km'),
  l: q('0.98', 'mH/km'),
  c: q('11.8', 'nF/km'),
  g: q('0', 'µS/km'),
  model: 'auto',
  vR: q('345', 'kV'),
  loadKind: 'Ppf',
  p: q('400', 'MW'),
  qv: q('150', 'Mvar'),
  s: q('450', 'MVA'),
  pf: '0.95',
  lagging: true,
  zLoad: q('270+j90', 'Ω'),
  zConn: 'Y',
  recv: xfDefault('500', '345', '138', 'YD'),
  send: xfDefault('500', '345', '22', 'DY'),
};

const PRESETS: { name: string; patch: Partial<S> }[] = [
  { name: '66 kV · 40 km', patch: { freq: q('50', 'Hz'), length: q('40', 'km'), r: q('0.17', 'Ω/km'), l: q('1.25', 'mH/km'), c: q('9.2', 'nF/km'), vR: q('66', 'kV'), loadKind: 'Ppf', p: q('25', 'MW'), pf: '0.85', lagging: true } },
  { name: '132 kV · 120 km', patch: { freq: q('50', 'Hz'), length: q('120', 'km'), r: q('0.12', 'Ω/km'), l: q('1.3', 'mH/km'), c: q('8.8', 'nF/km'), vR: q('132', 'kV'), loadKind: 'Ppf', p: q('60', 'MW'), pf: '0.9', lagging: true } },
  { name: '230 kV · 200 km', patch: { freq: q('60', 'Hz'), length: q('200', 'km'), r: q('0.05', 'Ω/km'), l: q('1.27', 'mH/km'), c: q('9.0', 'nF/km'), vR: q('220', 'kV'), loadKind: 'Ppf', p: q('125', 'MW'), pf: '0.9', lagging: true } },
  { name: '345 kV · 300 km', patch: { freq: q('60', 'Hz'), length: q('300', 'km'), r: q('0.032', 'Ω/km'), l: q('0.98', 'mH/km'), c: q('11.8', 'nF/km'), vR: q('345', 'kV'), loadKind: 'Ppf', p: q('400', 'MW'), pf: '0.95', lagging: true } },
  { name: '500 kV · 500 km', patch: { freq: q('60', 'Hz'), length: q('500', 'km'), r: q('0.02', 'Ω/km'), l: q('0.87', 'mH/km'), c: q('13.0', 'nF/km'), vR: q('500', 'kV'), loadKind: 'Ppf', p: q('900', 'MW'), pf: '0.98', lagging: true } },
];

function readXf(rd: Reader, x: XfState, label: string): TransformerSpec | undefined {
  if (!x.enabled) return undefined;
  return {
    enabled: true,
    mva: rd.plain(`${label} MVA`, x.mva, { gt: 0 }),
    kvHV: rd.plain(`${label} HV kV`, x.kvHV, { gt: 0 }),
    kvLV: rd.plain(`${label} LV kV`, x.kvLV, { gt: 0 }),
    hv: x.conn[0] as Winding,
    lv: x.conn[1] as Winding,
    zPct: rd.plain(`${label} Z%`, x.zPct, { min: 0 }),
    xr: rd.plain(`${label} X/R`, x.xr, { gt: 0 }),
  };
}

function TransformerCard({ title, x, onChange, hvFirst }: { title: string; x: XfState; onChange: (x: XfState) => void; hvFirst: boolean }) {
  const set = (p: Partial<XfState>) => onChange({ ...x, ...p });
  return (
    <div className="card">
      <div className="card-head">
        <h3>{title}</h3>
        <span className="spacer" />
        <Check label="Include" checked={x.enabled} onChange={(v) => set({ enabled: v })} />
      </div>
      {x.enabled ? (
        <>
          <div className="grid-3">
            <TextField label="Rating" suffix="MVA" value={x.mva} onChange={(v) => set({ mva: v })} rule={{ gt: 0 }} />
            <TextField label="HV (line side)" suffix="kV" value={x.kvHV} onChange={(v) => set({ kvHV: v })} rule={{ gt: 0 }} />
            <TextField label={hvFirst ? 'LV (load side)' : 'LV (generator)'} suffix="kV" value={x.kvLV} onChange={(v) => set({ kvLV: v })} rule={{ gt: 0 }} />
            <TextField label="Impedance" suffix="%" value={x.zPct} onChange={(v) => set({ zPct: v })} rule={{ min: 0 }} />
            <TextField label="X/R" value={x.xr} onChange={(v) => set({ xr: v })} rule={{ gt: 0 }} />
            <SelectField label="HV–LV connection" value={x.conn} onChange={(v) => set({ conn: v })} options={[{ value: 'YY', label: 'Y – Y' }, { value: 'YD', label: 'Y – Δ' }, { value: 'DY', label: 'Δ – Y' }, { value: 'DD', label: 'Δ – Δ' }]} />
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>Δ windings are converted to their per-phase Y equivalent (ZY = ZΔ/3); Y–Δ and Δ–Y banks add the ANSI 30° phase shift (HV leads LV).</p>
        </>
      ) : <p className="small muted" style={{ margin: 0 }}>Not included — the load bus is the line's receiving end.</p>}
    </div>
  );
}

/* -------------------------------------------------------------- line schematic */
function LineSchematic({ r, model, xf }: { r?: TLineResult; model: LineModel; xf: { send: boolean; recv: boolean; sendConn: string; recvConn: string } }) {
  const W = 760, y0 = 70, yg = 170;
  const xs = xf.send ? 150 : 70;
  const xr = xf.recv ? 610 : 690;
  const lineStart = xs + 20, lineEnd = xr - 20;
  const mid = (lineStart + lineEnd) / 2;
  const Shunt = ({ x, label }: { x: number; label: string }) => (
    <g>
      <ZElem a={[x, y0]} b={[x, yg]} label={label} side={1} len={34} w={12} />
      <circle className="node" cx={x} cy={y0} r={3} />
    </g>
  );
  const Xfmr = ({ x, conn }: { x: number; conn: string }) => (
    <g>
      <circle cx={x - 9} cy={y0} r={14} className="elem" fill="none" />
      <circle cx={x + 9} cy={y0} r={14} className="elem" fill="none" />
      <text x={x} y={y0 - 22} textAnchor="middle" className="val">{conn.replace('D', 'Δ').replace('D', 'Δ').split('').join('–')}</text>
    </g>
  );
  const vText = (e?: EndState) => (e ? `${eng(e.vLL, 'V', 4)} ∠${sig(e.vPh.argDeg(), 3)}°` : '');
  const iText = (e?: EndState) => (e ? `${eng(e.i.abs(), 'A', 4)} ∠${sig(e.i.argDeg(), 3)}°` : '');
  return (
    <Svg w={W} h={250} title="Transmission line one-line diagram">
      {/* ground return */}
      <line className="wire" x1={40} y1={yg} x2={W - 40} y2={yg} strokeDasharray="2 4" />
      {/* generator */}
      <line className="wire" x1={40} y1={y0} x2={xs - 24} y2={y0} />
      <circle cx={40} cy={y0 + 50} r={18} className="elem" />
      <text x={40} y={y0 + 54} textAnchor="middle" className="lbl">G</text>
      <line className="wire" x1={40} y1={y0} x2={40} y2={y0 + 32} />
      <line className="wire" x1={40} y1={y0 + 68} x2={40} y2={yg} />
      {xf.send ? <Xfmr x={xs - 40 + 30} conn={xf.sendConn} /> : null}
      <line className="wire" x1={xf.send ? xs + 7 : xs - 24} y1={y0} x2={lineStart} y2={y0} />
      {/* line model */}
      {model === 'short' ? <ZElem a={[lineStart, y0]} b={[lineEnd, y0]} label="Z = zℓ" value={r ? zShort(r.constants.Z) : ''} side={-1} len={90} /> : null}
      {model === 'nominalPi' ? (
        <>
          <ZElem a={[lineStart + 40, y0]} b={[lineEnd - 40, y0]} label="Z" value={r ? zShort(r.constants.Z) : ''} side={-1} len={90} />
          <line className="wire" x1={lineStart} y1={y0} x2={lineStart + 40} y2={y0} />
          <line className="wire" x1={lineEnd - 40} y1={y0} x2={lineEnd} y2={y0} />
          <Shunt x={lineStart + 40} label="Y/2" />
          <Shunt x={lineEnd - 40} label="Y/2" />
        </>
      ) : null}
      {model === 'nominalT' ? (
        <>
          <ZElem a={[lineStart, y0]} b={[mid, y0]} label="Z/2" value={r ? zShort(r.constants.Z.scale(0.5)) : ''} side={-1} len={60} />
          <ZElem a={[mid, y0]} b={[lineEnd, y0]} label="Z/2" side={-1} len={60} />
          <Shunt x={mid} label="Y" />
        </>
      ) : null}
      {model === 'long' ? (
        <>
          {Array.from({ length: 6 }, (_, k) => {
            const a = lineStart + ((lineEnd - lineStart) * k) / 6;
            const b = lineStart + ((lineEnd - lineStart) * (k + 1)) / 6;
            return (
              <g key={k}>
                <ZElem a={[a, y0]} b={[b, y0]} label={k === 2 ? 'z·dx' : ''} side={-1} len={26} w={10} />
                <line className="wire" x1={b} y1={y0} x2={b} y2={y0 + 30} />
                <rect className="elem-fill" x={b - 5} y={y0 + 30} width={10} height={22} rx={2} />
                <line className="wire" x1={b} y1={y0 + 52} x2={b} y2={yg} />
              </g>
            );
          })}
          <text x={mid} y={yg + 58} textAnchor="middle" className="val">distributed: y·dx shunt per section · Zc = {r ? zShort(r.constants.Zc) : ''}</text>
        </>
      ) : null}
      <line className="wire" x1={lineEnd} y1={y0} x2={xf.recv ? xr - 7 : xr + 24} y2={y0} />
      {xf.recv ? <Xfmr x={xr + 9 - 16 + 16} conn={xf.recvConn} /> : null}
      <line className="wire" x1={xf.recv ? xr + 23 : xr + 24} y1={y0} x2={W - 40} y2={y0} />
      {/* load */}
      <line className="wire" x1={W - 40} y1={y0} x2={W - 40} y2={y0 + 30} />
      <path d={`M${W - 52} ${y0 + 30} h24 l-12 22 z`} className="elem-fill" />
      <line className="wire" x1={W - 40} y1={y0 + 52} x2={W - 40} y2={yg} />
      <text x={W - 28} y={y0 + 46} textAnchor="start" className="lbl">Load</text>
      {/* annotations */}
      <text x={lineStart} y={y0 - 34} className="lbl" textAnchor="start">Sending end</text>
      <text x={lineStart} y={y0 - 20} className="val" textAnchor="start">{vText(r?.lineS)}</text>
      <text x={lineStart} y={yg + 22} className="val" textAnchor="start">IS = {iText(r?.lineS)}</text>
      <text x={lineEnd} y={y0 - 34} className="lbl" textAnchor="end">Receiving end</text>
      <text x={lineEnd} y={y0 - 20} className="val" textAnchor="end">{vText(r?.lineR)}</text>
      <text x={lineEnd} y={yg + 22} className="val" textAnchor="end">IR = {iText(r?.lineR)}</text>
      {xf.send && r ? <text x={40} y={yg + 40} className="val">Gen: {vText(r.source)}</text> : null}
      {xf.recv && r ? <text x={W - 40} y={yg + 40} className="val" textAnchor="end">Load bus: {vText(r.load)}</text> : null}
      <text x={mid} y={yg + 40} textAnchor="middle" className="lbl">{MODEL_LABEL[model]}</text>
    </Svg>
  );
}

/* -------------------------------------------------------------- power circle */
function PowerCircle({ r }: { r: TLineResult }) {
  const [hover, setHover] = useState(false);
  const S = 360, m = 46;
  const { center, radius, op } = r.circle;
  const toM = 1e-6;
  const cx = center.re * toM, cy = center.im * toM, R = radius * toM;
  const px = op.re * toM, py = op.im * toM;
  // view window: the useful upper-right part of the circle plus origin and operating point
  const xmin = Math.min(0, px, cx) - R * 0.1, xmax = Math.max(px, cx + R) * 1.05;
  const ymin = Math.min(py, 0, cy - R * 0.2) - R * 0.1, ymax = Math.max(py, cy + R) * 1.05;
  const span = Math.max(xmax - xmin, ymax - ymin);
  const x0 = xmin, y0 = ymin;
  const sx = (v: number) => m + ((v - x0) / span) * (S - 2 * m);
  const sy = (v: number) => S - m - ((v - y0) / span) * (S - 2 * m);
  const k = (S - 2 * m) / span;
  const xt = niceTicks(x0, x0 + span, 4), yt = niceTicks(y0, y0 + span, 4);
  const pmaxX = cx + R, pmaxY = cy;
  return (
    <div className="chart" style={{ maxWidth: S + 20, margin: '0 auto' }}>
      <svg viewBox={`0 0 ${S} ${S}`} width={S} height={S} role="img" aria-label="Receiving-end power circle diagram" data-export-title="Receiving-end power circle">
        <defs><clipPath id="pc-clip"><rect x={m} y={m} width={S - 2 * m} height={S - 2 * m} /></clipPath></defs>
        <g className="grid">
          {xt.map((v) => <line key={'x' + v} x1={sx(v)} x2={sx(v)} y1={m} y2={S - m} />)}
          {yt.map((v) => <line key={'y' + v} y1={sy(v)} y2={sy(v)} x1={m} x2={S - m} />)}
        </g>
        {xt.map((v) => <text key={'tx' + v} x={sx(v)} y={S - m + 14} textAnchor="middle">{sig(v, 3)}</text>)}
        {yt.map((v) => <text key={'ty' + v} x={m - 6} y={sy(v)} textAnchor="end" dominantBaseline="middle">{sig(v, 3)}</text>)}
        <text className="title" x={S / 2} y={S - 8} textAnchor="middle">PR (MW)</text>
        <text className="title" transform={`translate(12 ${S / 2}) rotate(-90)`} textAnchor="middle">QR (Mvar)</text>
        <g clipPath="url(#pc-clip)">
          <line x1={sx(0)} x2={sx(0)} y1={m} y2={S - m} stroke="var(--axis)" />
          <line y1={sy(0)} y2={sy(0)} x1={m} x2={S - m} stroke="var(--axis)" />
          <circle cx={sx(cx)} cy={sy(cy)} r={R * k} fill="none" stroke="var(--series-1)" strokeWidth={2} />
          <line x1={sx(cx)} y1={sy(cy)} x2={sx(px)} y2={sy(py)} stroke="var(--text-tertiary)" strokeDasharray="4 4" />
          <circle cx={sx(pmaxX)} cy={sy(pmaxY)} r={4} fill="var(--series-2)" />
          <circle cx={sx(px)} cy={sy(py)} r={6} fill="var(--series-3)" stroke="var(--surface-1)" strokeWidth={2} />
          <circle cx={sx(px)} cy={sy(py)} r={14} fill="transparent" onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)} />
        </g>
        <text className="end-label" x={sx(px) + 9} y={sy(py) - 9}>operating point</text>
        <text x={Math.min(sx(pmaxX), S - m) - 4} y={sy(pmaxY) - 8} textAnchor="end">PR,max</text>
      </svg>
      {hover ? (
        <div className="tooltip" style={{ left: Math.min(sx(px) + 12, S - 160), top: sy(py) - 50 }}>
          <div className="tt-r"><b>{eng(op.re, 'W')}</b><span className="n">P</span></div>
          <div className="tt-r"><b>{eng(op.im, 'var')}</b><span className="n">Q</span></div>
        </div>
      ) : null}
      <div className="small muted" style={{ textAlign: 'center' }}>Circle for the present |VS| and |VR|; centre {eng(center.re, 'W')}, {eng(center.im, 'var')} · radius {eng(radius, 'VA')}</div>
    </div>
  );
}

/* -------------------------------------------------------------- main */
function TransmissionLine({ state, set }: CalcProps<S>) {
  const calc = useMemo(() => {
    const rd = new Reader();
    const freq = rd.num('Frequency', state.freq, 'frequency', { gt: 0 });
    const length = rd.num('Length', state.length, 'length', { gt: 0 });
    const r = rd.num('Resistance', state.r, 'resPerLen', { min: 0 });
    const l = rd.num('Inductance', state.l, 'indPerLen', { gt: 0 });
    const c = rd.num('Capacitance', state.c, 'capPerLen', { min: 0 });
    const g = rd.num('Conductance', state.g, 'condPerLen', { min: 0 });
    const vR = rd.num('Receiving-end voltage', state.vR, 'voltage', { gt: 0 });
    let load: LoadSpec;
    const pf = state.loadKind === 'Ppf' || state.loadKind === 'Spf' ? rd.plain('Power factor', state.pf, { gt: 0, max: 1 }) : 1;
    switch (state.loadKind) {
      case 'PQ': load = { kind: 'PQ', p: rd.num('P', state.p, 'power'), q: rd.num('Q', state.qv, 'reactive') }; break;
      case 'Ppf': load = { kind: 'Ppf', p: rd.num('P', state.p, 'power', { min: 0 }), pf, lagging: state.lagging }; break;
      case 'Spf': load = { kind: 'Spf', s: rd.num('S', state.s, 'apparent', { min: 0 }), pf, lagging: state.lagging }; break;
      default: load = { kind: 'Z', z: rd.cx('Load impedance', state.zLoad, 'impedance', { nonZero: true }), connection: state.zConn };
    }
    const recvXfmr = readXf(rd, state.recv, 'Receiving transformer');
    const sendXfmr = readXf(rd, state.send, 'Sending transformer');
    if (!rd.ok) return { errors: rd.errors };
    try {
      return { errors: [] as string[], r: solveTransmissionLine({ line: { freq, length, r, l, c, g }, model: state.model, vR, load, recvXfmr, sendXfmr }) };
    } catch (e) {
      return { errors: [(e as Error).message] };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(state)]);

  const r = calc.r;
  const model = r?.model ?? (state.model === 'auto' ? 'long' : state.model);

  // profile in sending → receiving order
  const prof = useMemo(() => {
    if (!r) return null;
    const pts = [...r.profile].reverse();
    const L = r.profile.length ? r.profile[r.profile.length - 1].x : 1;
    return { x: pts.map((p) => (L - p.x) / 1000), v: pts.map((p) => p.v / 1000), i: pts.map((p) => p.i), a: pts.map((p) => p.angleV) };
  }, [r]);

  const endRows = (e: EndState): string[] => [
    `${eng(e.vLL, 'V', 5)} ∠ ${sig(e.vPh.argDeg(), 4)}°`,
    `${eng(e.i.abs(), 'A', 5)} ∠ ${sig(e.i.argDeg(), 4)}°`,
    eng(e.s3.re, 'W', 5),
    eng(e.s3.im, 'var', 5),
    `${sig(e.pf, 4)} ${e.s3.im > 0 ? 'lag' : e.s3.im < 0 ? 'lead' : ''}`,
  ];

  const report: Report | null = r ? {
    title: 'Transmission line — receiving end to sending end',
    sections: [
      { heading: 'Line data', rows: [['Model', MODEL_LABEL[r.model]], ['Frequency', `${state.freq.text} ${state.freq.unit}`], ['Length', `${state.length.text} ${state.length.unit}`], ['r', `${state.r.text} ${state.r.unit}`], ['L', `${state.l.text} ${state.l.unit}`], ['C', `${state.c.text} ${state.c.unit}`], ['g', `${state.g.text} ${state.g.unit}`]] },
      { heading: 'Receiving-end conditions', rows: [['Voltage (load bus, L-L)', `${state.vR.text} ${state.vR.unit}`], ['Load', eng(r.load.s3.re, 'W') + ' + j' + eng(r.load.s3.im, 'var')], ['Load pf', sig(r.load.pf, 4)]] },
      { heading: 'Sending-end results', rows: [['VS (line, L-L)', polarEng(Complex.polarDeg(r.lineS.vLL, r.lineS.vPh.argDeg()), 'V')], ['IS', polarEng(r.lineS.i, 'A')], ['PS', eng(r.lineS.s3.re, 'W')], ['QS', eng(r.lineS.s3.im, 'var')], ['pfS', sig(r.lineS.pf, 4)], ...(r.transformers.send ? [['Generator bus V (L-L)', eng(r.source.vLL, 'V')] as Row, ['Generator P / Q', `${eng(r.source.s3.re, 'W')} / ${eng(r.source.s3.im, 'var')}`] as Row] : []), ['Efficiency', `${sig(r.efficiency, 5)} %`], ['Voltage regulation', `${sig(r.regulation, 4)} %`], ['Line losses', both(r.lineLoss.scale(1e-6), 'MVA')], ['Power angle δ', `${sig(r.powerAngle, 4)}°`]] },
      { heading: 'Line constants', rows: [['A', both(r.lineAbcd.A)], ['B', both(r.lineAbcd.B, 'Ω')], ['C', both(r.lineAbcd.C, 'S')], ['D', both(r.lineAbcd.D)], ['Zc', both(r.constants.Zc, 'Ω')], ['γ', `${sig(r.constants.gamma.re * 1000)} + j${sig(r.constants.gamma.im * 1000)} per km`], ['Wavelength', eng(r.constants.wavelength, 'm')], ['SIL', eng(r.sil, 'W')], ['Ferranti rise (open)', `${sig(r.ferrantiRise, 4)} %`], ['Charging', eng(r.chargingMvar, 'var')], ['PR,max', eng(r.pMaxR, 'W')]] },
      ...(r.transformers.send || r.transformers.recv ? [{ heading: 'Overall ABCD (incl. transformers)', rows: [['A', both(r.overall.A)], ['B', both(r.overall.B, 'Ω')], ['C', both(r.overall.C, 'S')], ['D', both(r.overall.D)]] as Row[] }] : []),
    ],
    steps: r.steps,
    tables: prof ? [{ name: 'Voltage and current profile (from sending end)', columns: ['distance (km)', '|V| L-L (kV)', '∠V (deg)', '|I| (A)'], data: prof.x.map((x, k) => [x, prof.v[k], prof.a[k], prof.i[k]]) }] : [],
  } : null;
  usePublishReport(report);

  const phasors: Phasor[] = r ? [
    { label: 'VS', z: r.lineS.vPh, unit: 'V', slot: 1 },
    { label: 'VR', z: r.lineR.vPh, unit: 'V', slot: 3 },
    { label: 'IS', z: r.lineS.i, unit: 'A', slot: 1, dash: true },
    { label: 'IR', z: r.lineR.i, unit: 'A', slot: 3, dash: true },
  ] : [];

  return (
    <>
      <div className="row tabs-sub">
        <span className="label">Presets:</span>
        {PRESETS.map((p) => <button key={p.name} className="btn sm" onClick={() => set(p.patch)}>{p.name}</button>)}
      </div>
      <div className="workspace">
        <div className="stack">
          <div className="card">
            <h3>Line parameters (per phase)</h3>
            <div className="grid-2">
              <QtyField label="Frequency" kind="frequency" value={state.freq} onChange={(v) => set({ freq: v })} rule={{ gt: 0 }} />
              <QtyField label="Length ℓ" kind="length" value={state.length} onChange={(v) => set({ length: v })} rule={{ gt: 0 }} />
              <QtyField label="Resistance r" kind="resPerLen" value={state.r} onChange={(v) => set({ r: v })} rule={{ min: 0 }} />
              <QtyField label="Inductance L" kind="indPerLen" value={state.l} onChange={(v) => set({ l: v })} rule={{ gt: 0 }} />
              <QtyField label="Capacitance C" kind="capPerLen" value={state.c} onChange={(v) => set({ c: v })} rule={{ min: 0 }} />
              <QtyField label="Conductance g" kind="condPerLen" value={state.g} onChange={(v) => set({ g: v })} rule={{ min: 0 }} />
            </div>
            <div style={{ marginTop: 10 }}>
              <SelectField label="Line model" value={state.model} onChange={(v) => set({ model: v })} options={[{ value: 'auto', label: `Automatic by length${r && state.model === 'auto' ? ` → ${MODEL_LABEL[r.model]}` : ''}` }, { value: 'short', label: MODEL_LABEL.short }, { value: 'nominalT', label: MODEL_LABEL.nominalT }, { value: 'nominalPi', label: MODEL_LABEL.nominalPi }, { value: 'long', label: MODEL_LABEL.long }]} />
            </div>
          </div>
          <div className="card">
            <h3>Receiving-end conditions</h3>
            <QtyField label={state.recv.enabled ? 'Load-bus voltage (L-L, LV side of transformer)' : 'Receiving-end voltage (line-to-line)'} kind="voltage" value={state.vR} onChange={(v) => set({ vR: v })} rule={{ gt: 0 }} />
            <div className="field" style={{ marginTop: 10 }}>
              <span className="label">Load specified as</span>
              <Segmented full value={state.loadKind} onChange={(v) => set({ loadKind: v })} options={[{ value: 'Ppf', label: 'P & pf' }, { value: 'PQ', label: 'P & Q' }, { value: 'Spf', label: 'S & pf' }, { value: 'Z', label: 'Impedance' }]} />
            </div>
            <div className="grid-2" style={{ marginTop: 10 }}>
              {state.loadKind === 'Ppf' || state.loadKind === 'PQ' ? <QtyField label="Active power P (3φ)" kind="power" value={state.p} onChange={(v) => set({ p: v })} /> : null}
              {state.loadKind === 'PQ' ? <QtyField label="Reactive power Q (3φ)" kind="reactive" value={state.qv} onChange={(v) => set({ qv: v })} hint="+ inductive, − capacitive" /> : null}
              {state.loadKind === 'Spf' ? <QtyField label="Apparent power S (3φ)" kind="apparent" value={state.s} onChange={(v) => set({ s: v })} rule={{ min: 0 }} /> : null}
              {state.loadKind === 'Ppf' || state.loadKind === 'Spf' ? (
                <>
                  <TextField label="Power factor" value={state.pf} onChange={(v) => set({ pf: v })} rule={{ gt: 0, max: 1 }} />
                  <div className="field"><span className="label">&nbsp;</span><Segmented full value={state.lagging ? 'lag' : 'lead'} onChange={(v) => set({ lagging: v === 'lag' })} options={[{ value: 'lag', label: 'Lagging' }, { value: 'lead', label: 'Leading' }]} /></div>
                </>
              ) : null}
            </div>
            {state.loadKind === 'Z' ? (
              <div className="stack" style={{ gap: 10, marginTop: 4 }}>
                <ComplexField label="Load impedance per phase" value={state.zLoad} onChange={(v) => set({ zLoad: v })} />
                <div className="field"><span className="label">Load connection</span><Segmented full value={state.zConn} onChange={(v) => set({ zConn: v })} options={[{ value: 'Y', label: 'Y (star)' }, { value: 'D', label: 'Δ (delta) → converted ZΔ/3' }]} /></div>
              </div>
            ) : null}
          </div>
          <TransformerCard title="Receiving-end transformer" x={state.recv} onChange={(x) => set({ recv: x })} hvFirst />
          <TransformerCard title="Sending-end transformer" x={state.send} onChange={(x) => set({ send: x })} hvFirst={false} />
        </div>

        <div className="stack">
          <Errors errors={calc.errors} />
          {r ? <Warnings items={r.warnings} /> : null}
          <div className="card">
            <h3>One-line diagram</h3>
            <LineSchematic r={r} model={model} xf={{ send: state.send.enabled, recv: state.recv.enabled, sendConn: state.send.conn, recvConn: state.recv.conn }} />
          </div>
          {r ? (
            <>
              <div className="card">
                <h3>Sending-end requirements</h3>
                <div className="kpis">
                  <Kpi k="Sending voltage |VS| (L-L)" v={eng(r.lineS.vLL, 'V')} s={`${sig((100 * r.lineS.vLL) / r.lineR.vLL, 4)} % of VR · δ = ${sig(r.powerAngle, 4)}°`} />
                  <Kpi k="Sending current |IS|" v={eng(r.lineS.i.abs(), 'A')} s={`∠ ${sig(r.lineS.i.argDeg(), 4)}°`} />
                  <Kpi k="Sending power PS" v={eng(r.lineS.s3.re, 'W')} s={`QS = ${eng(r.lineS.s3.im, 'var')}`} />
                  <Kpi k="Sending pf" v={`${sig(r.lineS.pf, 4)} ${r.lineS.s3.im >= 0 ? 'lag' : 'lead'}`} />
                  <Kpi k="Efficiency η" v={`${sig(r.efficiency, 4)} %`} s={`Losses ${eng(r.totalLoss.re, 'W')}`} />
                  <Kpi k="Voltage regulation" v={`${sig(r.regulation, 4)} %`} s={`VR,NL = ${eng(r.vRNoLoad, 'V')}`} />
                  <Kpi k="Surge impedance loading" v={eng(r.sil, 'W')} s={`Load = ${sig((100 * r.lineR.s3.re) / r.sil, 3)} % of SIL`} />
                  <Kpi k="Steady-state limit PR,max" v={eng(r.pMaxR, 'W')} />
                </div>
              </div>
              <div className="card">
                <h3>Bus-by-bus summary</h3>
                <Table
                  columns={['Quantity', ...(r.transformers.send ? ['Generator bus'] : []), 'Line sending end', 'Line receiving end', ...(r.transformers.recv ? ['Load bus'] : [])]}
                  rows={['Voltage (L-L)', 'Current', 'P (3φ)', 'Q (3φ)', 'Power factor'].map((name, k) => [
                    name,
                    ...(r.transformers.send ? [endRows(r.source)[k]] : []),
                    endRows(r.lineS)[k],
                    endRows(r.lineR)[k],
                    ...(r.transformers.recv ? [endRows(r.load)[k]] : []),
                  ])}
                />
              </div>
              {prof ? (
                <div className="card">
                  <h3>Voltage profile along the line</h3>
                  <LineChart exportTitle="Voltage profile" x={prof.x} xLabel="Distance from sending end (km)" yLabel="|V| line-to-line (kV)" series={[{ key: 'v', label: '|V|', data: prof.v, slot: 1 }]} yFormat={(v) => sig(v, 4)} minSpan={Math.max(...prof.v) * 0.02} markers={model === 'nominalT' ? [{ x: prof.x[prof.x.length - 1] / 2, label: 'shunt Y' }] : []} />
                  <div className="divider" />
                  <h3>Current profile along the line</h3>
                  <LineChart exportTitle="Current profile" x={prof.x} xLabel="Distance from sending end (km)" yLabel="|I| (A)" series={[{ key: 'i', label: '|I|', data: prof.i, slot: 2 }]} yFormat={(v) => sig(v, 4)} minSpan={Math.max(...prof.i) * 0.02} />
                  <p className="small muted" style={{ marginBottom: 0 }}>{model === 'long' ? 'Exact distributed solution: V(x) = VR·cosh γx + Zc·IR·sinh γx, I(x) = (VR/Zc)·sinh γx + IR·cosh γx (x from receiving end).' : 'Profile of the lumped model: voltage varies linearly across each series element; current changes in steps at the shunt branches.'}</p>
                </div>
              ) : null}
              <div className="grid-2" style={{ gap: 16 }}>
                <div className="card">
                  <h3>Phasors (line terminals)</h3>
                  <PhasorDiagram phasors={phasors} exportTitle="Line phasors" size={300} />
                </div>
                <div className="card">
                  <h3>Receiving-end power circle</h3>
                  <PowerCircle r={r} />
                </div>
              </div>
              <div className="card">
                <h3>Line constants</h3>
                <Table
                  columns={['Constant', 'Rectangular', 'Polar']}
                  rows={[
                    ['A', both(r.lineAbcd.A).split('  =  ')[0], polar(r.lineAbcd.A)],
                    ['B (Ω)', both(r.lineAbcd.B).split('  =  ')[0], polar(r.lineAbcd.B)],
                    ['C (S)', `${r.lineAbcd.C.re.toExponential(4)} + j${r.lineAbcd.C.im.toExponential(4)}`, `${r.lineAbcd.C.abs().toExponential(4)} ∠ ${sig(r.lineAbcd.C.argDeg())}°`],
                    ['D', both(r.lineAbcd.D).split('  =  ')[0], polar(r.lineAbcd.D)],
                    ['Zc (Ω)', both(r.constants.Zc).split('  =  ')[0], polar(r.constants.Zc)],
                    ['Equivalent-π Z′ (Ω)', both(r.equivPi.Z).split('  =  ')[0], polar(r.equivPi.Z)],
                    ['Equivalent-π Y′/2 (S)', `${r.equivPi.Y2.re.toExponential(4)} + j${r.equivPi.Y2.im.toExponential(4)}`, `${r.equivPi.Y2.abs().toExponential(4)} ∠ ${sig(r.equivPi.Y2.argDeg())}°`],
                    ...(r.transformers.send || r.transformers.recv ? [
                      ['Overall A (incl. transformers)', both(r.overall.A).split('  =  ')[0], polar(r.overall.A)],
                      ['Overall B (Ω)', both(r.overall.B).split('  =  ')[0], polar(r.overall.B)],
                    ] : []),
                  ]}
                />
                <div className="kpis" style={{ marginTop: 10 }}>
                  <Kpi k="Propagation γ" v={`${sig(r.constants.gamma.im * 1000, 4)} rad/km`} s={`α = ${sig(r.constants.gamma.re * 1000, 4)} Np/km`} />
                  <Kpi k="Wavelength λ" v={eng(r.constants.wavelength, 'm')} s={`ℓ/λ = ${sig(r.profile[r.profile.length - 1].x / r.constants.wavelength, 3)}`} />
                  <Kpi k="Propagation velocity" v={eng(r.constants.velocity, 'm/s')} s={`${sig(r.constants.velocity / 2.998e8 * 100, 4)} % of c`} />
                  <Kpi k="Lossless Zc = √(L/C)" v={eng(r.constants.ZcLossless, 'Ω')} />
                  <Kpi k="Ferranti rise (open line)" v={`${sig(r.ferrantiRise, 3)} %`} />
                  <Kpi k="Line charging" v={eng(r.chargingMvar, 'var')} />
                </div>
              </div>
              <StepsCard steps={r.steps} />
            </>
          ) : null}
        </div>
      </div>
    </>
  );
}

export const transmissionLineCalc: CalculatorDef<S> = {
  id: 'tline',
  title: 'Transmission Line Simulator',
  short: 'Transmission line',
  description: 'Work back from receiving-end voltage and load to the required sending-end voltage, current and power. Short, nominal-T, nominal-π and distributed models, SIL, regulation, ABCD constants, terminal Δ/Y transformers and line profiles.',
  icon: '⚡',
  defaultState,
  Component: TransmissionLine,
};
