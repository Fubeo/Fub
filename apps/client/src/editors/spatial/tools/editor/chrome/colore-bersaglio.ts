// Che cosa si colora: il riempimento o il contorno. La stessa scelta vale nella
// scheda del colore e nel menu radiale.

import { strumentoConRiempimento } from "../../../motore/stile-forme";
import { customColor } from "../../palette";
import type { EditorContext } from "../context";

export type BersaglioColore = "fill" | "stroke";

/// Lo strumento in mano (quello del motore conta più di quello di Fub) ha un
/// riempimento. Solo il Completo li distingue.
export const conRiempimento = (ctx: EditorContext): boolean =>
  ctx.workspace === "full" && strumentoConRiempimento(ctx.tool, ctx.motoreTool);

/// Ciò che si colora adesso: la scelta fatta, o il contorno se non c'è un riempimento.
export const bersaglioColore = (ctx: EditorContext): BersaglioColore => (conRiempimento(ctx) ? ctx.paintTarget : "stroke");

/// Il colore di `target`, `none` per nessuno.
export function coloreDi(ctx: EditorContext, target: BersaglioColore): string {
  if (ctx.workspace !== "full") return ctx.style().color;
  if (target === "fill") return ctx.shapeFill === "vuoto" ? "none" : (ctx.fillColor ?? ctx.style().color);
  return ctx.strokeNone ? "none" : ctx.style().color;
}

/// Colora `target`. I colori recenti li ricorda chi chiama: un trascinamento
/// nella scheda conta una volta sola.
export function colora(ctx: EditorContext, target: BersaglioColore, next: string): void {
  if (ctx.workspace !== "full") {
    if (next !== "none") ctx.setColor(next, true);
    return;
  }
  if (target === "fill") {
    if (next === "none") {
      ctx.shapeFill = "vuoto";
    } else {
      ctx.fillColor = next;
      if (ctx.shapeFill === "vuoto") ctx.shapeFill = "pieno";
    }
    ctx.syncShapeFill?.();
  } else if (next === "none") {
    ctx.strokeNone = true;
  } else {
    ctx.strokeNone = false;
    ctx.setColor(next, true);
  }
  ctx.syncPenOptions();
}

/// Scambia riempimento e contorno, con le loro opacità.
export function scambiaColori(ctx: EditorContext): void {
  const fill = coloreDi(ctx, "fill");
  const stroke = coloreDi(ctx, "stroke");
  if (fill !== "none") ctx.rememberColors(...[fill, ctx.style().color].flatMap((each) => customColor(each) ?? []));
  colora(ctx, "fill", stroke);
  colora(ctx, "stroke", fill);
  [ctx.fillOpacity, ctx.strokeOpacity] = [ctx.strokeOpacity, ctx.fillOpacity];
  ctx.syncPenOptions();
}
