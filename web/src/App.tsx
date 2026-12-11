import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CALCULATORS } from './calculators';
import { exportCsv, exportJson, exportPdf } from './lib/exporters';
import type { Report } from './lib/report';
import { listSaves, loadJson, ReportContext, saveJson, writeSaves, type SavedCalc } from './state/store';

type Theme = 'light' | 'dark';

function initialTheme(): Theme {
  const t = loadJson<Theme | null>('theme', null);
  if (t) return t;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function initialCalc(): string {
  const fromHash = location.hash.replace('#', '');
  if (CALCULATORS.some((c) => c.id === fromHash)) return fromHash;
  return loadJson<string>('active', CALCULATORS[0].id);
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [active, setActive] = useState<string>(initialCalc);
  const [states, setStates] = useState<Record<string, unknown>>(() =>
    Object.fromEntries(CALCULATORS.map((c) => [c.id, loadJson(`state.${c.id}`, c.defaultState)])),
  );
  const [report, setReport] = useState<Report | null>(null);
  const [dialog, setDialog] = useState<null | 'save' | 'load'>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    saveJson('theme', theme);
  }, [theme]);
  useEffect(() => {
    saveJson('active', active);
    if (location.hash !== '#' + active) history.replaceState(null, '', '#' + active);
  }, [active]);
  useEffect(() => {
    const t = setTimeout(() => Object.entries(states).forEach(([id, s]) => saveJson(`state.${id}`, s)), 250);
    return () => clearTimeout(t);
  }, [states]);
  useEffect(() => {
    const onHash = () => { const h = location.hash.slice(1); if (CALCULATORS.some((c) => c.id === h)) setActive(h); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 2600); return () => clearTimeout(t); } }, [toast]);

  const calc = CALCULATORS.find((c) => c.id === active) ?? CALCULATORS[0];
  const set = useCallback((patch: object) => setStates((s) => ({ ...s, [calc.id]: { ...(s[calc.id] as object), ...patch } })), [calc.id]);
  const sink = useMemo(() => ({ setReport }), []);

  const switchTo = (id: string) => { setReport(null); setActive(id); window.scrollTo({ top: 0 }); };

  const doPdf = async () => {
    if (!report) return;
    setBusy(true);
    try {
      const svgs = Array.from(document.querySelectorAll<SVGSVGElement>('main svg[data-export-title]')).map((svg) => ({ title: svg.dataset.exportTitle!, svg }));
      await exportPdf(report, svgs);
      setToast('PDF exported');
    } catch (e) {
      setToast('PDF export failed: ' + (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const C = calc.Component;
  return (
    <ReportContext.Provider value={sink}>
      <div className="app">
        <header className="topbar">
          <div className="brand">
            <div className="brand-mark" aria-hidden>Δ</div>
            <div>
              EE Calc Suite
              <small>Δ↔Y · circuits · transients · transmission lines</small>
            </div>
          </div>
          <div className="toolbar">
            <button className="btn" onClick={() => setDialog('save')} title="Save inputs"><span aria-hidden>💾</span><span className="lbl">Save</span></button>
            <button className="btn" onClick={() => setDialog('load')} title="Load saved calculation"><span aria-hidden>📂</span><span className="lbl">Load</span></button>
            <button className="btn" onClick={() => report && exportCsv(report)} disabled={!report} title="Export results as CSV"><span aria-hidden>⇩</span><span className="lbl">CSV</span></button>
            <button className="btn primary" onClick={doPdf} disabled={!report || busy} title="Export report as PDF"><span aria-hidden>⇩</span><span className="lbl">{busy ? 'Exporting…' : 'PDF'}</span></button>
            <button className="btn icon-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} title="Toggle dark / light mode">{theme === 'dark' ? '☀' : '☾'}</button>
          </div>
        </header>
        <nav className="sidebar" aria-label="Calculators">
          {CALCULATORS.map((c) => (
            <button key={c.id} className="nav-item" aria-current={c.id === calc.id ? 'page' : undefined} onClick={() => switchTo(c.id)}>
              <span className="ico" aria-hidden>{c.icon}</span>
              <span><b>{c.title}</b><span className="sub">{c.short}</span></span>
            </button>
          ))}
          <div className="nav-foot">Inputs are kept automatically in this browser. Use Save for named snapshots and Load to restore or import them.</div>
        </nav>
        <main>
          <div className="page-head">
            <div>
              <h2>{calc.title}</h2>
              <p>{calc.description}</p>
            </div>
            <span style={{ flex: 1 }} />
            <button className="btn ghost sm" onClick={() => { if (confirm(`Reset all inputs of “${calc.title}” to defaults?`)) setStates((s) => ({ ...s, [calc.id]: calc.defaultState })); }}>Reset inputs</button>
          </div>
          <C state={states[calc.id]} set={set} />
        </main>
      </div>
      {dialog === 'save' ? <SaveDialog calcId={calc.id} calcTitle={calc.title} state={states[calc.id]} onClose={(msg) => { setDialog(null); if (msg) setToast(msg); }} /> : null}
      {dialog === 'load' ? (
        <LoadDialog
          onClose={() => setDialog(null)}
          onLoad={(s) => {
            const def = CALCULATORS.find((c) => c.id === s.calc);
            if (!def) { setToast('Unknown calculator in file'); return; }
            setStates((st) => ({ ...st, [s.calc]: { ...(def.defaultState as object), ...(s.state as object) } }));
            switchTo(s.calc);
            setDialog(null);
            setToast(`Loaded “${s.name}”`);
          }}
        />
      ) : null}
      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </ReportContext.Provider>
  );
}

function Dialog({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        {children}
      </div>
    </div>
  );
}

function SaveDialog({ calcId, calcTitle, state, onClose }: { calcId: string; calcTitle: string; state: unknown; onClose: (msg?: string) => void }) {
  const [name, setName] = useState(`${calcTitle} — ${new Date().toLocaleString()}`);
  const save = (): SavedCalc => ({ id: crypto.randomUUID?.() ?? String(Date.now()), calc: calcId, name: name.trim() || calcTitle, savedAt: new Date().toISOString(), state });
  return (
    <Dialog title="Save calculation" onClose={() => onClose()}>
      <div className="field">
        <label htmlFor="save-name">Name</label>
        <input id="save-name" className="plain" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      </div>
      <div className="row" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
        <button className="btn ghost" onClick={() => onClose()}>Cancel</button>
        <button className="btn" onClick={() => { const s = save(); exportJson(s.name, { format: 'eecalc', version: 1, ...s }); onClose('Saved to file'); }}>Download .json</button>
        <button className="btn primary" onClick={() => { writeSaves([save(), ...listSaves()]); onClose('Saved in this browser'); }}>Save in browser</button>
      </div>
    </Dialog>
  );
}

function LoadDialog({ onClose, onLoad }: { onClose: () => void; onLoad: (s: SavedCalc) => void }) {
  const [saves, setSaves] = useState(listSaves);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const titleOf = (id: string) => CALCULATORS.find((c) => c.id === id)?.title ?? id;
  const remove = (id: string) => { const s = saves.filter((x) => x.id !== id); writeSaves(s); setSaves(s); };
  const onFile = async (f: File) => {
    try {
      const data = JSON.parse(await f.text());
      if (data?.format !== 'eecalc' || typeof data.calc !== 'string' || typeof data.state !== 'object') throw new Error('Not a calculator save file');
      onLoad(data as SavedCalc);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <Dialog title="Load calculation" onClose={onClose}>
      {saves.length ? (
        <ul className="save-list">
          {saves.map((s) => (
            <li key={s.id}>
              <div className="meta"><b title={s.name}>{s.name}</b><span className="small muted">{titleOf(s.calc)} · {new Date(s.savedAt).toLocaleString()}</span></div>
              <button className="btn sm primary" onClick={() => onLoad(s)}>Load</button>
              <button className="btn sm ghost" onClick={() => remove(s.id)} aria-label={`Delete ${s.name}`}>✕</button>
            </li>
          ))}
        </ul>
      ) : <p className="muted">No calculations saved in this browser yet.</p>}
      {err ? <div className="banner error" style={{ marginTop: 10 }}>{err}</div> : null}
      <div className="row" style={{ marginTop: 14, justifyContent: 'space-between' }}>
        <button className="btn" onClick={() => file.current?.click()}>Import .json file…</button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
        <button className="btn ghost" onClick={onClose}>Close</button>
      </div>
    </Dialog>
  );
}
