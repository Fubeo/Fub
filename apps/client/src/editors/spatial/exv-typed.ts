// Il testo battuto nel riquadro della Modifica (`exv-edit.ts`) dentro la scena:
// alla chiusura si scrive negli elementi veri, e prima, per la bozza di
// recupero, in una copia che non tocca il disegno aperto.
import { byId, deleteEls, fitText, measure, r2, touch, wrap } from "./exv-geom";
import { num } from "./exv-render";
import { exvWrite, type ExvCodec, type ExvElement, type ExvFile } from "./exv-scene";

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
