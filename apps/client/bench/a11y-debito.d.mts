// **La forma del debito del banco dell'accessibilità e delle sue parti, dal
// lato dei tipi.** Come `a11y-rules.d.mts`: `a11y-debito.mjs` gira in Node, il
// suo presidio (`a11y-debito.test.ts`) è un `.ts`.

export interface DebtEntry {
  light: string;
  front: string;
  behind: string;
  voce: string;
  cosa: string;
  seen?: boolean;
}

/** Quello che una parte (`a11y.mjs --parte=k/n`) scrive in `parte.json`. */
export interface PartRecord {
  parte: { k: number; n: number };
  luci: string[];
  scene: number;
  verde: boolean;
  debitoVisto: string[];
}

export const DEBT: DebtEntry[];
export function debtKey(d: DebtEntry): string;
export function problems(records: PartRecord[], light: string, parts: number, debt?: DebtEntry[]): string[];
