// Il testo battuto nel riquadro della Modifica (`exv-edit.ts`) dentro la scena:
// alla chiusura si scrive negli elementi veri, e prima, per la bozza di
// recupero, in una copia che non tocca il disegno aperto.
import { byId, deleteEls, fitText, innerOf, measure, newId, r2, touch, wrap } from "./exv-geom";
import { num } from "./exv-render";
import { exvWrite, type ExvCodec, type ExvElement, type ExvFile } from "./exv-scene";
import { moveTyped } from "./exv-source-move";

/** Il testo che si sta battendo: l'elemento, la forma che lo tiene, e com'era. */
export interface ExvTyping {
  readonly t: ExvElement;
  readonly c: ExvElement | null;
  readonly isNew: boolean;
  readonly was: string;
  readonly w0: number;
}

/** Ciò che del riquadro finisce nel file: senza gli spazi in fondo. */
export const typedValue = (value: string): string => value.replace(/\s+$/, "");

/** Il testo di un elemento come lo tiene il campo, che va a capo solo con `\n`. */
export const typedFrom = (e: ExvElement): string => String(e["originalText"] ?? e["text"] ?? "").replace(/\r\n?/g, "\n");

/** Il campo ha qualcosa da scrivere. */
export const typedNew = (T: ExvTyping, value: string): boolean => value !== T.was && typedValue(value) !== T.was && (!T.isNew || typedValue(value) !== "");

/**
 * Il testo che si batte dopo che la scena si è riletta: punta agli elementi com'è
 * adesso. Se il suo è cambiato altrove, ciò che si è battuto passa sul testo nuovo
 * (`moveTyped`: dove si toccano restano tutti e due); se non c'è più, diventa un
 * testo nuovo. `null` se non si era battuto niente e non c'è più dove. Con `wait`
 * (una composizione) il campo resta com'è, e `was` continua a dire da dove è partito.
 */
export function relinkTyped(els: ExvElement[], T: ExvTyping, value: string, wait: boolean, random: () => number): { typing: ExvTyping; value: string; at(pos: number): number } | null {
  const m = byId(els);
  const alive = (e: ExvElement | null): ExvElement | null => {
    const q = e && m.get(e.id);
    return q && !q.isDeleted ? q : null;
  };
  const same = (pos: number): number => pos;
  const q = T.isNew ? null : alive(T.t);
  const kept = value !== T.was && typedValue(value) !== T.was;
  let c = alive(T.c);
  if (q) {
    const was = wait ? T.was : typedFrom(q);
    const typing: ExvTyping = { t: q, c, isNew: false, was, w0: num(q["width"]) };
    if (was === T.was) return { typing, value, at: same };
    if (!kept) return { typing, value: was, at: same };
    const moved = moveTyped(T.was, value, was);
    return { typing, value: moved.text, at: (pos) => moved.at(pos) };
  }
  if (!T.isNew && !kept) return null;
  if (c && innerOf(m, c).length) c = null;
  const n = T.isNew ? T.t : { ...T.t, id: newId(els, random), groupIds: [], frameId: null, boundElements: null, isDeleted: false };
  n["containerId"] = c ? c.id : null;
  return { typing: { t: n, c, isNew: true, was: "", w0: T.w0 }, value, at: same };
}

/** Scrive `s` (non vuoto) nell'elemento di `T`, e dà gli elementi cambiati. */
export function writeTyped(els: ExvElement[], T: ExvTyping, s: string): ExvElement[] {
  const { t: q, c } = T;
  q["rawText"] = s;
  q["originalText"] = s;
  const changed: ExvElement[] = [q];
  if (c) {
    fitText(c, q);
    changed.push(c);
  } else if (q["autoResize"] === false) {
    // La larghezza l'ha scelta chi l'ha fatto: si va a capo lì, e cambia l'altezza.
    const size = num(q["fontSize"], 20) || 20;
    q["text"] = wrap(s, num(q["width"]), size, q["fontFamily"]);
    q["height"] = r2(String(q["text"]).split("\n").length * size * (num(q["lineHeight"], 1.25) || 1.25));
  } else {
    q["text"] = s;
    [q["width"], q["height"]] = measure(s, num(q["fontSize"], 20), q["fontFamily"]);
    if (q["textAlign"] === "center" && !T.isNew) q["x"] = r2(num(q["x"]) + ((T.w0 || num(q["width"])) - num(q["width"])) / 2);
  }
  if (T.isNew) {
    els.push(q);
    if (c) c["boundElements"] = [...(Array.isArray(c["boundElements"]) ? (c["boundElements"] as unknown[]) : []), { type: "text", id: q.id }];
  }
  return changed;
}

/** Il file come sarebbe se il testo si chiudesse adesso, senza toccare la scena aperta. */
export function typedFile(file: ExvFile & { ok: true }, T: ExvTyping, s: string, at: number, codec?: ExvCodec): string {
  const scene = structuredClone(file.scene);
  const by = byId(scene.elements);
  const copy: ExvTyping = { ...T, t: by.get(T.t.id) ?? structuredClone(T.t), c: T.c && (by.get(T.c.id) ?? null) };
  const changed = s
    ? writeTyped(scene.elements, copy, s)
    : [...deleteEls(scene.elements, by, [copy.t.id])].map((id) => by.get(id)).filter((e): e is ExvElement => e !== undefined);
  for (const e of changed) touch(e, at);
  return exvWrite(file, scene, codec);
}
