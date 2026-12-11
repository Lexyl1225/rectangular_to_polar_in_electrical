import { useMemo } from 'react';
import { Complex } from '../lib/complex';
import { solveBridge } from '../lib/bridge';
import { evaluateImpedance } from '../lib/expression';
import { both, eng, polarEng, sig } from '../lib/format';
import type { Report, Row, Step } from '../lib/report';
import { solveThreePhase, type PhaseLoad } from '../lib/threePhase';
import { q, unitFactor, type QtyInput } from '../lib/units';
import { Check, ComplexField, QtyField, Reader, Segmented, SelectField } from '../components/fields';
import { Errors, Kpi, StepsCard, Table } from '../components/results';
import { PhasorDiagram, PhasorTable, type Phasor } from '../components/PhasorDiagram';
import { BridgeSchematic, zShort } from '../components/schematics';
import { usePublishReport } from '../state/store';
import type { CalcProps, CalculatorDef } from './types';

type LoadState = { name: string; connection: 'Y' | 'D'; balanced: boolean; z: [QtyInput, QtyInput, QtyInput] };

type S = {
  mode: 'bridge' | 'expr' | 'three';
  // bridge
  bz: [QtyInput, QtyInput, QtyInput, QtyInput, QtyInput];
  bzs: QtyInput;
  bv: QtyInput;
  bAngle: string;
  // expression
  expr: string;
  exDc: boolean;
  exV: QtyInput;
  exF: QtyInput;
  // three-phase
  vLL: QtyInput;
  seq: 'ABC' | 'ACB';
  zLine: QtyInput;
  fourWire: boolean;
  zN: QtyInput;
  loads: LoadState[];
};

const defaultState: S = {
  mode: 'bridge',
  bz: [q('10', 'Ω'), q('20', 'Ω'), q('15+j10', 'Ω'), q('30', 'Ω'), q('25-j5', 'Ω')],
  bzs: q('0', 'Ω'),
  bv: q('120', 'V'),
  bAngle: '0',
  expr: 'R(4) + L(15m) + (C(220u) || (10 + j5))',
  exDc: false,
  exV: q('230', 'V'),
  exF: q('50', 'Hz'),
  vLL: q('400', 'V'),
  seq: 'ABC',
  zLine: q('0.3+j0.6', 'Ω'),
  fourWire: false,
  zN: q('0', 'Ω'),
  loads: [
    { name: 'Load 1', connection: 'D', balanced: true, z: [q('30+j18', 'Ω'), q('30+j18', 'Ω'), q('30+j18', 'Ω')] },
    { name: 'Load 2', connection: 'Y', balanced: false, z: [q('12', 'Ω'), q('10+j4', 'Ω'), q('15-j6', 'Ω')] },
  ],
};

const pfText = (s: Complex) => {
  const m = s.abs();
  if (m === 0) return '—';
  return `${sig(s.re / m, 4)} ${s.im > 1e-9 * m ? 'lagging' : s.im < -1e-9 * m ? 'leading' : 'unity'}`;
};

function PowerKpis({ s, label = '' }: { s: Complex; label?: string }) {
  return (
    <div className="kpis">
      <Kpi k={`Active power P${label}`} v={eng(s.re, 'W')} />
      <Kpi k={`Reactive power Q${label}`} v={eng(s.im, 'var')} />
      <Kpi k={`Apparent power |S|${label}`} v={eng(s.abs(), 'VA')} />
      <Kpi k="Power factor" v={pfText(s)} s={`θ = ${sig(s.argDeg(), 4)}°`} />
    </div>
  );
}

/* =========================================================== bridge */
function BridgeMode({ state, set }: CalcProps<S>) {
  const calc = useMemo(() => {
    const rd = new Reader();
    const z = state.bz.map((v, i) => rd.cx(`Z${i + 1}`, v));
    const zs = rd.cx('Source impedance', state.bzs);
    const vm = rd.num('Source voltage', state.bv, 'voltage', { gt: 0 });
    const ang = rd.plain('Source angle', state.bAngle);
    if (!rd.ok) return { errors: rd.errors };
    try {
      const r = solveBridge({ z1: z[0], z2: z[1], z3: z[2], z4: z[3], z5: z[4], zs, v: Complex.polarDeg(vm, ang) });
      return { errors: [] as string[], r, v: Complex.polarDeg(vm, ang) };
    } catch (e) {
      return { errors: [(e as Error).message] };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify([state.bz, state.bzs, state.bv, state.bAngle])]);

  const r = calc.r;
  const names = ['z1', 'z2', 'z3', 'z4', 'z5'] as const;
  const report: Report | null = r ? {
    title: 'Bridge network — Δ–Y reduction',
    sections: [
      { heading: 'Inputs', rows: [...state.bz.map((v, i) => [`Z${i + 1}`, `${v.text} ${v.unit}`] as Row), ['Zs', `${state.bzs.text} ${state.bzs.unit}`], ['V', polarEng(calc.v!, 'V')]] },
      { heading: 'Results', rows: [['Zeq (A–B)', both(r.zeq, 'Ω')], ['Source current', polarEng(r.i, 'A')], ['P', eng(r.sSource.re, 'W')], ['Q', eng(r.sSource.im, 'var')], ['pf', pfText(r.sSource)]] },
      { heading: 'Branches', rows: names.map((n, i) => [`Z${i + 1}`, `V = ${polarEng(r.branch[n].v, 'V')}, I = ${polarEng(r.branch[n].i, 'A')}, S = ${both(r.branch[n].s, 'VA')}`] as Row) },
    ],
    steps: r.steps,
  } : null;
  usePublishReport(report);

  const phasors: Phasor[] = r ? [
    { label: 'V', z: calc.v!, unit: 'V', slot: 1 },
    { label: 'I', z: r.i, unit: 'A', slot: 2, dash: true },
    { label: 'I3', z: r.branch.z3.i, unit: 'A', slot: 3, dash: true },
  ] : [];

  return (
    <div className="workspace">
      <div className="stack">
        <div className="card">
          <h3>Bridge impedances</h3>
          <div className="stack" style={{ gap: 10 }}>
            {state.bz.map((v, i) => (
              <ComplexField key={i} label={`Z${i + 1} ${['(A–C)', '(A–D)', '(C–D, bridge)', '(C–B)', '(D–B)'][i]}`} value={v} onChange={(nv) => { const a = [...state.bz] as S['bz']; a[i] = nv; set({ bz: a }); }} />
            ))}
          </div>
          <div className="divider" />
          <h3>Source</h3>
          <div className="grid-2">
            <QtyField label="Voltage (RMS or DC)" kind="voltage" value={state.bv} onChange={(v) => set({ bv: v })} rule={{ gt: 0 }} />
            <QtyField label="Angle" kind="angle" value={{ text: state.bAngle, unit: '°' }} onChange={(v) => set({ bAngle: v.text })} />
          </div>
          <div style={{ marginTop: 10 }}>
            <ComplexField label="Source internal impedance Zs" value={state.bzs} onChange={(v) => set({ bzs: v })} />
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>For a DC circuit enter real resistances and angle 0°.</p>
        </div>
      </div>
      <div className="stack">
        <Errors errors={calc.errors} />
        <div className="card">
          <h3>Network {r ? <span className="small muted">— orange: equivalent Y of Δ A–C–D</span> : null}</h3>
          <BridgeSchematic z={state.bz.map((v) => `${v.text} ${v.unit}`)} values={{ ya: r?.ya, yc: r?.yc, yd: r?.yd }} showY={!!r} />
        </div>
        {r ? (
          <>
            <div className="card">
              <h3>Results</h3>
              <div className="kpis" style={{ marginBottom: 10 }}>
                <Kpi k="Equivalent impedance Zeq" v={polarEng(r.zeq, 'Ω')} s={zShort(r.zeq)} />
                <Kpi k="Source current" v={polarEng(r.i, 'A')} />
                <Kpi k="Bridge current I3" v={polarEng(r.branch.z3.i, 'A')} s={r.balanced ? 'Balanced bridge' : undefined} />
              </div>
              <PowerKpis s={r.sSource} />
              <div className="divider" />
              <Table columns={['Branch', 'Voltage', 'Current', 'P', 'Q']} rows={names.map((n, i) => [`Z${i + 1}`, polarEng(r.branch[n].v, 'V'), polarEng(r.branch[n].i, 'A'), eng(r.branch[n].s.re, 'W'), eng(r.branch[n].s.im, 'var')])} />
            </div>
            <div className="card">
              <h3>Phasor diagram</h3>
              <PhasorDiagram phasors={phasors} exportTitle="Bridge phasors" />
              <PhasorTable phasors={phasors} />
            </div>
            <StepsCard steps={r.steps} />
          </>
        ) : null}
      </div>
    </div>
  );
}

/* =========================================================== expression */
function ExprMode({ state, set }: CalcProps<S>) {
  const calc = useMemo(() => {
    const rd = new Reader();
    const vm = rd.num('Source voltage', state.exV, 'voltage', { gt: 0 });
    const f = state.exDc ? 0 : rd.num('Frequency', state.exF, 'frequency', { gt: 0 });
    if (!rd.ok) return { errors: rd.errors };
    try {
      const w = 2 * Math.PI * f;
      const z = evaluateImpedance(state.expr, w);
      if (!z.isFinite()) return { errors: [], open: true, f };
      if (z.isZero(1e-12)) return { errors: ['The network is a short circuit (Z = 0) — the current would be infinite.'] };
      const v = new Complex(vm, 0);
      const i = v.div(z);
      const s = v.mul(i.conj());
      return { errors: [] as string[], z, i, v, s, f };
    } catch (e) {
      return { errors: [(e as Error).message] };
    }
  }, [state.expr, state.exDc, state.exV, state.exF]);

  const steps: Step[] = calc.z ? [
    { title: 'Element impedances', formula: state.exDc ? 'DC: inductor → short (Z = 0), capacitor → open (Z = ∞)' : 'ZR = R,  ZL = jωL,  ZC = −j/(ωC),  ω = 2πf', substitution: state.exDc ? undefined : `ω = 2π·${sig(calc.f!)} = ${sig(2 * Math.PI * calc.f!)} rad/s` },
    { title: 'Reduce series (+) and parallel (||) groups', formula: 'Zseries = ΣZk;  Zparallel = 1 / Σ(1/Zk)', result: `Zeq = ${both(calc.z, 'Ω')}` },
    { title: 'Current', formula: 'I = V / Zeq', result: `I = ${polarEng(calc.i!, 'A')}` },
    { title: 'Complex power', formula: 'S = V·I* = P + jQ', result: `S = ${both(calc.s!, 'VA')}` },
  ] : [];
  const report: Report | null = calc.z ? {
    title: 'Series/parallel impedance network',
    sections: [
      { heading: 'Inputs', rows: [['Expression', state.expr], ['Source', state.exDc ? `${state.exV.text} ${state.exV.unit} DC` : `${state.exV.text} ${state.exV.unit} RMS, ${state.exF.text} ${state.exF.unit}`]] },
      { heading: 'Results', rows: [['Zeq', both(calc.z, 'Ω')], ['Admittance Y', both(calc.z.inv(), 'S')], ['I', polarEng(calc.i!, 'A')], ['P', eng(calc.s!.re, 'W')], ['Q', eng(calc.s!.im, 'var')], ['|S|', eng(calc.s!.abs(), 'VA')], ['pf', pfText(calc.s!)]] },
    ],
    steps,
  } : null;
  usePublishReport(report);

  const examples = [
    ['R–L–C with parallel branch', 'R(4) + L(15m) + (C(220u) || (10 + j5))'],
    ['Δ load leg from conversion', 'D2Y(30+j18; 30+j18; 30+j18; a) + 0.5'],
    ['Ladder network', '10 + (20 || (5 + (30 || 15)))'],
    ['Polar inputs', '5∠36.87 || 8∠-45'],
  ];

  return (
    <div className="workspace">
      <div className="stack">
        <div className="card">
          <h3>Network expression</h3>
          <div className="field">
            <label htmlFor="expr">Impedance expression</label>
            <textarea id="expr" className="plain mono" rows={3} value={state.expr} onChange={(e) => set({ expr: e.target.value })} spellCheck={false} />
          </div>
          <div className="formula-box small" style={{ marginTop: 10 }}>
            <b>+</b> series &nbsp; <b>||</b> parallel &nbsp; <b>( )</b> group<br />
            R(10) · L(20m) · C(100u) · Z(3+j4) · j5 · 5∠30<br />
            D2Y(Zab;Zbc;Zca;a|b|c) · Y2D(Za;Zb;Zc;ab|bc|ca)<br />
            SI suffixes: p n u m k M
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            {examples.map(([t, e]) => <button key={t} className="btn sm" onClick={() => set({ expr: e })}>{t}</button>)}
          </div>
          <div className="divider" />
          <h3>Source</h3>
          <Segmented full value={state.exDc ? 'dc' : 'ac'} onChange={(v) => set({ exDc: v === 'dc' })} options={[{ value: 'ac', label: 'AC' }, { value: 'dc', label: 'DC' }]} />
          <div className="grid-2" style={{ marginTop: 10 }}>
            <QtyField label={state.exDc ? 'Voltage' : 'Voltage (RMS)'} kind="voltage" value={state.exV} onChange={(v) => set({ exV: v })} rule={{ gt: 0 }} />
            {!state.exDc ? <QtyField label="Frequency" kind="frequency" value={state.exF} onChange={(v) => set({ exF: v })} rule={{ gt: 0 }} /> : null}
          </div>
        </div>
      </div>
      <div className="stack">
        <Errors errors={calc.errors} />
        {calc.open ? <div className="banner warn">The network is an open circuit at this frequency (Z = ∞): no current flows.</div> : null}
        {calc.z ? (
          <>
            <div className="card">
              <h3>Results</h3>
              <div className="kpis" style={{ marginBottom: 10 }}>
                <Kpi k="Equivalent impedance" v={polarEng(calc.z, 'Ω')} s={zShort(calc.z)} />
                <Kpi k="Admittance" v={polarEng(calc.z.inv(), 'S')} />
                <Kpi k="Current" v={polarEng(calc.i!, 'A')} />
                <Kpi k="Nature" v={Math.abs(calc.z.im) < 1e-9 * calc.z.abs() ? 'Resistive' : calc.z.im > 0 ? 'Inductive' : 'Capacitive'} />
              </div>
              <PowerKpis s={calc.s!} />
            </div>
            {!state.exDc ? (
              <div className="card">
                <h3>Phasor diagram</h3>
                <PhasorDiagram exportTitle="Network phasors" phasors={[{ label: 'V', z: calc.v!, unit: 'V', slot: 1 }, { label: 'I', z: calc.i!, unit: 'A', slot: 2, dash: true }]} />
              </div>
            ) : null}
            <StepsCard steps={steps} />
          </>
        ) : null}
      </div>
    </div>
  );
}

/* =========================================================== three-phase */
function ThreeMode({ state, set }: CalcProps<S>) {
  const calc = useMemo(() => {
    const rd = new Reader();
    const vLL = rd.num('Line voltage', state.vLL, 'voltage', { gt: 0 });
    const zLine = rd.cx('Line impedance', state.zLine);
    const zN = rd.cx('Neutral impedance', state.zN);
    const loads: PhaseLoad[] = state.loads.map((l) => {
      const zs = (l.balanced ? [l.z[0], l.z[0], l.z[0]] : l.z).map((v, k) => rd.cx(`${l.name} ${l.connection === 'D' ? ['Zab', 'Zbc', 'Zca'][k] : ['Za', 'Zb', 'Zc'][k]}`, v, 'impedance', { nonZero: true }));
      return { name: l.name, connection: l.connection, z: zs as [Complex, Complex, Complex] };
    });
    if (!rd.ok) return { errors: rd.errors };
    try {
      return { errors: [] as string[], r: solveThreePhase({ vLL, sequence: state.seq, zLine, fourWire: state.fourWire, zNeutral: zN, loads }) };
    } catch (e) {
      return { errors: [(e as Error).message] };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify([state.vLL, state.seq, state.zLine, state.fourWire, state.zN, state.loads])]);

  const r = calc.r;
  const ph = ['a', 'b', 'c'];
  const report: Report | null = r ? {
    title: 'Three-phase network analysis',
    sections: [
      { heading: 'System', rows: [['Line voltage', `${state.vLL.text} ${state.vLL.unit}`], ['Sequence', state.seq], ['Line impedance', `${state.zLine.text} ${state.zLine.unit}`], ['Neutral', state.fourWire ? `4-wire, Zn = ${state.zN.text} ${state.zN.unit}` : '3-wire']] },
      { heading: 'Line currents', rows: [...r.iLine.map((x, k) => [`I${ph[k]}`, polarEng(x, 'A')] as Row), ['In', polarEng(r.iNeutral, 'A')]] },
      { heading: 'Load-bus voltages', rows: [...r.vLoadPh.map((x, k) => [`V${ph[k].toUpperCase()}n`, polarEng(x, 'V')] as Row), ...r.vLoadLL.map((x, k) => [['VAB', 'VBC', 'VCA'][k], polarEng(x, 'V')] as Row)] },
      ...r.loads.map((l) => ({ heading: `${l.name} (${l.connection === 'D' ? 'Δ' : 'Y'})`, rows: l.iPhase.map((x, k) => [l.connection === 'D' ? ['Iab', 'Ibc', 'Ica'][k] : `I${ph[k]}`, `${polarEng(x, 'A')}, S = ${both(l.s[k], 'VA')}`] as Row) })),
      { heading: 'Power', rows: [['Source S', both(r.sSource, 'VA')], ['Load S', both(r.sLoad, 'VA')], ['Line losses', both(r.sLineLoss, 'VA')], ['Source pf', pfText(r.sSource)]] },
    ],
    steps: r.steps,
  } : null;
  usePublishReport(report);

  const setLoad = (i: number, patch: Partial<LoadState>) => {
    const loads = state.loads.map((l, k) => (k === i ? { ...l, ...patch } : l));
    set({ loads });
  };
  const phasors: Phasor[] = r ? [
    ...r.vLoadPh.map((z, k) => ({ label: `V${'ABC'[k]}n`, z, unit: 'V', slot: k + 1 })),
    ...r.iLine.map((z, k) => ({ label: `I${ph[k]}`, z, unit: 'A', slot: k + 1, dash: true })),
  ] : [];
  const vUnit = state.vLL.unit;
  const vf = unitFactor('voltage', vUnit);

  return (
    <div className="workspace">
      <div className="stack">
        <div className="card">
          <h3>Source & lines</h3>
          <div className="grid-2">
            <QtyField label="Line-to-line voltage (RMS)" kind="voltage" value={state.vLL} onChange={(v) => set({ vLL: v })} rule={{ gt: 0 }} />
            <SelectField label="Phase sequence" value={state.seq} onChange={(v) => set({ seq: v })} options={[{ value: 'ABC', label: 'ABC (positive)' }, { value: 'ACB', label: 'ACB (negative)' }]} />
          </div>
          <div style={{ marginTop: 10 }}>
            <ComplexField label="Line impedance per conductor" value={state.zLine} onChange={(v) => set({ zLine: v })} />
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <Check label="4-wire system (neutral conductor)" checked={state.fourWire} onChange={(v) => set({ fourWire: v })} />
          </div>
          {state.fourWire ? <div style={{ marginTop: 10 }}><ComplexField label="Neutral impedance" value={state.zN} onChange={(v) => set({ zN: v })} /></div> : null}
        </div>
        {state.loads.map((l, i) => (
          <div className="card" key={i}>
            <div className="card-head">
              <input className="plain" style={{ width: 140, fontWeight: 650 }} value={l.name} onChange={(e) => setLoad(i, { name: e.target.value })} aria-label="Load name" />
              <span className="spacer" />
              <Segmented value={l.connection} onChange={(v) => setLoad(i, { connection: v })} options={[{ value: 'Y', label: 'Y' }, { value: 'D', label: 'Δ' }]} />
              {state.loads.length > 1 ? <button className="btn ghost sm" onClick={() => set({ loads: state.loads.filter((_, k) => k !== i) })} aria-label="Remove load">✕</button> : null}
            </div>
            <Check label="Balanced" checked={l.balanced} onChange={(v) => setLoad(i, { balanced: v })} />
            <div className="stack" style={{ gap: 8, marginTop: 8 }}>
              {(l.balanced ? [0] : [0, 1, 2]).map((k) => (
                <ComplexField key={k} label={l.balanced ? (l.connection === 'D' ? 'ZΔ per phase' : 'ZY per phase') : l.connection === 'D' ? ['Zab', 'Zbc', 'Zca'][k] : ['Za', 'Zb', 'Zc'][k]} value={l.z[k]} onChange={(v) => { const z = [...l.z] as LoadState['z']; z[k] = v; setLoad(i, { z }); }} />
              ))}
            </div>
          </div>
        ))}
        {state.loads.length < 4 ? (
          <button className="btn" onClick={() => set({ loads: [...state.loads, { name: `Load ${state.loads.length + 1}`, connection: 'Y', balanced: true, z: [q('20+j10', 'Ω'), q('20+j10', 'Ω'), q('20+j10', 'Ω')] }] })}>+ Add load in parallel</button>
        ) : null}
      </div>
      <div className="stack">
        <Errors errors={calc.errors} />
        {r ? (
          <>
            <div className="card">
              <h3>System totals <span className="small muted">— {r.balanced ? 'balanced: per-phase equivalent' : 'unbalanced: nodal analysis'}</span></h3>
              <PowerKpis s={r.sSource} label=" (source)" />
              <div className="kpis" style={{ marginTop: 10 }}>
                <Kpi k="Power to loads" v={eng(r.sLoad.re, 'W')} s={eng(r.sLoad.im, 'var')} />
                <Kpi k="Line losses" v={eng(r.sLineLoss.re, 'W')} s={eng(r.sLineLoss.im, 'var')} />
                <Kpi k="Efficiency" v={r.sSource.re > 0 ? `${sig((100 * r.sLoad.re) / r.sSource.re, 4)} %` : '—'} />
                <Kpi k="Neutral current" v={eng(r.iNeutral.abs(), 'A')} s={state.fourWire ? undefined : '3-wire: ΣI = 0'} />
              </div>
            </div>
            <div className="card">
              <h3>Phasors at the load bus</h3>
              <PhasorDiagram phasors={phasors} exportTitle="Three-phase phasors" />
              <PhasorTable phasors={[...phasors, ...r.vLoadLL.map((z, k) => ({ label: ['VAB', 'VBC', 'VCA'][k], z, unit: 'V', slot: k + 1 }))]} />
            </div>
            <div className="card">
              <h3>Per-phase results</h3>
              <Table columns={['Phase', 'Line current', `Load-bus V (to n) [${vUnit}]`, `Line-line V [${vUnit}]`]} rows={[0, 1, 2].map((k) => [ph[k].toUpperCase(), polarEng(r.iLine[k], 'A'), `${sig(r.vLoadPh[k].abs() / vf, 5)} ∠ ${sig(r.vLoadPh[k].argDeg(), 4)}°`, `${['AB', 'BC', 'CA'][k]}: ${sig(r.vLoadLL[k].abs() / vf, 5)} ∠ ${sig(r.vLoadLL[k].argDeg(), 4)}°`])} />
              {r.loads.map((l) => (
                <div key={l.name} style={{ marginTop: 12 }}>
                  <h4 style={{ marginBottom: 6 }}>{l.name} — {l.connection === 'D' ? 'Δ phase currents' : 'Y leg currents'}{l.vStarShift && !state.fourWire ? ` · star-point shift ${polarEng(l.vStarShift, 'V')}` : ''}</h4>
                  <Table columns={['Element', 'Voltage', 'Current', 'P', 'Q']} rows={[0, 1, 2].map((k) => [l.connection === 'D' ? ['Zab', 'Zbc', 'Zca'][k] : ['Za', 'Zb', 'Zc'][k], polarEng(l.vPhase[k], 'V'), polarEng(l.iPhase[k], 'A'), eng(l.s[k].re, 'W'), eng(l.s[k].im, 'var')])} />
                </div>
              ))}
            </div>
            <StepsCard steps={r.steps} />
          </>
        ) : null}
      </div>
    </div>
  );
}

function Circuit(props: CalcProps<S>) {
  const { state, set } = props;
  return (
    <>
      <div className="tabs-sub">
        <Segmented value={state.mode} onChange={(v) => set({ mode: v })} options={[{ value: 'bridge', label: 'Bridge (Δ–Y reduction)' }, { value: 'expr', label: 'Series / parallel AC·DC' }, { value: 'three', label: 'Three-phase system' }]} ariaLabel="Analysis mode" />
      </div>
      {state.mode === 'bridge' ? <BridgeMode {...props} /> : state.mode === 'expr' ? <ExprMode {...props} /> : <ThreeMode {...props} />}
    </>
  );
}

export const circuitCalc: CalculatorDef<S> = {
  id: 'circuit',
  title: 'AC / DC Circuit Analysis',
  short: 'Circuits',
  description: 'Bridge networks reduced with Δ–Y conversion, series/parallel AC and DC impedance networks, and balanced or unbalanced three-phase systems with Δ and Y loads — phasors, P, Q, S and power factor.',
  icon: '⌁',
  defaultState,
  Component: Circuit,
};
