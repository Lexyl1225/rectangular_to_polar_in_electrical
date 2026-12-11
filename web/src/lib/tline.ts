import { Complex } from './complex';
import { both, eng, polarEng, sig } from './format';
import type { Step } from './report';

/* ---------------------------------------------------------------------------------------------
 * Two-port (ABCD) algebra
 * ------------------------------------------------------------------------------------------- */
export type ABCD = { A: Complex; B: Complex; C: Complex; D: Complex };

export const abcdIdentity = (): ABCD => ({ A: Complex.ONE, B: Complex.ZERO, C: Complex.ZERO, D: Complex.ONE });

/** Cascade: [x] · [y]  (x is nearer the sending end). */
export function cascade(x: ABCD, y: ABCD): ABCD {
  return {
    A: x.A.mul(y.A).add(x.B.mul(y.C)),
    B: x.A.mul(y.B).add(x.B.mul(y.D)),
    C: x.C.mul(y.A).add(x.D.mul(y.C)),
    D: x.C.mul(y.B).add(x.D.mul(y.D)),
  };
}

export const det = (m: ABCD) => m.A.mul(m.D).sub(m.B.mul(m.C));

export const seriesZ = (z: Complex): ABCD => ({ A: Complex.ONE, B: z, C: Complex.ZERO, D: Complex.ONE });

/* ---------------------------------------------------------------------------------------------
 * Line models
 * ------------------------------------------------------------------------------------------- */
export type LineModel = 'short' | 'nominalT' | 'nominalPi' | 'long';

export type LineParams = {
  freq: number; // Hz
  length: number; // m
  r: number; // Ω/m
  l: number; // H/m
  c: number; // F/m
  g: number; // S/m
};

export type LineConstants = {
  z: Complex; // series impedance per metre
  y: Complex; // shunt admittance per metre
  Z: Complex; // total series impedance
  Y: Complex; // total shunt admittance
  gamma: Complex; // propagation constant per metre
  Zc: Complex; // characteristic impedance
  ZcLossless: number; // √(L/C)
  wavelength: number; // m
  velocity: number; // m/s
};

export function lineConstants(p: LineParams): LineConstants {
  const w = 2 * Math.PI * p.freq;
  const z = new Complex(p.r, w * p.l);
  const y = new Complex(p.g, w * p.c);
  const gamma = z.mul(y).sqrt();
  const Zc = y.isZero(0) ? new Complex(Infinity, 0) : z.div(y).sqrt();
  const beta = gamma.im;
  return {
    z,
    y,
    Z: z.scale(p.length),
    Y: y.scale(p.length),
    gamma,
    Zc,
    ZcLossless: p.c > 0 ? Math.sqrt(p.l / p.c) : Infinity,
    wavelength: beta > 0 ? (2 * Math.PI) / beta : Infinity,
    velocity: beta > 0 ? w / beta : Infinity,
  };
}

export function autoModel(lengthM: number): LineModel {
  const km = lengthM / 1000;
  if (km < 80) return 'short';
  if (km <= 250) return 'nominalPi';
  return 'long';
}

export function lineAbcd(model: LineModel, k: LineConstants, length: number): ABCD {
  const { Z, Y } = k;
  const ZY = Z.mul(Y);
  switch (model) {
    case 'short':
      return { A: Complex.ONE, B: Z, C: Complex.ZERO, D: Complex.ONE };
    case 'nominalPi':
      return { A: Complex.ONE.add(ZY.scale(0.5)), B: Z, C: Y.mul(Complex.ONE.add(ZY.scale(0.25))), D: Complex.ONE.add(ZY.scale(0.5)) };
    case 'nominalT':
      return { A: Complex.ONE.add(ZY.scale(0.5)), B: Z.mul(Complex.ONE.add(ZY.scale(0.25))), C: Y, D: Complex.ONE.add(ZY.scale(0.5)) };
    case 'long': {
      const gl = k.gamma.scale(length);
      if (Y.isZero(0)) return { A: Complex.ONE, B: Z, C: Complex.ZERO, D: Complex.ONE };
      return { A: gl.cosh(), B: k.Zc.mul(gl.sinh()), C: gl.sinh().div(k.Zc), D: gl.cosh() };
    }
  }
}

export const MODEL_LABEL: Record<LineModel, string> = {
  short: 'Short line (series Z only)',
  nominalT: 'Medium line — nominal T',
  nominalPi: 'Medium line — nominal π',
  long: 'Long line — distributed parameters',
};

/* ---------------------------------------------------------------------------------------------
 * Terminal transformers (per-phase, referred to the HV / line side)
 * ------------------------------------------------------------------------------------------- */
export type Winding = 'Y' | 'D';
export type TransformerSpec = {
  enabled: boolean;
  mva: number; // rating, MVA
  kvHV: number; // line-line, line side
  kvLV: number; // line-line, generator / load side
  hv: Winding;
  lv: Winding;
  zPct: number; // leakage impedance, % on own base
  xr: number; // X/R ratio
};

export type TransformerModel = {
  zHV: Complex; // per-phase (Y-equivalent) series impedance, referred to HV
  zDeltaHV?: Complex; // the same impedance expressed as a Δ-winding branch impedance (= 3·ZY)
  ratio: number; // kvHV / kvLV
  shiftDeg: number; // HV leads LV by this angle (ANSI: +30° for Y-Δ and Δ-Y)
  steps: Step[];
};

export function transformerModel(t: TransformerSpec, label: string): TransformerModel {
  if (!(t.mva > 0 && t.kvHV > 0 && t.kvLV > 0)) throw new RangeError(`${label}: rating and voltages must be positive`);
  if (!(t.zPct >= 0)) throw new RangeError(`${label}: impedance must be ≥ 0 %`);
  const zBase = (t.kvHV * 1e3) ** 2 / (t.mva * 1e6);
  const zMag = (t.zPct / 100) * zBase;
  const ang = Math.atan(t.xr > 0 ? t.xr : 1e9);
  const zHV = Complex.polar(zMag, t.xr >= 0 ? ang : 0);
  const shiftDeg = t.hv === t.lv ? 0 : 30;
  const steps: Step[] = [
    { title: `${label}: base impedance (HV side)`, formula: 'Zbase = kV²HV / MVA', substitution: `Zbase = ${sig(t.kvHV)}² / ${sig(t.mva)}`, result: `Zbase = ${eng(zBase, 'Ω')}` },
    { title: `${label}: leakage impedance per phase (Y-equivalent)`, formula: 'ZT = (Z% / 100)·Zbase ∠ tan⁻¹(X/R)', result: `ZT = ${both(zHV, 'Ω')}` },
  ];
  let zDeltaHV: Complex | undefined;
  if (t.hv === 'D') {
    zDeltaHV = zHV.scale(3);
    steps.push({ title: `${label}: Δ winding ↔ per-phase Y equivalent`, formula: 'ZΔ-branch = 3·ZY  (ZY = ZΔ/3)', note: 'The HV winding is Δ-connected; analysis uses its Y equivalent so all quantities are line-to-neutral.', result: `ZΔ-branch = ${both(zDeltaHV, 'Ω')} ⇔ ZY = ${both(zHV, 'Ω')}` });
  }
  if (shiftDeg) steps.push({ title: `${label}: ${t.hv}–${t.lv} phase shift`, formula: 'ANSI C57.12: HV positive-sequence quantities lead LV by 30°', result: `VHV = (kVHV/kVLV)·VLV ∠+30°` });
  return { zHV, zDeltaHV, ratio: t.kvHV / t.kvLV, shiftDeg, steps };
}

/** Ideal transformer two-port with V_in = a·V_out, I_in = (1/a*)·I_out (a complex ratio). */
function idealXfmr(a: Complex): ABCD {
  return { A: a, B: Complex.ZERO, C: Complex.ZERO, D: a.conj().inv() };
}

/* ---------------------------------------------------------------------------------------------
 * Receiving-end → sending-end solution
 * ------------------------------------------------------------------------------------------- */
export type LoadSpec =
  | { kind: 'PQ'; p: number; q: number }
  | { kind: 'Ppf'; p: number; pf: number; lagging: boolean }
  | { kind: 'Spf'; s: number; pf: number; lagging: boolean }
  | { kind: 'Z'; z: Complex; connection: Winding };

export type TLineInput = {
  line: LineParams;
  model: LineModel | 'auto';
  vR: number; // line-line volts at the load bus (LV side of receiving transformer if fitted)
  load: LoadSpec;
  recvXfmr?: TransformerSpec;
  sendXfmr?: TransformerSpec;
  profilePoints?: number;
};

export type EndState = { vPh: Complex; vLL: number; i: Complex; s3: Complex; pf: number };

export type ProfilePoint = { x: number; v: number; i: number; angleV: number };

export type TLineResult = {
  model: LineModel;
  constants: LineConstants;
  lineAbcd: ABCD;
  overall: ABCD;
  equivPi: { Z: Complex; Y2: Complex };
  load: EndState; // at the load bus
  lineR: EndState; // receiving end of the line (HV)
  lineS: EndState; // sending end of the line (HV)
  source: EndState; // generator bus (LV of sending transformer, or = lineS)
  efficiency: number; // %
  regulation: number; // %
  vRNoLoad: number; // line-line at load bus when the load is removed (VS held)
  lineLoss: Complex; // 3φ
  totalLoss: Complex; // 3φ incl. transformers
  sil: number; // W (lossless √(L/C))
  silActual: number; // W using |Zc|
  ferrantiRise: number; // % rise of open-circuit receiving voltage over sending voltage (line only)
  chargingMvar: number; // 3φ line charging at rated (line receiving) voltage
  pMaxR: number; // max receiving-end power for present |VS| and |VR| (3φ, W)
  powerAngle: number; // deg, angle of VS w.r.t. VR (line only)
  circle: { center: Complex; radius: number; op: Complex }; // receiving-end power circle (3φ, W/var)
  profile: ProfilePoint[];
  transformers: { recv?: TransformerModel; send?: TransformerModel };
  steps: Step[];
  warnings: string[];
};

function endState(vPh: Complex, i: Complex): EndState {
  const s3 = vPh.mul(i.conj()).scale(3);
  const sm = s3.abs();
  return { vPh, vLL: vPh.abs() * Math.sqrt(3), i, s3, pf: sm > 0 ? s3.re / sm : 1 };
}

export function solveTransmissionLine(inp: TLineInput): TLineResult {
  const { line } = inp;
  const warnings: string[] = [];
  if (!(line.freq > 0)) throw new RangeError('Frequency must be greater than 0');
  if (!(line.length > 0)) throw new RangeError('Line length must be greater than 0');
  if (line.r < 0 || line.l <= 0 || line.c < 0 || line.g < 0) throw new RangeError('Line parameters: R, C, G must be ≥ 0 and L > 0');
  if (!(inp.vR > 0)) throw new RangeError('Receiving-end voltage must be greater than 0');

  const model = inp.model === 'auto' ? autoModel(line.length) : inp.model;
  const k = lineConstants(line);
  const T = lineAbcd(model, k, line.length);
  const steps: Step[] = [];
  const km = line.length / 1000;
  const w = 2 * Math.PI * line.freq;

  steps.push(
    { title: 'Series impedance per unit length', formula: 'z = r + jωL', result: `z = ${both(k.z.scale(1000), 'Ω/km')}` },
    { title: 'Shunt admittance per unit length', formula: 'y = g + jωC', result: `y = ${both(k.y.scale(1000), 'S/km')}` },
    { title: 'Total line impedance & admittance', formula: 'Z = z·ℓ,  Y = y·ℓ', substitution: `ℓ = ${sig(km)} km`, result: `Z = ${both(k.Z, 'Ω')};  Y = ${both(k.Y, 'S')}` },
  );
  if (k.y.abs() > 0) {
    steps.push(
      { title: 'Characteristic (surge) impedance', formula: 'Zc = √(z / y)', result: `Zc = ${both(k.Zc, 'Ω')}` },
      { title: 'Propagation constant', formula: 'γ = √(z·y) = α + jβ', result: `γ = ${sig(k.gamma.re * 1000)} Np/km + j${sig(k.gamma.im * 1000)} rad/km;  γℓ = ${both(k.gamma.scale(line.length))}` },
    );
  }

  const modelFormula: Record<LineModel, string> = {
    short: 'A = D = 1,  B = Z,  C = 0',
    nominalPi: 'A = D = 1 + ZY/2,  B = Z,  C = Y(1 + ZY/4)',
    nominalT: 'A = D = 1 + ZY/2,  B = Z(1 + ZY/4),  C = Y',
    long: 'A = D = cosh γℓ,  B = Zc·sinh γℓ,  C = sinh(γℓ) / Zc',
  };
  steps.push({
    title: `Line ABCD constants — ${MODEL_LABEL[model]}`,
    formula: modelFormula[model],
    result: `A = ${both(T.A)};  B = ${both(T.B, 'Ω')};  C = ${both(T.C, 'S')};  D = ${both(T.D)}`,
    note: `Check: AD − BC = ${both(det(T))} (must equal 1 for a passive reciprocal network)`,
  });
  if (inp.model === 'auto') steps.push({ title: 'Model selection', note: `ℓ = ${sig(km)} km → ${MODEL_LABEL[model]} (short < 80 km ≤ medium ≤ 250 km < long).` });
  if (model === 'short' && km > 80) warnings.push('Short-line model used beyond 80 km: line charging is neglected and results may be inaccurate.');
  if ((model === 'nominalPi' || model === 'nominalT') && km > 250) warnings.push('Nominal π/T model used beyond 250 km: prefer the distributed-parameter (long-line) model.');

  // --- transformers ---
  const recv = inp.recvXfmr?.enabled ? transformerModel(inp.recvXfmr, 'Receiving-end transformer') : undefined;
  const send = inp.sendXfmr?.enabled ? transformerModel(inp.sendXfmr, 'Sending-end transformer') : undefined;
  if (recv) steps.push(...recv.steps);
  if (send) steps.push(...send.steps);
  // Receiving transformer: line (HV, input) → load (LV, output): series Z on HV, then ideal ratio a = n∠φ
  const Trecv: ABCD = recv ? cascade(seriesZ(recv.zHV), idealXfmr(Complex.polarDeg(recv.ratio, recv.shiftDeg))) : abcdIdentity();
  // Sending transformer: generator (LV, input) → line (HV, output): ideal ratio a = (1/n)∠−φ, then series Z on HV
  const Tsend: ABCD = send ? cascade(idealXfmr(Complex.polarDeg(1 / send.ratio, -send.shiftDeg)), seriesZ(send.zHV)) : abcdIdentity();
  const overall = cascade(cascade(Tsend, T), Trecv);
  if (recv && inp.recvXfmr && Math.abs(inp.vR / 1e3 - inp.recvXfmr.kvLV) / inp.recvXfmr.kvLV > 0.15) {
    warnings.push(`Receiving-end voltage ${sig(inp.vR / 1e3)} kV is far from the transformer LV rating ${sig(inp.recvXfmr.kvLV)} kV — is the voltage entered on the correct side?`);
  }

  // --- receiving-end (load bus) conditions ---
  const vRph = new Complex(inp.vR / Math.sqrt(3), 0);
  let sR3: Complex;
  const ld = inp.load;
  if (ld.kind === 'PQ') sR3 = new Complex(ld.p, ld.q);
  else if (ld.kind === 'Ppf' || ld.kind === 'Spf') {
    if (!(ld.pf > 0 && ld.pf <= 1)) throw new RangeError('Power factor must be in (0, 1]');
    const sin = Math.sqrt(1 - ld.pf * ld.pf) * (ld.lagging ? 1 : -1);
    const S = ld.kind === 'Ppf' ? ld.p / ld.pf : ld.s;
    sR3 = new Complex(S * ld.pf, S * sin);
  } else {
    if (ld.z.isZero()) throw new RangeError('Load impedance cannot be zero');
    let zY = ld.z;
    if (ld.connection === 'D') {
      zY = ld.z.scale(1 / 3);
      steps.push({ title: 'Δ-connected load → per-phase Y equivalent', formula: 'ZY = ZΔ / 3', substitution: `ZY = (${both(ld.z, 'Ω')}) / 3`, result: `ZY = ${both(zY, 'Ω')}` });
    }
    const iz = vRph.div(zY);
    sR3 = vRph.mul(iz.conj()).scale(3);
  }
  const iR = sR3.scale(1 / 3).div(vRph).conj();
  const load = endState(vRph, iR);
  steps.push({
    title: 'Receiving-end (load bus) phase voltage and current',
    formula: 'VR = VLL/√3 ∠0°,  IR = (SR,3φ / 3VR)*',
    substitution: `SR = ${both(sR3.scale(1e-6), 'MVA')}`,
    result: `VR = ${polarEng(vRph, 'V')};  IR = ${polarEng(iR, 'A')}`,
  });

  // walk back through the receiving transformer to the line's receiving terminal
  const lineRv = Trecv.A.mul(vRph).add(Trecv.B.mul(iR));
  const lineRi = Trecv.C.mul(vRph).add(Trecv.D.mul(iR));
  const lineR = endState(lineRv, lineRi);
  if (recv) steps.push({ title: 'Refer load to the line side of the receiving transformer', formula: 'V = n∠φ·VR + ZT·I,  I = IR / (n∠−φ)', result: `V = ${polarEng(lineRv, 'V')} (${eng(lineR.vLL, 'V')} L-L);  I = ${polarEng(lineRi, 'A')}` });

  const lineSv = T.A.mul(lineRv).add(T.B.mul(lineRi));
  const lineSi = T.C.mul(lineRv).add(T.D.mul(lineRi));
  const lineS = endState(lineSv, lineSi);
  steps.push(
    { title: 'Sending-end voltage', formula: 'VS = A·VR + B·IR', substitution: `VS = (${polarEng(T.A)})(${polarEng(lineRv, 'V')}) + (${polarEng(T.B, 'Ω')})(${polarEng(lineRi, 'A')})`, result: `VS = ${polarEng(lineSv, 'V')} → ${eng(lineS.vLL, 'V')} line-to-line` },
    { title: 'Sending-end current', formula: 'IS = C·VR + D·IR', result: `IS = ${polarEng(lineSi, 'A')}` },
    { title: 'Sending-end power', formula: 'SS = 3·VS·IS*', result: `PS = ${eng(lineS.s3.re, 'W')},  QS = ${eng(lineS.s3.im, 'var')},  pf = ${sig(lineS.pf)} ${lineS.s3.im >= 0 ? 'lag' : 'lead'}` },
  );

  const srcV = Tsend.A.mul(lineSv).add(Tsend.B.mul(lineSi));
  const srcI = Tsend.C.mul(lineSv).add(Tsend.D.mul(lineSi));
  const source = endState(srcV, srcI);
  if (send) steps.push({ title: 'Generator bus (LV of sending transformer)', formula: 'V = (1/n)∠−φ·(VS + ZT·IS)', result: `V = ${polarEng(srcV, 'V')} (${eng(source.vLL, 'V')} L-L);  I = ${polarEng(srcI, 'A')}` });

  const efficiency = source.s3.re !== 0 ? (100 * load.s3.re) / source.s3.re : NaN;
  const vRNoLoad = (source.vPh.abs() / overall.A.abs()) * Math.sqrt(3);
  const regulation = (100 * (vRNoLoad - load.vLL)) / load.vLL;
  steps.push(
    { title: 'Transmission efficiency', formula: 'η = PR / PS × 100 %', substitution: `η = ${eng(load.s3.re, 'W')} / ${eng(source.s3.re, 'W')}`, result: `η = ${sig(efficiency)} %` },
    { title: 'Voltage regulation', formula: 'VR,NL = |VS| / |A| ;  VR% = (|VR,NL| − |VR,FL|) / |VR,FL| × 100', substitution: `VR,NL = ${eng(vRNoLoad, 'V')} (L-L), |A| = ${sig(overall.A.abs())}`, result: `Regulation = ${sig(regulation)} %` },
  );

  // --- line-only characteristics ---
  const vLineRated = lineR.vLL;
  const sil = (vLineRated * vLineRated) / k.ZcLossless;
  const silActual = Number.isFinite(k.Zc.abs()) ? (vLineRated * vLineRated) / k.Zc.abs() : 0;
  steps.push({ title: 'Surge impedance loading', formula: 'SIL = V²LL / √(L/C)', substitution: `√(L/C) = ${eng(k.ZcLossless, 'Ω')},  VLL = ${eng(vLineRated, 'V')}`, result: `SIL = ${eng(sil, 'W')};  load = ${sig((100 * lineR.s3.re) / sil)} % of SIL` });
  const ferrantiRise = (100 * (1 / T.A.abs() - 1));
  const chargingMvar = w * line.c * line.length * vLineRated * vLineRated;
  const beta = T.B.arg();
  const alphaA = T.A.arg();
  const vs = lineS.vLL;
  const vr = lineR.vLL;
  const pMaxR = (vs * vr) / T.B.abs() - (T.A.abs() * vr * vr * Math.cos(beta - alphaA)) / T.B.abs();
  const powerAngle = lineSv.argDeg() - lineRv.argDeg();
  // Receiving power circle (3φ, line-to-line magnitudes): SR = (VS·VR/|B|)∠(β−δ) − (|A|VR²/|B|)∠(β−α)
  const cMag = (T.A.abs() * vr * vr) / T.B.abs();
  const circle = { center: Complex.polar(cMag, beta - alphaA).neg(), radius: (vs * vr) / T.B.abs(), op: lineR.s3 };
  steps.push(
    { title: 'Ferranti effect (line open at receiving end)', formula: 'VR,open = VS / |A|', result: `Receiving voltage rises ${sig(ferrantiRise)} % above the sending voltage` },
    { title: 'Steady-state power limit', formula: 'PR,max = |VS||VR|/|B| − |A||VR|²·cos(β − α)/|B|', result: `PR,max = ${eng(pMaxR, 'W')} (present power angle δ = ${sig(powerAngle)}°)` },
  );

  // --- voltage & current profile along the line (x measured from the receiving end) ---
  const profile = buildProfile(model, k, line.length, lineRv, lineRi, inp.profilePoints ?? 161);

  const lineLoss = lineS.s3.sub(lineR.s3);
  const totalLoss = source.s3.sub(load.s3);
  if (Math.abs(det(T).sub(Complex.ONE).abs()) > 1e-6) warnings.push('AD − BC deviates from 1 — check line parameters.');
  if (lineR.s3.re > pMaxR) warnings.push('Receiving-end power exceeds the steady-state stability limit.');

  return {
    model,
    constants: k,
    lineAbcd: T,
    overall,
    equivPi: equivalentPi(k, line.length),
    load,
    lineR,
    lineS,
    source,
    efficiency,
    regulation,
    vRNoLoad,
    lineLoss,
    totalLoss,
    sil,
    silActual,
    ferrantiRise,
    chargingMvar,
    pMaxR,
    powerAngle,
    circle,
    profile,
    transformers: { recv, send },
    steps,
    warnings,
  };
}

/** Exact equivalent-π of the distributed line. */
export function equivalentPi(k: LineConstants, length: number): { Z: Complex; Y2: Complex } {
  if (k.y.isZero(0)) return { Z: k.Z, Y2: Complex.ZERO };
  const gl = k.gamma.scale(length);
  return { Z: k.Zc.mul(gl.sinh()), Y2: gl.scale(0.5).tanh().div(k.Zc) };
}

function buildProfile(model: LineModel, k: LineConstants, length: number, vR: Complex, iR: Complex, n: number): ProfilePoint[] {
  const pts: ProfilePoint[] = [];
  const push = (x: number, v: Complex, i: Complex) => pts.push({ x, v: v.abs() * Math.sqrt(3), i: i.abs(), angleV: v.argDeg() });
  if (model === 'long') {
    for (let s = 0; s < n; s++) {
      const x = (length * s) / (n - 1);
      const gx = k.gamma.scale(x);
      const v = vR.mul(gx.cosh()).add(k.Zc.mul(iR).mul(gx.sinh()));
      const i = vR.div(k.Zc).mul(gx.sinh()).add(iR.mul(gx.cosh()));
      push(x, v, i);
    }
    return pts;
  }
  if (model === 'short') {
    for (let s = 0; s < n; s++) {
      const x = (length * s) / (n - 1);
      push(x, vR.add(k.z.scale(x).mul(iR)), iR);
    }
    return pts;
  }
  if (model === 'nominalPi') {
    // shunt Y/2 at x = 0 and x = ℓ, series Z between
    const iSeries = iR.add(vR.mul(k.Y.scale(0.5)));
    push(0, vR, iR);
    for (let s = 0; s < n; s++) {
      const x = (length * s) / (n - 1);
      push(x, vR.add(k.z.scale(x).mul(iSeries)), iSeries);
    }
    const vS = vR.add(k.Z.mul(iSeries));
    push(length, vS, iSeries.add(vS.mul(k.Y.scale(0.5))));
    return pts;
  }
  // nominal T: Z/2 – shunt Y at midpoint – Z/2
  const half = Math.floor(n / 2);
  const vMid = vR.add(k.Z.scale(0.5).mul(iR));
  const iS = iR.add(vMid.mul(k.Y));
  for (let s = 0; s <= half; s++) {
    const x = (length / 2) * (s / half);
    push(x, vR.add(k.z.scale(x).mul(iR)), iR);
  }
  for (let s = 0; s <= half; s++) {
    const x = length / 2 + (length / 2) * (s / half);
    push(x, vMid.add(k.z.scale(x - length / 2).mul(iS)), iS);
  }
  return pts;
}
