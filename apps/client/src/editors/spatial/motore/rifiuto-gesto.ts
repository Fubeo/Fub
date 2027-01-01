// Il gesto che il motore del disegno non ha fatto, detto a parole (`refused`
// dell'esito): fuori da `gesti.ts` perché lo dice l'editor, non il gesto.
import type { DrawingRefusal } from "../../../host/contract";
import { t } from "../strings";
import { layerRefusal, layerTitle } from "../tools/editor/helpers";
import type { EditorContext } from "../tools/editor/context";
import type { MotoreGesture } from "../tools/editor/types";
import { livelloDelGesto } from "./livello-provvisorio";
import { motivoDelRifiutoDelloStrumento } from "./rifiuto";

/// Un gesto che il motore non ha fatto: una parte che resta com'è e il
/// disegno che si sta aprendo coi testi del motore, il resto come lo
/// dicono gli strumenti di oggi.
export function rifiutaGesto(ctx: EditorContext, g: MotoreGesture, refused: DrawingRefusal): void {
  ctx.showHandles();
  // Il Contagocce dice perché non legge un'immagine, con la sua frase (K6 T14, giro 7).
  const strumento = typeof g.tool === "object" ? g.tool.engine.id : null;
  if (motivoDelRifiutoDelloStrumento(refused, strumento) === "draw.contagocce.immagine") {
    ctx.announce(t("draw.contagocce.immagine"));
    return;
  }
  switch (refused) {
    case "empty":
      if (g.tool === "select") ctx.announceSelection();
      return;
    case "locked":
    case "hidden": {
      // Senza un livello nel gesto il motore disegna nel primo libero, e
      // rifiuta per i livelli solo se non ce n'è nessuno.
      const { layers } = ctx.currentIndex();
      const chiusi = layers.length > 0 && layers.every((each) => layerRefusal(each) !== null);
      const layer = g.layer === null ? (chiusi && layers.length === 1 ? layers[0]! : null) : livelloDelGesto(ctx, g.layer);
      const key = layer === null ? null : layerRefusal(layer);
      if (layer !== null && key !== null) ctx.announce(t(key, { name: layerTitle(layer) }));
      else if (chiusi) ctx.announce(t("draw.no_layer"));
      // C'è un livello libero, o il disegno non ne ha: bloccato o nascosto è
      // l'oggetto toccato.
      else ctx.announce(t("draw.rejected", { reason: t("draw.reason.locked") }));
      return;
    }
    case "unmapped":
      ctx.announce(t("draw.rejected", { reason: t("draw.reason.unmapped") }));
      return;
    case "unsupported":
      ctx.announce(t("draw.rejected", { reason: t("draw.reason.foreign") }));
      return;
    case "loses_link":
      ctx.announce(t("draw.rejected", { reason: t("draw.reason.link") }));
      return;
    case "too_large":
    case "no_memory":
      ctx.announce(t("draw.rejected", { reason: t("draw.reason.limit") }));
      return;
    case "not_ready":
      ctx.announce(t("draw.rejected", { reason: t("draw.reason.not_ready") }));
      return;
    case "stale":
    case "closed":
    case "no_preview":
    case "unknown_tool":
      ctx.announce(t("draw.rejected", { reason: t("draw.reason.invalid") }));
      return;
  }
}
