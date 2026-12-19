// **La forma del debito del banco dell'accessibilità e delle sue parti, dal
// lato dei tipi.** Come `a11y-rules.d.mts`: `a11y-debito.mjs` gira in Node, il
// suo presidio (`a11y-debito.test.ts`) è un `.ts`.

export interface DebtEntry {
  light: string;
  front: string;
  behind: string;
  voce: string;
  /** L'area delle scene che la mostrano (`aree.mjs`). */
  area: string;
  cosa: string;
  seen?: boolean;
}

/** Quello che una parte (`a11y.mjs --parte=k/n`) scrive in `parte.json`. */
export interface PartRecord {
  parte: { k: number; n: number };
  luci: string[];
  /** Le aree guardate (`--aree=`), o `null` per tutte. */
  aree: string[] | null;
  scene: number;
  verde: boolean;
  debitoVisto: string[];
}

export const DEBT: DebtEntry[];
export function debtKey(d: DebtEntry): string;
export function debtExpected(light: string, areas: readonly string[] | null, debt?: DebtEntry[]): DebtEntry[];
export function problems(records: PartRecord[], light: string, parts: number, debt?: DebtEntry[]): string[];
