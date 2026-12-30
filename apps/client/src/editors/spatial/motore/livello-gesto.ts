// Il livello corrente visto dal motore del disegno. Il motore conosce i livelli
// per id: di uno senza non sa niente, e senza un livello disegna nel più alto
// che si vede e non è bloccato. Quando il livello corrente è un altro, il gesto
// finirebbe nel posto sbagliato: lo fanno allora gli strumenti di Fub, che
// danno un id al livello nello stesso passo del disegno. Chi c'è solo nel
// motore si ferma e lo dice con un avviso, il cui pulsante dà l'id al livello.
import type { DrawingTool } from "../../../host/contract";
import { notify, type NoticeHandle } from "../../../ui/notify";
import { t } from "../strings";
import { destinationIn } from "../tools/edit";
import type { LayerInfo } from "../tools/hit";
import type { EditorContext } from "../tools/editor/context";
import { ricorda } from "../tools/editor/follow-layer";
import { layerRefusal, layerTitle } from "../tools/editor/helpers";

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
/// comando vale lì. Senza un livello con un id sceglie il ponte.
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

/// L'avviso a galla di un editor, col livello e lo strumento di cui parla.
interface Avviso {
  readonly handle: NoticeHandle;
  readonly livello: () => LayerInfo | null;
  readonly strumento: string;
}
const avvisi = new WeakMap<EditorContext, Avviso>();

const strumentoDi = (ctx: EditorContext): string => ctx.motoreTool ?? ctx.tool;

/// Toglie l'avviso dell'editor quando non vale più: il livello è pronto, non
/// c'è più o non è quello corrente, lo strumento è un altro, l'editor è chiuso.
export function rivediAvviso(ctx: EditorContext): void {
  const avviso = avvisi.get(ctx);
  if (avviso === undefined) return;
  if (!ctx.disposed && ctx.editable() && avviso.strumento === strumentoDi(ctx)) {
    const suo = avviso.livello();
    const muto = livelloMuto(ctx);
    if (suo !== null && muto !== null && suo.path.join(".") === muto.path.join(".")) return;
  }
  avvisi.delete(ctx);
  avviso.handle.withdraw();
}

/// Dà un id al livello che `livello` ritrova, in un passo suo che non cambia
/// altro: da lì il motore lo conosce.
function prepara(ctx: EditorContext, livello: () => LayerInfo | null, name: string): void {
  if (ctx.disposed || !ctx.editable()) return;
  ctx.cancelGesture();
  const layer = livello();
  if (layer === null) {
    ctx.announce(t("draw.layer.gone", { name }));
    return;
  }
  const to = destinationIn(layer, ctx.newIds());
  if (to === null || !ctx.writeLayers("draw.action.layer_prepare", { ops: to.prelude, keys: [] }, to.parent)) return;
  ctx.announce(t("draw.layer.prepared", { name }));
}

/// Dice perché lo strumento, o il comando con la sua `frase`, che c'è solo nel
/// motore non disegna in `layer`, e offre di preparare il livello. Un livello nascosto, bloccato o schiacciato
/// dice il suo perché: prepararlo non basterebbe.
export function diceMuto(ctx: EditorContext, layer: LayerInfo, frase: "draw.layer.engine" | "draw.layer.engine.command" = "draw.layer.engine"): void {
  const name = layerTitle(layer);
  const altro = layerRefusal(layer) ?? (destinationIn(layer, ctx.newIds()) === null ? "draw.layer.flat" : null);
  if (altro !== null) {
    ctx.announce(t(altro, { name }));
    return;
  }
  const livello = ricorda(ctx, layer);
  const prima = avvisi.get(ctx);
  // Un posto solo: chi riprova riscrive lo stesso avviso. Resta finché serve, e
  // c'è anche col centro notifiche aperto, che i pulsanti non li ha.
  const handle = notify(
    t(frase, { name }),
    "info",
    { label: t("draw.layer.prepare"), hint: t("draw.layer.prepare.hint", { name }), run: () => prepara(ctx, livello, name) },
    { slot: "draw-layer", persist: true, sole: true },
  );
  avvisi.set(ctx, { handle, livello, strumento: strumentoDi(ctx) });
  if (prima === undefined) ctx.life.add(() => rivediAvviso(ctx));
  else prima.handle.withdraw();
}
