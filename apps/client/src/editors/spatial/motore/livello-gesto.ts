// Il livello corrente visto dal motore del disegno. Il motore conosce i livelli
// per id, e senza un livello disegna nel più alto che si vede e non è bloccato.
// Un livello corrente senza id che non è quello gli va con un id provvisorio
// (`livello-provvisorio.ts`), che il passo del disegno scrive nel file. Le forme
// che Fub sa fare le fanno lì gli strumenti di Fub, che danno l'id al livello
// nello stesso passo.
import type { DrawingTool } from "../../../host/contract";
import { t } from "../strings";
import { destinationIn } from "../tools/edit";
import type { LayerInfo } from "../tools/hit";
import type { EditorContext } from "../tools/editor/context";
import { layerRefusal, layerTitle } from "../tools/editor/helpers";
import { eProvvisorio, idProvvisorio } from "./livello-provvisorio";

/// Il comando che vale sul livello corrente, che sta nel client: lo manda col
/// suo id di Fub (`layer`), e il ponte lo toglie prima del motore.
export const SUL_LIVELLO_CORRENTE = "disegno.object.arrange.sendToCurrentLayer";

/// Gli strumenti del motore che mettono nel livello corrente un oggetto nuovo.
/// Gli altri cambiano ciò che c'è, dove sta.
const DISEGNANO_NEL_LIVELLO: ReadonlySet<string> = new Set([
  "pen", "smartPen", "curvature", "pencil", "paintbrush", "blobBrush", "shaper",
  "rectangle", "roundedRectangle", "ellipse", "polygon", "star", "parametricShape", "flare",
  "lineSegment", "arc", "spiral", "rectangularGrid", "polarGrid",
  "type", "areaType", "verticalType", "verticalAreaType",
  "columnGraph", "stackedColumnGraph", "barGraph", "stackedBarGraph", "lineGraph", "areaGraph", "scatterGraph", "pieGraph", "radarGraph",
  "symbolSprayer", "dimension",
]);

/// I comandi che mettono nel disegno un oggetto nuovo, e lo mettono nel livello
/// corrente. Il ponte ha lo stesso elenco (`famiglie/livello_corrente.rs`).
/// `symbol.spray` e `shaper.scribble` non ci sono: li fa il gesto del loro
/// strumento, che porta il livello da sé.
export const METTONO_NEL_LIVELLO: ReadonlySet<string> = new Set([
  "disegno.dimension.create",
  "disegno.edit.paste",
  "disegno.edit.pasteInBack",
  "disegno.edit.pasteInFront",
  "disegno.edit.pasteInPlace",
  "disegno.edit.pasteOnAllArtboards",
  "disegno.edit.pasteWithoutFormatting",
  "disegno.graph.create",
  "disegno.path.blob",
  "disegno.path.create",
  "disegno.path.freehand",
  "disegno.shape.arc",
  "disegno.shape.ellipse",
  "disegno.shape.flare",
  "disegno.shape.line",
  "disegno.shape.polarGrid",
  "disegno.shape.polygon",
  "disegno.shape.rectangle",
  "disegno.shape.rectangularGrid",
  "disegno.shape.spiral",
  "disegno.shape.star",
  "disegno.symbol.addFromLibrary",
  "disegno.symbol.place",
  "disegno.text.create",
]);

/// I comandi che, con qualcosa di scelto, mettono accanto a quello, dove sta.
export const ACCANTO_AI_SCELTI: ReadonlySet<string> = new Set(["disegno.edit.pasteInBack", "disegno.edit.pasteInFront"]);

/// Il valore `valore` del comando `id` col livello corrente `livello`, se il
/// comando vale lì. Senza un livello (`livelloPerMotore`) sceglie il ponte.
export function colLivello(id: string, valore: Readonly<Record<string, unknown>>, livello: string | null): Readonly<Record<string, unknown>> {
  if (livello === null || "layer" in valore || (id !== SUL_LIVELLO_CORRENTE && !METTONO_NEL_LIVELLO.has(id))) return valore;
  return { ...valore, layer: livello };
}

/// Il livello corrente, se il motore metterebbe il disegno in un altro; `null`
/// se non c'è da badarci.
export function livelloMuto(ctx: EditorContext): LayerInfo | null {
  const layer = ctx.has("layers") ? ctx.currentLayer() : null;
  if (layer === null || layer.id !== null) return null;
  const suo = [...ctx.currentLayers()].reverse().find((each) => !each.hidden && !each.locked);
  return suo?.path.join(".") === layer.path.join(".") ? null : layer;
}

/// Il livello muto in cui lo strumento `tool` disegnerebbe.
export function mutoPer(ctx: EditorContext, tool: DrawingTool): LayerInfo | null {
  if (tool === "select" || (typeof tool === "object" && !DISEGNANO_NEL_LIVELLO.has(tool.engine.id))) return null;
  return livelloMuto(ctx);
}

/// Il livello muto in cui il comando `id` metterebbe un oggetto nuovo.
export function mutoPerComando(ctx: EditorContext, id: string): LayerInfo | null {
  if (!METTONO_NEL_LIVELLO.has(id) || (ACCANTO_AI_SCELTI.has(id) && ctx.selection.length > 0)) return null;
  return livelloMuto(ctx);
}

/// L'id del livello corrente per il motore: quello del file, o uno provvisorio
/// se non ne ha. `null` se il motore disegna già lì da sé, se lo strumento
/// `tool` non disegna in un livello, o se il disegno non ha livelli.
export function livelloPerMotore(ctx: EditorContext, tool?: DrawingTool): string | null {
  const layer = ctx.has("layers") ? ctx.currentLayer() : null;
  if (layer === null || layer.id !== null) return layer?.id ?? null;
  const muto = tool === undefined ? livelloMuto(ctx) : mutoPer(ctx, tool);
  return muto === null ? null : idProvvisorio(ctx, muto);
}

/// Il livello di un clic dello strumento `tool`. Se di mezzo c'è un livello senza
/// id, un tracciato aperto tiene il suo, `aperto`: la copia nuova che l'altro
/// chiederebbe al motore ne perderebbe i punti.
export function livelloPerClic(ctx: EditorContext, tool: DrawingTool, aperto: string | null | undefined): string | null {
  const tiene = aperto !== undefined && ((aperto !== null && eProvvisorio(ctx, aperto)) || mutoPer(ctx, tool) !== null);
  return tiene ? aperto : livelloPerMotore(ctx, tool);
}

/// Dice perché in `layer` non si disegna, se è nascosto, bloccato o schiacciato:
/// vero se l'ha detto.
export function rifiutaMuto(ctx: EditorContext, layer: LayerInfo): boolean {
  const perche = layerRefusal(layer) ?? (destinationIn(layer, ctx.newIds()) === null ? "draw.layer.flat" : null);
  if (perche === null) return false;
  ctx.announce(t(perche, { name: layerTitle(layer) }));
  return true;
}
