import { describe, expect, it } from 'vitest';
import { C, Complex } from './complex';
import { deltaToWye, wyeToDelta, terminalResistance } from './deltaWye';
import { evaluateImpedance } from './expression';
import { parseComplex } from './format';
import { solveBridge } from './bridge';
import { solveThreePhase } from './threePhase';
import { simulateTransient, terminalR } from './transient';
import { det, lineAbcd, lineConstants, solveTransmissionLine, type LineParams } from './tline';

const close = (a: number, b: number, rel = 1e-6) => expect(Math.abs(a - b)).toBeLessThanOrEqual(rel * Math.max(1, Math.abs(b)));
const closeC = (a: Complex, b: Complex, rel = 1e-6) => expect(a.sub(b).abs()).toBeLessThanOrEqual(rel * Math.max(1, b.abs()));

describe('parsing', () => {
  it('reads rectangular and polar forms', () => {
    closeC(parseComplex('3+j4')!, C(3, 4));
    closeC(parseComplex('3 - 4j')!, C(3, -4));
    closeC(parseComplex('-j2.5')!, C(0, -2.5));
    closeC(parseComplex('j')!, C(0, 1));
    closeC(parseComplex('12')!, C(12, 0));
    closeC(parseComplex('5∠53.1301024')!, C(3, 4), 1e-8);
    closeC(parseComplex('5<-90')!, C(0, -5), 1e-12);
    closeC(parseComplex('1e3+j2e2')!, C(1000, 200));
    expect(parseComplex('abc')).toBeNull();
    expect(parseComplex('3+j4+')).toBeNull();
  });
});

describe('Δ ↔ Y', () => {
  it('balanced: ZY = ZΔ/3', () => {
    const y = deltaToWye({ ab: C(9, 12), bc: C(9, 12), ca: C(9, 12) });
    closeC(y.a, C(3, 4));
    closeC(y.c, C(3, 4));
  });
  it('unbalanced resistive textbook values', () => {
    const y = deltaToWye({ ab: C(10), bc: C(20), ca: C(30) });
    closeC(y.a, C(5));
    closeC(y.b, C(10 / 3));
    closeC(y.c, C(10));
  });
  it('round-trips complex unbalanced networks and preserves terminal impedances', () => {
    const d = { ab: C(3, 4), bc: C(10, -6), ca: C(2, 8) };
    const y = deltaToWye(d);
    const back = wyeToDelta(y);
    closeC(back.ab, d.ab);
    closeC(back.bc, d.bc);
    closeC(back.ca, d.ca);
    const t = terminalResistance(d);
    closeC(t.ab, y.a.add(y.b));
    closeC(t.bc, y.b.add(y.c));
    closeC(t.ca, y.c.add(y.a));
  });
});

describe('impedance expressions', () => {
  it('series / parallel / elements', () => {
    closeC(evaluateImpedance('3+j4', 0), C(3, 4));
    closeC(evaluateImpedance('10 || 10', 0), C(5));
    closeC(evaluateImpedance('(3+j4) || (3-j4)', 0), C(25 / 6));
    const w = 2 * Math.PI * 50;
    closeC(evaluateImpedance('R(10) + L(100m)', w), C(10, w * 0.1));
    closeC(evaluateImpedance('C(100u)', w), C(0, -1 / (w * 100e-6)));
    // DC: capacitor open, inductor short
    closeC(evaluateImpedance('10 + (C(1u) || 5)', 0), C(15));
    closeC(evaluateImpedance('L(1) || 5', 0), C(0));
    closeC(evaluateImpedance('D2Y(10;20;30;a)', 0), C(5));
    closeC(evaluateImpedance('5∠-90', 0), C(0, -5), 1e-12);
    expect(() => evaluateImpedance('3 + ', 0)).toThrow();
  });
});

describe('bridge network', () => {
  it('balanced bridge carries no current in Z3', () => {
    const r = solveBridge({ z1: C(10), z2: C(20), z3: C(7), z4: C(30), z5: C(60), zs: C(0), v: C(12) });
    expect(r.balanced).toBe(true);
    close(r.branch.z3.i.abs(), 0, 1e-9);
    closeC(r.zeq, C((40 * 80) / 120));
  });
  it('Δ–Y reduction agrees with nodal analysis', () => {
    const inp = { z1: C(5, 2), z2: C(8, -3), z3: C(4, 6), z4: C(10), z5: C(2, 1), zs: C(0.5, 0.2), v: C(100) };
    const r = solveBridge(inp);
    closeC(inp.v.div(r.i), r.zin, 1e-9);
    // KCL at node C: I1 = I3 + I4
    closeC(r.branch.z1.i, r.branch.z3.i.add(r.branch.z4.i), 1e-9);
  });
});

describe('three-phase', () => {
  it('balanced Y and equivalent Δ give identical line currents', () => {
    const base = { vLL: 400 * Math.sqrt(3), sequence: 'ABC' as const, zLine: C(0), fourWire: false, zNeutral: C(0) };
    const y = solveThreePhase({ ...base, loads: [{ name: 'Y', connection: 'Y', z: [C(8, 6), C(8, 6), C(8, 6)] }] });
    const d = solveThreePhase({ ...base, loads: [{ name: 'D', connection: 'D', z: [C(24, 18), C(24, 18), C(24, 18)] }] });
    close(y.iLine[0].abs(), 40);
    closeC(y.iLine[0], d.iLine[0]);
    closeC(y.sSource, C(3 * 40 * 40 * 8, 3 * 40 * 40 * 6));
  });
  it('4-wire solid neutral: each phase is independent', () => {
    const r = solveThreePhase({ vLL: 400 * Math.sqrt(3), sequence: 'ABC', zLine: C(0), fourWire: true, zNeutral: C(0), loads: [{ name: 'U', connection: 'Y', z: [C(10), C(20), C(0, 40)] }] });
    closeC(r.iLine[0], Complex.polarDeg(40, 0));
    closeC(r.iLine[1], Complex.polarDeg(20, -120));
    closeC(r.iLine[2], Complex.polarDeg(10, 120 - 90));
    closeC(r.iNeutral, r.iLine[0].add(r.iLine[1]).add(r.iLine[2]));
  });
  it('3-wire: line currents sum to zero and power balances', () => {
    const r = solveThreePhase({ vLL: 480, sequence: 'ACB', zLine: C(0.2, 0.5), fourWire: false, zNeutral: C(0), loads: [{ name: 'A', connection: 'Y', z: [C(10), C(5, 5), C(3, -4)] }, { name: 'B', connection: 'D', z: [C(30, 10), C(20), C(15, 15)] }] });
    close(r.iNeutral.abs(), 0, 1e-9);
    const lossCalc = r.iLine.reduce((s, i) => s.add(C(0.2, 0.5).scale(i.abs() ** 2)), Complex.ZERO);
    closeC(r.sLineLoss, lossCalc, 1e-8);
  });
});

describe('transients', () => {
  it('RC step reaches 63.2 % at t = τ', () => {
    const R = 1e3, Cc = 1e-6;
    const r = simulateTransient({ topology: 'RC', R, L: 0, C: Cc, excitation: 'step', amplitude: 10, initialSource: 0, freq: 50, phaseDeg: 0, tEnd: 5e-3, points: 501 });
    const idx = 100; // t = 1 ms = τ
    close(r.wave.t[idx], 1e-3, 1e-9);
    close(r.wave.series[0].data[idx], 10 * (1 - Math.exp(-1)), 1e-6);
  });
  it('series RLC underdamped step current matches analytic solution', () => {
    const R = 10, L = 0.1, Cc = 100e-6, V = 10;
    const a = R / (2 * L), w0 = 1 / Math.sqrt(L * Cc), wd = Math.sqrt(w0 * w0 - a * a);
    const r = simulateTransient({ topology: 'RLC_SERIES', R, L, C: Cc, excitation: 'step', amplitude: V, initialSource: 0, freq: 50, phaseDeg: 0, tEnd: 0.05, points: 501 });
    expect(r.damping).toBe('underdamped');
    for (const k of [37, 120, 333, 500]) {
      const t = r.wave.t[k];
      close(r.wave.series[0].data[k], (V / (L * wd)) * Math.exp(-a * t) * Math.sin(wd * t), 1e-6);
    }
  });
  it('RL AC switching includes the DC offset term', () => {
    const R = 1, L = 10e-3, f = 50, Vm = 100, th = 0;
    const w = 2 * Math.PI * f, Z = Math.hypot(R, w * L), phi = Math.atan2(w * L, R), tau = L / R;
    const r = simulateTransient({ topology: 'RL', R, L, C: 0, excitation: 'ac', amplitude: Vm, initialSource: 0, freq: f, phaseDeg: th, tEnd: 0.1, points: 1001 });
    for (const k of [10, 250, 1000]) {
      const t = r.wave.t[k];
      close(r.wave.series[0].data[k], (Vm / Z) * (Math.sin(w * t + th - phi) - Math.sin(th - phi) * Math.exp(-t / tau)), 1e-6);
    }
  });
  it('terminal resistance of a Δ network', () => {
    close(terminalR('D', [10, 20, 30], 'ab').value, (10 * 50) / 60);
  });
});

describe('transmission line', () => {
  const p: LineParams = { freq: 60, length: 300e3, r: 0.035e-3, l: 0.9e-6, c: 12.5e-12, g: 0 };

  it('all models satisfy AD − BC = 1', () => {
    const k = lineConstants(p);
    for (const m of ['short', 'nominalPi', 'nominalT', 'long'] as const) closeC(det(lineAbcd(m, k, p.length)), C(1), 1e-9);
  });

  it('long-line ABCD tends to nominal π for short lengths', () => {
    const q = { ...p, length: 10e3 };
    const k = lineConstants(q);
    const L = lineAbcd('long', k, q.length), P = lineAbcd('nominalPi', k, q.length);
    closeC(L.A, P.A, 1e-6);
    closeC(L.B, P.B, 1e-4);
  });

  it('lossless line at SIL has flat voltage profile and |VS| = |VR|', () => {
    const q = { ...p, r: 0 };
    const Zc = Math.sqrt(q.l / q.c);
    const vR = 345e3;
    const sil = (vR * vR) / Zc;
    const r = solveTransmissionLine({ line: q, model: 'long', vR, load: { kind: 'PQ', p: sil, q: 0 } });
    close(r.lineS.vLL, vR, 1e-9);
    close(r.sil, sil, 1e-12);
    for (const pt of r.profile) close(pt.v, vR, 1e-9);
    close(r.efficiency, 100, 1e-9);
  });

  it('short line: hand calculation', () => {
    // Z = 0.035·80 + j·ωL·80 km
    const q = { ...p, length: 80e3, c: 0 };
    const r = solveTransmissionLine({ line: q, model: 'short', vR: 132e3, load: { kind: 'Ppf', p: 50e6, pf: 0.8, lagging: true } });
    const Z = C(0.035 * 80, 2 * Math.PI * 60 * 0.9e-3 * 80);
    const vr = C(132e3 / Math.sqrt(3));
    const ir = Complex.polar(50e6 / 0.8 / 3 / vr.re, -Math.acos(0.8));
    const vs = vr.add(Z.mul(ir));
    closeC(r.lineS.vPh, vs, 1e-9);
    close(r.regulation, (100 * (vs.abs() - vr.abs())) / vr.abs(), 1e-9);
    close(r.efficiency, (100 * 50e6) / (50e6 + 3 * ir.abs() ** 2 * Z.re), 1e-9);
  });

  it('Δ–Y transformers shift phase by 30° and scale by turns ratio', () => {
    const xf = { enabled: true, mva: 200, kvHV: 345, kvLV: 20, hv: 'Y' as const, lv: 'D' as const, zPct: 0.000001, xr: 10 };
    const q = { ...p, length: 1, r: 0, l: 1e-12, c: 0 };
    const r = solveTransmissionLine({ line: q, model: 'short', vR: 20e3, load: { kind: 'PQ', p: 1e3, q: 0 }, recvXfmr: xf });
    close(r.lineR.vLL, 345e3, 1e-6);
    close(r.lineR.vPh.argDeg(), 30, 1e-6);
    // power is conserved through ideal transformer
    close(r.lineR.s3.re, 1e3, 1e-6);
  });

  it('Δ-connected impedance load equals its Y equivalent', () => {
    const a = solveTransmissionLine({ line: p, model: 'long', vR: 345e3, load: { kind: 'Z', z: C(900, 300), connection: 'D' } });
    const b = solveTransmissionLine({ line: p, model: 'long', vR: 345e3, load: { kind: 'Z', z: C(300, 100), connection: 'Y' } });
    closeC(a.lineS.vPh, b.lineS.vPh, 1e-12);
  });
});
