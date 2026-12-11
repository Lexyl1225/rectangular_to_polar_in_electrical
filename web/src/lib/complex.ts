/**
 * Immutable complex-number arithmetic used by every calculator.
 * Angles are in radians internally; helpers convert to/from degrees for display.
 */
export class Complex {
  readonly re: number;
  readonly im: number;

  constructor(re: number, im = 0) {
    this.re = re;
    this.im = im;
  }

  static readonly ZERO = new Complex(0, 0);
  static readonly ONE = new Complex(1, 0);
  static readonly J = new Complex(0, 1);

  static polar(mag: number, angleRad: number): Complex {
    return new Complex(mag * Math.cos(angleRad), mag * Math.sin(angleRad));
  }

  static polarDeg(mag: number, angleDeg: number): Complex {
    return Complex.polar(mag, (angleDeg * Math.PI) / 180);
  }

  static from(v: Complex | number): Complex {
    return typeof v === 'number' ? new Complex(v, 0) : v;
  }

  add(o: Complex | number): Complex {
    const b = Complex.from(o);
    return new Complex(this.re + b.re, this.im + b.im);
  }

  sub(o: Complex | number): Complex {
    const b = Complex.from(o);
    return new Complex(this.re - b.re, this.im - b.im);
  }

  mul(o: Complex | number): Complex {
    const b = Complex.from(o);
    return new Complex(this.re * b.re - this.im * b.im, this.re * b.im + this.im * b.re);
  }

  div(o: Complex | number): Complex {
    const b = Complex.from(o);
    const d = b.re * b.re + b.im * b.im;
    if (d === 0) throw new RangeError('Division by zero (complex)');
    return new Complex((this.re * b.re + this.im * b.im) / d, (this.im * b.re - this.re * b.im) / d);
  }

  scale(k: number): Complex {
    return new Complex(this.re * k, this.im * k);
  }

  neg(): Complex {
    return new Complex(-this.re, -this.im);
  }

  conj(): Complex {
    return new Complex(this.re, -this.im);
  }

  inv(): Complex {
    return Complex.ONE.div(this);
  }

  abs(): number {
    return Math.hypot(this.re, this.im);
  }

  arg(): number {
    return Math.atan2(this.im, this.re);
  }

  argDeg(): number {
    return (this.arg() * 180) / Math.PI;
  }

  sqrt(): Complex {
    const r = Math.sqrt(this.abs());
    return Complex.polar(r, this.arg() / 2);
  }

  exp(): Complex {
    return Complex.polar(Math.exp(this.re), this.im);
  }

  cosh(): Complex {
    // cosh(a+jb) = cosh a cos b + j sinh a sin b
    return new Complex(Math.cosh(this.re) * Math.cos(this.im), Math.sinh(this.re) * Math.sin(this.im));
  }

  sinh(): Complex {
    // sinh(a+jb) = sinh a cos b + j cosh a sin b
    return new Complex(Math.sinh(this.re) * Math.cos(this.im), Math.cosh(this.re) * Math.sin(this.im));
  }

  tanh(): Complex {
    return this.sinh().div(this.cosh());
  }

  isFinite(): boolean {
    return Number.isFinite(this.re) && Number.isFinite(this.im);
  }

  isZero(eps = 1e-15): boolean {
    return this.abs() <= eps;
  }

  equals(o: Complex, eps = 1e-9): boolean {
    return this.sub(o).abs() <= eps * Math.max(1, this.abs(), o.abs());
  }
}

export const C = (re: number, im = 0) => new Complex(re, im);

/** The 120° rotation operator a = 1∠120°. */
export const OP_A = Complex.polarDeg(1, 120);

export function sum(list: Complex[]): Complex {
  return list.reduce((acc, z) => acc.add(z), Complex.ZERO);
}

/** Series combination. */
export function series(...zs: Complex[]): Complex {
  return sum(zs);
}

/** Parallel combination: 1 / Σ(1/Zi). A zero-impedance branch shorts the group. */
export function parallel(...zs: Complex[]): Complex {
  if (zs.some((z) => z.isZero())) return Complex.ZERO;
  const y = zs.reduce((acc, z) => acc.add(z.inv()), Complex.ZERO);
  if (y.isZero()) return new Complex(Infinity, 0);
  return y.inv();
}

/**
 * Solve the complex linear system A·x = b by Gaussian elimination with partial pivoting.
 * Throws if the matrix is (numerically) singular.
 */
export function solveLinear(A: Complex[][], b: Complex[]): Complex[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  const scaleRef = Math.max(1e-300, ...A.flat().map((z) => z.abs()));
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (M[r][col].abs() > M[piv][col].abs()) piv = r;
    if (M[piv][col].abs() < 1e-14 * scaleRef) throw new RangeError('Singular network matrix – check for floating nodes or open circuits');
    [M[col], M[piv]] = [M[piv], M[col]];
    for (let r = col + 1; r < n; r++) {
      const f = M[r][col].div(M[col][col]);
      if (f.isZero(0)) continue;
      for (let c = col; c <= n; c++) M[r][c] = M[r][c].sub(f.mul(M[col][c]));
    }
  }
  const x: Complex[] = new Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let c = r + 1; c < n; c++) s = s.sub(M[r][c].mul(x[c]));
    x[r] = s.div(M[r][r]);
  }
  return x;
}
