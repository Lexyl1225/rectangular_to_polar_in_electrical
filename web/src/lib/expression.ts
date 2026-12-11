import { Complex, parallel } from './complex';

/**
 * Impedance-network expression language.
 *
 *   series    a + b          (complex addition — so 3+j4 reads naturally)
 *   parallel  a || b         (also written a // b)
 *   grouping  ( … )
 *   literals  10   j5   -j4   5∠30
 *   elements  R(10)  L(20m)  C(100u)  Z(3+j4)      SI suffixes: p n u µ m k M G
 *   Δ/Y       Y(Za; Zb; Zc)  →  the Δ→Y-reduced bridge value is not an expression, but
 *             D2Y(Zab; Zbc; Zca; k)  returns the k-th (a|b|c) Y leg of a Δ, e.g. D2Y(10;20;30;a)
 *
 * Inductors and capacitors are evaluated at angular frequency ω. At DC (ω = 0) an
 * inductor is a short circuit and a capacitor an open circuit (handled as ∞ impedance).
 */

type Tok = { t: 'num' | 'id' | 'op' | 'lp' | 'rp' | 'semi'; v: string; pos: number };

const SI: Record<string, number> = { p: 1e-12, n: 1e-9, u: 1e-6, µ: 1e-6, m: 1e-3, k: 1e3, M: 1e6, G: 1e9 };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  const s = src.replace(/[−–]/g, '-');
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (s.startsWith('||', i) || s.startsWith('//', i)) { out.push({ t: 'op', v: '||', pos: i }); i += 2; continue; }
    if (ch === '+' || ch === '-' || ch === '∠' || ch === '@') { out.push({ t: 'op', v: ch === '@' ? '∠' : ch, pos: i }); i++; continue; }
    if (ch === '(') { out.push({ t: 'lp', v: ch, pos: i }); i++; continue; }
    if (ch === ')') { out.push({ t: 'rp', v: ch, pos: i }); i++; continue; }
    if (ch === ';' || ch === ',') { out.push({ t: 'semi', v: ch, pos: i }); i++; continue; }
    const num = s.slice(i).match(/^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?([pnuµmkMG](?![a-zA-Z(]))?/);
    if (num) {
      let v = parseFloat(num[1] + (num[2] ?? ''));
      if (num[3]) v *= SI[num[3]];
      out.push({ t: 'num', v: String(v), pos: i });
      i += num[0].length;
      continue;
    }
    if ((ch === 'j' || ch === 'i') && !/[A-Za-z]/.test(s[i + 1] ?? '')) { out.push({ t: 'id', v: 'j', pos: i }); i++; continue; }
    const id = s.slice(i).match(/^[A-Za-z][A-Za-z0-9]*/);
    if (id) { out.push({ t: 'id', v: id[0], pos: i }); i += id[0].length; continue; }
    throw new SyntaxError(`Unexpected character “${ch}” at position ${i + 1}`);
  }
  return out;
}

/** Impedance value that can be infinite (open circuit). */
export type Zv = Complex;
const OPEN = new Complex(Infinity, 0);
const isOpen = (z: Complex) => !Number.isFinite(z.re) || !Number.isFinite(z.im);

function addZ(a: Zv, b: Zv): Zv {
  if (isOpen(a) || isOpen(b)) return OPEN;
  return a.add(b);
}

function parZ(a: Zv, b: Zv): Zv {
  if (isOpen(a)) return b;
  if (isOpen(b)) return a;
  return parallel(a, b);
}

export function evaluateImpedance(src: string, omega: number): Complex {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const expect = (t: Tok['t'], v?: string) => {
    const k = toks[p];
    if (!k || k.t !== t || (v && k.v !== v)) throw new SyntaxError(`Expected ${v ?? t} ${k ? `at position ${k.pos + 1}` : 'at end'}`);
    p++;
    return k;
  };

  // parallel has lower precedence than series:  a + b || c  ≡  (a+b) || c
  function parseParallel(): Zv {
    let left = parseSeries();
    while (peek()?.t === 'op' && peek().v === '||') { p++; left = parZ(left, parseSeries()); }
    return left;
  }
  function parseSeries(): Zv {
    let left = parseUnary();
    while (peek()?.t === 'op' && (peek().v === '+' || peek().v === '-')) {
      const op = toks[p++].v;
      const right = parseUnary();
      left = op === '+' ? addZ(left, right) : addZ(left, right.neg());
    }
    return left;
  }
  function parseUnary(): Zv {
    if (peek()?.t === 'op' && peek().v === '-') { p++; return parseUnary().neg(); }
    if (peek()?.t === 'op' && peek().v === '+') { p++; return parseUnary(); }
    return parsePolar();
  }
  function parsePolar(): Zv {
    const base = parsePrimary();
    if (peek()?.t === 'op' && peek().v === '∠') {
      p++;
      let sign = 1;
      if (peek()?.t === 'op' && peek().v === '-') { sign = -1; p++; }
      const ang = parseFloat(expect('num').v) * sign;
      if (Math.abs(base.im) > 0) throw new SyntaxError('Polar magnitude must be real');
      return Complex.polarDeg(base.re, ang);
    }
    return base;
  }
  function args(): Zv[] {
    expect('lp');
    const list: Zv[] = [parseParallel()];
    while (peek()?.t === 'semi') { p++; list.push(parseParallel()); }
    expect('rp');
    return list;
  }
  function parsePrimary(): Zv {
    const k = peek();
    if (!k) throw new SyntaxError('Unexpected end of expression');
    if (k.t === 'num') {
      p++;
      const v = parseFloat(k.v);
      // implicit "4j" form
      if (peek()?.t === 'id' && (peek().v === 'j' || peek().v === 'i')) { p++; return new Complex(0, v); }
      return new Complex(v, 0);
    }
    if (k.t === 'lp') { p++; const v = parseParallel(); expect('rp'); return v; }
    if (k.t === 'id') {
      const name = k.v;
      // j / j4 / jfoo
      const jm = name.match(/^[ji]$/);
      if (jm) {
        p++;
        if (peek()?.t === 'num' || peek()?.t === 'lp') return Complex.J.mul(parsePrimary());
        return Complex.J;
      }
      p++;
      const upper = name.toUpperCase();
      if (upper === 'R' || upper === 'Z') {
        const [v] = args();
        return v;
      }
      if (upper === 'L') {
        const [v] = args();
        if (Math.abs(v.im) > 0 || v.re < 0) throw new RangeError('L(…) expects a positive real inductance');
        return new Complex(0, omega * v.re);
      }
      if (upper === 'C') {
        const [v] = args();
        if (Math.abs(v.im) > 0 || v.re <= 0) throw new RangeError('C(…) expects a positive real capacitance');
        if (omega === 0) return OPEN;
        return new Complex(0, -1 / (omega * v.re));
      }
      if (upper === 'D2Y') {
        expect('lp');
        const zs: Zv[] = [parseParallel()];
        expect('semi'); zs.push(parseParallel());
        expect('semi'); zs.push(parseParallel());
        expect('semi');
        const leg = expect('id').v.toLowerCase();
        expect('rp');
        const [ab, bc, ca] = zs;
        const s = ab.add(bc).add(ca);
        if (leg === 'a') return ab.mul(ca).div(s);
        if (leg === 'b') return ab.mul(bc).div(s);
        if (leg === 'c') return bc.mul(ca).div(s);
        throw new SyntaxError('D2Y leg must be a, b or c');
      }
      if (upper === 'Y2D') {
        expect('lp');
        const zs: Zv[] = [parseParallel()];
        expect('semi'); zs.push(parseParallel());
        expect('semi'); zs.push(parseParallel());
        expect('semi');
        const leg = expect('id').v.toLowerCase();
        expect('rp');
        const [a, b, c] = zs;
        const P = a.mul(b).add(b.mul(c)).add(c.mul(a));
        if (leg === 'ab') return P.div(c);
        if (leg === 'bc') return P.div(a);
        if (leg === 'ca') return P.div(b);
        throw new SyntaxError('Y2D side must be ab, bc or ca');
      }
      throw new SyntaxError(`Unknown element “${name}” — use R(), L(), C(), Z(), D2Y(), Y2D() or j`);
    }
    throw new SyntaxError(`Unexpected “${k.v}” at position ${k.pos + 1}`);
  }

  if (toks.length === 0) throw new SyntaxError('Empty expression');
  const v = parseParallel();
  if (p < toks.length) throw new SyntaxError(`Unexpected “${toks[p].v}” at position ${toks[p].pos + 1}`);
  return v;
}
