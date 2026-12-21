// Ciò che l'astuccio legge del motore: Annulla e Ripeti, e se l'inchiostro
// c'è ed è nascosto (`DocCommandState.ink`). Si richiede dopo ogni cambio
// del documento; una risposta vecchia non copre una nuova.
import type { DocCommandState, DocInkState } from "../engine/protocol";
import type { Disposer, DxPartContext } from "../context";

export interface InkEngineState {
  /** L'ultimo stato letto, o `null` prima della prima risposta. */
  get(): DocCommandState | null;
  ink(): DocInkState;
  /** Lo rilegge adesso (dopo un comando che non cambia il documento, come «Nascondi»). */
  refresh(): Promise<void>;
  subscribe(listener: () => void): Disposer;
  dispose(): void;
}

const NO_INK: DocInkState = { any: false, hidden: false, auto: false };

export function createInkEngineState(ctx: DxPartContext): InkEngineState {
  let value: DocCommandState | null = null;
  let asked = 0;
  const listeners = new Set<() => void>();
  const refresh = async (): Promise<void> => {
    const mine = ++asked;
    try {
      const next = await ctx.doc.state([]);
      if (mine !== asked || ctx.signal.aborted) return;
      value = next;
      for (const listener of [...listeners]) listener();
    } catch {
      // Il documento non è ancora aperto, o il worker è caduto: si rilegge al prossimo cambio.
    }
  };
  const stop = ctx.doc.subscribe(() => void refresh());
  void refresh();
  return {
    get: () => value,
    ink: () => value?.ink ?? NO_INK,
    refresh,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      asked++;
      stop();
      listeners.clear();
    },
  };
}
