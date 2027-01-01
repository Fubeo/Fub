// Le sfumature degli oggetti: lineari e radiali, nel riempimento e nel
// contorno, come le leggono il pannello delle proprietà e il contagocce
// (formato della scena, risorse).
//
// - **Di chi è una sfumatura.** È di un oggetto solo se è una risorsa
//   privata che nessun altro usa; condivisa, di un altro programma,
//   ereditata da un gruppo o usata anche dall'altro colore, no. I campioni
//   restano colori.
// - **Dove sta si legge nella scena**: i capi della linea di una lineare, e
//   un punto della riga di uguale colore che passa per il primo; il centro
//   di una radiale, i capi di due suoi raggi e il fuoco. Un oggetto
//   deformato la mostra deformata, e i punti restano dove si vedono.
// - **Il colore medio** di una sfumatura è la media dei suoi colori, pesata
//   sull'opacità.

import type { Bounds } from "../scene/geometry";
import { apply, compose, invert, IDENTITY, type Matrix, type Point } from "../scene/matrix";
import type { DocumentModel, ElementPart, LeafNode } from "../scene/model";
import { paint, paintReference, transform as parseTransform, type Paint } from "../scene/values";
import { elemOf, plainAttributes } from "./arrange";
import { geometryBox, type Unit } from "./hit";
import { paintParts, type PaintPart } from "./look";
import { hatchOf } from "./hatches";
import { customColor } from "./palette";
import { gradientOf, paintCode, resourcesOf, usersOf } from "./resources";

/// Il colore che si cambia: il riempimento o il contorno.
export type PaintChannel = "fill" | "stroke";

export type GradientKind = "linear" | "radial";

/// Come una sfumatura continua oltre i suoi capi: col colore del capo, a
/// specchio o daccapo.
export type Spread = "pad" | "reflect" | "repeat";

/// Un punto di una sfumatura, come lo mostra il pannello.
export interface GradientStop {
  /// Dove sta, da 0 a 1.
  readonly offset: number;
  /// `#rrggbb` minuscolo.
  readonly color: string;
  /// Da 0 a 1.
  readonly opacity: number;
}

/// Una sfumatura a parte dove sta: il tipo, i punti in ordine e come
/// continua oltre i capi.
export interface GradientLook {
  readonly kind: GradientKind;
  readonly stops: readonly GradientStop[];
  readonly spread: Spread;
}

/// Dove sta una sfumatura, in coordinate della scena. Una lineare va da
/// `start` a `end`, e la riga di uguale colore che passa per `start` passa
/// anche per `across`. Una radiale ha il centro, i capi `a` e `b` di due
/// raggi, che nelle sue coordinate stanno di traverso, e il fuoco, da cui
/// il colore parte.
export type GradientPlace =
  | { readonly kind: "linear"; readonly start: Point; readonly end: Point; readonly across: Point }
  | { readonly kind: "radial"; readonly center: Point; readonly a: Point; readonly b: Point; readonly focus: Point };

/// Una parte della selezione che mostra il colore che si cambia, con la
/// sfumatura che usa.
export interface Painted extends PaintPart {
  /// Dalle sue coordinate a quelle della scena.
  readonly matrix: Matrix;
  /// Il riquadro della sua geometria, senza contorno, nelle sue coordinate;
  /// `null` se non ne ha uno.
  readonly box: Bounds | null;
  /// La sfumatura che mostra; `null` per un colore, un campione, un motivo
  /// o una sfumatura che non si legge.
  readonly gradient: UsedGradient | null;
  /// Il colore pieno che mostra, `#rrggbb` minuscolo: il suo o quello di un
  /// campione; `null` per una sfumatura, un motivo o nessun colore.
  readonly solid: string | null;
  /// Il colore da cui ne nasce una, `#rrggbb` minuscolo: quello pieno, il
  /// fondo di una campitura o, senza fondo, il colore delle sue righe, il
  /// ripiego di un motivo; `null` per una sfumatura o nessun colore.
  readonly base: string | null;
}

/// Una sfumatura come la usa una parte.
export interface UsedGradient {
  readonly id: string;
  readonly look: GradientLook;
  /// Dove sta nella scena: per una sfumatura di un punto solo, che non ha
  /// bisogno di stare da nessuna parte, dove nascerebbe. `null` nelle unità
  /// di un riquadro che la parte non ha, o se la parte schiaccia il piano.
  readonly place: GradientPlace | null;
  /// Il posto di ogni punto fra i figli elemento della sfumatura, per un
  /// `set` con `part`, nell'ordine dei punti.
  readonly parts: readonly number[];
  /// Vero se è soltanto sua: privata, scritta da lei per questo colore e
  /// usata da nessun altro.
  readonly own: boolean;
}

// ---------------------------------------------------------------------------
// Leggere.
// ---------------------------------------------------------------------------

const boxes = new WeakMap<ElementPart, Bounds | null>();

/// Il riquadro della geometria di `node`, letto una volta: un'unità che
/// cambia è un nodo nuovo.
function boxOf(node: ElementPart): Bounds | null {
  let box = boxes.get(node);
  if (box === undefined) {
    const elem = node.kind === "leaf" ? elemOf(node) : null;
    box = elem === null ? null : geometryBox(elem);
    boxes.set(node, box);
  }
  return box;
}

/// Dalle coordinate di `node` a quelle della scena: le trasformazioni di chi
/// lo contiene e la sua. Quelle che non si leggono non contano, come per il
/// painter.
function sceneMatrix(node: ElementPart, known: Map<ElementPart, Matrix>): Matrix {
  const parent = node.parent;
  if (parent === null) return IDENTITY;
  let matrix = known.get(node);
  if (matrix === undefined) {
    const written = plainAttributes(node).get("transform");
    const own = written === undefined ? IDENTITY : (parseTransform(written) ?? IDENTITY);
    matrix = compose(sceneMatrix(parent, known), own);
    known.set(node, matrix);
  }
  return matrix;
}

/// Il colore `#rrggbb` minuscolo di un canale sRGB.
const hex = (rgb: readonly number[]): string => `#${rgb.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;

/// La sfumatura `node` come la mostra il pannello, e dove stanno i suoi
/// punti; `null` se non è una sfumatura che si legge, o se è un campione.
function lookOf(node: LeafNode): { readonly look: GradientLook; readonly parts: readonly number[] } | null {
  if (node.details?.swatch !== undefined) return null;
  const gradient = gradientOf(node);
  if (gradient === null) return null;
  return {
    look: {
      kind: gradient.kind,
      stops: gradient.stops.map((stop) => ({ offset: stop.offset, color: hex(stop.color), opacity: stop.alpha })),
      spread: gradient.spread,
    },
    parts: gradient.stops.map((stop) => stop.index),
  };
}

/// Dove sta la sfumatura `node` nella scena, per una parte con la matrice
/// `matrix` e il riquadro `box`.
function placeOf(node: LeafNode, matrix: Matrix, box: Bounds | null): GradientPlace | null {
  const gradient = gradientOf(node);
  if (gradient === null) return null;
  let space = compose(matrix, gradient.transform);
  if (gradient.inBox) {
    if (box === null) return null;
    const w = box.max[0] - box.min[0];
    const h = box.max[1] - box.min[1];
    if (!(w > 0 && h > 0)) return null;
    space = compose(matrix, compose([w, 0, 0, h, box.min[0], box.min[1]], gradient.transform));
  }
  if (invert(space) === null) return null;
  const at = (x: number, y: number): Point => apply(space, [x, y]);
  if (gradient.kind === "linear") {
    const [x1, y1, x2, y2] = gradient.coords as [number, number, number, number];
    return { kind: "linear", start: at(x1, y1), end: at(x2, y2), across: at(x1 - (y2 - y1), y1 + (x2 - x1)) };
  }
  const [cx, cy, r, fx, fy] = gradient.coords as [number, number, number, number, number];
  return { kind: "radial", center: at(cx, cy), a: at(cx + r, cy), b: at(cx, cy + r), focus: at(fx, fy) };
}

/// Le parti di `units` che mostrano `channel`, come le cambia il pannello,
/// con la sfumatura di ciascuna.
export function paintedParts(model: DocumentModel, units: readonly Unit[], channel: PaintChannel): Painted[] {
  const resources = resourcesOf(model);
  const matrices = new Map<ElementPart, Matrix>();
  let users: Map<string, number> | null = null;
  return paintParts(model, units, channel).map((part): Painted => {
    const matrix = sceneMatrix(part.node, matrices);
    const box = boxOf(part.node);
    const used = paintReference(part.value);
    const node = used === null ? undefined : resources.get(used.id);
    const read = node === undefined ? null : lookOf(node);
    if (used === null) {
      const solid = customColor(part.value);
      return { ...part, matrix, box, gradient: null, solid, base: solid };
    }
    if (node === undefined || read === null) {
      const solid = node?.details?.swatch?.color ?? null;
      return { ...part, matrix, box, gradient: null, solid, base: solid ?? patternBase(node, used.fallback) };
    }
    const other = part.own.get(part.name === "fill" ? "stroke" : "fill");
    let own = node.details?.lifecycle === "private" && paintReference(part.own.get(part.name) ?? "")?.id === used.id && (other === undefined || paintReference(other)?.id !== used.id);
    if (own) {
      users ??= usersOf(model);
      own = users.get(used.id) === 1;
    }
    const placed = read.look.stops.length < 2 ? defaultPlace(read.look.kind, matrix, box) : placeOf(node, matrix, box);
    return { ...part, matrix, box, gradient: { id: used.id, look: read.look, place: placed, parts: read.parts, own }, solid: null, base: null };
  });
}

/// Il colore da cui nasce una sfumatura per chi mostra la risorsa `node`,
/// che non è un colore, col ripiego `fallback`: il fondo di una campitura,
/// il colore che l'oggetto aveva, o il colore delle righe se non ne ha uno;
/// il ripiego, il colore medio di un motivo; `null` per nessuno.
function patternBase(node: LeafNode | undefined, fallback: Paint | null): string | null {
  const hatch = node === undefined ? null : hatchOf(node);
  if (hatch !== null) return hatch.background ?? hatch.color;
  return fallback === null || fallback === "none" ? null : paintCode(fallback);
}

// ---------------------------------------------------------------------------
// Ciò che il pannello e lo strumento mostrano.
// ---------------------------------------------------------------------------

/// Le sfumature della selezione, come le mostra il pannello.
export interface GradientView {
  /// Quante parti mostrano il colore.
  readonly count: number;
  /// Quante di loro mostrano una sfumatura che si legge.
  readonly gradients: number;
  /// Il tipo comune: `color` per un colore pieno o un campione, `other`
  /// per nessun colore, un motivo o una sfumatura che non si legge; `null`
  /// se misto.
  readonly kind: GradientKind | "color" | "other" | null;
  /// Vero se una parte senza sfumatura ha un colore da cui ne nasce una:
  /// Lineare e Radiale ne fanno la dissolvenza, e non una sfumatura dal
  /// bianco al nero.
  readonly based: boolean;
  /// La sfumatura comune a parte dove sta; `null` se misto, o senza.
  readonly look: GradientLook | null;
  /// L'angolo comune della linea, o del primo raggio di una radiale, delle
  /// parti con una sfumatura, in gradi in senso orario fra -180 escluso e
  /// 180, al centesimo; `null` se misto, o senza.
  readonly angle: number | null;
}

/// La sfumatura di un colore della selezione come la mostra la sezione
/// Sfumatura del Completo (K6 T15, giro 5).
export interface GradientSummary {
  /// Quante parti mostrano il colore, e quante con una sfumatura che si legge.
  readonly count: number;
  readonly gradients: number;
  /// Il tipo comune delle parti con una sfumatura; `null` se misto o senza.
  readonly kind: GradientKind | null;
  /// I punti comuni, in ordine; `null` se misti o senza.
  readonly stops: readonly GradientStop[] | null;
  /// L'angolo comune della linea, o del primo raggio, come in
  /// [`placeAngle`]: in senso orario; `null` se misto o senza.
  readonly angle: number | null;
}

/// Due elenchi di punti uguali, al decimillesimo.
function sameStops(p: readonly GradientStop[], q: readonly GradientStop[]): boolean {
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-4;
  return p.length === q.length && p.every((stop, at) => stop.color === q[at]!.color && near(stop.offset, q[at]!.offset) && near(stop.opacity, q[at]!.opacity));
}

/// La sfumatura comune di `parts`, le parti che mostrano un colore.
export function gradientSummary(parts: readonly Painted[]): GradientSummary {
  const used = parts.map((part) => part.gradient).filter((gradient): gradient is UsedGradient => gradient !== null);
  const first = used[0];
  const kind = first !== undefined && used.every((gradient) => gradient.look.kind === first.look.kind) ? first.look.kind : null;
  const stops = first !== undefined && used.every((gradient) => sameStops(gradient.look.stops, first.look.stops)) ? first.look.stops : null;
  const angles = used.map((gradient) => (gradient.place === null ? null : Math.round(placeAngle(gradient.place) * 100) / 100));
  const angle = angles.length > 0 && angles.every((each) => each !== null && each === angles[0]) ? angles[0]! : null;
  return { count: parts.length, gradients: used.length, kind, stops, angle };
}

// ---------------------------------------------------------------------------
// Dove sta.
// ---------------------------------------------------------------------------

const sub = (p: Point, q: Point): Point => [p[0] - q[0], p[1] - q[1]];

/// `degrees` fra -180 escluso e 180, senza `-0`, come gli angoli della
/// cornice.
function normalized(degrees: number): number {
  const turned = degrees - 360 * Math.floor((degrees + 180) / 360);
  return (turned === -180 ? 180 : turned) || 0;
}

/// L'angolo della linea di `place`, o del primo raggio di una radiale, in
/// gradi in senso orario fra -180 escluso e 180.
export function placeAngle(place: GradientPlace): number {
  const v = place.kind === "linear" ? sub(place.end, place.start) : sub(place.a, place.center);
  return normalized((Math.atan2(v[1], v[0]) * 180) / Math.PI);
}

/// Dove nasce una sfumatura su una parte con la matrice `matrix` e il
/// riquadro `box`: una lineare da sinistra a destra a metà altezza, o
/// dall'alto in basso se il riquadro non ha larghezza; una radiale
/// nell'ellisse dentro il riquadro, o nel cerchio se un lato non c'è.
/// `null` se il riquadro non ha misura.
export function defaultPlace(kind: GradientKind, matrix: Matrix, box: Bounds | null): GradientPlace | null {
  if (box === null) return null;
  const [x0, y0] = box.min;
  const [x1, y1] = box.max;
  const w = x1 - x0;
  const h = y1 - y0;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const at = (x: number, y: number): Point => apply(matrix, [x, y]);
  if (!(w > 0) && !(h > 0)) return null;
  if (kind === "linear") {
    if (w > 0) return { kind, start: at(x0, cy), end: at(x1, cy), across: at(x0, cy + w) };
    return { kind, start: at(cx, y0), end: at(cx, y1), across: at(cx - h, y0) };
  }
  const rx = w > 0 ? w / 2 : h / 2;
  const ry = h > 0 ? h / 2 : w / 2;
  return { kind, center: at(cx, cy), a: at(cx + rx, cy), b: at(cx, cy + ry), focus: at(cx, cy) };
}

// ---------------------------------------------------------------------------
// I punti.
// ---------------------------------------------------------------------------

/// I tre canali di `#rrggbb`.
function rgbOf(color: string): [number, number, number] {
  const value = paint(color);
  return value === null || value === "none" ? [0, 0, 0] : [value[0], value[1], value[2]];
}

/// La media dei colori di `stops` lungo la sfumatura, pesata sull'opacità:
/// il ripiego di chi la usa, `#rrggbb` minuscolo.
export function averageColor(stops: readonly GradientStop[]): string {
  if (stops.length === 0) return "#000000";
  // Il colore e l'opacità in ogni tratto, coi capi pieni del primo e
  // dell'ultimo punto.
  const pieces: Array<{ readonly from: GradientStop; readonly to: GradientStop; readonly width: number }> = [];
  const first = stops[0]!;
  const last = stops[stops.length - 1]!;
  if (first.offset > 0) pieces.push({ from: first, to: first, width: first.offset });
  for (let i = 1; i < stops.length; i++) pieces.push({ from: stops[i - 1]!, to: stops[i]!, width: stops[i]!.offset - stops[i - 1]!.offset });
  if (last.offset < 1) pieces.push({ from: last, to: last, width: 1 - last.offset });
  const sum = [0, 0, 0];
  const plain = [0, 0, 0];
  let weight = 0;
  let total = 0;
  for (const { from, to, width } of pieces) {
    if (!(width > 0)) continue;
    const p = rgbOf(from.color);
    const q = rgbOf(to.color);
    const [a0, a1] = [from.opacity, to.opacity];
    for (let c = 0; c < 3; c++) {
      const [from, to] = [p[c]!, q[c]!];
      // ∫ (p(1−s) + qs)(a0(1−s) + a1 s) ds, e ∫ p(1−s) + qs ds.
      sum[c] = sum[c]! + width * ((from * a0) / 3 + (from * a1 + to * a0) / 6 + (to * a1) / 3);
      plain[c] = plain[c]! + (width * (from + to)) / 2;
    }
    weight += (width * (a0 + a1)) / 2;
    total += width;
  }
  if (total === 0) return first.color;
  return hex(weight > 1e-9 ? sum.map((value) => value / weight) : plain.map((value) => value / total));
}
