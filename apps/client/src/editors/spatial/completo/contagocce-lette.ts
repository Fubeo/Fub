// Le opzioni del Contagocce come il motore le rende (`prefs.get`). Stanno fuori dalla famiglia dei
// colori perché le legge anche il Completo prima di caricarla: senza una selezione il Contagocce dà
// alla forma seguente solo ciò che copia.

/// Il comando che legge le preferenze del motore (`prefs.get`) e quello che le cambia.
export const COMANDO_PREFERENZE_LETTURA = "disegno.prefs.get";
export const COMANDO_OPZIONI_CONTAGOCCE = "disegno.eyedropper.setOptions";

/// Che cosa copia: riempimento, contorno, opacità e testo.
export type CopiaContagocce = "riempimento" | "contorno" | "opacita" | "testo";

/// Le opzioni come le legge il motore: `sampleSize`, `pickUp` e `apply`. Un valore che manca o
/// non è quello atteso vale quello di serie del motore (campione di 1 punto, tutto copiato).
interface OpzioniLette {
  readonly sampleSize?: unknown;
  readonly pickUp?: unknown;
}

function oggetto(valore: unknown): Readonly<Record<string, unknown>> {
  return valore !== null && typeof valore === "object" && !Array.isArray(valore) ? (valore as Record<string, unknown>) : {};
}

/// Il campione acceso, come testo della scelta (`"1"`, `"3"` o `"5"`).
export function campioneDi(prefs: unknown): string {
  const n = (prefs as OpzioniLette | null)?.sampleSize;
  return n === 3 || n === 5 ? String(n) : "1";
}

/// Che cosa si copia, dal ramo che si raccoglie: una copia spenta è una chiave `false`.
export function copiaDi(prefs: unknown): Record<CopiaContagocce, boolean> {
  const raccolto = oggetto((prefs as OpzioniLette | null)?.pickUp);
  const aspetto = oggetto(raccolto.appearance);
  return {
    riempimento: oggetto(aspetto.fill).color !== false,
    contorno: oggetto(aspetto.stroke).color !== false,
    opacita: aspetto.transparency !== false,
    testo: raccolto.character !== false,
  };
}
