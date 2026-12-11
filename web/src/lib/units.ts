/** Unit catalogue: each quantity kind lists selectable units with their factor to SI. */
export type UnitDef = { label: string; factor: number };

export const UNITS = {
  voltage: [
    { label: 'mV', factor: 1e-3 },
    { label: 'V', factor: 1 },
    { label: 'kV', factor: 1e3 },
    { label: 'MV', factor: 1e6 },
  ],
  current: [
    { label: 'mA', factor: 1e-3 },
    { label: 'A', factor: 1 },
    { label: 'kA', factor: 1e3 },
  ],
  power: [
    { label: 'W', factor: 1 },
    { label: 'kW', factor: 1e3 },
    { label: 'MW', factor: 1e6 },
    { label: 'GW', factor: 1e9 },
  ],
  reactive: [
    { label: 'var', factor: 1 },
    { label: 'kvar', factor: 1e3 },
    { label: 'Mvar', factor: 1e6 },
  ],
  apparent: [
    { label: 'VA', factor: 1 },
    { label: 'kVA', factor: 1e3 },
    { label: 'MVA', factor: 1e6 },
  ],
  impedance: [
    { label: 'mΩ', factor: 1e-3 },
    { label: 'Ω', factor: 1 },
    { label: 'kΩ', factor: 1e3 },
    { label: 'MΩ', factor: 1e6 },
  ],
  inductance: [
    { label: 'µH', factor: 1e-6 },
    { label: 'mH', factor: 1e-3 },
    { label: 'H', factor: 1 },
  ],
  capacitance: [
    { label: 'pF', factor: 1e-12 },
    { label: 'nF', factor: 1e-9 },
    { label: 'µF', factor: 1e-6 },
    { label: 'mF', factor: 1e-3 },
    { label: 'F', factor: 1 },
  ],
  time: [
    { label: 'µs', factor: 1e-6 },
    { label: 'ms', factor: 1e-3 },
    { label: 's', factor: 1 },
  ],
  frequency: [
    { label: 'Hz', factor: 1 },
    { label: 'kHz', factor: 1e3 },
  ],
  length: [
    { label: 'm', factor: 1 },
    { label: 'km', factor: 1e3 },
    { label: 'mi', factor: 1609.344 },
  ],
  // Per-length quantities are stored in SI per metre.
  resPerLen: [
    { label: 'Ω/km', factor: 1e-3 },
    { label: 'Ω/mi', factor: 1 / 1609.344 },
    { label: 'Ω/m', factor: 1 },
  ],
  indPerLen: [
    { label: 'mH/km', factor: 1e-6 },
    { label: 'mH/mi', factor: 1e-3 / 1609.344 },
    { label: 'µH/m', factor: 1e-6 },
  ],
  capPerLen: [
    { label: 'nF/km', factor: 1e-12 },
    { label: 'µF/km', factor: 1e-9 },
    { label: 'µF/mi', factor: 1e-6 / 1609.344 },
    { label: 'pF/m', factor: 1e-12 },
  ],
  condPerLen: [
    { label: 'µS/km', factor: 1e-9 },
    { label: 'S/km', factor: 1e-3 },
    { label: 'S/m', factor: 1 },
  ],
  angle: [
    { label: '°', factor: 1 },
  ],
  percent: [
    { label: '%', factor: 1 },
  ],
  none: [
    { label: '', factor: 1 },
  ],
} satisfies Record<string, UnitDef[]>;

export type UnitKind = keyof typeof UNITS;

export function unitFactor(kind: UnitKind, label: string): number {
  const u = (UNITS[kind] as UnitDef[]).find((d) => d.label === label);
  if (!u) throw new Error(`Unknown unit ${label} for ${kind}`);
  return u.factor;
}

/** A user-entered value: raw text plus the selected unit. */
export type QtyInput = { text: string; unit: string };

export const q = (text: string | number, unit: string): QtyInput => ({ text: String(text), unit });
