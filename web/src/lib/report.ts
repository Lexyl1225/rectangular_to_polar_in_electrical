/** Shared shapes for step-by-step solutions and exportable reports. */
export type Step = {
  title: string;
  /** Symbolic formula, e.g. "Za = Zab·Zca / (Zab+Zbc+Zca)". */
  formula?: string;
  /** Formula with numbers substituted. */
  substitution?: string;
  /** Final value. */
  result?: string;
  note?: string;
};

export type Row = [label: string, value: string];

export type Section = { heading: string; rows: Row[] };

export type Report = {
  title: string;
  sections: Section[];
  steps: Step[];
  /** Optional numeric tables for CSV export (e.g. waveforms, profiles). */
  tables?: { name: string; columns: string[]; data: number[][] }[];
};
