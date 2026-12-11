import { useId, type ReactNode } from 'react';
import { Complex } from '../lib/complex';
import { parseComplex, parseNumber, polar, rect } from '../lib/format';
import { UNITS, unitFactor, type QtyInput, type UnitDef, type UnitKind } from '../lib/units';

/* ------------------------------------------------------------------ validation helpers */
export type NumRule = { min?: number; max?: number; gt?: number; lt?: number; integer?: boolean };

export function checkNumber(text: string, rule: NumRule = {}): { value: number | null; error?: string } {
  const v = parseNumber(text);
  if (v === null) return { value: null, error: text.trim() === '' ? 'Required' : 'Not a number' };
  if (rule.gt !== undefined && !(v > rule.gt)) return { value: null, error: `Must be greater than ${rule.gt}` };
  if (rule.min !== undefined && v < rule.min) return { value: null, error: `Must be ≥ ${rule.min}` };
  if (rule.lt !== undefined && !(v < rule.lt)) return { value: null, error: `Must be less than ${rule.lt}` };
  if (rule.max !== undefined && v > rule.max) return { value: null, error: `Must be ≤ ${rule.max}` };
  return { value: v };
}

/** Collects errors while reading inputs, so a calculator can show them together. */
export class Reader {
  errors: string[] = [];
  num(name: string, input: QtyInput, kind: UnitKind, rule: NumRule = {}): number {
    const r = checkNumber(input.text, rule);
    if (r.value === null) { this.errors.push(`${name}: ${r.error}`); return NaN; }
    return r.value * unitFactor(kind, input.unit);
  }
  plain(name: string, text: string, rule: NumRule = {}): number {
    const r = checkNumber(text, rule);
    if (r.value === null) { this.errors.push(`${name}: ${r.error}`); return NaN; }
    return r.value;
  }
  cx(name: string, input: QtyInput, kind: UnitKind = 'impedance', opts: { nonZero?: boolean } = {}): Complex {
    const z = parseComplex(input.text);
    if (!z) { this.errors.push(`${name}: ${input.text.trim() === '' ? 'Required' : 'Use a+jb or r∠θ'}`); return new Complex(NaN, NaN); }
    if (opts.nonZero && z.isZero()) { this.errors.push(`${name}: must not be zero`); return new Complex(NaN, NaN); }
    return z.scale(unitFactor(kind, input.unit));
  }
  get ok() { return this.errors.length === 0; }
}

/* ------------------------------------------------------------------ fields */
type FieldShell = { label: ReactNode; hint?: ReactNode; error?: string; children: ReactNode; id: string };
function Shell({ label, hint, error, children, id }: FieldShell) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {error ? <div className="err" role="alert">{error}</div> : hint ? <div className="hint">{hint}</div> : null}
    </div>
  );
}

export function QtyField(props: { label: ReactNode; value: QtyInput; kind: UnitKind; onChange: (v: QtyInput) => void; rule?: NumRule; hint?: ReactNode }) {
  const id = useId();
  const units = UNITS[props.kind] as UnitDef[];
  const res = checkNumber(props.value.text, props.rule);
  return (
    <Shell id={id} label={props.label} hint={props.hint} error={res.error}>
      <div className={'input-group' + (res.error ? ' invalid' : '')}>
        <input id={id} inputMode="decimal" value={props.value.text} onChange={(e) => props.onChange({ ...props.value, text: e.target.value })} aria-invalid={!!res.error} />
        {units.length > 1 ? (
          <select aria-label="unit" value={props.value.unit} onChange={(e) => props.onChange({ ...props.value, unit: e.target.value })}>
            {units.map((u) => <option key={u.label} value={u.label}>{u.label}</option>)}
          </select>
        ) : units[0].label ? <select aria-label="unit" disabled value={units[0].label}><option>{units[0].label}</option></select> : null}
      </div>
    </Shell>
  );
}

export function ComplexField(props: { label: ReactNode; value: QtyInput; onChange: (v: QtyInput) => void; kind?: UnitKind; disabled?: boolean; showPreview?: boolean }) {
  const id = useId();
  const kind = props.kind ?? 'impedance';
  const units = UNITS[kind] as UnitDef[];
  const z = parseComplex(props.value.text);
  const error = props.value.text.trim() === '' ? 'Required' : z ? undefined : 'Use a+jb, a−jb or r∠θ';
  const isPolar = /[∠<@]/.test(props.value.text);
  const preview = z && props.showPreview !== false ? (isPolar ? rect(z) : polar(z)) + ' ' + props.value.unit : undefined;
  return (
    <Shell id={id} label={props.label} hint={preview ? <span className="mono">= {preview}</span> : undefined} error={props.disabled ? undefined : error}>
      <div className={'input-group' + (error && !props.disabled ? ' invalid' : '')}>
        <input id={id} value={props.value.text} disabled={props.disabled} spellCheck={false} onChange={(e) => props.onChange({ ...props.value, text: e.target.value })} placeholder="3+j4  or  5∠53.13" />
        <select aria-label="unit" value={props.value.unit} disabled={props.disabled} onChange={(e) => props.onChange({ ...props.value, unit: e.target.value })}>
          {units.map((u) => <option key={u.label} value={u.label}>{u.label}</option>)}
        </select>
      </div>
    </Shell>
  );
}

export function TextField(props: { label: ReactNode; value: string; onChange: (v: string) => void; rule?: NumRule; hint?: ReactNode; suffix?: string }) {
  const id = useId();
  const res = checkNumber(props.value, props.rule);
  return (
    <Shell id={id} label={props.label} hint={props.hint} error={res.error}>
      <div className={'input-group' + (res.error ? ' invalid' : '')}>
        <input id={id} inputMode="decimal" value={props.value} onChange={(e) => props.onChange(e.target.value)} />
        {props.suffix ? <select disabled aria-label="unit"><option>{props.suffix}</option></select> : null}
      </div>
    </Shell>
  );
}

export function SelectField<T extends string>(props: { label: ReactNode; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; hint?: ReactNode }) {
  const id = useId();
  return (
    <Shell id={id} label={props.label} hint={props.hint}>
      <select id={id} className="plain" value={props.value} onChange={(e) => props.onChange(e.target.value as T)}>
        {props.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Shell>
  );
}

export function Segmented<T extends string>(props: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; full?: boolean; ariaLabel?: string }) {
  return (
    <div className={'seg' + (props.full ? ' full' : '')} role="group" aria-label={props.ariaLabel}>
      {props.options.map((o) => (
        <button key={o.value} type="button" aria-pressed={props.value === o.value} onClick={() => props.onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Check(props: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="check">
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />
      {props.label}
    </label>
  );
}
