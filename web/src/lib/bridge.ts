import { Complex } from './complex';
import { both } from './format';
import { solveMna } from './mna';
import type { Step } from './report';

/**
 * Bridge (lattice) network driven between terminals A and B:
 *
 *            Z1        Z4
 *     A ──┬──/\/\── C ──/\/\──┬── B
 *         │         │         │
 *         │         Z3        │
 *         │         │         │
 *         └──/\/\── D ──/\/\──┘
 *            Z2        Z5
 *
 * The Δ formed by A–C–D (Z1, Z2, Z3) is converted to an equivalent Y (centre N),
 * after which the network is a plain series/parallel combination.
 */
export type BridgeInput = { z1: Complex; z2: Complex; z3: Complex; z4: Complex; z5: Complex; zs: Complex; v: Complex };

export type BridgeResult = {
  ya: Complex;
  yc: Complex;
  yd: Complex;
  zeq: Complex;
  zin: Complex;
  i: Complex;
  vab: Complex;
  branch: Record<'z1' | 'z2' | 'z3' | 'z4' | 'z5', { v: Complex; i: Complex; s: Complex }>;
  sSource: Complex;
  balanced: boolean;
  steps: Step[];
};

export function solveBridge(inp: BridgeInput, unit = 'Ω'): BridgeResult {
  const { z1, z2, z3, z4, z5, zs, v } = inp;
  const sum = z1.add(z2).add(z3);
  if (sum.isZero(1e-12)) throw new RangeError('Z1 + Z2 + Z3 = 0: the Δ cannot be converted (series resonance)');
  const ya = z1.mul(z2).div(sum); // node A touches Z1 (A–C) and Z2 (A–D)
  const yc = z1.mul(z3).div(sum); // node C touches Z1 and Z3
  const yd = z2.mul(z3).div(sum); // node D touches Z2 and Z3
  const left = yc.add(z4);
  const right = yd.add(z5);
  const lr = left.add(right);
  if (lr.isZero(1e-12)) throw new RangeError('Parallel branches resonate (sum = 0): the equivalent impedance is infinite');
  const par = left.mul(right).div(lr);
  const zeq = ya.add(par);
  const zin = zeq.add(zs);

  // Exact branch quantities via nodal analysis (independent check of the reduction).
  // Nodes: 0 = B, 1 = A, 2 = C, 3 = D, 4 = source internal node.
  const hasZs = !zs.isZero(1e-15);
  const sol = solveMna(
    hasZs ? 5 : 4,
    [
      { id: 'z1', n1: 1, n2: 2, z: z1 },
      { id: 'z2', n1: 1, n2: 3, z: z2 },
      { id: 'z3', n1: 2, n2: 3, z: z3 },
      { id: 'z4', n1: 2, n2: 0, z: z4 },
      { id: 'z5', n1: 3, n2: 0, z: z5 },
      ...(hasZs ? [{ id: 'zs', n1: 4, n2: 1, z: zs }] : []),
    ],
    [{ id: 'src', plus: hasZs ? 4 : 1, minus: 0, v }],
  );
  const i = sol.isrc.src;
  const nodeV = (n: number) => sol.v[n];
  const bv = (a: number, b: number) => nodeV(a).sub(nodeV(b));
  const mk = (id: 'z1' | 'z2' | 'z3' | 'z4' | 'z5', a: number, b: number) => {
    const vv = bv(a, b);
    const ii = sol.i[id];
    return { v: vv, i: ii, s: vv.mul(ii.conj()) };
  };
  const branch = { z1: mk('z1', 1, 2), z2: mk('z2', 1, 3), z3: mk('z3', 2, 3), z4: mk('z4', 2, 0), z5: mk('z5', 3, 0) };
  // Bridge balance: Z1·Z5 = Z2·Z4 → no current in Z3
  const balanced = z1.mul(z5).equals(z2.mul(z4), 1e-9);

  const f = (z: Complex) => `(${both(z, unit)})`;
  const steps: Step[] = [
    { title: 'Identify the Δ A–C–D', formula: 'ZAC = Z1, ZAD = Z2, ZCD = Z3', substitution: `ΣZΔ = Z1 + Z2 + Z3 = ${both(sum, unit)}` },
    { title: 'Δ → Y leg at A', formula: 'ZAN = Z1·Z2 / ΣZΔ', substitution: `ZAN = ${f(z1)}·${f(z2)} / ${f(sum)}`, result: `ZAN = ${both(ya, unit)}` },
    { title: 'Δ → Y leg at C', formula: 'ZCN = Z1·Z3 / ΣZΔ', substitution: `ZCN = ${f(z1)}·${f(z3)} / ${f(sum)}`, result: `ZCN = ${both(yc, unit)}` },
    { title: 'Δ → Y leg at D', formula: 'ZDN = Z2·Z3 / ΣZΔ', substitution: `ZDN = ${f(z2)}·${f(z3)} / ${f(sum)}`, result: `ZDN = ${both(yd, unit)}` },
    { title: 'Series legs N→B', formula: 'Zleft = ZCN + Z4,  Zright = ZDN + Z5', result: `Zleft = ${both(left, unit)};  Zright = ${both(right, unit)}` },
    { title: 'Parallel combination', formula: 'Zp = Zleft·Zright / (Zleft + Zright)', result: `Zp = ${both(par, unit)}` },
    { title: 'Equivalent impedance A–B', formula: 'Zeq = ZAN + Zp', result: `Zeq = ${both(zeq, unit)}` },
  ];
  if (hasZs) steps.push({ title: 'Include source impedance', formula: 'Zin = Zs + Zeq', result: `Zin = ${both(zin, unit)}` });
  steps.push(
    { title: 'Source current', formula: 'I = V / Zin', substitution: `I = (${both(v, 'V')}) / ${f(zin)}`, result: `I = ${both(i, 'A')}` },
    { title: 'Check (nodal analysis)', note: `Bridge current I3 = ${both(branch.z3.i, 'A')}${balanced ? ' — bridge is balanced (Z1·Z5 = Z2·Z4)' : ''}` },
  );
  return { ya, yc, yd, zeq, zin, i, vab: nodeV(1), branch, sSource: v.mul(i.conj()), balanced, steps };
}
