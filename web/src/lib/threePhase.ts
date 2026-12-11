import { Complex, parallel } from './complex';
import { deltaToWye } from './deltaWye';
import { both, polarEng } from './format';
import { solveMna, type ZBranch, type VSource } from './mna';
import type { Step } from './report';

export type PhaseLoad = {
  name: string;
  connection: 'Y' | 'D';
  /** Y: [Za, Zb, Zc]; Δ: [Zab, Zbc, Zca] */
  z: [Complex, Complex, Complex];
};

export type ThreePhaseInput = {
  vLL: number; // line-to-line RMS at the source, V
  sequence: 'ABC' | 'ACB';
  zLine: Complex; // per conductor
  fourWire: boolean;
  zNeutral: Complex;
  loads: PhaseLoad[];
};

export type ThreePhaseResult = {
  vSrc: [Complex, Complex, Complex]; // source phase voltages (to n)
  vLoadPh: [Complex, Complex, Complex]; // load bus to source neutral
  vLoadLL: [Complex, Complex, Complex]; // AB, BC, CA
  iLine: [Complex, Complex, Complex];
  iNeutral: Complex;
  loads: {
    name: string;
    connection: 'Y' | 'D';
    iPhase: [Complex, Complex, Complex]; // Y: leg currents; Δ: Iab, Ibc, Ica
    vPhase: [Complex, Complex, Complex]; // voltage across each element
    s: [Complex, Complex, Complex];
    vStarShift?: Complex; // neutral displacement of a Y load
  }[];
  sSource: Complex; // total delivered by source
  sLoad: Complex; // total consumed by loads
  sLineLoss: Complex;
  perPhaseZ?: Complex; // balanced only: per-phase equivalent seen by the source
  balanced: boolean;
  steps: Step[];
};

const zeroish = (z: Complex) => z.isZero(1e-12);

function isBalanced(inp: ThreePhaseInput): boolean {
  return inp.loads.every((l) => l.z[0].equals(l.z[1]) && l.z[1].equals(l.z[2]));
}

export function solveThreePhase(inp: ThreePhaseInput): ThreePhaseResult {
  if (!(inp.vLL > 0)) throw new RangeError('Line voltage must be positive');
  if (inp.loads.length === 0) throw new RangeError('Add at least one load');
  for (const l of inp.loads) for (const z of l.z) if (zeroish(z)) throw new RangeError(`${l.name}: a load impedance is zero (dead short)`);

  const vph = inp.vLL / Math.sqrt(3);
  const shift = inp.sequence === 'ABC' ? -120 : 120;
  const vSrc: [Complex, Complex, Complex] = [Complex.polarDeg(vph, 0), Complex.polarDeg(vph, shift), Complex.polarDeg(vph, -shift)];

  // ----- node map -----
  // 0 = source neutral n ; 1..3 = source terminals ; load bus = 4..6 (or 1..3 if Zline = 0)
  let next = 4;
  const lineShort = zeroish(inp.zLine);
  const busNode = lineShort ? [1, 2, 3] : [next++, next++, next++];
  // Common load neutral (4-wire): node 0 if Zn = 0, otherwise its own node.
  let loadNeutral = -1;
  if (inp.fourWire) loadNeutral = zeroish(inp.zNeutral) ? 0 : next++;

  const branches: ZBranch[] = [];
  const sources: VSource[] = vSrc.map((v, k) => ({ id: `src${k}`, plus: k + 1, minus: 0, v }));
  if (!lineShort) for (let k = 0; k < 3; k++) branches.push({ id: `line${k}`, n1: k + 1, n2: busNode[k], z: inp.zLine });
  if (inp.fourWire && loadNeutral > 0) branches.push({ id: 'neutral', n1: loadNeutral, n2: 0, z: inp.zNeutral });

  const starNodes: number[] = [];
  inp.loads.forEach((l, li) => {
    if (l.connection === 'Y') {
      const star = inp.fourWire ? loadNeutral : next++;
      starNodes[li] = star;
      for (let k = 0; k < 3; k++) branches.push({ id: `L${li}_${k}`, n1: busNode[k], n2: star, z: l.z[k] });
    } else {
      // Zab between A–B, Zbc between B–C, Zca between C–A
      branches.push({ id: `L${li}_0`, n1: busNode[0], n2: busNode[1], z: l.z[0] });
      branches.push({ id: `L${li}_1`, n1: busNode[1], n2: busNode[2], z: l.z[1] });
      branches.push({ id: `L${li}_2`, n1: busNode[2], n2: busNode[0], z: l.z[2] });
    }
  });

  const sol = solveMna(next, branches, sources);
  const V = (n: number) => sol.v[n];
  const iLine = [0, 1, 2].map((k) => sol.isrc[`src${k}`]) as [Complex, Complex, Complex];
  const vLoadPh = busNode.map((n) => V(n)) as [Complex, Complex, Complex];
  const vLoadLL = [vLoadPh[0].sub(vLoadPh[1]), vLoadPh[1].sub(vLoadPh[2]), vLoadPh[2].sub(vLoadPh[0])] as [Complex, Complex, Complex];
  let iNeutral = iLine[0].add(iLine[1]).add(iLine[2]);
  // In a 3-wire system ΣI is exactly zero; drop floating-point residue.
  if (iNeutral.abs() < 1e-9 * Math.max(...iLine.map((x) => x.abs()))) iNeutral = Complex.ZERO;

  const loads = inp.loads.map((l, li) => {
    const iPhase = [0, 1, 2].map((k) => sol.i[`L${li}_${k}`]) as [Complex, Complex, Complex];
    const vPhase = iPhase.map((ii, k) => ii.mul(l.z[k])) as [Complex, Complex, Complex];
    const s = vPhase.map((vv, k) => vv.mul(iPhase[k].conj())) as [Complex, Complex, Complex];
    const star = starNodes[li];
    return { name: l.name, connection: l.connection, iPhase, vPhase, s, vStarShift: l.connection === 'Y' ? V(star) : undefined };
  });

  const sSource = vSrc.reduce((acc, v, k) => acc.add(v.mul(iLine[k].conj())), Complex.ZERO);
  const sLoad = loads.reduce((acc, l) => acc.add(l.s[0]).add(l.s[1]).add(l.s[2]), Complex.ZERO);
  const sLineLoss = sSource.sub(sLoad);

  const balanced = isBalanced(inp);
  const steps: Step[] = [];
  let perPhaseZ: Complex | undefined;
  steps.push({
    title: 'Source phase voltages',
    formula: 'Vph = VLL / √3,  Va = Vph∠0°, Vb = Vph∠∓120°, Vc = Vph∠±120°',
    substitution: `Vph = ${inp.vLL.toPrecision(6)} / √3`,
    result: `Va = ${polarEng(vSrc[0], 'V')};  Vb = ${polarEng(vSrc[1], 'V')};  Vc = ${polarEng(vSrc[2], 'V')}`,
  });
  if (balanced) {
    const ys: Complex[] = [];
    inp.loads.forEach((l) => {
      if (l.connection === 'D') {
        const y = deltaToWye({ ab: l.z[0], bc: l.z[1], ca: l.z[2] }).a;
        steps.push({ title: `${l.name}: Δ → Y per-phase equivalent`, formula: 'ZY = ZΔ / 3', substitution: `ZY = (${both(l.z[0], 'Ω')}) / 3`, result: `ZY = ${both(y, 'Ω')}` });
        ys.push(y);
      } else ys.push(l.z[0]);
    });
    const zLoad = ys.length > 1 ? parallel(...ys) : ys[0];
    if (ys.length > 1) steps.push({ title: 'Loads in parallel (per phase)', formula: 'Zload = 1 / Σ(1/ZY,k)', result: `Zload = ${both(zLoad, 'Ω')}` });
    perPhaseZ = zLoad.add(inp.zLine);
    steps.push({ title: 'Per-phase equivalent circuit', formula: 'Ztot = Zline + Zload', result: `Ztot = ${both(perPhaseZ, 'Ω')}` });
    steps.push({ title: 'Line current', formula: 'Ia = Va / Ztot', result: `Ia = ${polarEng(iLine[0], 'A')}` });
    steps.push({ title: 'Load phase voltage', formula: 'VAN = Ia · Zload', result: `VAN = ${polarEng(vLoadPh[0], 'V')}  (|VAB| = √3·|VAN| = ${polarEng(vLoadLL[0], 'V')})` });
    steps.push({ title: 'Three-phase power', formula: 'S3φ = 3 · Va · Ia*', result: `S3φ = ${both(sSource, 'VA')}` });
  } else {
    steps.push({
      title: 'Unbalanced network → nodal analysis',
      note: 'Loads are unbalanced, so a per-phase equivalent is not valid. Every Δ and Y load is kept as its own branch and the network is solved exactly with modified nodal analysis (complex phasors).',
    });
    if (!inp.fourWire) {
      loads.filter((l) => l.vStarShift).forEach((l) => steps.push({ title: `${l.name}: neutral displacement`, formula: 'VN′n = Σ(Vk·Yk) / ΣYk  (Millman)', result: `VN′n = ${polarEng(l.vStarShift!, 'V')}` }));
    }
    steps.push({ title: 'Line currents', result: iLine.map((x, k) => `I${'abc'[k]} = ${polarEng(x, 'A')}`).join(';  ') });
    steps.push({ title: 'Neutral current', formula: 'In = Ia + Ib + Ic', result: `In = ${polarEng(iNeutral, 'A')}` });
    steps.push({ title: 'Source complex power', formula: 'S = Σ Vk · Ik*', result: `S = ${both(sSource, 'VA')}` });
  }
  steps.push({ title: 'Power balance', formula: 'Sline = Ssource − Sload', result: `Line loss = ${both(sLineLoss, 'VA')}` });
  return { vSrc, vLoadPh, vLoadLL, iLine, iNeutral, loads, sSource, sLoad, sLineLoss, perPhaseZ, balanced, steps };
}
