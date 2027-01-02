// La geometria e le modifiche della scena di Excalidraw, come il «motore» del
// simulatore (`obs-exv-motore.js`, righe 70-267): dove tocca il puntatore, i
// punti delle linee, le frecce legate alle forme, gli elementi nuovi con tutti
// i campi del formato, l'ordine e la cancellazione.
//
// Tutto lavora sugli elementi del file, sul posto: i campi che Fub non conosce
// restano dove sono. Niente codice del plugin (AGPL) né di Excalidraw: solo il
// formato del file, come lo scrive il plugin.

import type { ExvStyleState } from "./exv-host";
import { center, exvBox, family, num, points, rot, type Pt } from "./exv-render";
import type { ExvElement } from "./exv-scene";

export const r2 = (x: number): number => Math.round(x * 100) / 100;

/** Le forme chiuse (`EXV_BOX`) e ciò a cui una freccia si lega (`EXV_BINDS`). */
export const EXV_BOX = new Set(["rectangle", "diamond", "ellipse"]);
export const EXV_BINDS = new Set(["rectangle", "diamond", "ellipse", "text", "image", "frame", "magicframe", "embeddable", "iframe"]);

export type ById = Map<string, ExvElement>;

interface Binding {
  elementId: string;
  focus?: number;
  gap?: number;
  [key: string]: unknown;
}
interface Bound {
  id: string;
  type: string;
}

export const byId = (els: readonly ExvElement[]): ById => new Map(els.map((e) => [e.id, e]));
const bound = (e: ExvElement): Bound[] => (Array.isArray(e["boundElements"]) ? (e["boundElements"] as Bound[]) : []);
const binding = (e: ExvElement, k: "startBinding" | "endBinding"): Binding | null => {
  const b = e[k] as Binding | null | undefined;
  return b && typeof b === "object" && typeof b.elementId === "string" ? b : null;
};

/** Il testo dentro una forma conta come la forma (`exvTop`). */
export function topOf(by: ById, e: ExvElement): ExvElement {
  const c = typeof e["containerId"] === "string" ? by.get(e["containerId"]) : undefined;
  return c && !c.isDeleted ? c : e;
}
/** I testi che una forma porta dentro (`exvInner`). */
export function innerOf(by: ById, e: ExvElement): ExvElement[] {
  return bound(e)
    .filter((b) => b.type === "text")
    .map((b) => by.get(b.id))
    .filter((t): t is ExvElement => t !== undefined && !t.isDeleted);
}

/** I quattro angoli, girati con l'elemento, con un margine `pad`. */
export function corners(e: ExvElement, pad = 0): Pt[] {
  const b = exvBox(e);
  const P: Pt[] = [[b[0] - pad, b[1] - pad], [b[2] + pad, b[1] - pad], [b[2] + pad, b[3] + pad], [b[0] - pad, b[3] + pad]];
  const a = num(e["angle"]);
  return a ? P.map((p) => rot(p, center(e), a)) : P;
}

function dist(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = dx * dx + dy * dy;
  const t = L ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** Il punto `p` del mondo tocca l'elemento? Forme dentro e sul bordo, linee vicino al tratto, cornici dal bordo e dal nome. */
export function hitEl(e: ExvElement, p: Pt, tol: number): boolean {
  const a = num(e["angle"]);
  const q = a ? rot(p, center(e), -a) : p;
  const half = num(e["strokeWidth"], 2) / 2;
  if (Array.isArray(e["points"])) {
    const x = num(e["x"]);
    const y = num(e["y"]);
    const P = points(e).map(([px, py]) => [x + px, y + py] as const);
    if (P.length === 1) return Math.hypot(q[0] - P[0][0], q[1] - P[0][1]) <= tol + half * 2;
    for (let i = 1; i < P.length; i++) if (dist(q, P[i - 1], P[i]) <= tol + half * (e.type === "freedraw" ? 2.2 : 1)) return true;
    return false;
  }
  const [x0, y0, x1, y1] = exvBox(e);
  if (e.type === "frame" || e.type === "magicframe") {
    if (q[0] >= x0 && q[0] <= x0 + 160 && q[1] >= y0 - 24 && q[1] <= y0) return true;
    const out = q[0] >= x0 - tol && q[0] <= x1 + tol && q[1] >= y0 - tol && q[1] <= y1 + tol;
    const inside = q[0] > x0 + tol && q[0] < x1 - tol && q[1] > y0 + tol && q[1] < y1 - tol;
    return out && !inside;
  }
  if (q[0] < x0 - tol || q[0] > x1 + tol || q[1] < y0 - tol || q[1] > y1 + tol) return false;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const hw = (x1 - x0) / 2 + tol;
  const hh = (y1 - y0) / 2 + tol;
  if (e.type === "ellipse") return ((q[0] - cx) / hw) ** 2 + ((q[1] - cy) / hh) ** 2 <= 1;
  if (e.type === "diamond") return Math.abs(q[0] - cx) / hw + Math.abs(q[1] - cy) / hh <= 1;
  return true;
}

/** Dove una freccia legata tocca la forma: sul bordo, verso `aim`, staccata di `gap`. */
export function edgePt(s: ExvElement, aim: Pt, gap = 4): Pt {
  const c = center(s);
  const a = num(s["angle"]);
  const q = a ? rot(aim, c, -a) : aim;
  const dx = q[0] - c[0];
  const dy = q[1] - c[1];
  const L = Math.hypot(dx, dy);
  // Dal centro nessun lato è più vicino degli altri: si esce dall'alto.
  const ux = L ? dx / L : 0;
  const uy = L ? dy / L : -1;
  const hw = Math.max(num(s["width"]) / 2, 0.5);
  const hh = Math.max(num(s["height"]) / 2, 0.5);
  const t = s.type === "ellipse"
    ? 1 / Math.sqrt((ux * ux) / (hw * hw) + (uy * uy) / (hh * hh))
    : s.type === "diamond"
      ? 1 / (Math.abs(ux) / hw + Math.abs(uy) / hh)
      : Math.min(ux ? hw / Math.abs(ux) : Infinity, uy ? hh / Math.abs(uy) : Infinity);
  const r: Pt = [c[0] + ux * (t + gap), c[1] + uy * (t + gap)];
  return a ? rot(r, c, a) : r;
}

/** I punti assoluti di una linea diventano x, y, points (dal primo), larghezza e altezza. */
export function setPts(e: ExvElement, P: readonly Pt[]): void {
  const ox = P[0][0];
  const oy = P[0][1];
  e["x"] = r2(ox);
  e["y"] = r2(oy);
  const rel = P.map(([x, y]) => [r2(x - ox), r2(y - oy)]);
  e["points"] = rel;
  const xs = rel.map((p) => p[0]);
  const ys = rel.map((p) => p[1]);
  e["width"] = r2(Math.max(...xs) - Math.min(...xs));
  e["height"] = r2(Math.max(...ys) - Math.min(...ys));
}
export const absPts = (e: ExvElement): Pt[] => {
  const x = num(e["x"]);
  const y = num(e["y"]);
  return points(e).map(([px, py]) => [x + px, y + py] as const);
};

/** Maiusc: `p` portato agli angoli di 15° attorno a `o`. */
export function snap15(o: Pt, p: Pt): Pt {
  const step = Math.PI / 12;
  const ang = Math.round(Math.atan2(p[1] - o[1], p[0] - o[0]) / step) * step;
  const L = Math.hypot(p[0] - o[0], p[1] - o[1]);
  return [o[0] + L * Math.cos(ang), o[1] + L * Math.sin(ang)];
}

/** Una freccia legata si riaggancia alle sue forme: i capi legati tornano sul bordo. */
export function snapArrow(a: ExvElement, by: ById): void {
  const P = absPts(a).map((p) => [p[0], p[1]] as [number, number]);
  const n = P.length - 1;
  if (n < 1) return;
  const sB = binding(a, "startBinding");
  const eB = binding(a, "endBinding");
  const s = sB ? by.get(sB.elementId) : undefined;
  const t = eB ? by.get(eB.elementId) : undefined;
  // Coi due capi sulla stessa forma ognuno resta dal lato in cui sta.
  const loop = s !== undefined && s === t;
  const aimS: Pt = n > 1 ? P[1] : loop ? P[0] : t ? center(t) : P[n];
  const aimE: Pt = n > 1 ? P[n - 1] : loop ? P[n] : s ? center(s) : P[0];
  if (s && sB) P[0] = [...edgePt(s, aimS, sB.gap ?? 4)];
  if (t && eB) P[n] = [...edgePt(t, aimE, eB.gap ?? 4)];
  setPts(a, P);
}

/** Dopo che alcune forme si sono mosse, le frecce legate a loro (e non mosse con loro) si riagganciano. */
export function rebind(els: readonly ExvElement[], by: ById, moved: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const a of els) {
    if (a.type !== "arrow" || a.isDeleted || points(a).length < 2) continue;
    const s = binding(a, "startBinding")?.elementId;
    const t = binding(a, "endBinding")?.elementId;
    if (!(s && moved.has(s)) && !(t && moved.has(t))) continue;
    if (moved.has(a.id) && (!s || moved.has(s)) && (!t || moved.has(t))) continue;
    snapArrow(a, by);
    out.push(a.id);
  }
  return out;
}

export function bindArrow(a: ExvElement, s: ExvElement, k: "startBinding" | "endBinding"): void {
  a[k] = { elementId: s.id, focus: 0, gap: 4 };
  const list = bound(s);
  if (!Array.isArray(s["boundElements"])) s["boundElements"] = list;
  if (!list.some((b) => b.id === a.id)) list.push({ id: a.id, type: "arrow" });
}

export function unbindArrow(a: ExvElement, by: ById, k: "startBinding" | "endBinding"): void {
  const b = binding(a, k);
  if (!b) return;
  a[k] = null;
  const s = by.get(b.elementId);
  const still = [binding(a, "startBinding"), binding(a, "endBinding")].some((x) => x && x.elementId === b.elementId);
  if (s && Array.isArray(s["boundElements"]) && !still) s["boundElements"] = bound(s).filter((x) => x.id !== a.id);
}

/** Una freccia spostata si stacca dalle forme che restano ferme; torna le forme toccate. */
export function freeArrows(by: ById, moved: ReadonlySet<string>): ExvElement[] {
  const out: ExvElement[] = [];
  for (const id of moved) {
    const a = by.get(id);
    if (a?.type !== "arrow") continue;
    for (const k of ["startBinding", "endBinding"] as const) {
      const to = binding(a, k)?.elementId;
      if (to === undefined || moved.has(to)) continue;
      unbindArrow(a, by, k);
      const s = by.get(to);
      if (s) out.push(s);
    }
  }
  return out;
}

/**
 * Togliere (`exvDelete`): con la forma va il suo testo; le frecce legate restano,
 * slegate, e ciò che stava in una cornice resta libero; nessun riferimento resta appeso. Torna gli id tolti.
 */
export function deleteEls(els: readonly ExvElement[], by: ById, ids: readonly string[]): Set<string> {
  const gone = new Set(ids);
  for (const id of ids) {
    const e = by.get(id);
    if (e) for (const b of bound(e)) if (b.type === "text") gone.add(b.id);
  }
  for (const e of els) {
    const c = e["containerId"];
    if (gone.has(e.id) || (typeof c === "string" && gone.has(c))) {
      e.isDeleted = true;
      gone.add(e.id);
      continue;
    }
    if (bound(e).some((b) => gone.has(b.id))) e["boundElements"] = bound(e).filter((b) => !gone.has(b.id));
    if (typeof e["frameId"] === "string" && gone.has(e["frameId"])) e["frameId"] = null;
    const sB = binding(e, "startBinding");
    const eB = binding(e, "endBinding");
    if (sB && gone.has(sB.elementId)) e["startBinding"] = null;
    if (eB && gone.has(eB.elementId)) e["endBinding"] = null;
  }
  return gone;
}

// ——— id, ordine, elementi nuovi ———
const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const B62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** 8 caratteri, come gli id che il plugin dà ai testi (li usa nei riferimenti `^id`). */
export function newId(els: readonly ExvElement[], random: () => number = Math.random): string {
  const has = new Set(els.map((e) => e.id));
  for (;;) {
    let s = "";
    for (let i = 0; i < 8; i++) s += ABC[Math.floor(random() * 62)];
    if (!has.has(s)) return s;
  }
}
/** L'indice d'ordine: una chiave frazionaria, 'a' + una cifra in base 62, poi 'b' + due. */
export const indexKey = (i: number): string => (i < 62 ? `a${B62[i]}` : `b${B62[Math.floor(i / 62) % 62]}${B62[i % 62]}`);

const randInt = (random: () => number): number => Math.floor(random() * 2147483646) + 1;

/** Un elemento nuovo con tutti i campi del formato (`exNew`), nello stile di chi disegna. */
export function newElement(
  type: string,
  x: number,
  y: number,
  els: readonly ExvElement[],
  s: ExvStyleState,
  updated: number,
  random: () => number = Math.random,
): ExvElement {
  const lin = type === "arrow" || type === "line";
  const live = els.filter((e) => !e.isDeleted);
  const last = live.length ? live[live.length - 1]["index"] : null;
  const e: ExvElement = {
    id: newId(els, random),
    type,
    x: r2(x),
    y: r2(y),
    width: 0,
    height: 0,
    angle: 0,
    strokeColor: s.stroke,
    backgroundColor: type === "text" || type === "arrow" || type === "freedraw" ? "transparent" : s.bg,
    fillStyle: s.fill,
    strokeWidth: s.strokeWidth,
    strokeStyle: type === "freedraw" ? "solid" : s.strokeStyle,
    roughness: s.roughness,
    opacity: s.opacity,
    groupIds: [],
    frameId: null,
    index: typeof last === "string" ? `${last}V` : indexKey(live.length),
    roundness: (s.round && (type === "rectangle" ? { type: 3 } : type === "diamond" || lin ? { type: 2 } : null)) || null,
    seed: randInt(random),
    version: 1,
    versionNonce: randInt(random),
    isDeleted: false,
    boundElements: null,
    updated,
    link: null,
    locked: false,
  };
  if (lin || type === "freedraw") Object.assign(e, { points: [[0, 0]], lastCommittedPoint: null });
  if (lin) {
    Object.assign(e, {
      startBinding: null,
      endBinding: null,
      startArrowhead: type === "arrow" ? s.startArrowhead : null,
      endArrowhead: type === "arrow" ? s.endArrowhead : null,
    });
  }
  if (type === "arrow") e["elbowed"] = false;
  if (type === "freedraw") Object.assign(e, { pressures: [], simulatePressure: true });
  if (type === "text") {
    Object.assign(e, {
      text: "",
      fontSize: s.fontSize,
      fontFamily: s.fontFamily,
      textAlign: s.align,
      verticalAlign: "top",
      containerId: null,
      originalText: "",
      autoResize: true,
      lineHeight: 1.25,
      rawText: "",
    });
  }
  return e;
}

/** Un elemento toccato prende versione, nonce e data nuovi, come quando il plugin salva. */
export function touch(e: ExvElement, updated: number): void {
  e["version"] = num(e["version"], 1) + 1;
  e["versionNonce"] = (num(e["versionNonce"], 1) * 48271 + 11) % 2147483647;
  e["updated"] = updated;
}

// ——— i testi: misura, a capo, il testo dentro una forma ———

/** Le famiglie del simulatore (`EXV_FAM`), quando il tema non dà le sue. */
const FAMILY = {
  hand: '"Kalam", "Segoe Print", "Comic Sans MS", cursive',
  sans: '"Hanken Grotesk", system-ui, sans-serif',
  mono: '"IBM Plex Mono", ui-monospace, monospace',
} as const;
let ctx: CanvasRenderingContext2D | null | undefined;

/** Larghezza e altezza di un testo col carattere del file, a mano anche se lo si guarda pulito (`exMeasure`). */
export function measure(text: string, fs: number, ff: unknown): [number, number] {
  if (ctx === undefined) {
    try {
      ctx = document.createElement("canvas").getContext("2d");
    } catch {
      ctx = null;
    }
  }
  const lines = text.split("\n");
  let w = 0;
  if (ctx) {
    const k = family(ff, true);
    const css = getComputedStyle(document.documentElement).getPropertyValue(`--ob-${k}`).trim();
    ctx.font = `${fs}px ${css || FAMILY[k]}`;
    for (const l of lines) w = Math.max(w, ctx.measureText(l).width);
  } else {
    // senza tela (i test): una stima a mezza misura del carattere
    for (const l of lines) w = Math.max(w, l.length * fs * 0.55);
  }
  return [Math.ceil(w), r2(lines.length * fs * 1.25)];
}

/** Va a capo fra le parole entro `maxW` (`exWrap`); una parola sola più larga resta intera. */
export function wrap(text: string, maxW: number, fs: number, ff: unknown): string {
  const out: string[] = [];
  for (const line of text.split("\n")) {
    let cur = "";
    for (const w of line.split(/(\s+)/)) {
      if (!w) continue;
      const next = cur + w;
      if (cur.trim() && !/^\s+$/.test(w) && measure(next.trimEnd(), fs, ff)[0] > maxW) {
        out.push(cur.trimEnd());
        cur = w.trimStart();
      } else cur = next;
    }
    out.push(cur.trimEnd());
  }
  return out.join("\n");
}

/**
 * Le misure di un testo libero dopo che carattere, dimensione o parole sono
 * cambiati: con la larghezza scelta da chi l'ha fatto (`autoResize: false`) si va
 * a capo lì e cambia l'altezza; altrimenti il riquadro segue il testo.
 */
export function fitFree(t: ExvElement): void {
  const text = String(t["originalText"] ?? t["text"] ?? "");
  const size = num(t["fontSize"], 20) || 20;
  if (t["autoResize"] === false) {
    t["text"] = wrap(text, num(t["width"]), size, t["fontFamily"]);
    t["height"] = r2(String(t["text"]).split("\n").length * size * (num(t["lineHeight"], 1.25) || 1.25));
  } else [t["width"], t["height"]] = measure(text, size, t["fontFamily"]);
}

/** Il testo dentro una forma: a capo sulla sua larghezza, al centro; la forma cresce se non ci sta (`exvFitText`). */
export function fitText(c: ExvElement, t: ExvElement): void {
  const pad = 5;
  const fs = num(t["fontSize"], 20);
  const k = c.type === "ellipse" ? 0.707 : c.type === "diamond" ? 0.5 : 1;
  const maxW = Math.max(fs, num(c["width"]) * k - pad * 2);
  t["text"] = wrap(String(t["originalText"] ?? t["text"] ?? ""), maxW, fs, t["fontFamily"]);
  const h = r2(String(t["text"]).split("\n").length * fs * num(t["lineHeight"], 1.25));
  const need = h / k + pad * 2;
  if (need > num(c["height"])) {
    c["y"] = r2(num(c["y"]) - (need - num(c["height"])) / 2);
    c["height"] = r2(need);
  }
  t["width"] = r2(maxW);
  t["height"] = h;
  t["x"] = r2(num(c["x"]) + num(c["width"]) / 2 - maxW / 2);
  t["y"] = r2(num(c["y"]) + num(c["height"]) / 2 - h / 2);
  t["angle"] = num(c["angle"]);
  t["verticalAlign"] = "middle";
  t["containerId"] = c.id;
  if (!t["textAlign"]) t["textAlign"] = "center";
}

/** Il colore dell'inchiostro sulla carta di notte (`svkInk`): lo stesso giro di `invert()` e `hue-rotate(180deg)` della tela. */
const NIGHT = [
  [-0.574, 1.43, 0.144],
  [0.426, 0.43, 0.144],
  [0.426, 1.43, -0.856],
] as const;
export function ink(c: string, night: boolean): string {
  const h = c === "currentColor" ? "#1d1d1b" : c;
  if (!night || !/^#[0-9a-f]{6}$/i.test(h)) return h;
  const q = [1, 3, 5].map((i) => 255 - parseInt(h.slice(i, i + 2), 16));
  return `rgb(${NIGHT.map((r) => Math.round(Math.min(255, Math.max(0, r[0] * q[0] + r[1] * q[1] + r[2] * q[2])))).join(" ")})`;
}

// ——— copie e ordine ———

/** Rifà le chiavi d'ordine degli elementi spostati fra i vicini; se non c'è posto le rifà tutte (`exvReorderKeys`). */
export function reorderKeys(els: ExvElement[], moved: ReadonlySet<string>): void {
  for (let i = 0; i < els.length; i++) {
    if (!moved.has(els[i].id)) continue;
    const P = i ? els[i - 1]["index"] : null;
    const Q = i < els.length - 1 ? els[i + 1]["index"] : null;
    const k = typeof P === "string" ? `${P}V` : null;
    if (k && (typeof Q !== "string" || k < Q)) els[i]["index"] = k;
    else {
      els.forEach((e, j) => {
        e["index"] = indexKey(j);
      });
      return;
    }
  }
}

/** Copie nuove di `pool`, spostate di `dx`/`dy`: id, gruppi, testi e agganci rifatti fra le copie (`exvClone`).
 *  Le copie vanno in fondo alla scena; torna gli id da scegliere (non i testi dentro le forme). */
export function cloneEls(els: ExvElement[], pool: readonly ExvElement[], dx: number, dy: number, updated: number, random: () => number = Math.random): string[] {
  const map = new Map<string, string>();
  const gmap = new Map<string, string>();
  const taken = (): ExvElement[] => [...els, ...[...map.values(), ...gmap.values()].map((id) => ({ id, type: "" }) as ExvElement)];
  for (const q of pool) map.set(q.id, newId(taken(), random));
  const out: ExvElement[] = [];
  for (const q of pool) {
    const n = JSON.parse(JSON.stringify(q)) as ExvElement;
    n.id = map.get(q.id)!;
    n["x"] = r2(num(n["x"]) + dx);
    n["y"] = r2(num(n["y"]) + dy);
    n["seed"] = randInt(random);
    n["version"] = 1;
    n["versionNonce"] = randInt(random);
    n.isDeleted = false;
    n["updated"] = updated;
    n["groupIds"] = (Array.isArray(n["groupIds"]) ? (n["groupIds"] as string[]) : []).map((g) => {
      if (!gmap.has(g)) gmap.set(g, newId(taken(), random));
      return gmap.get(g)!;
    });
    if (typeof n["containerId"] === "string") n["containerId"] = map.get(n["containerId"]) ?? null;
    if (Array.isArray(n["boundElements"])) n["boundElements"] = bound(n).filter((b) => map.has(b.id)).map((b) => ({ ...b, id: map.get(b.id)! }));
    for (const k of ["startBinding", "endBinding"] as const) {
      const b = binding(n, k);
      if (b) n[k] = map.has(b.elementId) ? { ...b, elementId: map.get(b.elementId)! } : null;
    }
    if (typeof n["frameId"] === "string") n["frameId"] = map.get(n["frameId"]) ?? n["frameId"];
    els.push(n);
    out.push(n);
  }
  reorderKeys(els, new Set(out.map((q) => q.id)));
  return out.filter((q) => !(q.type === "text" && q["containerId"])).map((q) => q.id);
}
