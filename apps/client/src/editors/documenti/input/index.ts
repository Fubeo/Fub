// La parte «input» del documento (T24): scrivere, scegliere, incollare. Il cursore e la selezione sulla
// carta, i tasti e l'IME nel campo nascosto, il puntatore sul testo, gli appunti e la copia per i lettori
// di schermo. In sola lettura e nel modo Lettura si sceglie e si copia, ma non si scrive.
import type { Disposer, DxCommandExtra, DxPartContext } from "../context";
import type { DocShellPorts } from "../ports";
import { mountA11y } from "./a11y";
import { mountCaret } from "./caret";
import { mountClicks } from "./clicks";
import { mountClipboard } from "./clipboard";
import { mountIme } from "./ime";
import type { InputAction } from "./keys";
import { placeLost, skipped } from "../engine/client";
import { after as past, chosenObject, objectStart } from "../object-at";

const reduced = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function mount(ctx: DxPartContext, ports: DocShellPorts = {}): Disposer {
  const caret = mountCaret(ctx);
  const a11y = mountA11y(ctx);
  const scroller = ctx.pane.scroller;
  const warn = (error: unknown): void => {
    if (!skipped(error)) console.warn("documenti: il comando non è riuscito", error);
  };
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

  /**
   * Ciò che si scrive non prende il posto di un oggetto scelto: una lettera e il Tab vanno dopo di lui,
   * Invio lo apre. Di solito l'oggetto è già lasciato da chi lo tiene (`objects/`); qui si guarda al turno,
   * quando la scelta poteva non essere ancora nota al tasto premuto.
   */
  const sparing = (command: string, params?: unknown): DxCommandExtra => {
    if (!ctx.doc.busy() && objectStart(ctx.pane.selection()) === null) return {};
    if (command === "text.insert" || command === "text.tab") {
      return {
        async selection() {
          const now = ctx.pane.selection();
          return now && (await chosenObject(ctx)) ? past(now) : undefined;
        },
      };
    }
    if (command !== "text.newParagraph" && command !== "text.lineBreak") return {};
    return {
      async decide() {
        const object = await chosenObject(ctx);
        if (object) ctx.bus.emit("object:open", { object });
        return object ? null : params;
      },
    };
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
    void ctx.doc.cmd(action.command, action.params, { ...sparing(action.command, action.params), ...(action.onlyIf ? { onlyIf: action.onlyIf } : {}) }).then(after(action.edit), warn);
    return true;
  };

  const clear = async (): Promise<boolean> => {
    if (!editable()) return false;
    // Come una lettera, senza la lettera: l'indietro toglierebbe le righe e le colonne scelte intere.
    if (ctx.state.get().tool !== null) ctx.state.set({ tool: null });
    try {
      await ctx.doc.cmd("text.insert", { text: "" }, sparing("text.insert"));
    } catch (error) {
      warn(error);
      return !placeLost(error);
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
