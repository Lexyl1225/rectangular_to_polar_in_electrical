import { useMemo } from 'react';
import { eng, sig } from '../lib/format';
import type { Report, Step } from '../lib/report';
import { simulateTransient, terminalR, type ExcitationKind, type TopologyKind } from '../lib/transient';
import { q, type QtyInput } from '../lib/units';
import { QtyField, Reader, Segmented, SelectField, Check } from '../components/fields';
import { Errors, Kpi, StepsCard } from '../components/results';
import { LineChart } from '../components/LineChart';
import { TransientSchematic } from '../components/schematics';
import { usePublishReport } from '../state/store';
import type { CalcProps, CalculatorDef } from './types';

type S = {
  topology: TopologyKind;
  excitation: ExcitationKind;
  rSource: 'direct' | 'D' | 'Y';
  R: QtyInput;
  rNet: [QtyInput, QtyInput, QtyInput];
  rPair: 'ab' | 'bc' | 'ca';
  L: QtyInput;
  C: QtyInput;
  amp: QtyInput;
  ampI: QtyInput;
  init: QtyInput;
  initI: QtyInput;
  freq: QtyInput;
  phase: string;
  autoT: boolean;
  tEnd: QtyInput;
};

const defaultState: S = {
  topology: 'RLC_SERIES',
  excitation: 'step',
  rSource: 'direct',
  R: q('20', 'Ω'),
  rNet: [q('30', 'Ω'), q('60', 'Ω'), q('90', 'Ω')],
  rPair: 'ab',
  L: q('100', 'mH'),
  C: q('47', 'µF'),
  amp: q('100', 'V'),
  ampI: q('2', 'A'),
  init: q('0', 'V'),
  initI: q('0', 'A'),
  freq: q('50', 'Hz'),
  phase: '0',
  autoT: true,
  tEnd: q('50', 'ms'),
};

const TOPO: { value: TopologyKind; label: string }[] = [
  { value: 'RC', label: 'Series RC' },
  { value: 'RL', label: 'Series RL' },
  { value: 'RLC_SERIES', label: 'Series RLC' },
  { value: 'RLC_PARALLEL', label: 'Parallel RLC' },
];

function timeFmt(tEnd: number) {
  const [f, u] = tEnd < 2e-3 ? [1e6, 'µs'] : tEnd < 2 ? [1e3, 'ms'] : [1, 's'];
  return { f: (v: number) => sig(v * f, 3), u };
}

function Transient({ state, set }: CalcProps<S>) {
  const parallel = state.topology === 'RLC_PARALLEL';
  const calc = useMemo(() => {
    const rd = new Reader();
    let R: number;
    let rSteps: Step[] = [];
    if (state.rSource === 'direct') R = rd.num('R', state.R, 'impedance', { gt: 0 });
    else {
      const rs = state.rNet.map((v, k) => rd.num(`R${state.rSource === 'D' ? ['ab', 'bc', 'ca'][k] : 'abc'[k]}`, v, 'impedance', { gt: 0 })) as [number, number, number];
      R = NaN;
      if (rd.ok) { const t = terminalR(state.rSource, rs, state.rPair); R = t.value; rSteps = t.steps; }
    }
    const L = state.topology === 'RC' ? 0 : rd.num('L', state.L, 'inductance', { gt: 0 });
    const C = state.topology === 'RL' ? 0 : rd.num('C', state.C, 'capacitance', { gt: 0 });
    const amp = parallel ? rd.num('Source amplitude', state.ampI, 'current') : rd.num('Source amplitude', state.amp, 'voltage');
    const init = state.excitation === 'step' ? (parallel ? rd.num('Initial source', state.initI, 'current') : rd.num('Initial source', state.init, 'voltage')) : 0;
    const freq = state.excitation === 'ac' ? rd.num('Frequency', state.freq, 'frequency', { gt: 0 }) : 50;
    const phase = state.excitation === 'ac' ? rd.plain('Switching angle', state.phase) : 0;
    const tEnd = state.autoT ? undefined : rd.num('Simulation time', state.tEnd, 'time', { gt: 0 });
    if (!rd.ok) return { errors: rd.errors };
    try {
      const r = simulateTransient({ topology: state.topology, R, L, C, excitation: state.excitation, amplitude: amp, initialSource: init, freq, phaseDeg: phase, tEnd });
      const tau = state.topology === 'RC' ? R * C : state.topology === 'RL' ? L / R : undefined;
      return { errors: [] as string[], r, R, rSteps, tau };
    } catch (e) {
      return { errors: [(e as Error).message] };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(state)]);

  const r = calc.r;
  const tf = r ? timeFmt(r.tEnd) : timeFmt(1);
  const vSeries = r ? r.wave.series.filter((s) => s.unit === 'V') : [];
  const iSeries = r ? r.wave.series.filter((s) => s.unit === 'A') : [];
  const slotOf: Record<string, number> = { vC: 1, v: 1, i: 2, iL: 2, vR: 3, iR: 3, vL: 4, iC: 4 };
  const allSteps = r ? [...calc.rSteps!, ...r.steps] : [];

  const report: Report | null = r ? {
    title: `Transient analysis — ${TOPO.find((t) => t.value === state.topology)!.label}, ${state.excitation} response`,
    sections: [
      { heading: 'Circuit', rows: [['R', eng(calc.R!, 'Ω')], ...(state.topology !== 'RC' ? [['L', `${state.L.text} ${state.L.unit}`] as [string, string]] : []), ...(state.topology !== 'RL' ? [['C', `${state.C.text} ${state.C.unit}`] as [string, string]] : []), ['Excitation', state.excitation]] },
      { heading: 'Parameters', rows: r.params.map((p) => [p.label, p.value] as [string, string]) },
    ],
    steps: allSteps,
    tables: [{ name: 'Waveforms', columns: ['t (s)', ...r.wave.series.map((s) => `${s.label} (${s.unit})`)], data: r.wave.t.filter((_, k) => k % 2 === 0).map((t, k) => [t, ...r.wave.series.map((s) => s.data[k * 2])]) }],
  } : null;
  usePublishReport(report);

  const excOptions: { value: ExcitationKind; label: string }[] = [
    { value: 'step', label: 'Step' },
    { value: 'impulse', label: 'Impulse' },
    { value: 'ac', label: 'AC switching' },
    { value: 'switchoff', label: 'Switch-off' },
  ];
  const ampLabel = state.excitation === 'impulse' ? (parallel ? 'Impulse strength (A·s)' : 'Impulse strength (V·s)') : state.excitation === 'ac' ? 'Peak amplitude' : state.excitation === 'switchoff' ? 'DC source before t = 0' : 'Source value after t = 0';

  const markers = calc.tau ? [{ x: calc.tau, label: 'τ' }, { x: 3 * calc.tau, label: '3τ' }] : [];

  return (
    <div className="workspace">
      <div className="stack">
        <div className="card">
          <h3>Circuit</h3>
          <SelectField label="Topology" value={state.topology} options={TOPO} onChange={(v) => set({ topology: v })} />
          <div className="divider" />
          <div className="field" style={{ marginBottom: 8 }}>
            <span className="label">Resistance</span>
            <Segmented full value={state.rSource} onChange={(v) => set({ rSource: v })} options={[{ value: 'direct', label: 'Direct R' }, { value: 'D', label: 'From Δ network' }, { value: 'Y', label: 'From Y network' }]} />
          </div>
          {state.rSource === 'direct' ? (
            <QtyField label="R" kind="impedance" value={state.R} onChange={(v) => set({ R: v })} rule={{ gt: 0 }} />
          ) : (
            <>
              <div className="grid-3">
                {state.rNet.map((v, k) => (
                  <QtyField key={k} label={state.rSource === 'D' ? ['Rab', 'Rbc', 'Rca'][k] : ['Ra', 'Rb', 'Rc'][k]} kind="impedance" value={v} rule={{ gt: 0 }} onChange={(nv) => { const a = [...state.rNet] as S['rNet']; a[k] = nv; set({ rNet: a }); }} />
                ))}
              </div>
              <div style={{ marginTop: 8 }}>
                <SelectField label="Circuit connected between terminals" value={state.rPair} onChange={(v) => set({ rPair: v })} options={[{ value: 'ab', label: 'a – b (c open)' }, { value: 'bc', label: 'b – c (a open)' }, { value: 'ca', label: 'c – a (b open)' }]} hint={calc.R ? `Equivalent R = ${eng(calc.R, 'Ω')}` : undefined} />
              </div>
            </>
          )}
          <div className="grid-2" style={{ marginTop: 10 }}>
            {state.topology !== 'RC' ? <QtyField label="Inductance L" kind="inductance" value={state.L} onChange={(v) => set({ L: v })} rule={{ gt: 0 }} /> : null}
            {state.topology !== 'RL' ? <QtyField label="Capacitance C" kind="capacitance" value={state.C} onChange={(v) => set({ C: v })} rule={{ gt: 0 }} /> : null}
          </div>
        </div>
        <div className="card">
          <h3>Excitation</h3>
          <Segmented full value={state.excitation} onChange={(v) => set({ excitation: v })} options={excOptions} />
          <div className="grid-2" style={{ marginTop: 10 }}>
            {parallel ? (
              <QtyField label={ampLabel} kind="current" value={state.ampI} onChange={(v) => set({ ampI: v })} />
            ) : (
              <QtyField label={ampLabel} kind="voltage" value={state.amp} onChange={(v) => set({ amp: v })} />
            )}
            {state.excitation === 'step' ? (
              parallel ? <QtyField label="Source before t = 0" kind="current" value={state.initI} onChange={(v) => set({ initI: v })} hint="Circuit at DC steady state" />
                : <QtyField label="Source before t = 0" kind="voltage" value={state.init} onChange={(v) => set({ init: v })} hint="Circuit at DC steady state" />
            ) : null}
            {state.excitation === 'ac' ? (
              <>
                <QtyField label="Frequency" kind="frequency" value={state.freq} onChange={(v) => set({ freq: v })} rule={{ gt: 0 }} />
                <QtyField label="Switching angle θ" kind="angle" value={{ text: state.phase, unit: '°' }} onChange={(v) => set({ phase: v.text })} hint="v(t) = Vm·sin(ωt + θ)" />
              </>
            ) : null}
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>
            {state.excitation === 'step' && 'Source steps from its pre-switching value to the new value at t = 0.'}
            {state.excitation === 'impulse' && 'Ideal impulse of the given strength (area) applied at t = 0.'}
            {state.excitation === 'ac' && 'Sinusoidal source switched onto the de-energised circuit at t = 0 (shows DC offset / inrush).'}
            {state.excitation === 'switchoff' && 'Circuit is at DC steady state, then the source is replaced by a short (open for a current source) at t = 0 — natural response.'}
          </p>
          <div className="divider" />
          <Check label="Automatic time window" checked={state.autoT} onChange={(v) => set({ autoT: v })} />
          {!state.autoT ? <div style={{ marginTop: 8 }}><QtyField label="Simulation time" kind="time" value={state.tEnd} onChange={(v) => set({ tEnd: v })} rule={{ gt: 0 }} /></div> : null}
        </div>
      </div>
      <div className="stack">
        <Errors errors={calc.errors} />
        <div className="card">
          <h3>Schematic</h3>
          <TransientSchematic topology={state.topology} excitation={state.excitation} values={{ R: calc.R ? eng(calc.R, 'Ω') : '', L: `${state.L.text} ${state.L.unit}`, C: `${state.C.text} ${state.C.unit}` }} />
        </div>
        {r ? (
          <>
            <div className="card">
              <h3>Characteristics</h3>
              <div className="kpis">{r.params.map((p) => <Kpi key={p.label} k={p.label} v={p.value} />)}</div>
              {r.notes.length ? <ul className="small muted" style={{ marginBottom: 0 }}>{r.notes.map((n, i) => <li key={i}>{n}</li>)}</ul> : null}
            </div>
            {vSeries.length ? (
              <div className="card">
                <h3>Voltages</h3>
                <LineChart exportTitle="Transient voltages" x={r.wave.t} xLabel={`Time (${tf.u})`} yLabel="Voltage (V)" xFormat={tf.f} yFormat={(v) => sig(v, 4)} series={vSeries.map((s) => ({ key: s.key, label: s.label, data: s.data, slot: slotOf[s.key] ?? 1 }))} includeZero markers={markers} />
              </div>
            ) : null}
            {iSeries.length ? (
              <div className="card">
                <h3>Currents</h3>
                <LineChart exportTitle="Transient currents" x={r.wave.t} xLabel={`Time (${tf.u})`} yLabel="Current (A)" xFormat={tf.f} yFormat={(v) => sig(v, 4)} series={iSeries.map((s) => ({ key: s.key, label: s.label, data: s.data, slot: slotOf[s.key] ?? 2 }))} includeZero />
              </div>
            ) : null}
            <StepsCard steps={allSteps} />
          </>
        ) : null}
      </div>
    </div>
  );
}

export const transientCalc: CalculatorDef<S> = {
  id: 'transient',
  title: 'Transient Analysis',
  short: 'Transients',
  description: 'Step, impulse, AC-switching and switch-off responses of RC, RL and RLC circuits — resistance can come straight from a Δ or Y network.',
  icon: '∿',
  defaultState,
  Component: Transient,
};
