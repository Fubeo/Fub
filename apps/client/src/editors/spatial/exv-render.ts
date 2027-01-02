// Il disegno di una scena di Excalidraw in SVG, come `exSvg`/`exDrawEl` del
// simulatore (`obs-excalidraw.js:107-160`, `obs-exv-motore.js:9-90`).
//
// Il file è un dato che viene da fuori: ogni numero passa da `num` e ogni
// colore da `col` prima di entrare in un attributo, e i testi da `esc`. Così
// un campo scritto male (o apposta) non esce dall'attributo e non porta markup.
import type { ExvElement, ExvScene } from "./exv-scene";

export type Pt = readonly [number, number];

/** Il disegno a mano (tratto mosso, tratteggi) o pulito. */
export interface ExvLook {
  readonly hand: boolean;
  /** Il prefisso degli id dei tratteggi: uno per disegno sulla pagina. */
  readonly key: string;
}

const FILLS = ["hachure", "cross-hatch", "zigzag"];

const r2 = (x: number): number => Math.round(x * 100) / 100;

/** Un numero del file, o `def` se non lo è. */
export function num(v: unknown, def = 0): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : def;
}

/** Un colore del file entra solo se è un colore. */
export function col(c: unknown, def = "#1e1e1e"): string {
  if (typeof c !== "string") return def;
  const s = c.trim();
  return /^(#[0-9a-f]{3,8}|transparent|[a-z]{3,20}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$/i.test(s) ? s : def;
}

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

const patKey = (c: string): string => c.replace(/[^0-9a-z]/gi, "");

/** Le famiglie del formato: 1 Virgil e 5 Excalifont a mano; 3 e 8 a spaziatura fissa; il resto senza grazie. */
export function family(ff: unknown, hand: boolean): "hand" | "sans" | "mono" {
  const f = num(ff, 1);
  if (f === 3 || f === 8) return "mono";
  if (f === 2 || f === 6 || f === 7 || f === 9 || !hand) return "sans";
  return "hand";
}

export const points = (e: ExvElement): Pt[] =>
  Array.isArray(e["points"])
    ? (e["points"] as unknown[]).filter(Array.isArray).map((p) => [num((p as unknown[])[0]), num((p as unknown[])[1])] as const)
    : [];

/** Un numero pseudo-casuale fisso per elemento: il tratto a mano non cambia a ogni disegno. */
function rnd(seed: unknown): () => number {
  let s = (num(seed, 1) >>> 0) || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647 - 0.5;
  };
}

/** Il riquadro [x0, y0, x1, y1] senza rotazione; le linee dai loro punti. */
export function exvBox(e: ExvElement): [number, number, number, number] {
  const x = num(e["x"]);
  const y = num(e["y"]);
  const P = points(e);
  if (P.length) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [px, py] of P) {
      x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py);
    }
    return [x + x0, y + y0, x + x1, y + y1];
  }
  return [x, y, x + num(e["width"]), y + num(e["height"])];
}

export const center = (e: ExvElement): Pt => {
  const b = exvBox(e);
  return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
};

export const rot = ([x, y]: Pt, [cx, cy]: Pt, a: number): Pt => {
  const c = Math.cos(a), s = Math.sin(a);
  return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
};

/** Il riquadro di più elementi, rotazione compresa; `null` se non ce ne sono. */
export function exvBounds(els: readonly ExvElement[]): [number, number, number, number] | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const e of els) {
    const b = exvBox(e);
    const a = num(e["angle"]);
    const P: Pt[] = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];
    for (const [x, y] of a ? P.map((p) => rot(p, center(e), a)) : P) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
  }
  return x0 === Infinity ? null : [x0, y0, x1, y1];
}

function fillOf(e: ExvElement, look: ExvLook): string {
  const c = col(e["backgroundColor"], "transparent");
  if (c === "transparent") return "none";
  const st = String(e["fillStyle"] ?? "");
  return look.hand && FILLS.includes(st) ? `url(#${look.key}-${st}${patKey(c)})` : c;
}

/** I tratteggi: uno per coppia stile-colore, a 7 unità e inclinati. */
function defs(els: readonly ExvElement[], look: ExvLook): string {
  if (!look.hand) return "";
  const seen = new Map<string, [string, string]>();
  for (const e of els) {
    const c = col(e["backgroundColor"], "transparent");
    const st = String(e["fillStyle"] ?? "");
    if (c !== "transparent" && FILLS.includes(st)) seen.set(`${st}${patKey(c)}`, [st, c]);
  }
  if (!seen.size) return "";
  const pats = [...seen].map(([k, [st, c]]) => {
    const l =
      st === "zigzag"
        ? `<path d="M0 1.5L3.5 5L7 1.5" fill="none" stroke="${c}" stroke-width="1.6"/>`
        : `<path d="M0 0V7" stroke="${c}" stroke-width="${st === "cross-hatch" ? 1.8 : 2.4}"/>${st === "cross-hatch" ? `<path d="M0 3.5H7" stroke="${c}" stroke-width="1.8"/>` : ""}`;
    return `<pattern id="${look.key}-${k}" patternUnits="userSpaceOnUse" width="7" height="7" patternTransform="rotate(-41)">${l}</pattern>`;
  });
  return `<defs>${pats.join("")}</defs>`;
}

function rectPath(x: number, y: number, w: number, h: number, round: boolean, j: (k: number) => number, o: number): string {
  x += j(o); y += j(o); w += j(o); h += j(o);
  const rad = round ? Math.min(w, h) * 0.25 : 0;
  if (!rad) return `M${r2(x)} ${r2(y)}L${r2(x + w)} ${r2(y + j(o))}L${r2(x + w + j(o))} ${r2(y + h)}L${r2(x)} ${r2(y + h + j(o))}Z`;
  return `M${r2(x + rad)} ${r2(y + j(o))}H${r2(x + w - rad)}Q${r2(x + w)} ${r2(y)} ${r2(x + w)} ${r2(y + rad)}V${r2(y + h - rad)}Q${r2(x + w)} ${r2(y + h)} ${r2(x + w - rad)} ${r2(y + h)}H${r2(x + rad)}Q${r2(x)} ${r2(y + h)} ${r2(x)} ${r2(y + h - rad)}V${r2(y + rad)}Q${r2(x)} ${r2(y)} ${r2(x + rad)} ${r2(y)}Z`;
}

/** Il tratto a mano libera: una curva morbida per i punti, a capi tondi. */
function free(e: ExvElement, op: string, sw: number): string {
  const x = num(e["x"]), y = num(e["y"]);
  const P = points(e).map(([px, py]) => [r2(x + px), r2(y + py)] as const);
  if (!P.length) return "";
  let d = `M${P[0]![0]} ${P[0]![1]}`;
  const last = P[P.length - 1]!;
  if (P.length < 3) d += `L${r2(last[0] + 0.01)} ${last[1]}`;
  else {
    for (let i = 1; i < P.length - 1; i++) {
      const p = P[i]!, q = P[i + 1]!;
      d += `Q${p[0]} ${p[1]} ${r2((p[0] + q[0]) / 2)} ${r2((p[1] + q[1]) / 2)}`;
    }
    d += `L${last[0]} ${last[1]}`;
  }
  return `<g${op}><path d="${d}" fill="none" stroke="${col(e["strokeColor"])}" stroke-width="${r2(sw * 2.2)}" stroke-linecap="round" stroke-linejoin="round"/></g>`;
}

/** Le punte ai due capi: freccia, barra, triangolo, rombo, cerchio (pieni o vuoti). */
function heads(e: ExvElement, pts: readonly Pt[], st: string): string {
  if (pts.length < 2) return "";
  const c = col(e["strokeColor"]);
  const s = st.replace(/ stroke-dasharray="[^"]*"/, "");
  const one = (kindRaw: unknown, [bx, by]: Pt, [ax, ay]: Pt): string => {
    if (typeof kindRaw !== "string" || !kindRaw) return "";
    const kind = kindRaw;
    const a = Math.atan2(by - ay, bx - ax), co = Math.cos(a), si = Math.sin(a);
    const L = Math.min(kind === "arrow" ? 18 : 14, Math.hypot(bx - ax, by - ay) / 2) + num(e["strokeWidth"], 2);
    const at = (d: number, w: number) => `${r2(bx - d * co - w * si)} ${r2(by - d * si + w * co)}`;
    const tip = `${r2(bx)} ${r2(by)}`;
    const full = !/_outline$/.test(kind);
    if (kind === "arrow") return `<path d="M${at(L, L * 0.45)}L${tip}L${at(L, -L * 0.45)}" fill="none" ${s}/>`;
    if (kind === "bar") return `<path d="M${at(0, L * 0.55)}L${at(0, -L * 0.55)}" fill="none" ${s}/>`;
    if (/^triangle/.test(kind)) return `<path d="M${tip}L${at(L, L * 0.5)}L${at(L, -L * 0.5)}Z" fill="${full ? c : "none"}" ${s}/>`;
    if (/^diamond/.test(kind)) return `<path d="M${tip}L${at(L / 2, L * 0.38)}L${at(L, 0)}L${at(L / 2, -L * 0.38)}Z" fill="${full ? c : "none"}" ${s}/>`;
    const R = Math.max(3, L * 0.3);
    return `<circle cx="${r2(bx - R * co)}" cy="${r2(by - R * si)}" r="${r2(R)}" fill="${full ? c : "none"}" ${s}/>`;
  };
  return one(e["startArrowhead"], pts[0]!, pts[1]!) + one(e["endArrowhead"], pts[pts.length - 1]!, pts[pts.length - 2]!);
}

function shape(e: ExvElement, look: ExvLook): string {
  const rough = look.hand && num(e["roughness"], 1) > 0;
  const r = rough ? rnd(e["seed"]) : null;
  const j = (k: number): number => (r ? r() * k : 0);
  const sw = num(e["strokeWidth"], 2) || 2;
  const ss = e["strokeStyle"];
  const dash = ss === "dashed" ? ` stroke-dasharray="${sw * 4} ${sw * 3}"` : ss === "dotted" ? ` stroke-dasharray="${sw} ${sw * 2}"` : "";
  const op = faded(e);
  const st = `stroke="${col(e["strokeColor"])}" stroke-width="${sw}"${dash} stroke-linecap="round" stroke-linejoin="round"`;
  const x = num(e["x"]), y = num(e["y"]), w = num(e["width"]), h = num(e["height"]);
  if (e.type === "freedraw") return free(e, op, sw);
  if (e.type === "rectangle" || e.type === "diamond" || e.type === "ellipse") {
    const path = (): string => {
      if (e.type === "rectangle") return rectPath(x, y, w, h, Boolean(e["roundness"]), j, 2.5);
      if (e.type === "diamond") {
        const o = 2.5;
        return `M${r2(x + w / 2 + j(o))} ${r2(y + j(o))}L${r2(x + w + j(o))} ${r2(y + h / 2 + j(o))}L${r2(x + w / 2 + j(o))} ${r2(y + h + j(o))}L${r2(x + j(o))} ${r2(y + h / 2 + j(o))}Z`;
      }
      const o = 2.5, rx = w / 2 + j(o), ry = h / 2 + j(o), cx = x + w / 2, cy = y + h / 2;
      return `M${r2(cx - rx)} ${r2(cy)}A${r2(Math.abs(rx))} ${r2(Math.abs(ry))} 0 1 0 ${r2(cx + rx)} ${r2(cy + j(o))}A${r2(Math.abs(rx))} ${r2(Math.abs(ry))} 0 1 0 ${r2(cx - rx)} ${r2(cy)}Z`;
    };
    const d1 = path();
    const d2 = rough ? path() : "";
    return `<g${op}><path d="${d1}" fill="${fillOf(e, look)}" ${st}/>${d2 ? `<path d="${d2}" fill="none" ${st} stroke-opacity=".8"/>` : ""}</g>`;
  }
  if (e.type === "arrow" || e.type === "line") {
    const pts = points(e).map(([px, py]) => [x + px, y + py] as const);
    const line = (o: number): string =>
      pts.map(([px, py], i) => `${i ? "L" : "M"}${r2(px + (i && i < pts.length - 1 ? j(o) : j(o / 2)))} ${r2(py + j(o / 2))}`).join("");
    const head = e.type === "arrow" ? heads(e, pts, st) : "";
    return `<g${op}><path d="${line(2)}" fill="none" ${st}/>${rough ? `<path d="${line(2)}" fill="none" ${st} stroke-opacity=".7"/>` : ""}${head}</g>`;
  }
  return "";
}

/** L'opacità di un elemento come attributo; niente se è piena. */
function faded(e: ExvElement): string {
  const opacity = num(e["opacity"], 100);
  return opacity < 100 ? ` opacity="${r2(Math.max(0, opacity) / 100)}"` : "";
}

function text(e: ExvElement, look: ExvLook, by: ReadonlyMap<string, ExvElement>): string {
  const L = String(e.text ?? "").split("\n");
  const fs = num(e["fontSize"], 20) || 20;
  const lh = fs * (num(e["lineHeight"], 1.25) || 1.25);
  const align = e["textAlign"];
  const anchor = align === "center" ? "middle" : align === "right" ? "end" : "start";
  const x = num(e["x"]), w = num(e["width"]);
  const tx = r2(align === "center" ? x + w / 2 : align === "right" ? x + w : x);
  const total = lh * L.length;
  const box = typeof e["containerId"] === "string" ? by.get(e["containerId"]) : undefined;
  const top = r2(e["verticalAlign"] === "middle" && box ? num(box["y"]) + num(box["height"]) / 2 - total / 2 : num(e["y"]));
  const spans = L.map((l, i) => `<tspan x="${tx}" dy="${r2(i ? lh : lh * 0.8)}">${esc(l)}</tspan>`).join("");
  return `<text${faded(e)} x="${tx}" y="${top}" font-size="${fs}" fill="${col(e["strokeColor"])}" text-anchor="${anchor}" class="exv-f-${family(e["fontFamily"], look.hand)}">${spans}</text>`;
}

/** Un elemento coi testi che porta dentro; cornici e immagini come segnaposto; la rotazione attorno al centro. */
export function exvElement(e: ExvElement, look: ExvLook, by: ReadonlyMap<string, ExvElement>, labels: ExvLabels): string {
  let d: string;
  const x = num(e["x"]), y = num(e["y"]), w = num(e["width"]), h = num(e["height"]);
  if (e.type === "text") d = text(e, look, by);
  else if (e.type === "frame" || e.type === "magicframe") {
    const name = typeof e["name"] === "string" && e["name"] ? e["name"] : labels.frame;
    d = `<g${faded(e)}><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="none" stroke="#adb5bd" stroke-width="1.5"/><text x="${x}" y="${y - 8}" font-size="14" fill="#868e96" class="exv-f-sans">${esc(name)}</text></g>`;
  } else if (e.type === "image" || e.type === "embeddable" || e.type === "iframe") {
    d = `<g${faded(e)}><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="#f1f3f5" stroke="#ced4da"/><text x="${r2(x + w / 2)}" y="${r2(y + h / 2)}" text-anchor="middle" dominant-baseline="middle" font-size="14" fill="#868e96" class="exv-f-sans">${esc(e.type === "image" ? labels.image : labels.embed)}</text></g>`;
  } else d = shape(e, look);
  const inner = Array.isArray(e["boundElements"])
    ? (e["boundElements"] as Array<{ type?: unknown; id?: unknown }>)
        .filter((b) => b && b.type === "text" && typeof b.id === "string")
        .map((b) => by.get(b.id as string))
        .filter((t): t is ExvElement => Boolean(t) && !t!.isDeleted)
    : [];
  d += inner.map((t) => text(t, look, by)).join("");
  const a = num(e["angle"]);
  if (!a) return d;
  const [cx, cy] = center(e);
  return `<g transform="rotate(${r2((a * 180) / Math.PI)} ${r2(cx)} ${r2(cy)})">${d}</g>`;
}

/** Le parole dei segnaposto, già tradotte da chi disegna. */
export interface ExvLabels {
  readonly frame: string;
  readonly image: string;
  readonly embed: string;
}

/** Ciò che i Livelli nascondono alla vista, col testo che porta dentro (`exvShown`). */
export const exvAway = (e: ExvElement, hidden: ReadonlySet<string>): boolean =>
  hidden.has(e.id) || (e.type === "text" && typeof e["containerId"] === "string" && hidden.has(e["containerId"]));

/** Gli elementi che si vedono, ciascuno col suo id; il testo dentro una forma si disegna con la forma. */
export function exvParts(
  scene: ExvScene,
  look: ExvLook,
  labels: ExvLabels,
  skip: string | null = null,
  hidden: ReadonlySet<string> = new Set(),
): { defs: string; parts: Array<[string, string]> } {
  // `skip`: il testo che si sta battendo, che il riquadro sopra la tela mostra al suo posto
  const els = scene.elements.filter((e) => !e.isDeleted && e.id !== skip && !exvAway(e, hidden));
  const by = new Map(els.map((e) => [e.id, e]));
  const parts: Array<[string, string]> = [];
  for (const e of els) {
    if (e.type === "text" && typeof e["containerId"] === "string" && by.has(e["containerId"])) continue;
    parts.push([e.id, exvElement(e, look, by, labels)]);
  }
  return { defs: defs(els, look), parts };
}
