import { useMemo } from 'react';
import { Complex } from '../lib/complex';
import { deltaToWyeSteps, terminalResistance, wyeToDeltaSteps } from '../lib/deltaWye';
import { both, polar, rect } from '../lib/format';
import type { Report } from '../lib/report';
import { q, type QtyInput } from '../lib/units';
import { Check, ComplexField, Reader, Segmented } from '../components/fields';
import { Errors, StepsCard, Table } from '../components/results';
import { DeltaWyeSchematic } from '../components/schematics';
import { usePublishReport } from '../state/store';
import type { CalcProps, CalculatorDef } from './types';

type S = {
  direction: 'd2y' | 'y2d';
  balanced: boolean;
  delta: [QtyInput, QtyInput, QtyInput];
  wye: [QtyInput, QtyInput, QtyInput];
  outUnit: 'Ω' | 'kΩ' | 'mΩ';
};

const defaultState: S = {
  direction: 'd2y',
  balanced: false,
  delta: [q('3+j4', 'Ω'), q('10-j6', 'Ω'), q('2+j8', 'Ω')],
  wye: [q('5', 'Ω'), q('3+j3', 'Ω'), q('6∠-30', 'Ω')],
  outUnit: 'Ω',
};

const OUT_F = { 'mΩ': 1e-3, 'Ω': 1, 'kΩ': 1e3 } as const;

function DeltaWye({ state, set }: CalcProps<S>) {
  const d2y = state.direction === 'd2y';
  const inputs = d2y ? state.delta : state.wye;
  const names = d2y ? ['Zab', 'Zbc', 'Zca'] : ['Za', 'Zb', 'Zc'];
  const effective: QtyInput[] = state.balanced ? [inputs[0], inputs[0], inputs[0]] : inputs;

  const calc = useMemo(() => {
    const rd = new Reader();
    const zs = effective.map((v, i) => rd.cx(names[i], v, 'impedance'));
    if (!rd.ok) return { errors: rd.errors };
    try {
      const k = OUT_F[state.outUnit];
      if (d2y) {
        const { result, steps } = deltaToWyeSteps({ ab: zs[0].scale(1 / k), bc: zs[1].scale(1 / k), ca: zs[2].scale(1 / k) }, state.outUnit);
        return { errors: [], given: zs.map((z) => z.scale(1 / k)), out: [result.a, result.b, result.c], steps };
      }
      const { result, steps } = wyeToDeltaSteps({ a: zs[0].scale(1 / k), b: zs[1].scale(1 / k), c: zs[2].scale(1 / k) }, state.outUnit);
      return { errors: [], given: zs.map((z) => z.scale(1 / k)), out: [result.ab, result.bc, result.ca], steps };
    } catch (e) {
      return { errors: [(e as Error).message] };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(effective), d2y, state.outUnit]);

  const outNames = d2y ? ['Za', 'Zb', 'Zc'] : ['Zab', 'Zbc', 'Zca'];
  const delta = calc.given && calc.out ? (d2y ? calc.given : calc.out) : undefined;
  const wye = calc.given && calc.out ? (d2y ? calc.out : calc.given) : undefined;
  const term = delta ? terminalResistance({ ab: delta[0], bc: delta[1], ca: delta[2] }) : undefined;
  const u = state.outUnit;

  const setInput = (i: number, v: QtyInput) => {
    const arr = [...inputs] as S['delta'];
    arr[i] = v;
    set(d2y ? { delta: arr } : { wye: arr });
  };

  const report: Report | null = calc.out && calc.given ? {
    title: d2y ? 'Delta → Wye conversion' : 'Wye → Delta conversion',
    sections: [
      { heading: 'Given', rows: names.map((n, i) => [n, both(calc.given![i], u)]) },
      { heading: 'Result', rows: outNames.map((n, i) => [n, both(calc.out![i], u)]) },
      ...(term && wye ? [{ heading: 'Terminal-impedance check (third terminal open)', rows: (['ab', 'bc', 'ca'] as const).map((p, i) => [`Z${p}`, `${both(term[p], u)}  (Y: ${both(wye[i].add(wye[(i + 1) % 3]), u)})`] as [string, string]) }] : []),
    ],
    steps: calc.steps ?? [],
  } : null;
  usePublishReport(report);

  return (
    <div className="workspace">
      <div className="stack">
        <div className="card">
          <h3>Conversion</h3>
          <Segmented full value={state.direction} onChange={(v) => set({ direction: v })} options={[{ value: 'd2y', label: 'Δ → Y' }, { value: 'y2d', label: 'Y → Δ' }]} ariaLabel="Direction" />
          <div className="row" style={{ marginTop: 12, justifyContent: 'space-between' }}>
            <Check label="Balanced network (all three equal)" checked={state.balanced} onChange={(v) => set({ balanced: v })} />
          </div>
          <div className="divider" />
          <h4 style={{ marginBottom: 10 }}>{d2y ? 'Delta impedances' : 'Wye impedances'}</h4>
          <div className="stack" style={{ gap: 10 }}>
            {names.map((n, i) => (
              <ComplexField key={n + state.direction} label={`${n}${state.balanced && i > 0 ? ' (= ' + names[0] + ')' : ''}`} value={effective[i]} disabled={state.balanced && i > 0} onChange={(v) => setInput(i, v)} />
            ))}
          </div>
          <div className="divider" />
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span className="label">Display results in</span>
            <Segmented value={state.outUnit} onChange={(v) => set({ outUnit: v })} options={[{ value: 'mΩ', label: 'mΩ' }, { value: 'Ω', label: 'Ω' }, { value: 'kΩ', label: 'kΩ' }]} />
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>
            Inputs accept rectangular <code>a+jb</code> / <code>a−jb</code> or polar <code>r∠θ</code> (also <code>r&lt;θ</code>, <code>r@θ</code>). Purely resistive networks: enter real numbers.
          </p>
        </div>
        <div className="card">
          <h3>Formulas</h3>
          <div className="formula-box">
            {d2y ? (
              <>Za = Zab·Zca / (Zab+Zbc+Zca)<br />Zb = Zab·Zbc / (Zab+Zbc+Zca)<br />Zc = Zbc·Zca / (Zab+Zbc+Zca)<br /><span className="muted">Balanced: ZY = ZΔ / 3</span></>
            ) : (
              <>Zab = (ZaZb+ZbZc+ZcZa) / Zc<br />Zbc = (ZaZb+ZbZc+ZcZa) / Za<br />Zca = (ZaZb+ZbZc+ZcZa) / Zb<br /><span className="muted">Balanced: ZΔ = 3·ZY</span></>
            )}
          </div>
        </div>
      </div>

      <div className="stack">
        <Errors errors={calc.errors} />
        <div className="card">
          <h3>Network</h3>
          <DeltaWyeSchematic direction={state.direction} unit={u} delta={(delta ?? []) as [Complex?, Complex?, Complex?]} wye={(wye ?? []) as [Complex?, Complex?, Complex?]} />
        </div>
        {calc.out ? (
          <div className="card">
            <h3>{d2y ? 'Equivalent Y impedances' : 'Equivalent Δ impedances'}</h3>
            <Table
              columns={['Impedance', 'Rectangular', 'Polar', 'R', 'X']}
              rows={calc.out.map((z, i) => [<b key={i}>{outNames[i]}</b>, rect(z, u), polar(z, u), `${z.re.toPrecision(5)} ${u}`, `${z.im.toPrecision(5)} ${u}`])}
            />
            {term && wye ? (
              <>
                <div className="divider" />
                <h4 style={{ marginBottom: 8 }}>Verification — impedance seen between terminals</h4>
                <Table
                  columns={['Terminals', 'Δ: Zxy || (sum of other two)', 'Y: Zx + Zy', 'Match']}
                  rows={(['ab', 'bc', 'ca'] as const).map((p, i) => {
                    const yv = wye[i].add(wye[(i + 1) % 3]);
                    // Y legs order a,b,c → pairs ab=(a,b), bc=(b,c), ca=(c,a)
                    return [p, polar(term[p], u), polar(yv, u), term[p].equals(yv, 1e-7) ? '✓' : '✗'];
                  })}
                />
              </>
            ) : null}
          </div>
        ) : null}
        {calc.steps ? <StepsCard steps={calc.steps} /> : null}
      </div>
    </div>
  );
}

export const deltaWyeCalc: CalculatorDef<S> = {
  id: 'delta-wye',
  title: 'Δ ↔ Y Converter',
  short: 'Δ ↔ Y',
  description: 'Bidirectional delta–wye conversion of resistive or complex (R + jX) networks, balanced or unbalanced, with a live schematic and worked formulas.',
  icon: 'Δ',
  defaultState,
  Component: DeltaWye,
};
