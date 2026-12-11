import { useState, type ReactNode } from 'react';
import type { Row, Step } from '../lib/report';

export function Kpi({ k, v, s }: { k: ReactNode; v: ReactNode; s?: ReactNode }) {
  return (
    <div className="kpi">
      <div className="k">{k}</div>
      <div className="v">{v}</div>
      {s ? <div className="s">{s}</div> : null}
    </div>
  );
}

export function Errors({ errors }: { errors: string[] }) {
  if (!errors.length) return null;
  return (
    <div className="banner error" role="alert">
      <span aria-hidden>⛔</span>
      <div>
        <b>Check the inputs</b>
        <ul>{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
      </div>
    </div>
  );
}

export function Warnings({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="banner warn" role="status">
      <span aria-hidden>⚠</span>
      <ul>{items.map((e, i) => <li key={i}>{e}</li>)}</ul>
    </div>
  );
}

export function StepList({ steps }: { steps: Step[] }) {
  return (
    <ol className="steps">
      {steps.map((s, i) => (
        <li key={i}>
          <div className="t">{s.title}</div>
          {s.formula ? <div className="f">{s.formula}</div> : null}
          {s.substitution ? <div className="f">{s.substitution}</div> : null}
          {s.result ? <div className="r">{s.result}</div> : null}
          {s.note ? <div className="n">{s.note}</div> : null}
        </li>
      ))}
    </ol>
  );
}

export function StepsCard({ steps, title = 'Step-by-step solution' }: { steps: Step[]; title?: string }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="card">
      <div className="card-head">
        <h3>{title}</h3>
        <span className="spacer" />
        <button className="btn ghost sm" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide' : 'Show'}</button>
      </div>
      {open ? <StepList steps={steps} /> : null}
    </div>
  );
}

export function RowsTable({ rows, head }: { rows: Row[]; head?: [string, string] }) {
  return (
    <div className="table-wrap" style={{ maxHeight: 'none' }}>
      <table className="data">
        {head ? <thead><tr><th>{head[0]}</th><th>{head[1]}</th></tr></thead> : null}
        <tbody>{rows.map(([k, v], i) => <tr key={i}><td>{k}</td><td className="mono">{v}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

export function Table({ columns, rows }: { columns: ReactNode[]; rows: ReactNode[][] }) {
  return (
    <div className="table-wrap">
      <table className="data">
        <thead><tr>{columns.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j > 0 ? 'num' : ''}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
