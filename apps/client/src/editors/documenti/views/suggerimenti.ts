// I suggerimenti del documento (piano dell'editor Word, T28), da `docxHints`
// del prototipo (`PLAN-ui/src/docx-view.js`). La riga dei suggerimenti
// (`hints-row.ts`) legge la fonte che si apre qui con `openHintSource`, e solo
// dopo la sua pausa: la fonte avvisa a ogni cambio dello stato delle parti,
// mai a ogni tasto.
//
// Le situazioni, nell'ordine del prototipo: un attrezzo dell'inchiostro in
// mano, Lettura, l'intestazione o il piè aperti, il resto. I segni presi col
// lazo hanno la loro voce quando l'inchiostro li prende (T30), che ne scrive
// lo stato; anche l'attrezzo in mano lo scrive l'inchiostro, che esegue i
// suoi tasti, così le sue voci non ci sono finché lui non c'è. Un tasto che
// è un comando della palette va come `command`, così la riga mostra quello
// che la persona ha scelto; gli altri come `keys`.
// Restano fuori, perché la superficie oggi non li esegue: `Mod-k` (link),
// `Mod-Enter` (pagina nuova), `Mod-Alt-m` (commento); e le frasi senza tasto
// del prototipo (la porta vuole un tasto o un comando per ogni voce).

import { openHintSource, type HintContext, type HintItem } from "../../core/hints";
import { openLifetime } from "../../../ui/lifetime";
import type { Disposer, DxPartContext, DxStateValue } from "../context";
import { docViewsText } from "./strings";

/** Il nome del contesto, per la riga e per i test. */
export const DOC_HINTS = "documento";

const SEARCH: HintItem = { command: "shell.doc.search", say: docViewsText("search") };

/** Le voci per lo stato delle parti, nell'ordine del prototipo. */
export function docHints(state: DxStateValue): HintContext {
  const items: HintItem[] =
    state.tool !== null
      ? [
          { keys: ["p"], say: docViewsText("pen") },
          { keys: ["Shift-p"], say: docViewsText("highlighter") },
          { keys: ["e"], say: docViewsText("eraser") },
          { keys: ["Shift-v"], say: docViewsText("lasso") },
          { keys: ["Escape"], say: docViewsText("backToWriting") },
        ]
      : state.mode === "lettura"
        ? [SEARCH, { keys: ["Mod"], say: docViewsText("wheelZoom") }]
        : state.hf
          ? [{ keys: ["Escape"], say: docViewsText("backToText") }]
          : [SEARCH];
  return { id: DOC_HINTS, items };
}

export function mountHints(ctx: DxPartContext): Disposer {
  const life = openLifetime();
  const source = openHintSource(() => (ctx.pane.focused() ? docHints(ctx.state.get()) : null));
  life.add(() => source.close());
  life.add(ctx.state.subscribe((state, previous) => {
    if (state.tool !== previous.tool || state.mode !== previous.mode || state.hf !== previous.hf) source.changed();
  }));
  life.listen(ctx.layers.chrome, "focusin", () => source.changed(true));
  life.listen(ctx.layers.chrome, "focusout", () => source.changed());
  return () => life.close();
}
