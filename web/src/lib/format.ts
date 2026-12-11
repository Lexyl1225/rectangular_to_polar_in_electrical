import { Complex } from './complex';

const PREFIXES: [number, string][] = [
  [1e12, 'T'],
  [1e9, 'G'],
  [1e6, 'M'],
  [1e3, 'k'],
  [1, ''],
  [1e-3, 'm'],
  [1e-6, 'µ'],
  [1e-9, 'n'],
  [1e-12, 'p'],
];

/** Round to `sig` significant figures and strip float noise. */
export function sig(x: number, digits = 4): string {
  if (!Number.isFinite(x)) return x > 0 ? '∞' : x < 0 ? '−∞' : '—';
  if (x === 0) return '0';
  const abs = Math.abs(x);
  if (abs >= 1e-4 && abs < 1e7) {
    const decimals = Math.max(0, digits - 1 - Math.floor(Math.log10(abs)));
    return cleanNeg(x.toFixed(Math.min(decimals, 10)));
  }
  return cleanNeg(x.toExponential(digits - 1));
}

function cleanNeg(s: string): string {
  return /^-0(\.0*)?$/.test(s) ? s.slice(1) : s.replace('-', '−');
}

/** Engineering notation with SI prefix, e.g. 12 345 V → "12.35 kV". */
export function eng(x: number, unit = '', digits = 4): string {
  if (!Number.isFinite(x)) return `${sig(x)} ${unit}`.trim();
  if (x === 0) return `0 ${unit}`.trim();
  const abs = Math.abs(x);
  const unitAllowsPrefix = unit !== '' && unit !== '%' && unit !== '°' && unit !== 'pu';
  if (!unitAllowsPrefix) return `${sig(x, digits)} ${unit}`.trim();
  for (const [f, p] of PREFIXES) {
    if (abs >= f * 0.99995) return `${sig(x / f, digits)} ${p}${unit}`;
  }
  return `${sig(x / 1e-12, digits)} p${unit}`;
}

export function deg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function rect(z: Complex, unit = '', digits = 4): string {
  const re = sig(z.re, digits);
  const imAbs = sig(Math.abs(z.im), digits);
  const sign = z.im < 0 ? '−' : '+';
  return `${re} ${sign} j${imAbs}${unit ? ' ' + unit : ''}`;
}

export function polar(z: Complex, unit = '', digits = 4): string {
  return `${sig(z.abs(), digits)} ∠ ${sig(z.argDeg(), digits)}°${unit ? ' ' + unit : ''}`;
}

/** Polar with engineering prefix on the magnitude. */
export function polarEng(z: Complex, unit = '', digits = 4): string {
  return `${eng(z.abs(), unit, digits)} ∠ ${sig(z.argDeg(), digits)}°`;
}

export function both(z: Complex, unit = '', digits = 4): string {
  return `${rect(z, '', digits)}  =  ${polar(z, unit, digits)}`;
}

const NUM = String.raw`[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?`;

/**
 * Parse a complex number typed by a user. Accepted forms:
 *   3+j4 · 3 + 4j · 3-j4 · -j4 · j · 4i · 12 · 5∠53.13 · 5<53.13 · 5@53.13 · 5∠0.927rad
 * Returns null when the text cannot be read.
 */
export function parseComplex(text: string): Complex | null {
  if (text == null) return null;
  let s = text.trim().replace(/\s+/g, '').replace(/[−–]/g, '-').replace(/,/g, '.');
  if (s === '') return null;

  // Polar: mag ∠ angle (deg by default, optional "rad" or "°")
  const pol = s.match(new RegExp(`^(${NUM})(?:∠|<|@|ang)(${NUM})(°|deg|rad)?$`, 'i'));
  if (pol) {
    const mag = parseFloat(pol[1]);
    const ang = parseFloat(pol[2]);
    return (pol[3] ?? '').toLowerCase() === 'rad' ? Complex.polar(mag, ang) : Complex.polarDeg(mag, ang);
  }

  s = s.replace(/i/gi, 'j');
  // Pure real
  if (new RegExp(`^${NUM}$`).test(s)) return new Complex(parseFloat(s), 0);

  // Pure imaginary: j4, -j4, 4j, -4j, j, -j
  let m = s.match(new RegExp(`^([+-]?)j(${NUM.replace('[+-]?', '')})?$`));
  if (m) return new Complex(0, (m[1] === '-' ? -1 : 1) * (m[2] ? parseFloat(m[2]) : 1));
  m = s.match(new RegExp(`^(${NUM})j$`));
  if (m) return new Complex(0, parseFloat(m[1]));

  // Rectangular: a ± jb  or  a ± bj
  m = s.match(new RegExp(`^(${NUM})([+-])j(${NUM.replace('[+-]?', '')})?$`));
  if (m) return new Complex(parseFloat(m[1]), (m[2] === '-' ? -1 : 1) * (m[3] ? parseFloat(m[3]) : 1));
  m = s.match(new RegExp(`^(${NUM})([+-])(${NUM.replace('[+-]?', '')})j$`));
  if (m) return new Complex(parseFloat(m[1]), (m[2] === '-' ? -1 : 1) * parseFloat(m[3]));
  // Imag first: j4 + 3
  m = s.match(new RegExp(`^([+-]?)j(${NUM.replace('[+-]?', '')})([+-]${NUM.replace('[+-]?', '')})$`));
  if (m) return new Complex(parseFloat(m[3]), (m[1] === '-' ? -1 : 1) * parseFloat(m[2]));
  return null;
}

export function parseNumber(text: string): number | null {
  const s = String(text ?? '').trim().replace(/[−–]/g, '-').replace(/,/g, '.');
  if (s === '' || !new RegExp(`^${NUM}$`).test(s)) return null;
  const v = parseFloat(s);
  return Number.isFinite(v) ? v : null;
}
