import { Complex } from './complex';
import { both } from './format';
import type { Step } from './report';

export type Delta = { ab: Complex; bc: Complex; ca: Complex };
export type Wye = { a: Complex; b: Complex; c: Complex };

/**
 * Δ → Y.  Za = Zab·Zca/ΣZ, Zb = Zab·Zbc/ΣZ, Zc = Zbc·Zca/ΣZ.
 * (Za is the Y branch at node a; it is formed by the two Δ branches touching node a.)
 */
export function deltaToWye(d: Delta): Wye {
  const s = d.ab.add(d.bc).add(d.ca);
  if (s.isZero(1e-15)) throw new RangeError('ΣZΔ = 0: the Δ impedances resonate (Zab+Zbc+Zca = 0), no Y equivalent exists');
  return { a: d.ab.mul(d.ca).div(s), b: d.ab.mul(d.bc).div(s), c: d.bc.mul(d.ca).div(s) };
}

/**
 * Y → Δ.  Zab = P/Zc, Zbc = P/Za, Zca = P/Zb with P = ZaZb + ZbZc + ZcZa.
 */
export function wyeToDelta(y: Wye): Delta {
  const p = y.a.mul(y.b).add(y.b.mul(y.c)).add(y.c.mul(y.a));
  if (y.a.isZero() || y.b.isZero() || y.c.isZero()) throw new RangeError('A Y branch of zero impedance gives infinite Δ impedances');
  return { ab: p.div(y.c), bc: p.div(y.a), ca: p.div(y.b) };
}

export function deltaToWyeSteps(d: Delta, unit = 'Ω'): { result: Wye; steps: Step[] } {
  const s = d.ab.add(d.bc).add(d.ca);
  const result = deltaToWye(d);
  const f = (z: Complex) => `(${both(z, unit)})`;
  const steps: Step[] = [
    {
      title: 'Sum of the Δ impedances',
      formula: 'ΣZΔ = Zab + Zbc + Zca',
      substitution: `ΣZΔ = ${f(d.ab)} + ${f(d.bc)} + ${f(d.ca)}`,
      result: `ΣZΔ = ${both(s, unit)}`,
    },
    {
      title: 'Y impedance at node a',
      formula: 'Za = Zab · Zca / ΣZΔ',
      substitution: `Za = ${f(d.ab)} · ${f(d.ca)} / ${f(s)}`,
      result: `Za = ${both(result.a, unit)}`,
    },
    {
      title: 'Y impedance at node b',
      formula: 'Zb = Zab · Zbc / ΣZΔ',
      substitution: `Zb = ${f(d.ab)} · ${f(d.bc)} / ${f(s)}`,
      result: `Zb = ${both(result.b, unit)}`,
    },
    {
      title: 'Y impedance at node c',
      formula: 'Zc = Zbc · Zca / ΣZΔ',
      substitution: `Zc = ${f(d.bc)} · ${f(d.ca)} / ${f(s)}`,
      result: `Zc = ${both(result.c, unit)}`,
    },
  ];
  if (d.ab.equals(d.bc) && d.bc.equals(d.ca)) {
    steps.push({ title: 'Balanced check', formula: 'ZY = ZΔ / 3', result: `ZY = ${both(d.ab.scale(1 / 3), unit)} ✓` });
  }
  return { result, steps };
}

export function wyeToDeltaSteps(y: Wye, unit = 'Ω'): { result: Delta; steps: Step[] } {
  const p = y.a.mul(y.b).add(y.b.mul(y.c)).add(y.c.mul(y.a));
  const result = wyeToDelta(y);
  const f = (z: Complex) => `(${both(z, unit)})`;
  const steps: Step[] = [
    {
      title: 'Sum of pair products',
      formula: 'P = Za·Zb + Zb·Zc + Zc·Za',
      substitution: `P = ${f(y.a.mul(y.b))} + ${f(y.b.mul(y.c))} + ${f(y.c.mul(y.a))}`,
      result: `P = ${both(p, unit + '²')}`,
    },
    {
      title: 'Δ impedance between a and b',
      formula: 'Zab = P / Zc',
      substitution: `Zab = ${f(p)} / ${f(y.c)}`,
      result: `Zab = ${both(result.ab, unit)}`,
    },
    {
      title: 'Δ impedance between b and c',
      formula: 'Zbc = P / Za',
      substitution: `Zbc = ${f(p)} / ${f(y.a)}`,
      result: `Zbc = ${both(result.bc, unit)}`,
    },
    {
      title: 'Δ impedance between c and a',
      formula: 'Zca = P / Zb',
      substitution: `Zca = ${f(p)} / ${f(y.b)}`,
      result: `Zca = ${both(result.ca, unit)}`,
    },
  ];
  if (y.a.equals(y.b) && y.b.equals(y.c)) {
    steps.push({ title: 'Balanced check', formula: 'ZΔ = 3 · ZY', result: `ZΔ = ${both(y.a.scale(3), unit)} ✓` });
  }
  return { result, steps };
}

/** Admittance view (useful for students): YΔ ↔ YY dual formulas. */
export function terminalResistance(d: Delta): { ab: Complex; bc: Complex; ca: Complex } {
  // Impedance seen between two terminals with the third floating: Zab ∥ (Zbc + Zca), etc.
  const par = (x: Complex, y: Complex) => x.mul(y).div(x.add(y));
  return {
    ab: par(d.ab, d.bc.add(d.ca)),
    bc: par(d.bc, d.ab.add(d.ca)),
    ca: par(d.ca, d.ab.add(d.bc)),
  };
}
