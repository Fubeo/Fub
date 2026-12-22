// Lo stato del vassoio: ciò che il motore dice dei comandi alla selezione di
// questo riquadro (`DocumentHandle.state`), riletto quando la selezione
// cambia, quando cambia lo stato del riquadro (sola lettura, file rotto) e
// quando cambia il documento, da qui o da un altro riquadro. Le richieste si raccolgono al prossimo
// fotogramma, e una risposta vecchia non copre una nuova.
import type { Disposer, DxPartContext } from "../context";
import type { DocCommandState } from "../engine/protocol";
import type { BarState } from "./spec";

export type BarStateRead = Omit<BarState, "lastInk" | "lastHl">;

export interface BarStateSource {
  read(): BarStateRead;
  /** Lo stato letto è quello di adesso: nessuna rilettura chiesta e non ancora arrivata. */
  fresh(): boolean;
  /** Rilegge al prossimo fotogramma (molte richieste, una lettura). */
  refresh(): void;
  /** Avvisa dopo ogni lettura e ogni cambio dello stato del riquadro. */
  subscribe(listener: () => void): Disposer;
}

export function createBarState(ctx: DxPartContext, ids: readonly string[]): BarStateSource {
  const listeners = new Set<() => void>();
  let cmd: DocCommandState | null = null;
  let asked = 0;
  let frame = 0;
  let fresh = false;
  const emit = (): void => {
    for (const listener of [...listeners]) listener();
  };
  const query = async (): Promise<void> => {
    if (ctx.signal.aborted || ctx.state.get().broken) return;
    const mine = ++asked;
    try {
      const next = await ctx.doc.state(ids);
      if (mine !== asked || ctx.signal.aborted) return;
      cmd = next;
      // Un'altra rilettura può essere già in attesa del suo fotogramma.
      fresh = frame === 0;
      emit();
    } catch {
      // Il documento non è ancora aperto, o il motore è caduto: la
      // superficie lo dirà (`broken`); il vassoio resta com'era.
    }
  };
  const refresh = (): void => {
    fresh = false;
    if (ctx.signal.aborted || frame !== 0) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      void query();
    });
  };
  const stopPane = ctx.pane.subscribe(refresh);
  const stopDoc = ctx.doc.subscribe(refresh);
  const stopState = ctx.state.subscribe((now, before) => {
    if (now.readonly !== before.readonly || now.broken !== before.broken || now.mode !== before.mode) {
      emit();
      refresh();
    } else if (now.zoomShown !== before.zoomShown || now.chosen !== before.chosen || now.inkPlay !== before.inkPlay) {
      // Lo zoom e l'oggetto scelto non toccano il documento: il vassoio cambia
      // senza chiedere al motore (che risponde già alla selezione nuova).
      emit();
    }
  });
  ctx.signal.addEventListener("abort", () => {
    stopPane();
    stopDoc();
    stopState();
    if (frame !== 0) cancelAnimationFrame(frame);
    listeners.clear();
  }, { once: true });
  refresh();
  return {
    read: () => {
      const { readonly, broken, zoomShown, chosen, inkPlay } = ctx.state.get();
      return { cmd, readonly, broken, zoom: zoomShown, chosen, inkPlay: inkPlay === true };
    },
    fresh: () => fresh,
    refresh,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
