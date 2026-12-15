// Le conversioni dei gesti sul motore (`gesti.ts`): gli eventi a pezzi, le
// operazioni e gli elementi di un esito, e la cornice nelle due forme. Funzioni
// pure, senza l'editor: `gesti.ts` le riesporta.

import { MAX_GESTURE_EVENTS, type DrawingFrame } from "../../../host/contract";
import type { Frame } from "../tools/frame";
import type { Matrix } from "../scene/matrix";
import { parseWireOp, type Op, type Reason } from "../scene/ops";
import type { Elem } from "../scene/serialize";

/// `events` a pezzi di al più `max`, nell'ordine: un pezzo per richiesta.
export function aPezzi<T>(events: readonly T[], max: number = MAX_GESTURE_EVENTS): T[][] {
  const pezzi: T[][] = [];
  for (let from = 0; from < events.length; from += max) pezzi.push(events.slice(from, from + max));
  return pezzi;
}

/// Le operazioni di un esito, ognuna passata da `parseWireOp`: l'array, o
/// perché non vale.
export function opsDellEsito(ops: string | null): { readonly ops: readonly Op[] } | { readonly reason: Reason; readonly detail: string } {
  if (ops === null) return { ops: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(ops);
  } catch {
    return { reason: "invalid-elem", detail: "le operazioni non sono JSON" };
  }
  if (!Array.isArray(parsed)) return { reason: "invalid-elem", detail: "le operazioni non sono un array" };
  const out: Op[] = [];
  for (const each of parsed) {
    const read = parseWireOp(each);
    if ("reason" in read) return read;
    out.push(read.op);
  }
  return { ops: out };
}

/// `value` come elemento della scena, se ne ha la forma; `null` altrimenti.
export function elemDi(value: unknown): Elem | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.tag !== "string" || record.tag === "") return null;
  const attrs = record.attrs;
  if (attrs === null || typeof attrs !== "object" || Array.isArray(attrs)) return null;
  if (!Object.values(attrs).every((each) => typeof each === "string")) return null;
  const children: Elem[] = [];
  if (record.children !== undefined) {
    if (!Array.isArray(record.children)) return null;
    for (const child of record.children) {
      const elem = elemDi(child);
      if (elem === null) return null;
      children.push(elem);
    }
  }
  if (record.text !== undefined && record.text !== null && typeof record.text !== "string") return null;
  return {
    tag: record.tag,
    attrs: attrs as Record<string, string>,
    ...(children.length > 0 ? { children } : {}),
    ...(typeof record.text === "string" ? { text: record.text } : {}),
  };
}

/// Sei numeri finiti, o `null`.
export function matriceDi(value: unknown): Matrix | null {
  if (!Array.isArray(value) || value.length !== 6 || !value.every((each) => typeof each === "number" && Number.isFinite(each))) return null;
  return value as unknown as Matrix;
}

/// La cornice `frame` del client nella forma del contratto.
export function frameAlMotore(frame: Frame): DrawingFrame {
  const { box, geometry } = frame;
  return {
    matrix: [...frame.matrix],
    bounds: [box.min[0], box.min[1], box.max[0], box.max[1]],
    geometry: [geometry.min[0], geometry.min[1], geometry.max[0], geometry.max[1]],
  };
}

/// La cornice di un esito come la tiene il client, se ha la forma che il
/// contratto promette; `null` altrimenti.
export function frameDalMotore(value: unknown): Frame | null {
  if (value === null || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const matrix = matriceDi(record.matrix);
  const box = riquadroDi(record.bounds);
  const geometry = riquadroDi(record.geometry);
  if (matrix === null || box === null || geometry === null) return null;
  return {
    matrix,
    box: { min: [box[0], box[1]], max: [box[2], box[3]] },
    geometry: { min: [geometry[0], geometry[1]], max: [geometry[2], geometry[3]] },
  };
}

/// Quattro numeri finiti, o `null`.
export function riquadroDi(value: unknown): readonly [number, number, number, number] | null {
  if (!Array.isArray(value) || value.length !== 4 || !value.every((each) => typeof each === "number" && Number.isFinite(each))) return null;
  return value as unknown as readonly [number, number, number, number];
}
