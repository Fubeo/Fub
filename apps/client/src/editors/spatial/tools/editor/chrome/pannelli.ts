// I pannelli che la ricerca Ctrl+/ del Disegno completo nomina (Campioni, Sfumatura, Elaborazione
// tracciati…): in Fub sono sezioni delle schede Design e Risorse. La voce mostra la scheda e
// porta il fuoco sul titolo della sezione, aperta; spenta, dice che cosa manca perché si veda.
import { t } from "../../../strings";
import { lookOf } from "../../look";
import type { EditorContext } from "../context";

/// Che cosa deve esserci nella selezione perché la sezione si veda: le stesse regole del `quando`
/// con cui il Completo le registra.
type Serve = "oggetto" | "testo" | "niente";

interface Pannello {
  readonly scheda: "design" | "risorse";
  /// La sezione registrata dal Completo (`completo/*-sezione.ts`).
  readonly sezione: string;
  readonly serve?: Serve;
}

export const VOCI_PANNELLI: ReadonlyMap<string, Pannello> = new Map<string, Pannello>([
  ["align", { scheda: "design", sezione: "allinea" }],
  ["color", { scheda: "design", sezione: "color" }],
  ["color_guide", { scheda: "design", sezione: "color_guide" }],
  ["stroke", { scheda: "design", sezione: "contorno" }],
  ["gradient", { scheda: "design", sezione: "sfumatura" }],
  ["transform", { scheda: "design", sezione: "trasforma" }],
  ["pathfinder", { scheda: "design", sezione: "pathfinder", serve: "oggetto" }],
  ["blend", { scheda: "design", sezione: "blend", serve: "oggetto" }],
  ["character", { scheda: "design", sezione: "character", serve: "testo" }],
  ["paragraph", { scheda: "design", sezione: "paragraph", serve: "testo" }],
  ["artboards", { scheda: "design", sezione: "artboards", serve: "niente" }],
  ["swatches", { scheda: "risorse", sezione: "swatches" }],
  ["color_themes", { scheda: "risorse", sezione: "temi" }],
]);

/// La bacchetta magica: in VectorCraft è un pannello, in Fub le sue opzioni stanno nella fila
/// dello strumento, che si vede quando lo strumento è scelto.
const BACCHETTA = "magic_wand";
const STRUMENTO_BACCHETTA = "magicWand";

/// Quanti fotogrammi si aspetta che la sezione si monti: le schede si rifanno al fotogramma dopo.
const ATTESA = 10;

/// Lo stato di una voce di pannello: `null` se si apre, il perché se è spenta, `undefined` se
/// non è una di loro.
export function vocePannello(ctx: EditorContext, id: string): string | null | undefined {
  if (id === BACCHETTA) return ctx.editable() ? null : t("draw.disabled.read_only");
  const pannello = VOCI_PANNELLI.get(id);
  if (pannello === undefined) return undefined;
  if (pannello.serve === undefined) return null;
  const scelti = ctx.selectedUnits();
  if (pannello.serve === "niente") return scelti.length === 0 ? null : t("draw.disabled.needs_nothing");
  if (pannello.serve === "oggetto") return scelti.length > 0 ? null : t("draw.disabled.no_selection");
  const model = ctx.engine.model;
  return model !== null && scelti.length > 0 && lookOf(model, scelti).family.count > 0 ? null : t("draw.disabled.needs_text");
}

/// Apre il pannello `id`; falso se non è una voce di pannello.
export function apriPannello(ctx: EditorContext, id: string): boolean {
  if (id === BACCHETTA) {
    if (ctx.motoreTool !== STRUMENTO_BACCHETTA) ctx.sceltaMotore(STRUMENTO_BACCHETTA);
    return true;
  }
  const pannello = VOCI_PANNELLI.get(id);
  if (pannello === undefined) return false;
  const design = pannello.scheda === "design";
  if (design) ctx.showPanel(true, false);
  else ctx.showResources(true, false);
  const attesa = ctx.life.child();
  let restano = ATTESA;
  let fotogramma = 0;
  attesa.add(() => cancelAnimationFrame(fotogramma));
  const porta = (): void => {
    if (ctx.portaSezione(pannello.scheda, pannello.sezione)) return attesa.close();
    if (restano-- > 0) {
      fotogramma = requestAnimationFrame(porta);
      return;
    }
    attesa.close();
    ctx.refuse(vocePannello(ctx, id) ?? t("draw.disabled.generic"));
  };
  porta();
  return true;
}
