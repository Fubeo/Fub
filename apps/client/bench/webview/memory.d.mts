// **La forma di `memory.mjs`, dal lato dei tipi.**
//
// Come `../motion-rules.d.mts`: `memory.mjs` gira in Node dentro il banco
// della WebView, il suo presidio (`memory.test.ts`) è un `.ts`, e da questo
// lato del confine va dichiarata la sola funzione che il presidio usa.

/// La pendenza di una serie di residui in MiB per giro (Theil e Sen); `null`
/// con meno di due letture.
export function pendenza(ys: readonly (number | null)[]): number | null;

/// La stessa pendenza senza i due gradini più alti della serie (oltre 40 MiB
/// fra un giro e il successivo); `null` con meno di due letture.
export function pendenzaSenzaGradini(ys: readonly (number | null)[]): number | null;

/// Un giro di R1 come lo legge `roundValues`: il residuo e la pagina.
export interface R1Round {
  readonly closed: unknown;
  readonly page: { readonly elements: number; readonly animations: number } | null;
}

/// Scrive in `values` i valori dei giri di R1 (residui per gruppo, elementi
/// della pagina) e restituisce le serie.
export function roundValues(
  rounds: readonly R1Round[],
  groups: readonly string[],
  residue: (mem: unknown, group: string | null, field?: "pss" | "anon" | "shmem") => number | null,
  values: Record<string, number | null>,
): Record<string, (number | null)[]>;

/// I giri di R1: quindici di serie, o quelli di `--rounds=N` (da 2 a 500);
/// un valore che non si può misurare ferma il banco.
export function r1Rounds(arg: string | undefined): number;
