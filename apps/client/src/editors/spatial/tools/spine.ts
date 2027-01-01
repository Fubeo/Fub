// La spina di un tratto a penna: un tracciato di pochi nodi lungo i campioni
// dell'inchiostro, come quello su cui Illustrator stende un pennello. Serve
// alla penna che scrive in tracciati (`ink-path.ts`). Senza DOM.
//
// - **La spina** viene dai campioni coi minimi quadrati di Schneider («An
//   Algorithm for Automatically Fitting Digitized Curves»), entro una
//   tolleranza che cresce con lo spessore del pennello. Dove la mano gira di
//   colpo la spina ha uno spigolo; un tratto fra due spigoli che va dritto è
//   una linea.
// - **Ogni campione ha un posto sulla spina:** il segmento, il parametro e lo
//   scarto da lì, che è il tremolio della mano.
// - **La stessa spina per lo stesso inchiostro:** dipende soltanto dai
//   campioni e dalla tolleranza.

import { pointAt, type Curve } from "../scene/curves";
import type { Point } from "../scene/matrix";
import { AWAY_SAMPLES, REFINE_ROUNDS, away, closer, cumulative, endDirection, fitCubics, onLine, straight, unit, type Fitted } from "./fit";
import { curveAt, type Link, type Subpath } from "./nodes";

/// Un posto sulla spina: il segmento e il parametro. Su una spina di un nodo
/// solo, senza segmenti, è `{ link: 0, t: 0 }`.
export interface Place {
  readonly link: number;
  readonly t: number;
}

/// La spina di un tratto: un sottotracciato aperto, e per ogni campione il
/// suo posto e il suo scarto da lì.
export interface Spine {
  readonly sub: Subpath;
  readonly places: readonly Place[];
  readonly offsets: readonly Point[];
}

/// Quanto la spina può scostarsi dai campioni di un pennello spesso `size`:
/// metà dello spessore, e mai meno di mezza unità.
export const spineTolerance = (size: number): number => Math.max(0.5, size / 2);

/// Quanto deve girare il tratto, in un tratto lungo tre tolleranze per parte,
/// perché la spina vi metta uno spigolo.
const CORNER_RADIANS = (75 * Math.PI) / 180;

const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Point, b: Point): number => a[0] * b[0] + a[1] * b[1];
const distance = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

// ---------------------------------------------------------------------------
// La spina dai campioni.
// ---------------------------------------------------------------------------

/// Gli indici dei punti dove il tratto fa uno spigolo: quanto gira fra il
/// punto lontano `reach` prima e quello lontano `reach` dopo supera
/// [`CORNER_RADIANS`], ed è il più alto lì attorno. Mai i capi.
function corners(points: readonly Point[], reach: number): number[] {
  const n = points.length;
  const turns = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const j = away(points, i, -1, 0, reach);
    const k = away(points, i, 1, n - 1, reach);
    // Troppo vicino a un capo per dire dove va il tratto.
    if (j === null || k === null) continue;
    const u = unit(minus(points[i]!, points[j]!));
    const v = unit(minus(points[k]!, points[i]!));
    if (u === null || v === null) continue;
    turns[i] = Math.acos(Math.min(1, Math.max(-1, dot(u, v))));
  }
  const near = (i: number, m: number): boolean => Math.abs(m - i) <= AWAY_SAMPLES && distance(points[m]!, points[i]!) < reach;
  const out: number[] = [];
  for (let i = 1; i < n - 1; i++) {
    const turn = turns[i]!;
    if (turn < CORNER_RADIANS) continue;
    let highest = true;
    for (let m = i - 1; highest && m > 0 && near(i, m); m--) if (turns[m]! > turn) highest = false;
    for (let m = i + 1; highest && m < n - 1 && near(i, m); m++) if (turns[m]! >= turn) highest = false;
    if (highest) out.push(i);
  }
  return out;
}

const linkOf = (curve: Curve): Link =>
  curve.kind === "cubic" ? { kind: "cubic", c1: curve.c1, c2: curve.c2 } : { kind: "line" };

/// La spina dei punti `points`, i campioni di un tratto in ordine, entro
/// `tolerance` da loro.
export function fitSpine(points: readonly Point[], tolerance: number): Spine {
  // I punti distinti, e per ogni campione il suo.
  const unique: Point[] = [];
  const owner: number[] = [];
  for (const p of points) {
    const last = unique[unique.length - 1];
    if (last === undefined || last[0] !== p[0] || last[1] !== p[1]) unique.push(p);
    owner.push(unique.length - 1);
  }
  if (unique.length < 2) {
    const node = unique[0] ?? [0, 0];
    return { sub: { nodes: [node], links: [], closed: false }, places: points.map(() => ({ link: 0, t: 0 })), offsets: points.map((p) => minus(p, node)) };
  }
  const lengths = cumulative(unique);
  // Gli spigoli si cercano sui punti a un quarto di tolleranza l'uno
  // dall'altro: il tremolio più fitto non conta, e un tratto di mille
  // campioni per unità costa quanto uno di pochi.
  const coarse: number[] = [0];
  for (let i = 1; i < unique.length - 1; i++) if (distance(unique[i]!, unique[coarse[coarse.length - 1]!]!) >= tolerance / 4) coarse.push(i);
  coarse.push(unique.length - 1);
  const cuts = [0, ...corners(coarse.map((i) => unique[i]!), 3 * tolerance).map((i) => coarse[i]!), unique.length - 1];
  const pieces: Fitted[] = [];
  for (let c = 0; c + 1 < cuts.length; c++) {
    const first = cuts[c]!;
    const last = cuts[c + 1]!;
    if (straight(unique, first, last, tolerance)) {
      const a = unique[first]!;
      const b = unique[last]!;
      pieces.push({ first, last, curve: { kind: "line", to: b }, u: unique.slice(first, last + 1).map((p) => onLine(a, b, p)) });
      continue;
    }
    fitCubics(unique, lengths, first, last, endDirection(unique, first, last, tolerance), endDirection(unique, last, first, tolerance), tolerance, pieces);
  }
  const nodes: Point[] = [unique[0]!];
  const links: Link[] = [];
  const at = new Array<Place>(unique.length);
  pieces.forEach((piece, link) => {
    nodes.push(piece.curve.to);
    links.push(linkOf(piece.curve));
    for (let i = piece.first; i < piece.last; i++) at[i] = { link, t: piece.u[i - piece.first]! };
  });
  at[unique.length - 1] = { link: pieces.length - 1, t: 1 };
  const sub: Subpath = { nodes, links, closed: false };
  // Ogni punto sul punto più vicino del suo segmento, così lo scarto è
  // quello che si vede.
  const places = at.map((place, i): Place => {
    const { from, curve } = curveAt(sub, place.link);
    if (curve.kind !== "cubic") return place;
    let t = place.t;
    for (let round = 0; round < REFINE_ROUNDS; round++) t = closer(from, curve, unique[i]!, t);
    return { link: place.link, t };
  });
  const offsets = places.map((place, i) => minus(unique[i]!, placePoint(sub, place)));
  return { sub, places: owner.map((i) => places[i]!), offsets: owner.map((i) => offsets[i]!) };
}

// ---------------------------------------------------------------------------
// I posti sulla spina.
// ---------------------------------------------------------------------------

/// Il punto della spina `sub` al posto `place`.
export function placePoint(sub: Subpath, place: Place): Point {
  if (sub.links.length === 0) return sub.nodes[0]!;
  const { from, curve } = curveAt(sub, place.link);
  return pointAt(from, curve, place.t);
}
