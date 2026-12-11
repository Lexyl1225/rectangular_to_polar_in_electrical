import type { CalculatorDef } from './types';
import { deltaWyeCalc } from './DeltaWye';
import { circuitCalc } from './Circuit';
import { transientCalc } from './Transient';
import { transmissionLineCalc } from './TransmissionLine';

/** Register new calculators here — navigation, persistence and export pick them up automatically. */
export const CALCULATORS: CalculatorDef[] = [deltaWyeCalc, circuitCalc, transientCalc, transmissionLineCalc];
