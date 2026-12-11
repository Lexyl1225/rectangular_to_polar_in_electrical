import { Complex, solveLinear } from './complex';

/**
 * Modified Nodal Analysis for linear phasor (or DC) networks.
 * Node 0 is the reference. Impedance branches and ideal voltage sources are supported.
 */
export type ZBranch = { id: string; n1: number; n2: number; z: Complex };
export type VSource = { id: string; plus: number; minus: number; v: Complex };

export type MnaResult = {
  /** Node voltages, index = node number (node 0 = 0). */
  v: Complex[];
  /** Branch currents flowing n1 → n2 through each impedance. */
  i: Record<string, Complex>;
  /** Current delivered by each voltage source out of its + terminal into the network. */
  isrc: Record<string, Complex>;
};

export function solveMna(nodeCount: number, branches: ZBranch[], sources: VSource[]): MnaResult {
  const N = nodeCount - 1; // unknown node voltages
  const M = sources.length;
  const size = N + M;
  const A: Complex[][] = Array.from({ length: size }, () => Array.from({ length: size }, () => Complex.ZERO));
  const b: Complex[] = Array.from({ length: size }, () => Complex.ZERO);
  const idx = (n: number) => n - 1;

  for (const br of branches) {
    if (!br.z.isFinite()) continue; // open circuit
    if (br.z.isZero(1e-12)) throw new RangeError(`Branch ${br.id} has zero impedance; merge its nodes or give it a small value`);
    const y = br.z.inv();
    if (br.n1 > 0) A[idx(br.n1)][idx(br.n1)] = A[idx(br.n1)][idx(br.n1)].add(y);
    if (br.n2 > 0) A[idx(br.n2)][idx(br.n2)] = A[idx(br.n2)][idx(br.n2)].add(y);
    if (br.n1 > 0 && br.n2 > 0) {
      A[idx(br.n1)][idx(br.n2)] = A[idx(br.n1)][idx(br.n2)].sub(y);
      A[idx(br.n2)][idx(br.n1)] = A[idx(br.n2)][idx(br.n1)].sub(y);
    }
  }
  sources.forEach((s, k) => {
    const r = N + k;
    // KCL: source current (flowing out of + into the network) leaves the node, i.e. enters the equation with −1
    if (s.plus > 0) { A[idx(s.plus)][r] = A[idx(s.plus)][r].add(Complex.ONE); A[r][idx(s.plus)] = Complex.ONE; }
    if (s.minus > 0) { A[idx(s.minus)][r] = A[idx(s.minus)][r].sub(Complex.ONE); A[r][idx(s.minus)] = new Complex(-1, 0); }
    b[r] = s.v;
  });

  const x = solveLinear(A, b);
  const v = [Complex.ZERO, ...x.slice(0, N)];
  const i: Record<string, Complex> = {};
  for (const br of branches) {
    i[br.id] = br.z.isFinite() ? v[br.n1].sub(v[br.n2]).div(br.z) : Complex.ZERO;
  }
  const isrc: Record<string, Complex> = {};
  // The MNA unknown is the current entering the + terminal from the network; flip it so it is the delivered current.
  sources.forEach((s, k) => { isrc[s.id] = x[N + k].neg(); });
  return { v, i, isrc };
}
