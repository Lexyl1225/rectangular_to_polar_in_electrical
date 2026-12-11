import { createContext, useContext, useEffect, useState } from 'react';
import type { Report } from '../lib/report';

/* ------------------------------------------------------------------ report publishing */
export type ReportSink = { setReport: (r: Report | null) => void };
export const ReportContext = createContext<ReportSink>({ setReport: () => {} });

/** Calculators call this with their current report; the toolbar exports whatever is published. */
export function usePublishReport(report: Report | null) {
  const { setReport } = useContext(ReportContext);
  const key = report ? JSON.stringify(report) : '';
  useEffect(() => {
    setReport(report);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, setReport]);
}

/* ------------------------------------------------------------------ persistence */
const PREFIX = 'eecalc.v1.';

export function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    // shallow-merge objects so new fields added in later versions get defaults
    if (fallback && typeof fallback === 'object' && !Array.isArray(fallback) && parsed && typeof parsed === 'object') return { ...fallback, ...parsed };
    return parsed as T;
  } catch {
    return fallback;
  }
}

export function saveJson(key: string, value: unknown) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* quota or private mode — ignore */
  }
}

export function usePersistentState<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const [v, setV] = useState<T>(() => loadJson(key, initial));
  useEffect(() => saveJson(key, v), [key, v]);
  return [v, setV];
}

export type SavedCalc = { id: string; calc: string; name: string; savedAt: string; state: unknown };

export function listSaves(): SavedCalc[] {
  return loadJson<SavedCalc[]>('saves', []);
}

export function writeSaves(s: SavedCalc[]) {
  saveJson('saves', s);
}
