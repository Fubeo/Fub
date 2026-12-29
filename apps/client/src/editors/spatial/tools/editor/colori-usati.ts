// Colori usati nel disegno (con conteggio separato riempimenti/contorni) e
// ricolorazione globale in un passo solo della cronologia (`PLAN.md` Piano 8 T15).
// Modulo puro, senza DOM: riprende i conteggi finché il disegno, o un suo
// livello, non cambia (il `revision` del motore).

import type { Role } from "../../scene/analysis";
import { elementChildren, type ContainerNode, type DocumentModel, type ElementPart, type LeafNode } from "../../scene/model";
import type { Op } from "../../scene/ops";
import { Plan, plainAttributes } from "../arrange";
import type { NewIds } from "../edit";
import { FILLED, INKED, OUTLINED, paintText } from "../look";
import type { UsedColor } from "../swatches";

export const COLORI_USATI_DESIGN_MAX = 8;
export const COLORI_USATI_PICKER_MAX = 12;

export interface ColoriUsatiEntry extends UsedColor {
  readonly color: string;
  readonly uses: number;
  readonly fills: number;
  readonly strokes: number;
}

export interface RecolorResult {
  readonly ops: readonly Op[];
  readonly changed: number;
  readonly lockedSkipped: number;
}

const NOT_DRAWN: ReadonlySet<Role> = new Set(["defs", "title", "desc", "paper", "board", "resource"]);

interface MutableCounts {
  uses: number;
  fills: number;
  strokes: number;
}

/// Quando è cambiato l'ultima volta un contenitore, o ciò che contiene: il
/// `revision` del motore del disegno.
export type Revision = (node: ContainerNode) => number;

/// Il conto di un disegno, finché la sua radice non cambia.
const byModel = new WeakMap<DocumentModel, { readonly revision: number; readonly list: readonly ColoriUsatiEntry[] }>();
/// Il conto di un livello (un contenitore figlio della radice), finché né
/// lui né ciò che eredita cambiano: un tratto in un livello non riconta gli
/// altri.
const byLayer = new WeakMap<ContainerNode, { readonly revision: number; readonly fill: string | null; readonly stroke: string | null; readonly counts: ReadonlyMap<string, MutableCounts> }>();
/// Che cosa scrive un elemento senza figli: un livello cambiato si riconta
/// senza rileggere i suoi elementi. Un elemento senza figli non cambia mai:
/// un passo che lo tocca lo sostituisce (`Tree.splice`).
interface LeafPaint {
  /// Il colore scritto, `null` se non è un colore (`none`, `currentColor`),
  /// `undefined` se non c'è e si eredita.
  readonly fill: string | null | undefined;
  readonly stroke: string | null | undefined;
}
const byLeaf = new WeakMap<ElementPart, LeafPaint>();

/// Normalizza un valore colore CSS/SVG in `#rrggbb` minuscolo; restituisce `null`
/// per `none`, `currentColor`, `url(...)` o valori non riconosciuti.
export function normalizzaColoreHex(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === "none" || trimmed.toLowerCase() === "currentcolor") {
    return null;
  }
  const normalized = paintText(trimmed);
  if (!normalized.startsWith("#") || normalized.length !== 7) return null;
  return normalized.toLowerCase();
}

function ownPaint(attrs: ReadonlyMap<string, string>, channel: "fill" | "stroke"): string | null | undefined {
  const raw = attrs.get(channel);
  return raw === undefined ? undefined : normalizzaColoreHex(raw);
}

function leafPaint(leaf: LeafNode): LeafPaint {
  const known = byLeaf.get(leaf);
  if (known !== undefined) return known;
  const attrs = plainAttributes(leaf);
  const paint: LeafPaint = { fill: ownPaint(attrs, "fill"), stroke: ownPaint(attrs, "stroke") };
  byLeaf.set(leaf, paint);
  return paint;
}

function bump(counts: Map<string, MutableCounts>, hex: string, fills: number, strokes: number, uses: number): void {
  let entry = counts.get(hex);
  if (entry === undefined) {
    entry = { uses: 0, fills: 0, strokes: 0 };
    counts.set(hex, entry);
  }
  entry.fills += fills;
  entry.strokes += strokes;
  entry.uses += uses;
}

/// Conta in `counts` i colori di `part` e di ciò che contiene, se eredita
/// `fill` e `stroke`.
function countPart(part: ElementPart, fill: string | null, stroke: string | null, counts: Map<string, MutableCounts>): void {
  const details = part.details;
  if (!details || NOT_DRAWN.has(details.role)) return;
  const role = details.role;
  if (part.kind === "container") {
    const attrs = plainAttributes(part);
    const ownFill = ownPaint(attrs, "fill");
    const ownStroke = ownPaint(attrs, "stroke");
    walk(part, ownFill === undefined ? fill : ownFill, ownStroke === undefined ? stroke : ownStroke, counts);
    return;
  }
  const paint = leafPaint(part);
  const nextFill = paint.fill === undefined ? fill : paint.fill;
  const nextStroke = paint.stroke === undefined ? stroke : paint.stroke;
  const filled = (role === "text" || FILLED.has(role) || INKED.has(role)) && nextFill !== null;
  const outlined = OUTLINED.has(role) && nextStroke !== null;
  // Un elemento che usa lo stesso colore per riempire e per il contorno lo
  // usa una volta.
  if (filled && outlined && nextFill === nextStroke) {
    bump(counts, nextFill, 1, 1, 1);
    return;
  }
  if (filled) bump(counts, nextFill, 1, 0, 1);
  if (outlined) bump(counts, nextStroke, 0, 1, 1);
}

/// Conta in `counts` i colori dentro `container`, i cui figli ereditano
/// `fill` e `stroke`.
function walk(container: ContainerNode, fill: string | null, stroke: string | null, counts: Map<string, MutableCounts>): void {
  for (const child of elementChildren(container)) countPart(child, fill, stroke, counts);
}

function collectAllColors(model: DocumentModel, revision: Revision): readonly ColoriUsatiEntry[] {
  const now = revision(model.root);
  const cached = byModel.get(model);
  if (cached !== undefined && cached.revision === now) return cached.list;

  const rootAttrs = plainAttributes(model.root);
  const rootFill = normalizzaColoreHex(rootAttrs.get("fill"));
  const rootStroke = normalizzaColoreHex(rootAttrs.get("stroke"));
  const counts = new Map<string, MutableCounts>();
  for (const child of elementChildren(model.root)) {
    const details = child.details;
    if (!details || NOT_DRAWN.has(details.role)) continue;
    if (child.kind !== "container") {
      // Un elemento sciolto nella radice: si conta da sé.
      countPart(child, rootFill, rootStroke, counts);
      continue;
    }
    const attrs = plainAttributes(child);
    const own = ownPaint(attrs, "fill");
    const ownStroke = ownPaint(attrs, "stroke");
    const fill = own === undefined ? rootFill : own;
    const stroke = ownStroke === undefined ? rootStroke : ownStroke;
    const at = revision(child);
    let layer = byLayer.get(child);
    if (layer === undefined || layer.revision !== at || layer.fill !== fill || layer.stroke !== stroke) {
      const mine = new Map<string, MutableCounts>();
      walk(child, fill, stroke, mine);
      layer = { revision: at, fill, stroke, counts: mine };
      byLayer.set(child, layer);
    }
    for (const [hex, c] of layer.counts) bump(counts, hex, c.fills, c.strokes, c.uses);
  }

  const list: ColoriUsatiEntry[] = [...counts.entries()].map(([color, c]) => ({
    color,
    uses: c.uses,
    fills: c.fills,
    strokes: c.strokes,
  }));
  list.sort((a, b) => b.uses - a.uses);
  byModel.set(model, { revision: now, list });
  return list;
}

/// I colori scritti nel disegno (esclusi `none`, `currentColor` e campioni),
/// ordinati dal più usato con conteggio separato di riempimenti e contorni.
///
/// `revision` è quello del motore che tiene `model`: il conto si riprende
/// finché il disegno non cambia, e dopo un passo si riconta solo il livello
/// che il passo ha toccato.
export function coloriUsatiNelDisegno(
  model: DocumentModel,
  revision: Revision,
  limit = COLORI_USATI_DESIGN_MAX,
): readonly ColoriUsatiEntry[] {
  const all = collectAllColors(model, revision);
  return limit > 0 ? all.slice(0, limit) : all;
}

type Channel = "fill" | "stroke";
const CHANNELS: readonly Channel[] = ["fill", "stroke"];

/// Vero se `leaf` si vede col colore del canale `channel` che eredita: gli
/// stessi elementi che [`coloriUsatiNelDisegno`] conta.
function drawsWith(leaf: LeafNode, channel: Channel): boolean {
  const role = leaf.details!.role;
  return channel === "fill" ? role === "text" || FILLED.has(role) || INKED.has(role) : OUTLINED.has(role);
}

/// Gli elementi dentro `container` che si vedono col colore di `channel` che
/// ereditano da lui, liberi e bloccati.
function heirs(container: ContainerNode, channel: Channel, locked: boolean, free: ElementPart[], blocked: ElementPart[]): void {
  for (const child of elementChildren(container)) {
    const details = child.details;
    if (!details || NOT_DRAWN.has(details.role)) continue;
    if (plainAttributes(child).get(channel) !== undefined) continue;
    const isLocked = locked || details.locked === true;
    if (child.kind === "container") heirs(child, channel, isLocked, free, blocked);
    else if (drawsWith(child, channel)) (isLocked ? blocked : free).push(child);
  }
}

/// Produce in un solo `Plan` le operazioni `set` che sostituiscono ogni
/// riempimento e contorno scritto con `fromColor` nel nuovo `toColor`,
/// saltando gli oggetti (o livelli/gruppi) bloccati. Un colore che gli oggetti
/// ereditano si cambia dov'è scritto; se lì non si può scrivere (la radice) o
/// lo eredita anche un oggetto bloccato, si scrive su chi è libero.
///
/// `changed` e `lockedSkipped` contano gli oggetti, come `uses`: uno con lo
/// stesso colore per riempimento e contorno vale una volta.
export function ricoloraColoreOps(
  model: DocumentModel,
  fromColor: string,
  toColor: string,
  ids: NewIds,
): RecolorResult {
  const fromHex = normalizzaColoreHex(fromColor);
  const toHex = normalizzaColoreHex(toColor);
  if (fromHex === null || toHex === null || fromHex === toHex) {
    return { ops: [], changed: 0, lockedSkipped: 0 };
  }

  const patches = new Map<ElementPart, Partial<Record<Channel, string>>>();
  const changed = new Set<ElementPart>();
  const skipped = new Set<ElementPart>();
  const write = (node: ElementPart, channel: Channel): void => {
    patches.set(node, { ...patches.get(node), [channel]: toHex });
  };

  /// Il colore che i figli di `container` ereditano da `channel` cambia: lì
  /// dov'è scritto se si può, se no sui figli.
  const inherited = (container: ContainerNode, channel: Channel, locked: boolean, writable: boolean): void => {
    const free: ElementPart[] = [];
    const blocked: ElementPart[] = [];
    heirs(container, channel, locked, free, blocked);
    for (const each of free) changed.add(each);
    for (const each of blocked) skipped.add(each);
    if (free.length === 0) return;
    if (writable && blocked.length === 0) {
      write(container, channel);
      return;
    }
    for (const child of elementChildren(container)) {
      const details = child.details;
      if (!details || NOT_DRAWN.has(details.role) || details.locked === true) continue;
      if (plainAttributes(child).get(channel) !== undefined) continue;
      if (child.kind === "container") inherited(child, channel, false, true);
      else if (drawsWith(child, channel)) write(child, channel);
    }
  };

  const visit = (node: ElementPart, locked: boolean): void => {
    const details = node.details;
    if (!details || NOT_DRAWN.has(details.role)) return;
    const isLocked = locked || details.locked === true;
    const attrs = plainAttributes(node);
    for (const channel of CHANNELS) {
      if (normalizzaColoreHex(attrs.get(channel)) !== fromHex) continue;
      if (node.kind === "container") {
        inherited(node, channel, isLocked, true);
      } else if (!drawsWith(node, channel)) {
        // Un colore che non si vede, come il riempimento di una linea, non è fra gli usati.
        continue;
      } else if (isLocked) {
        skipped.add(node);
      } else {
        write(node, channel);
        changed.add(node);
      }
    }
    if (node.kind === "container") for (const child of elementChildren(node)) visit(child, isLocked);
  };

  const rootAttrs = plainAttributes(model.root);
  for (const channel of CHANNELS) {
    if (normalizzaColoreHex(rootAttrs.get(channel)) === fromHex) inherited(model.root, channel, false, false);
  }
  for (const child of elementChildren(model.root)) visit(child, false);

  const plan = new Plan(model, ids);
  for (const [node, attrs] of patches) {
    plan.ops.push({ op: "set", id: plan.idOf(node, node.details?.role === "layer" ? "layer" : "object"), attrs });
  }
  return { ops: plan.finish([]).ops, changed: changed.size, lockedSkipped: skipped.size };
}
