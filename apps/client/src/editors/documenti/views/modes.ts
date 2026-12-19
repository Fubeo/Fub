// I modi del documento (piano dell'editor Word, T28), da `docxMode` del
// prototipo (`PLAN-ui/src/docx-view.js`). I modi li mostra il commutatore
// della shell, che li chiede alla superficie (`setMode`): la superficie scrive
// `data-mode` e `ctx.state.mode`. Qui si fa ciò che il cambio porta con sé:
//
// - Lettura posa l'attrezzo dell'inchiostro (è di sola lettura: niente
//   cursore e niente segni, li spegne la pelle con `data-mode`);
// - fuori da Pagina l'intestazione e il piè si chiudono;
// - passando fra la carta impaginata e Scrittura si torna in cima (lo zoom
//   si riadatta in `zoom.ts`);
// - il palco entra con la molla `soft`, 8 px dal basso, come nel prototipo;
//   niente moto nel livello ridotto. La coreografia è in
//   `bench/moto-documenti/viste.mjs`.

import { animate } from "../../../moto";
import { openLifetime } from "../../../ui/lifetime";
import type { DxMode } from "../attrs";
import type { Disposer, DxPartContext } from "../context";

/** La carta è impaginata (Pagina e Lettura), o è la colonna di Scrittura. */
export const pagedMode = (mode: DxMode): boolean => mode !== "scrittura";

export function mountModes(ctx: DxPartContext): Disposer {
  const life = openLifetime();
  let motion: { cancel(): void } | null = null;
  life.add(ctx.state.subscribe((state, previous) => {
    if (state.mode === previous.mode) return;
    const patch: { tool?: null; hf?: false } = {};
    if (state.mode === "lettura" && state.tool !== null) patch.tool = null;
    if (state.mode !== "pagina" && state.hf) patch.hf = false;
    if (patch.tool !== undefined || patch.hf !== undefined) ctx.state.set(patch);
    if (pagedMode(state.mode) !== pagedMode(previous.mode)) ctx.pane.scroller.scrollTop = 0;
    // Una corsa già in volo non si ferma: la nuova parte da dov'è (`animate`),
    // così tornare indietro a metà non fa ripartire il palco da zero.
    motion = animate(ctx.layers.stage, {
      from: { opacity: 0, y: 8 },
      spring: "soft",
      whenReduced: "none",
    });
  }));
  life.add(() => motion?.cancel());
  return () => life.close();
}
