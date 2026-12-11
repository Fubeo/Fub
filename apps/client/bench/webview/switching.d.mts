// **La forma di `switching.mjs`, dal lato dei tipi.**
//
// Come `typing.d.mts`: `switching.mjs` gira in Node dentro il banco della
// WebView, il suo presidio (`switching.test.ts`) è un `.ts`.

/// Il segno `noteSwitch` di un giro nel referto della sonda.
export interface SwitchStats {
  readonly count: number;
  readonly p95: number;
}

/// Quanti giri fa S2.
export const S2_ROUNDS: number;

/// Quanti passaggi per giro.
export const S2_SWITCHES: number;

/// La nota del passaggio `index` del giro `round`, fra 1 e 10.000.
export function s2NoteNumber(round: number, index: number): number;

/// I valori di S2 dai giri: il p95 come mediana dei giri, `null` se un giro
/// non ha passaggi misurati.
export function s2Values(rounds: readonly (SwitchStats | null)[]): Record<string, number | null>;

/// Una riga del referto coi p95 e i campioni dei giri.
export function s2Summary(rounds: readonly (SwitchStats | null)[]): string;
