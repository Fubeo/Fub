// «Incolla codice» su una lavagna che ha già gli id della lista (LIC T25).
//
// «Copia come codice» scrive ogni scheda come `add_card` col suo id: incollata
// sulla stessa lavagna, la lista nominerebbe schede che ci sono già, e il
// nucleo la rifiuterebbe (`duplicate_id`). Qui la lista si traduce, prima di
// controllarla e di scriverla, con le operazioni che il nucleo ha già:
//
// - «Aggiorna le schede»: ogni `add_card` con un id della lavagna diventa la
//   `set` di quella scheda al suo posto nell'ordine, coi campi che la lista
//   porta (posto, misura, testo, colore, campi sconosciuti); ogni `connect` con
//   l'id di un arco la `set` dell'arco; un tratto che il livello ha già lo
//   sostituisce, se è cambiato. Ciò che la lista non nomina resta com'è.
// - «Aggiungi come copie»: le schede e gli archi coi nomi presi prendono un id
//   nuovo, le operazioni che li nominano lo seguono (nei campi che `OPS` del
//   nucleo dichiara id di schede), e il blocco si sposta come un Ctrl+V.
//
// Una scheda contro un gruppo, o una scheda contro un arco, non si traduce:
// `set` non cambia il tipo, e la lista si ferma con un problema.

import { CANVAS_CLIPBOARD_VERSION, placedSelection, type CanvasClipboard } from "./clipboard";
import { INK_KEY } from "./ink-record";
import { strokeKey } from "./code-text";
import type { CanvasDocument, CanvasNode } from "./model";
import { moveStrokesOp, type StoredInkStroke } from "./operation";
import type { CanvasInkLayer } from "./wasm/core";

type Op = Record<string, unknown>;

/** Gli id della lista che la lavagna ha già. */
export interface CodeClashes {
  readonly cards: readonly string[];
  readonly edges: readonly string[];
  /** I tratti che il loro livello ha già. */
  readonly strokes: number;
}

/** Un id della lavagna che la lista usa per una cosa di un altro tipo. */
export interface CodeKindClash {
  /** L'operazione, da zero. */
  readonly index: number;
  readonly id: string;
  /** Che cos'è sulla lavagna: il tipo della scheda, o `edge`. */
  readonly kind: string;
}

export type CodeClashReading =
  | { readonly ok: true; readonly clashes: CodeClashes | null }
  | { readonly ok: false; readonly kind: CodeKindClash };

const isRecord = (value: unknown): value is Op => typeof value === "object" && value !== null && !Array.isArray(value);

/** L'id che una `add_card` dà alla scheda: dentro `node` nella forma intera, se no `id`. */
function cardId(op: Op): string | null {
  const id = isRecord(op.node) ? op.node.id : op.id;
  return typeof id === "string" ? id : null;
}

/** L'id che una `connect` dà all'arco. */
function edgeId(op: Op): string | null {
  const id = isRecord(op.edge) ? op.edge.id : op.id;
  return typeof id === "string" ? id : null;
}

/** Il tipo della scheda di una `add_card`, come lo legge il nucleo. */
function cardKind(op: Op): string {
  if (isRecord(op.node)) return typeof op.node.type === "string" ? op.node.type : "";
  if (typeof op.type === "string") return op.type;
  if (op.label !== undefined) return "group";
  if (op.file !== undefined) return "file";
  if (op.url !== undefined) return "link";
  return "text";
}

/** Il livello d'inchiostro di `layer` (`"board"` o `{node}`) sulla lavagna: i tratti per id. */
function layerStrokes(doc: CanvasDocument, layer: unknown): Map<string, unknown> {
  const holder = layer === "board" ? doc
    : isRecord(layer) && typeof layer.node === "string" ? doc.nodes.find((node) => node.id === layer.node) : undefined;
  const ink = holder ? (holder as Record<string, unknown>)[INK_KEY] : undefined;
  const strokes = isRecord(ink) && Array.isArray(ink.strokes) ? ink.strokes : [];
  return new Map(strokes.filter(isRecord).filter((stroke) => typeof stroke.id === "string").map((stroke) => [stroke.id as string, stroke]));
}

/**
 * Gli id della lista che la lavagna ha già: le schede di `add_card`, gli
 * archi di `connect` e i tratti di `add_strokes`. Un id preso da una cosa di
 * un altro tipo (una scheda di testo contro un gruppo, una scheda contro un
 * arco) ferma la lettura.
 */
export function codeClashes(doc: CanvasDocument, ops: readonly unknown[]): CodeClashReading {
  const nodes = new Map(doc.nodes.map((node) => [node.id, node.type as string]));
  const edges = new Set(doc.edges.map((edge) => edge.id));
  const cards: string[] = [];
  const links: string[] = [];
  let strokes = 0;
  for (const [index, op] of ops.entries()) {
    if (!isRecord(op)) continue;
    if (op.op === "add_card") {
      const id = cardId(op);
      if (id === null) continue;
      if (edges.has(id)) return { ok: false, kind: { index, id, kind: "edge" } };
      const kind = nodes.get(id);
      if (kind === undefined) continue;
      if (kind !== cardKind(op)) return { ok: false, kind: { index, id, kind } };
      cards.push(id);
    } else if (op.op === "connect") {
      const id = edgeId(op);
      if (id === null) continue;
      const kind = nodes.get(id);
      if (kind !== undefined) return { ok: false, kind: { index, id, kind } };
      if (edges.has(id)) links.push(id);
    } else if (op.op === "add_strokes" && Array.isArray(op.strokes)) {
      const taken = layerStrokes(doc, op.layer);
      strokes += op.strokes.filter((stroke) => isRecord(stroke) && typeof stroke.id === "string" && taken.has(stroke.id)).length;
    }
  }
  const clashes = cards.length + links.length + strokes > 0 ? { cards, edges: links, strokes } : null;
  return { ok: true, clashes };
}

/** I campi della forma breve di `add_card` che una `set` può scrivere com'è. */
const CARD_FIELDS = ["text", "file", "url", "label", "x", "y", "width", "height", "color", "subpath"] as const;

/** Le punte di `ends` come campi dell'arco. */
const ENDS: Readonly<Record<string, Op>> = {
  arrow: { fromEnd: null, toEnd: "arrow" },
  none: { fromEnd: null, toEnd: "none" },
  both: { fromEnd: "arrow", toEnd: "arrow" },
};

function cardFields(op: Op): Op {
  if (isRecord(op.node)) {
    const { id: _id, type: _type, ...fields } = op.node;
    return fields;
  }
  const fields: Op = {};
  for (const key of CARD_FIELDS) if (op[key] !== undefined) fields[key] = op[key];
  return fields;
}

function edgeFields(op: Op): Op {
  if (isRecord(op.edge)) {
    const { id: _id, ...fields } = op.edge;
    return fields;
  }
  const fields: Op = {};
  if (op.from !== undefined) fields.fromNode = op.from;
  if (op.to !== undefined) fields.toNode = op.to;
  if (op.label !== undefined) fields.label = op.label;
  if (op.color !== undefined) fields.color = op.color;
  // `sides: "auto"` sceglie i lati al momento: aggiornando, restano quelli di adesso.
  if (isRecord(op.sides)) {
    if (op.sides.from !== undefined) fields.fromSide = op.sides.from;
    if (op.sides.to !== undefined) fields.toSide = op.sides.to;
  }
  if (typeof op.ends === "string" && ENDS[op.ends]) Object.assign(fields, ENDS[op.ends]);
  return fields;
}

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/** I tratti del livello che il nucleo disegna: gli altri si conservano, e cancellarli è un errore. */
function drawnStrokes(layers: readonly CanvasInkLayer[], layer: unknown): Set<string> {
  const read = layers.find((item) => sameJson(item.layer, layer));
  return new Set((read?.strokes ?? []).filter((stroke) => stroke.drawn).map((stroke) => stroke.id));
}

/** Le operazioni che cambiano i tratti di un livello che c'è già. */
const INK_OPS: ReadonlySet<unknown> = new Set([
  "add_strokes", "erase_strokes", "draw", "move_strokes", "restyle_strokes", "erase_along",
]);

/**
 * Se un'altra operazione della lista può cambiare dei tratti: allora quelli
 * che la lista non nomina non sono per forza com'erano nel file, e non si
 * riscrivono.
 */
function touchedElsewhere(ops: readonly unknown[], own: Op): boolean {
  return ops.some((op) => op !== own && isRecord(op)
    && ((INK_OPS.has(op.op) && (op.op !== "add_strokes" || sameJson(op.layer, own.layer)))
      || (own.layer !== "board" && namesInk(op))));
}

/** Se `value` porta da qualche parte la chiave dei tratti (il testo di una scheda può nominarla). */
function namesInk(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(namesInk);
  return isRecord(value) && Object.entries(value).some(([key, inner]) => key === INK_KEY || namesInk(inner));
}

/**
 * I tratti del livello dal primo cambiato in su, nel loro ordine, con quelli
 * cambiati al loro posto. Un tratto che non si disegna resta dov'è. `null`
 * se niente è cambiato, o se di un tratto cambiato non si sa che si disegna.
 */
function inPlace(
  taken: ReadonlyMap<string, unknown>,
  replaced: ReadonlyArray<Op & { id: string }>,
  drawn: ReadonlySet<string>,
): Array<Op & { id: string }> | null {
  const changed = new Map(replaced.map((stroke) => [stroke.id, stroke]));
  if (changed.size === 0 || changed.size !== replaced.length || replaced.some((stroke) => !drawn.has(stroke.id))) return null;
  const order = [...taken.keys()];
  return order.slice(order.findIndex((id) => changed.has(id))).filter((id) => drawn.has(id))
    .map((id) => changed.get(id) ?? (taken.get(id) as Op & { id: string }));
}

/**
 * «Aggiorna le schede»: la lista con ogni `add_card` e `connect` che nomina
 * una scheda o un arco della lavagna scritti come `set` al loro posto, e i
 * tratti che il livello ha già sostituiti se sono cambiati (`erase_strokes`
 * e `add_strokes` con lo stesso id), lasciati se sono uguali. Le altre
 * operazioni restano com'erano. `updated` sono le schede riscritte.
 *
 * `add_strokes` aggiunge in cima: con `layers` (i livelli letti dal nucleo,
 * `inkLayers()`) si riscrivono, nel loro ordine, anche i tratti sopra il
 * primo cambiato, così quello cambiato resta sotto a ciò che lo copriva. `restacked` sono le
 * chiavi (`strokeKey`) di quelli riscritti uguali: non contano come cambiati.
 */
export function asUpdates(
  doc: CanvasDocument,
  ops: readonly unknown[],
  layers: readonly CanvasInkLayer[] = [],
): { ops: unknown[]; updated: Set<string>; restacked: Set<string> } {
  const restacked = new Set<string>();
  const nodes = new Set(doc.nodes.map((node) => node.id));
  const edges = new Set(doc.edges.map((edge) => edge.id));
  const updated = new Set<string>();
  const out: unknown[] = [];
  for (const op of ops) {
    if (!isRecord(op)) {
      out.push(op);
      continue;
    }
    const card = op.op === "add_card" ? cardId(op) : null;
    const edge = op.op === "connect" ? edgeId(op) : null;
    if (card !== null && nodes.has(card)) {
      updated.add(card);
      out.push({ op: "set", id: card, fields: cardFields(op) });
    } else if (edge !== null && edges.has(edge)) {
      out.push({ op: "set", id: edge, fields: edgeFields(op) });
    } else if (op.op === "add_strokes" && Array.isArray(op.strokes)) {
      const taken = layerStrokes(doc, op.layer);
      const kept = op.strokes.filter((stroke) =>
        !(isRecord(stroke) && typeof stroke.id === "string" && taken.has(stroke.id) && sameJson(taken.get(stroke.id), stroke)));
      const isTaken = (stroke: unknown): stroke is Op & { id: string } =>
        isRecord(stroke) && typeof stroke.id === "string" && taken.has(stroke.id);
      const replaced = kept.filter(isTaken);
      const above = replaced.length === 0 || touchedElsewhere(ops, op) ? null : inPlace(taken, replaced, drawnStrokes(layers, op.layer));
      if (above) {
        const changed = new Set(replaced.map((stroke) => stroke.id));
        for (const stroke of above) if (!changed.has(stroke.id)) restacked.add(strokeKey(op.layer, stroke.id));
        out.push({ op: "erase_strokes", layer: op.layer, ids: above.map((stroke) => stroke.id) });
        out.push({ ...op, strokes: [...above, ...kept.filter((stroke) => !isTaken(stroke))] });
        continue;
      }
      if (replaced.length > 0) out.push({ op: "erase_strokes", layer: op.layer, ids: replaced.map((stroke) => stroke.id) });
      if (kept.length > 0) out.push({ ...op, strokes: kept });
    } else {
      out.push(op);
    }
  }
  return { ops: out, updated, restacked };
}
/**
 * Per ogni operazione, i campi che nominano una scheda o un arco della
 * lavagna, come li dichiara `OPS` di `crates/fub-canvas-core/src/spec.rs`:
 * i suoi campi `id`/`ids`, i `layer` (`{"node": id}`), gli `on`
 * dell'inchiostro (`id` o `{"card": id, …}`), e dentro i campi `node`,
 * `edge` e `patch` le chiavi che sono id (`a.b` è la chiave `b`
 * dell'oggetto `a`). Solo questi si rinominano: un campo che non è un id
 * (`align.to`, un testo) non si tocca mai. `code-paste.test.ts` confronta la
 * tabella con `OPS`, campo per campo.
 */
export const CARD_REFERENCES: Readonly<Record<string, readonly string[]>> = {
  add_card: ["id", "near", "node.id"],
  move: ["ids"],
  resize: ["id"],
  connect: ["id", "from", "to", "edge.id", "edge.fromNode", "edge.toNode"],
  remove: ["ids"],
  set: ["id", "fields.fromNode", "fields.toNode"],
  reorder: ["ids"],
  color: ["ids"],
  align: ["ids"],
  distribute: ["ids"],
  duplicate: ["ids"],
  reverse: ["ids"],
  group: ["ids"],
  layout: ["ids"],
  insert: ["near"],
  convert: ["id"],
  spread_pages: ["id"],
  excerpt: ["id", "near"],
  from_mermaid: ["near"],
  from_outline: ["near"],
  add_strokes: ["layer.node"],
  erase_strokes: ["layer.node"],
  draw: ["on", "on.card"],
  move_strokes: ["layer.node", "to.node"],
  restyle_strokes: ["layer.node"],
  erase_along: ["on", "on.card"],
};

/**
 * I campi `id`/`ids` di `OPS` che non nominano schede o archi che ci sono:
 * gli id nuovi di un gruppo, di `duplicate` o di un tratto, e gli id dei
 * tratti di un livello. Non si rinominano.
 */
export const NOT_CARD_REFERENCES: Readonly<Record<string, readonly string[]>> = {
  group: ["id"],
  duplicate: ["as"],
  draw: ["id"],
  erase_strokes: ["ids"],
  move_strokes: ["ids"],
  restyle_strokes: ["ids"],
};

/**
 * Gli id nuovi come quelli del nucleo (`canvas-code.md`, «Gli id nuovi»):
 * SplitMix64 dal seme, sedici cifre esadecimali, saltando gli id presi.
 */
function* freshIds(seed: bigint, taken: Set<string>): Generator<string> {
  const mask = (1n << 64n) - 1n;
  let state = BigInt.asUintN(64, seed);
  for (;;) {
    state = (state + 0x9e3779b97f4a7c15n) & mask;
    let z = state;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & mask;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & mask;
    z = z ^ (z >> 31n);
    const id = z.toString(16).padStart(16, "0");
    if (!taken.has(id)) {
      taken.add(id);
      yield id;
    }
  }
}

/** Le operazioni che nominano dei tratti già nati, in `ids`. */
const STROKE_FOLLOWERS: ReadonlySet<unknown> = new Set(["erase_strokes", "move_strokes", "restyle_strokes"]);

/** Le parole di `on` (`draw`, `erase_along`) che indicano la lavagna e non sono mai id di scheda. */
const INK_BOARD_TARGETS: ReadonlySet<unknown> = new Set(["auto", "board"]);

/** `op` con gli id di `renamed` sostituiti nei soli campi di `CARD_REFERENCES`. */
function renamedOp(op: Op, renamed: ReadonlyMap<string, string>): Op {
  const paths = typeof op.op === "string" ? CARD_REFERENCES[op.op] ?? [] : [];
  const rename = (value: unknown): unknown => {
    if (typeof value === "string") return renamed.get(value) ?? value;
    if (Array.isArray(value)) return value.map((item) => (typeof item === "string" ? renamed.get(item) ?? item : item));
    return value;
  };
  const out: Op = { ...op };
  for (const path of paths) {
    const [head, key] = path.split(".") as [string, string | undefined];
    if (key === undefined) {
      if (head in out && !(head === "on" && INK_BOARD_TARGETS.has(out[head]))) out[head] = rename(out[head]);
    } else if (isRecord(out[head]) && key in (out[head] as Op)) {
      out[head] = { ...(out[head] as Op), [key]: rename((out[head] as Op)[key]) };
    }
  }
  return out;
}

/** Dove va il blocco delle copie: l'angolo in alto a sinistra, come Ctrl+V. */
export type CopiesPlace = (block: CanvasClipboard) => { readonly dx: number; readonly dy: number };

/** Lo scarto di Ctrl+V per un blocco: quello di `placedSelection`, con l'angolo in `at`. */
export function placedAt(at: { readonly x: number; readonly y: number }): CopiesPlace {
  return (block) => {
    const { dx, dy } = placedSelection(block, at, (prefix) => prefix);
    return { dx, dy };
  };
}

/** Il posto di una `add_card` (`x`, `y`, `width`, `height`), nella forma breve o in `node`; `null` se non lo dice. */
function cardPlace(op: Op): CanvasNode | null {
  const node = isRecord(op.node) ? op.node : op;
  const { x, y } = node;
  if (typeof x !== "number" || typeof y !== "number") return null;
  return { id: "", type: "text", x, y, width: 0, height: 0 } as CanvasNode;
}

function movedCard(op: Op, dx: number, dy: number): Op {
  if (isRecord(op.node)) return { ...op, node: { ...op.node, x: (op.node.x as number) + dx, y: (op.node.y as number) + dy } };
  return { ...op, x: (op.x as number) + dx, y: (op.y as number) + dy };
}

/**
 * Sposta i punti o la forma di una `draw` o `erase_along` di `dx`, `dy`.
 * Ciò che non è ben formato torna invariato senza eccezioni, così lo rifiuta
 * il nucleo. Non modifica mai l'oggetto ricevuto.
 */
function movedInk(op: Op, dx: number, dy: number): Op {
  const isNum = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
  const movePoints = (value: unknown): number[][] | null => {
    if (!Array.isArray(value)) return null;
    const out: number[][] = [];
    for (const point of value as readonly unknown[]) {
      if (!Array.isArray(point) || (point.length !== 2 && point.length !== 3)) return null;
      const [x, y, pressure] = point as readonly unknown[];
      if (!isNum(x) || !isNum(y)) return null;
      if (point.length === 3) {
        if (!isNum(pressure)) return null;
        out.push([x + dx, y + dy, pressure]);
      } else {
        out.push([x + dx, y + dy]);
      }
    }
    return out;
  };
  const moveShape = (value: unknown): Op | null => {
    if (!isRecord(value) || typeof value.kind !== "string") return null;
    switch (value.kind) {
      case "line":
      case "arrow": {
        const { x1, y1, x2, y2 } = value;
        if (!isNum(x1) || !isNum(y1) || !isNum(x2) || !isNum(y2)) return null;
        return { ...value, x1: x1 + dx, y1: y1 + dy, x2: x2 + dx, y2: y2 + dy };
      }
      case "rect":
      case "ellipse": {
        const { x, y } = value;
        if (!isNum(x) || !isNum(y)) return null;
        return { ...value, x: x + dx, y: y + dy };
      }
      case "polygon": {
        const points = movePoints(value.points);
        return points ? { ...value, points } : null;
      }
      case "star": {
        const { cx, cy } = value;
        if (!isNum(cx) || !isNum(cy)) return null;
        return { ...value, cx: cx + dx, cy: cy + dy };
      }
      default:
        return null;
    }
  };
  const out: Op = { ...op };
  if ("points" in out) {
    const points = movePoints(out.points);
    if (points) out.points = points;
  }
  if (out.op === "draw" && "shape" in out) {
    const shape = moveShape(out.shape);
    if (shape) out.shape = shape;
  }
  return out;
}

/**
 * «Aggiungi come copie»: le schede e gli archi della lista che hanno un id
 * della lavagna prendono un id nuovo (dal seme, come quelli del nucleo), e
 * ogni operazione che li nomina lo segue, nei soli campi di
 * `CARD_REFERENCES`. Per `draw` ed `erase_along` segue anche `on` (come
 * stringa o `on.card`), lasciando invariate le parole `"auto"` e `"board"`.
 * Un tratto che la radice o la sua scheda ha già prende un id nuovo anche lui, e lo
 * seguono le operazioni della lista che lo cancellano, spostano o ritoccano
 * dopo la sua nascita. Con `place` il blocco (le schede nate col loro posto e i
 * tratti liberi) si sposta come un Ctrl+V: le schede di quanto dice `place`,
 * i tratti della radice con un `move_strokes` dopo la loro `add_strokes`; i
 * tratti di una scheda vanno con lei. Sempre con `place`, `draw` ed
 * `erase_along` in coordinate della lavagna (`on` assente, `"auto"` o
 * `"board"`) spostano punti e forme dello stesso scarto. Senza, le copie
 * nascono dove sono gli originali.
 */
export function asCopies(doc: CanvasDocument, ops: readonly unknown[], seed: bigint, place?: CopiesPlace): unknown[] {
  const nodes = new Set(doc.nodes.map((node) => node.id));
  const edges = new Set(doc.edges.map((edge) => edge.id));
  const board = layerStrokes(doc, "board");
  const inCards = doc.nodes.flatMap((node) => [...layerStrokes(doc, { node: node.id }).keys()]);
  const taken = new Set<string>([...nodes, ...edges, ...board.keys(), ...inCards]);
  const clashing: string[] = [];
  for (const op of ops) {
    if (!isRecord(op)) continue;
    const id = op.op === "add_card" ? cardId(op) : op.op === "connect" ? edgeId(op) : null;
    if (id !== null && (nodes.has(id) || edges.has(id))) clashing.push(id);
    else if (id !== null) taken.add(id);
    if (op.op === "add_strokes" && Array.isArray(op.strokes)) {
      for (const stroke of op.strokes) if (isRecord(stroke) && typeof stroke.id === "string") taken.add(stroke.id);
    }
  }
  const fresh = freshIds(seed ^ 0x5eedc0de5eedc0den, taken);
  const renamed = new Map<string, string>();
  for (const id of clashing) if (!renamed.has(id)) renamed.set(id, fresh.next().value as string);
  // I tratti rinati, strato per strato (la lavagna o una sua scheda): le
  // operazioni dopo la loro nascita li seguono, quelle prima parlano dei
  // tratti che lo strato ha già. Una scheda copiata è uno strato nuovo.
  const reborn = new Map<string, Map<string, string>>();
  const rebornIn = (layer: unknown): Map<string, string> => {
    const key = layer === "board" ? "board" : `node ${isRecord(layer) ? String(layer.node) : ""}`;
    let found = reborn.get(key);
    if (!found) reborn.set(key, found = new Map());
    return found;
  };
  const copies = ops.map((op) => {
    if (!isRecord(op)) return op;
    const copy = renamedOp(op, renamed);
    if (STROKE_FOLLOWERS.has(copy.op) && Array.isArray(copy.ids)) {
      const followed = rebornIn(copy.layer);
      const ids = copy.ids.map((id) => followed.get(id) ?? id);
      // Portati in un altro strato, si seguono là.
      if (copy.op === "move_strokes" && copy.to !== undefined && copy.to !== null) {
        const there = rebornIn(copy.to);
        for (const id of copy.ids) {
          const fresh = followed.get(id);
          if (fresh !== undefined) there.set(id, fresh);
        }
      }
      return { ...copy, ids };
    }
    if (copy.op === "add_strokes" && Array.isArray(copy.strokes)) {
      const present = copy.layer === "board" ? board : layerStrokes(doc, copy.layer);
      const followed = rebornIn(copy.layer);
      return {
        ...copy,
        strokes: copy.strokes.map((stroke) => {
          if (!isRecord(stroke) || typeof stroke.id !== "string" || !present.has(stroke.id)) return stroke;
          const id = fresh.next().value as string;
          followed.set(stroke.id, id);
          return { ...stroke, id };
        }),
      };
    }
    return copy;
  });
  if (!place) return copies;
  const cards = copies.flatMap((op) => (isRecord(op) && op.op === "add_card" ? [cardPlace(op)].filter((card) => card !== null) : []));
  const strokes = copies.flatMap((op) =>
    (isRecord(op) && op.op === "add_strokes" && op.layer === "board" && Array.isArray(op.strokes) ? op.strokes : []));
  if (cards.length === 0 && strokes.length === 0) return copies;
  const block = {
    version: CANVAS_CLIPBOARD_VERSION, nodes: cards, edges: [],
    ...(strokes.length > 0 ? { [INK_KEY]: { v: 1 as const, strokes: strokes as StoredInkStroke[] } } : {}),
  } as CanvasClipboard;
  const { dx, dy } = place(block);
  if (dx === 0 && dy === 0) return copies;
  return copies.flatMap((op) => {
    if (!isRecord(op)) return [op];
    if (op.op === "add_card" && cardPlace(op)) return [movedCard(op, dx, dy)];
    if (op.op === "add_strokes" && op.layer === "board" && Array.isArray(op.strokes)) {
      const ids = op.strokes.filter(isRecord).map((stroke) => stroke.id).filter((id): id is string => typeof id === "string");
      return ids.length > 0 ? [op, moveStrokesOp("board", ids, dx, dy)] : [op];
    }
    if ((op.op === "draw" || op.op === "erase_along") && (op.on === undefined || op.on === null || INK_BOARD_TARGETS.has(op.on))) {
      return [movedInk(op, dx, dy)];
    }
    return [op];
  });
}
