// La parte «input» del documento (T24): scrivere, scegliere, incollare. Il cursore e la selezione sulla
// carta, i tasti e l'IME nel campo nascosto, il puntatore sul testo, gli appunti e la copia per i lettori
// di schermo. In sola lettura e nel modo Lettura si sceglie e si copia, ma non si scrive.
import type { Disposer, DxPartContext } from "../context";
import type { DocShellPorts } from "../ports";
import { mountA11y } from "./a11y";
import { mountCaret } from "./caret";
import { mountClicks } from "./clicks";
import { mountClipboard } from "./clipboard";
import { mountIme } from "./ime";
import type { InputAction } from "./keys";
import { cellsLost } from "../engine/client";

const reduced = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function mount(ctx: DxPartContext, ports: DocShellPorts = {}): Disposer {
  const caret = mountCaret(ctx);
  const a11y = mountA11y(ctx);
  const scroller = ctx.pane.scroller;
  const warn = (error: unknown): void => console.warn("documenti: il comando non è riuscito", error);
  const editable = (): boolean => {
    const s = ctx.state.get();
    return !s.readonly && s.mode !== "lettura";
  };
  /** Dopo un comando da tastiera: il cursore torna in vista; se il testo è cambiato, la copia si rifà. */
  const after = (edited: boolean) => (): void => {
    if (ctx.signal.aborted) return;
    caret.reveal();
    if (edited) a11y.schedule();
  };

  const run = (action: InputAction): boolean => {
    if (action.kind === "scroll") {
      const behavior: ScrollBehavior = reduced() ? "auto" : "smooth";
      if (action.to) scroller.scrollTo({ top: action.to === "start" ? 0 : scroller.scrollHeight, behavior });
      else scroller.scrollBy({ top: action.by ?? 0, behavior });
      return true;
    }
    if (action.kind === "undo") {
      if (!editable()) return false;
      void ctx.doc.undo(action.step).then(after(true), warn);
      return true;
    }
    if (action.kind === "comment") {
      if (!editable() || ctx.compact) return false;
      ctx.bus.emit("comment:new");
      return true;
    }
    if (action.edit && !editable()) return false;
    // Scrivere con un attrezzo dell'inchiostro in mano: si torna a scrivere.
    if (action.edit && ctx.state.get().tool !== null) ctx.state.set({ tool: null });
    void ctx.doc.cmd(action.command, action.params, action.onlyIf ? { onlyIf: action.onlyIf } : undefined).then(after(action.edit), warn);
    return true;
  };

  const clear = async (): Promise<boolean> => {
    if (!editable()) return false;
    // Come una lettera, senza la lettera: l'indietro toglierebbe le righe e le colonne scelte intere.
    if (ctx.state.get().tool !== null) ctx.state.set({ tool: null });
    try {
      await ctx.doc.cmd("text.insert", { text: "" });
    } catch (error) {
      warn(error);
      return !cellsLost(error);
    }
    after(true)();
    return true;
  };

  const stops: Disposer[] = [
    mountIme(ctx, { run, clear, page: () => scroller.clientHeight * 0.9 }),
    mountClipboard(ctx, after(true)),
    mountClicks(ctx, ports.links),
    a11y.dispose,
    caret.dispose,
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
