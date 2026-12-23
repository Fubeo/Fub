// Le misure di una maniglia (T26, da `dxObjSize` del prototipo): di quanto cambiano larghezza, altezza e
// posto di un oggetto mentre la si trascina. Tutto in punti; un oggetto ruotato si misura nel suo verso,
// e l'angolo opposto alla maniglia resta fermo sulla carta.
import type { DocObject } from "../engine/protocol";

/** Le otto maniglie, coi nomi dei punti cardinali. */
export const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
export type Handle = (typeof HANDLES)[number];

/** Quanto ci si deve muovere, in px, perché un clic diventi un trascinamento. */
export const DRAG_PX = 3;
/** Un oggetto non si rimpicciolisce oltre, in punti, o non lo si prenderebbe più. */
const MIN_W = 24;
const MIN_H = 16;

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Il vettore `x, y` girato di `deg` gradi in senso orario. */
export function turned(x: number, y: number, deg: number): { readonly x: number; readonly y: number } {
  const a = (deg * Math.PI) / 180;
  return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) };
}

/**
 * Se `p` sta sul testo del rettangolo `r`, in una casella girata di `deg`. Il motore dà il rettangolo diritto,
 * già al suo posto e coi lati scambiati se è coricato (`clicks::turned`): qui gira intorno al suo centro.
 */
export function inTurned(r: { readonly x: number; readonly y: number; readonly w: number; readonly h: number }, deg: number, p: { readonly x: number; readonly y: number }): boolean {
  const half = ((deg % 180) + 180) % 180;
  const lying = half >= 45 && half < 135;
  const at = turned(p.x - r.x - r.w / 2, p.y - r.y - r.h / 2, -deg);
  return Math.abs(at.x) <= (lying ? r.h : r.w) / 2 && Math.abs(at.y) <= (lying ? r.w : r.h) / 2;
}

const n2 = (v: number): number => Math.round(v * 100) / 100;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(v, Math.max(lo, hi)));

/** Le immagini e i disegni, dagli angoli, tengono le proporzioni. */
export const keepsRatio = (object: DocObject, handle: Handle): boolean => object.kind === "image" && handle.length === 2;

/** Il rettangolo (non ruotato) dopo che la maniglia si è mossa di `dx, dy` sulla carta larga `sheet`. */
export function resized(object: DocObject, handle: Handle, dx: number, dy: number, sheet: number): Box {
  const local = turned(dx, dy, -object.deg);
  const sx = handle.includes("e") ? 1 : handle.includes("w") ? -1 : 0;
  const sy = handle.includes("s") ? 1 : handle.includes("n") ? -1 : 0;
  const minW = Math.max(MIN_W, object.min);
  const minH = Math.max(MIN_H, object.min);
  let w = object.w;
  let h = object.h;
  if (keepsRatio(object, handle)) {
    const asked = Math.max((w + sx * local.x) / w, (h + sy * local.y) / h);
    const scale = clamp(asked, Math.max(minW / w, minH / h), sheet / w);
    w *= scale;
    h *= scale;
  } else {
    if (sx) w = clamp(w + sx * local.x, minW, sheet);
    if (sy) h = Math.max(minH, h + sy * local.y);
  }
  const shift = turned((sx * (w - object.w)) / 2, (sy * (h - object.h)) / 2, object.deg);
  return { x: object.x + object.w / 2 + shift.x - w / 2, y: object.y + object.h / 2 + shift.y - h / 2, w, h };
}

/** Di quanto si può spostare `boxes` verso `dx, dy` restando nel foglio `w` × `h`. */
export function moved(boxes: readonly Box[], dx: number, dy: number, w: number, h: number): { readonly x: number; readonly y: number } {
  const left = Math.min(...boxes.map((b) => b.x));
  const top = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.w));
  const bottom = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: n2(clamp(dx, Math.min(0, -left), Math.max(0, w - right))), y: n2(clamp(dy, Math.min(0, -top), Math.max(0, h - bottom))) };
}

/** I parametri di `arrange.bounds` per passare da `from` a `to`: solo ciò che è cambiato. */
export function boundsParams(from: DocObject, to: Box): Record<string, number> {
  const out: Record<string, number> = {};
  if (Math.abs(to.w - from.w) > 0.01) out.width = n2(to.w);
  if (Math.abs(to.h - from.h) > 0.01) out.height = n2(to.h);
  // Nella riga il posto è del testo: un `x` lo farebbe galleggiare.
  if (from.wrap !== "inline" && from.movable && (Math.abs(to.x - from.x) > 0.01 || Math.abs(to.y - from.y) > 0.01)) {
    Object.assign(out, { page: from.page, x: n2(to.x), y: n2(to.y) });
  }
  return out;
}
