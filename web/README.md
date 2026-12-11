# EE Calc Suite (web)

A browser-based electrical engineering calculator suite that grew out of the original Tkinter
DELTA ↔ WYE converter in the parent folder. Built with React + TypeScript + Vite. It has no
backend: every calculation runs in the browser.

## Calculators

| Calculator | What it does |
|---|---|
| **Δ ↔ Y Converter** | Bidirectional conversion of resistive or complex (R + jX) networks, balanced or unbalanced. Live schematic, rectangular and polar results, a terminal-impedance check, and step-by-step formulas with the numbers substituted. |
| **AC / DC Circuit Analysis** | *Bridge*: Δ–Y reduction of a 5-element bridge, cross-checked by nodal analysis. *Series/parallel*: impedance-expression evaluator (`R(4) + L(15m) + (C(220u) \|\| (10+j5))`, plus `D2Y(...)` and `Y2D(...)`) at AC or DC. *Three-phase*: balanced or unbalanced Δ and Y loads in parallel, 3- or 4-wire, line and neutral impedance. All modes give phasors, P, Q, S and pf. |
| **Transient Analysis** | Series RC, RL and RLC, and parallel RLC circuits. Step, impulse, AC-switching (DC offset) and switch-off responses. R can be entered directly or taken from a Δ or Y network between two chosen terminals. Results: τ, α, ω₀, ζ, ωd, overshoot and Q, with interactive voltage and current waveforms. |
| **Transmission Line Simulator** | Works from receiving-end conditions (V plus P/pf, P/Q, S/pf, or a Δ/Y impedance load) back to the sending end. Models: short, nominal T, nominal π, and distributed (long) line, with automatic selection by length. Results: ABCD constants (AD − BC check), Zc, γ, λ, SIL, efficiency, regulation, Ferranti rise, charging, the steady-state limit, the receiving-end power circle, and voltage/current profiles along the line. Optional sending- and receiving-end transformers (Y/Δ connections with the ANSI 30° shift, %Z, X/R) are cascaded as two-ports. |

Features shared by all calculators:
- Unit selection for every input (V/kV, A/kA, W/kW/MW, Ω/kΩ, mH, µF, Ω/km, Ω/mi, …).
- Results update live, with input validation and clear error messages.
- Inputs are saved automatically in the browser.
- **Save / Load**: named snapshots stored in the browser, or downloaded/imported as `.json` files.
- **Export**: CSV (results, steps and waveform/profile tables) and PDF (results, embedded charts and the step-by-step solution).
- Dark and light mode, and a responsive layout for desktop and mobile.

## Run

```bash
cd web
npm install
npm run dev        # development server
npm test           # engine unit tests (vitest)
npm run build      # production build in dist/
npm run preview    # serve the production build
```

## Structure

```
src/
  lib/            pure calculation engine (no React)
    complex.ts      complex arithmetic, linear solver
    deltaWye.ts     Δ↔Y with worked steps
    mna.ts          modified nodal analysis (phasor / DC)
    bridge.ts       bridge network reduction
    expression.ts   series/parallel impedance expression parser
    threePhase.ts   balanced / unbalanced three-phase solver
    transient.ts    RC/RL/RLC state-space + RK4, analytic parameters
    tline.ts        line models, ABCD cascade, transformers, profiles
    exporters.ts    CSV / PDF / JSON export
    engine.test.ts  accuracy tests against analytic / hand results
  components/     inputs, charts, phasor diagram, schematics
  calculators/    one file per calculator + registry (index.ts)
  state/          persistence and report publishing
```

### Adding a calculator

1. Create `src/calculators/MyCalc.tsx`, exporting a `CalculatorDef` (`id`, `title`, `icon`, `defaultState`, `Component`).
2. Inside the component, call `usePublishReport(report)` so the toolbar's CSV/PDF export can use the results.
3. Add it to the `CALCULATORS` array in `src/calculators/index.ts`.

Navigation, autosave, save/load and export then work for it automatically.

## Conventions

- Phasors are RMS. Three-phase powers are three-phase totals, and the receiving-end voltage is the reference (0°).
- The Δ-load per-phase equivalent is ZY = ZΔ/3. For Y–Δ and Δ–Y transformers, HV positive-sequence quantities lead LV by 30° (ANSI C57.12).
- Model selection by length: short below 80 km, nominal π from 80 to 250 km, distributed above 250 km. Any model can be forced.
