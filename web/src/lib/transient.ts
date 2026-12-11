import { sig, eng } from './format';
import type { Step } from './report';

export type TopologyKind = 'RC' | 'RL' | 'RLC_SERIES' | 'RLC_PARALLEL';
export type ExcitationKind = 'step' | 'impulse' | 'ac' | 'switchoff';

export type TransientInput = {
  topology: TopologyKind;
  R: number; // Ω
  L: number; // H
  C: number; // F
  excitation: ExcitationKind;
  /** step: final source value; impulse: impulse strength (V·s or A·s); ac: peak; switchoff: pre-switch DC value */
  amplitude: number;
  /** step: source value before t = 0 (circuit is at DC steady state with it) */
  initialSource: number;
  freq: number; // Hz for AC
  /** AC switching angle θ in degrees: v(t) = Vm·sin(ωt + θ) */
  phaseDeg: number;
  tEnd?: number; // s; automatic when omitted
  points?: number;
};

export type Waveform = { t: number[]; series: { key: string; label: string; unit: 'V' | 'A'; data: number[] }[] };

export type TransientResult = {
  wave: Waveform;
  params: { label: string; value: string }[];
  damping?: 'overdamped' | 'critically damped' | 'underdamped' | 'undamped';
  steps: Step[];
  tEnd: number;
  notes: string[];
};

function validate(inp: TransientInput) {
  const need = (cond: boolean, msg: string) => { if (!cond) throw new RangeError(msg); };
  need(Number.isFinite(inp.amplitude), 'Source amplitude must be a number');
  if (inp.topology !== 'RLC_PARALLEL' || inp.R !== Infinity) need(inp.R > 0, 'R must be greater than 0');
  if (inp.topology !== 'RC') need(inp.L > 0, 'L must be greater than 0');
  if (inp.topology !== 'RL') need(inp.C > 0, 'C must be greater than 0');
  if (inp.excitation === 'ac') need(inp.freq > 0, 'AC frequency must be greater than 0');
}

/** Characteristic time scales used to choose the plot window and the integration step. */
function timeScales(inp: TransientInput) {
  const { R, L, C, topology } = inp;
  if (topology === 'RC') return { fast: R * C, slow: R * C };
  if (topology === 'RL') return { fast: L / R, slow: L / R };
  const w0 = 1 / Math.sqrt(L * C);
  const alpha = topology === 'RLC_SERIES' ? R / (2 * L) : 1 / (2 * R * C);
  if (alpha > w0) {
    const d = Math.sqrt(alpha * alpha - w0 * w0);
    const s1 = alpha - d; // slow root magnitude
    const s2 = alpha + d;
    return { fast: Math.min(1 / s2, 1 / w0), slow: 1 / s1 };
  }
  const period = (2 * Math.PI) / Math.sqrt(Math.max(w0 * w0 - alpha * alpha, 1e-30));
  return { fast: Math.min(1 / w0, period / 20), slow: Math.min(alpha > 0 ? 1 / alpha : Infinity, 4 * period), period };
}

export function simulateTransient(inp: TransientInput): TransientResult {
  validate(inp);
  const { R, L, C, topology, excitation, amplitude: A } = inp;
  const omega = 2 * Math.PI * inp.freq;
  const theta = (inp.phaseDeg * Math.PI) / 180;
  const ts = timeScales(inp);
  let tEnd = inp.tEnd && inp.tEnd > 0 ? inp.tEnd : 5 * ts.slow;
  if (!inp.tEnd && excitation === 'ac') tEnd = Math.max(Math.min(tEnd, 40 / inp.freq), 5 / inp.freq);
  if (!Number.isFinite(tEnd) || tEnd <= 0) tEnd = 10 * ts.fast;
  const N = inp.points ?? 1200;

  // Source as a function of time for t > 0.
  const src = (t: number): number => {
    if (excitation === 'step') return A;
    if (excitation === 'ac') return A * Math.sin(omega * t + theta);
    return 0; // impulse (handled as initial condition) and switch-off
  };
  const preDC = excitation === 'step' ? inp.initialSource : excitation === 'switchoff' ? A : 0;

  // State vector x and derivative f(t, x). Initial conditions from DC steady state with preDC
  // and, for impulses, the jump the impulse produces at t = 0+.
  let x: number[];
  let f: (t: number, x: number[]) => number[];
  let outputs: (t: number, x: number[]) => number[];
  let labels: { key: string; label: string; unit: 'V' | 'A' }[];
  const notes: string[] = [];

  switch (topology) {
    case 'RC': {
      // state vC ; RC dvC/dt = vs − vC
      x = [preDC];
      if (excitation === 'impulse') { x = [A / (R * C)]; notes.push(`An impulse of ${sig(A)} V·s gives vC(0⁺) = λ/(RC) = ${eng(A / (R * C), 'V')}; the current also contains an impulse (λ/R)·δ(t), not drawn.`); }
      f = (t, s) => [(src(t) - s[0]) / (R * C)];
      outputs = (t, s) => { const i = (src(t) - s[0]) / R; return [s[0], i, i * R]; };
      labels = [{ key: 'vC', label: 'vC(t)', unit: 'V' }, { key: 'i', label: 'i(t)', unit: 'A' }, { key: 'vR', label: 'vR(t)', unit: 'V' }];
      break;
    }
    case 'RL': {
      // state i ; L di/dt = vs − R i
      x = [preDC / R];
      if (excitation === 'impulse') { x = [A / L]; notes.push(`An impulse of ${sig(A)} V·s gives i(0⁺) = λ/L = ${eng(A / L, 'A')}; vL also contains an impulse λ·δ(t), not drawn.`); }
      f = (t, s) => [(src(t) - R * s[0]) / L];
      outputs = (t, s) => [s[0], R * s[0], src(t) - R * s[0]];
      labels = [{ key: 'i', label: 'i(t)', unit: 'A' }, { key: 'vR', label: 'vR(t)', unit: 'V' }, { key: 'vL', label: 'vL(t)', unit: 'V' }];
      break;
    }
    case 'RLC_SERIES': {
      // states [i, vC] ; L di/dt = vs − R i − vC ; C dvC/dt = i
      x = [0, preDC];
      if (excitation === 'impulse') { x = [A / L, 0]; notes.push(`An impulse of ${sig(A)} V·s gives i(0⁺) = λ/L = ${eng(A / L, 'A')}.`); }
      f = (t, s) => [(src(t) - R * s[0] - s[1]) / L, s[0] / C];
      outputs = (t, s) => [s[0], s[1], R * s[0], src(t) - R * s[0] - s[1]];
      labels = [{ key: 'i', label: 'i(t)', unit: 'A' }, { key: 'vC', label: 'vC(t)', unit: 'V' }, { key: 'vR', label: 'vR(t)', unit: 'V' }, { key: 'vL', label: 'vL(t)', unit: 'V' }];
      break;
    }
    case 'RLC_PARALLEL': {
      // Current source in parallel with R, L, C. states [v, iL] ; C dv/dt = is − v/R − iL ; L diL/dt = v
      x = [0, preDC];
      if (excitation === 'impulse') { x = [A / C, 0]; notes.push(`A current impulse of ${sig(A)} A·s gives v(0⁺) = Q/C = ${eng(A / C, 'V')}.`); }
      f = (t, s) => [(src(t) - s[0] / R - s[1]) / C, s[0] / L];
      outputs = (t, s) => [s[0], s[1], s[0] / R, src(t) - s[0] / R - s[1]];
      labels = [{ key: 'v', label: 'v(t)', unit: 'V' }, { key: 'iL', label: 'iL(t)', unit: 'A' }, { key: 'iR', label: 'iR(t)', unit: 'A' }, { key: 'iC', label: 'iC(t)', unit: 'A' }];
      break;
    }
  }

  // Classical RK4 with sub-steps small enough to resolve the fastest dynamics and the AC source.
  const dtOut = tEnd / (N - 1);
  let hMax = ts.fast / 40;
  if (excitation === 'ac') hMax = Math.min(hMax, 1 / (inp.freq * 200));
  const sub = Math.min(2000, Math.max(1, Math.ceil(dtOut / hMax)));
  const h = dtOut / sub;
  const t: number[] = [];
  const data: number[][] = labels.map(() => []);
  let tt = 0;
  const push = () => { t.push(tt); outputs(tt, x).forEach((v, k) => data[k].push(v)); };
  push();
  for (let n = 1; n < N; n++) {
    for (let k = 0; k < sub; k++) {
      const k1 = f(tt, x);
      const k2 = f(tt + h / 2, x.map((v, i) => v + (h / 2) * k1[i]));
      const k3 = f(tt + h / 2, x.map((v, i) => v + (h / 2) * k2[i]));
      const k4 = f(tt + h, x.map((v, i) => v + h * k3[i]));
      x = x.map((v, i) => v + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
      tt += h;
    }
    tt = n * dtOut; // remove accumulated rounding
    push();
  }

  // ----- parameters and step-by-step explanation -----
  const params: { label: string; value: string }[] = [];
  const steps: Step[] = [];
  let damping: TransientResult['damping'];
  if (topology === 'RC' || topology === 'RL') {
    const tau = topology === 'RC' ? R * C : L / R;
    params.push({ label: 'Time constant τ', value: eng(tau, 's') }, { label: '5τ (≈ steady state)', value: eng(5 * tau, 's') });
    steps.push({ title: 'Time constant', formula: topology === 'RC' ? 'τ = R·C' : 'τ = L / R', substitution: topology === 'RC' ? `τ = ${eng(R, 'Ω')} × ${eng(C, 'F')}` : `τ = ${eng(L, 'H')} / ${eng(R, 'Ω')}`, result: `τ = ${eng(tau, 's')}` });
    const xName = topology === 'RC' ? 'vC' : 'i';
    if (excitation === 'step' || excitation === 'switchoff') {
      const x0 = topology === 'RC' ? preDC : preDC / R;
      const xf = topology === 'RC' ? (excitation === 'step' ? A : 0) : (excitation === 'step' ? A / R : 0);
      const u = topology === 'RC' ? 'V' : 'A';
      steps.push({ title: 'Initial and final values', formula: `${xName}(0⁺) = ${xName}(0⁻) (continuity),  ${xName}(∞) from DC steady state`, result: `${xName}(0) = ${eng(x0, u)},  ${xName}(∞) = ${eng(xf, u)}` });
      steps.push({ title: 'Complete response', formula: `${xName}(t) = ${xName}(∞) + [${xName}(0) − ${xName}(∞)]·e^(−t/τ)`, substitution: `${xName}(t) = ${sig(xf)} + (${sig(x0 - xf)})·e^(−t/${sig(tau)})` });
    } else if (excitation === 'impulse') {
      steps.push({ title: 'Impulse response', formula: topology === 'RC' ? 'vC(t) = (λ/RC)·e^(−t/τ)' : 'i(t) = (λ/L)·e^(−t/τ)', note: 'The impulse instantly sets the energy-storage state; afterwards the source is zero and the circuit decays naturally.' });
    } else {
      const zMag = topology === 'RL' ? Math.hypot(R, omega * L) : Math.hypot(R, 1 / (omega * C));
      const phi = topology === 'RL' ? Math.atan2(omega * L, R) : -Math.atan2(1 / (omega * C), R);
      steps.push({ title: 'Steady-state (forced) response', formula: 'I = Vm/|Z|,  φ = ∠Z', substitution: `|Z| = ${eng(zMag, 'Ω')},  φ = ${sig((phi * 180) / Math.PI)}°`, result: `i_ss(t) = ${eng(A / zMag, 'A')}·sin(ωt + θ − φ)` });
      if (topology === 'RL') {
        const off = -(A / zMag) * Math.sin(theta - phi);
        steps.push({ title: 'DC offset (switching transient)', formula: 'i(t) = (Vm/|Z|)[sin(ωt+θ−φ) − sin(θ−φ)·e^(−t/τ)]', result: `DC offset at t=0⁺: ${eng(off, 'A')}  (zero when θ = φ; maximum when θ − φ = ±90°)` });
        notes.push(`Closing at θ = φ = ${sig((phi * 180) / Math.PI)}° gives no DC offset; θ = φ ± 90° gives the largest asymmetric (doubling) current.`);
      }
    }
  } else {
    const w0 = 1 / Math.sqrt(L * C);
    const alpha = topology === 'RLC_SERIES' ? R / (2 * L) : 1 / (2 * R * C);
    const zeta = alpha / w0;
    damping = zeta > 1 + 1e-9 ? 'overdamped' : Math.abs(zeta - 1) <= 1e-9 ? 'critically damped' : zeta === 0 ? 'undamped' : 'underdamped';
    params.push(
      { label: 'Neper frequency α', value: `${sig(alpha)} s⁻¹` },
      { label: 'Resonant frequency ω₀', value: `${sig(w0)} rad/s (${eng(w0 / (2 * Math.PI), 'Hz')})` },
      { label: 'Damping ratio ζ', value: sig(zeta) },
      { label: 'Response', value: damping },
    );
    steps.push({ title: 'Neper frequency', formula: topology === 'RLC_SERIES' ? 'α = R / (2L)' : 'α = 1 / (2RC)', result: `α = ${sig(alpha)} s⁻¹` });
    steps.push({ title: 'Undamped resonant frequency', formula: 'ω₀ = 1 / √(LC)', result: `ω₀ = ${sig(w0)} rad/s` });
    steps.push({ title: 'Characteristic equation', formula: 's² + 2αs + ω₀² = 0  →  s₁,₂ = −α ± √(α² − ω₀²)' });
    if (damping === 'overdamped') {
      const d = Math.sqrt(alpha * alpha - w0 * w0);
      steps.push({ title: 'Overdamped (α > ω₀)', result: `s₁ = ${sig(-alpha + d)} s⁻¹,  s₂ = ${sig(-alpha - d)} s⁻¹`, formula: 'x(t) = x(∞) + A₁e^(s₁t) + A₂e^(s₂t)' });
    } else if (damping === 'critically damped') {
      steps.push({ title: 'Critically damped (α = ω₀)', formula: 'x(t) = x(∞) + (A₁ + A₂t)e^(−αt)' });
    } else {
      const wd = Math.sqrt(w0 * w0 - alpha * alpha);
      params.push({ label: 'Damped frequency ωd', value: `${sig(wd)} rad/s (${eng(wd / (2 * Math.PI), 'Hz')})` });
      if (zeta > 0 && zeta < 1) params.push({ label: 'Percent overshoot', value: `${sig(100 * Math.exp((-zeta * Math.PI) / Math.sqrt(1 - zeta * zeta)))} %` });
      steps.push({ title: damping === 'undamped' ? 'Undamped (α = 0)' : 'Underdamped (α < ω₀)', formula: 'x(t) = x(∞) + e^(−αt)[B₁cos(ωd t) + B₂sin(ωd t)],  ωd = √(ω₀² − α²)', result: `ωd = ${sig(wd)} rad/s` });
    }
    if (topology === 'RLC_SERIES') params.push({ label: 'Quality factor Q', value: sig((1 / R) * Math.sqrt(L / C)) });
    else params.push({ label: 'Quality factor Q', value: sig(R * Math.sqrt(C / L)) });
  }
  steps.push({ title: 'Numerical solution', note: `State equations integrated with 4th-order Runge–Kutta (h = ${eng(h, 's')}, ${N} output points) from the initial conditions above.` });

  return {
    wave: { t, series: labels.map((l, k) => ({ ...l, data: data[k] })) },
    params,
    damping,
    steps,
    tEnd,
    notes,
  };
}

/** Resistance seen between two terminals of a Δ or Y resistor network (third terminal floating). */
export function terminalR(kind: 'D' | 'Y', r: [number, number, number], pair: 'ab' | 'bc' | 'ca'): { value: number; steps: Step[] } {
  const steps: Step[] = [];
  let ya: number, yb: number, yc: number;
  if (kind === 'D') {
    const [ab, bc, ca] = r;
    const s = ab + bc + ca;
    if (!(s > 0)) throw new RangeError('Δ resistances must sum to more than 0');
    ya = (ab * ca) / s; yb = (ab * bc) / s; yc = (bc * ca) / s;
    steps.push({ title: 'Δ → Y', formula: 'Ra = Rab·Rca/ΣR, Rb = Rab·Rbc/ΣR, Rc = Rbc·Rca/ΣR', result: `Ra = ${eng(ya, 'Ω')}, Rb = ${eng(yb, 'Ω')}, Rc = ${eng(yc, 'Ω')}` });
  } else {
    [ya, yb, yc] = r;
  }
  const legs = { a: ya, b: yb, c: yc } as const;
  const value = legs[pair[0] as 'a'] + legs[pair[1] as 'a'];
  steps.push({ title: `Resistance between ${pair[0]} and ${pair[1]} (third terminal open)`, formula: `R${pair} = R${pair[0]} + R${pair[1]}`, result: `R = ${eng(value, 'Ω')}` });
  return { value, steps };
}
