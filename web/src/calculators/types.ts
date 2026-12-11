import type { ComponentType } from 'react';

export type CalcProps<S> = {
  state: S;
  /** Shallow-merge a patch into the calculator state. */
  set: (patch: Partial<S>) => void;
};

/**
 * A calculator module. To add a calculator: create a component + default state and register it
 * in calculators/index.ts — the shell provides navigation, persistence, save/load and export.
 */
export type CalculatorDef<S = any> = {
  id: string;
  title: string;
  short: string;
  description: string;
  icon: string;
  defaultState: S;
  Component: ComponentType<CalcProps<S>>;
};
