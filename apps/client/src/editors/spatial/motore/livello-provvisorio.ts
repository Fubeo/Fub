// L'id provvisorio di un livello che nel file non ne ha uno. Il motore conosce i
// livelli per id: a un gesto, o a un comando, in un livello senza si dà un id
// che nel file non c'è ancora, e che da lì viaggia come quello di ogni altro
// livello.
//
// - La sessione (`sessione.ts`) lo scrive nella copia del motore, e solo lì,
//   prima di mandare la richiesta (`preparaLivello`).
// - L'editor lo scrive nel file nello stesso passo di ciò che il motore ha
//   disegnato (`scriviOps`): un solo Annulla toglie tutti e due. Un rifiuto
//   non scrive niente.
//
// Il livello si ritrova come la selezione (`follow-text.ts`): se intanto il
// disegno è cambiato, è lui o nessuno, mai un altro al suo posto.
import { keyOf } from "../describe";
import type { LivelloScelto } from "../livello-corrente";
import { SceneEngine } from "../scene/engine";
import { elementChildren, type ElementPart } from "../scene/model";
import type { Op } from "../scene/ops";
import { t } from "../strings";
import { gesture } from "../tools/edit";
import type { LayerInfo } from "../tools/hit";
import type { EditorContext } from "../tools/editor/context";
import { livelloDi, scelto } from "../tools/editor/follow-layer";
import { textFollower } from "../tools/editor/follow-text";
import { layerTitle } from "../tools/editor/helpers";

/// Un id dato: il livello, com'era quando gli è stato dato; `null` se è passato
/// troppo tempo per ritrovarlo.
interface Dato {
  readonly id: string;
  readonly name: string;
  livello: LivelloScelto | null;
  /// L'ultima copia preparata, e da quale testo.
  pronta: { readonly testo: string; readonly esito: LivelloPreparato } | null;
}

/// Il livello di una richiesta nella copia del motore: il suo id, e il testo che
/// la copia deve avere (`null`: quello del documento); oppure il livello non c'è più.
export type LivelloPreparato =
  | { readonly layer: string; readonly copia: string | null }
  | { readonly andato: string };

/// Quanti livelli di un editor si tengono da ritrovare, coi loro testi: bastano
/// quelli dei gesti e delle finestre ancora aperti.
const AL_PIU = 8;

/// Gli id dati, per id: la sessione del motore non conosce l'editor.
const dati = new Map<string, Dato>();
const perEditor = new WeakMap<EditorContext, Dato[]>();

/// L'id con cui il motore chiama `layer`, che nel file non ne ha: lo stesso
/// finché il disegno non cambia.
export function idProvvisorio(ctx: EditorContext, layer: LayerInfo): string {
  let suoi = perEditor.get(ctx);
  if (suoi === undefined) {
    const nuovi: Dato[] = [];
    suoi = nuovi;
    perEditor.set(ctx, nuovi);
    ctx.life.add(() => {
      for (const dato of nuovi) dati.delete(dato.id);
    });
  }
  const livello = scelto(ctx, keyOf(layer));
  const gia = suoi.find((dato) => dato.livello?.key === livello.key && dato.livello.text === livello.text);
  if (gia !== undefined) return gia.id;
  const dato: Dato = { id: ctx.newIds().next("layer"), name: layerTitle(layer), livello, pronta: null };
  suoi.push(dato);
  dati.set(dato.id, dato);
  const vecchio = suoi[suoi.length - 1 - AL_PIU];
  if (vecchio !== undefined) {
    vecchio.livello = null;
    vecchio.pronta = null;
  }
  return dato.id;
}

/// Se `id` è provvisorio: dato a un livello, e non ancora nel file.
export function eProvvisorio(ctx: EditorContext, id: string): boolean {
  return dati.has(id) && ctx.engine.holder(id) === null;
}

/// La copia del motore per una richiesta nel livello `layer`, dal testo `testo`
/// del documento. `null` se l'id è di un livello del file.
export function preparaLivello(layer: string, testo: string): LivelloPreparato | null {
  const dato = dati.get(layer);
  if (dato === undefined) return null;
  if (dato.pronta?.testo !== testo) dato.pronta = { testo, esito: prepara(dato, testo) };
  return dato.pronta.esito;
}

function prepara(dato: Dato, testo: string): LivelloPreparato {
  // Il passo l'ha già scritto: da qui il livello è come ogni altro, e un
  // disegno grande non si rilegge a ogni gesto.
  if (testo.includes(`id="${dato.id}"`)) return { layer: dato.id, copia: null };
  const andato = { andato: dato.name };
  const engine = SceneEngine.open(testo);
  if (dato.livello === null) return andato;
  const { key, text } = dato.livello;
  const adesso = text === testo ? key : textFollower(SceneEngine.open(text), engine)(key);
  if (adesso === null || engine.model === null) return andato;
  const nodo = elementChildren(engine.model.root).find((uno, at) => keyOf({ id: uno.facts.id, path: [at] }) === adesso);
  if (nodo === undefined || !eLivello(nodo)) return andato;
  if (nodo.facts.id !== null) return { layer: nodo.facts.id, copia: null };
  const path = adesso.slice(1).split(".").map(Number);
  if (engine.apply({ op: "ident", path, tag: "g", id: dato.id }).outcome !== "applied") return andato;
  return { layer: dato.id, copia: engine.normalized };
}

const eLivello = (nodo: ElementPart): boolean => nodo.kind === "container" && nodo.details?.role === "layer";

/// Il livello `id` di un gesto nel disegno di adesso, anche se l'id è
/// provvisorio; `null` se non c'è.
export function livelloDelGesto(ctx: EditorContext, id: string): LayerInfo | null {
  return ctx.currentIndex().layers.find((each) => each.id === id) ?? livelloDi(ctx, dati.get(id)?.livello ?? null);
}

/// Scrive in un passo `name` le operazioni che il motore ha dato, e con loro il
/// livello provvisorio che nominano. Falso se non si è scritto niente: lo si è
/// detto.
export function scriviOps(ctx: EditorContext, name: Parameters<EditorContext["commit"]>[0], ops: readonly Op[]): boolean {
  const complete = completaOps(ctx, ops);
  return complete !== null && ctx.commit(name, gesture(complete)) !== null;
}

/// Le operazioni `ops`, col livello provvisorio che nominano
/// scritto nel file per primo. `null` se quel livello non c'è più: lo si è
/// detto, e non si scrive niente.
function completaOps(ctx: EditorContext, ops: readonly Op[]): readonly Op[] | null {
  let complete = ops;
  for (const dato of perEditor.get(ctx) ?? []) {
    if (!nomina(ops, dato.id) || ctx.engine.holder(dato.id) !== null) continue;
    const layer = livelloDi(ctx, dato.livello);
    if (layer === null) {
      ctx.announce(t("draw.layer.gone", { name: dato.name }));
      return null;
    }
    // Un altro gli ha dato un id intanto: vale quello.
    complete = layer.id !== null
      ? (conId(complete, dato.id, layer.id) as readonly Op[])
      : [{ op: "ident", path: layer.path, tag: "g", id: dato.id }, ...complete];
  }
  return complete;
}

function nomina(valore: unknown, id: string): boolean {
  if (typeof valore !== "object" || valore === null) return valore === id;
  return Object.values(valore).some((uno) => nomina(uno, id));
}

function conId(valore: unknown, da: string, a: string): unknown {
  if (valore === da) return a;
  if (Array.isArray(valore)) return valore.map((uno) => conId(uno, da, a));
  if (typeof valore !== "object" || valore === null) return valore;
  return Object.fromEntries(Object.entries(valore).map(([nome, uno]) => [nome, conId(uno, da, a)]));
}
