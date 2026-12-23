// Dove sta il campo in cui si batte un testo di Excalidraw: sopra il testo
// disegnato, lettera su lettera. Stesso carattere, stesse righe, stessa linea
// di base, stessa rotazione (`text` ed `exvElement` in `exv-render.ts`).

import { fitText, measure, r2, wrap } from "./exv-geom";
import { center, family, num, type Pt } from "./exv-render";
import type { ExvElement } from "./exv-scene";
import type { ExvTyping } from "./exv-typed";

/** La camera e il tratto con cui si disegna. */
export interface ExvTypeView {
  scale(): number;
  screen(p: Pt): Pt;
  hand?(): boolean;
}

const lineOf = (q: ExvElement): number => (num(q["fontSize"], 20) || 20) * (num(q["lineHeight"], 1.25) || 1.25);
/** Le righe vanno a capo su una larghezza data: quella della forma, o del testo libero che ne ha una sua. */
const wraps = ({ t: q, c }: ExvTyping): boolean => c !== null || q["autoResize"] === false;
/** Le righe di `value` com'escono sulla tela, e la larghezza su cui vanno a capo (0 se non ci vanno). */
function shownLines(typing: ExvTyping, value: string): { readonly lines: string[]; readonly inner: number } {
  const { t: q, c, was } = typing;
  if (!wraps(typing)) return { lines: value.split("\n"), inner: 0 };
  // Finché non si batte niente le righe sono quelle del file: chi l'ha scritto
  // può averle divise con un altro carattere.
  if (value === was && was) return { lines: String(q["text"] ?? value).split("\n"), inner: num(q["width"]) };
  if (!c) return { lines: wrap(value, num(q["width"]), num(q["fontSize"], 20) || 20, q["fontFamily"]).split("\n"), inner: num(q["width"]) };
  const copy: ExvElement = { ...q, originalText: value, text: value };
  fitText({ ...c }, copy);
  return { lines: String(copy["text"]).split("\n"), inner: num(copy["width"]) };
}

let ctx: CanvasRenderingContext2D | null | undefined;
/** La penna delle misure col carattere che `ta` mostra davvero, alla misura `fs`; `null` senza tela (i test). */
function pen(ta: HTMLElement, fs: number): CanvasRenderingContext2D | null {
  if (ctx === undefined) {
    try {
      ctx = document.createElement("canvas").getContext("2d");
    } catch {
      ctx = null;
    }
  }
  if (ctx) ctx.font = `${fs}px ${getComputedStyle(ta).fontFamily || "sans-serif"}`;
  return ctx;
}

/** Mette `ta` sopra il testo che si batte, alla misura dello zoom. */
export function placeTyping(ta: HTMLTextAreaElement, typing: ExvTyping, io: ExvTypeView): void {
  const { t: q, c, was } = typing;
  const z = io.scale();
  const size = num(q["fontSize"], 20) || 20;
  const fs = size * z;
  const lh = lineOf(q) * z;
  ta.style.setProperty("--fs", `${fs}px`);
  // Il tratto può cambiare mentre si scrive (dalle Impostazioni, da
  // un'altra finestra): il campo prende la famiglia nuova come la tela.
  ta.dataset.f = family(q["fontFamily"], io.hand?.() ?? true);
  ta.style.lineHeight = `${lh}px`;
  const wrapped = wraps(typing);
  ta.style.whiteSpace = wrapped ? "pre-wrap" : "pre";
  const { lines, inner } = shownLines(typing, ta.value);
  const brush = pen(ta, fs);
  const mw = measure(lines.join("\n") || " ", size, q["fontFamily"])[0] * z;
  // Andando a capo la larghezza è quella su cui si va a capo; con le righe
  // del file quella della più lunga, che le divide negli stessi punti.
  const kept = wrapped && was && ta.value === was && brush
    ? Math.ceil(Math.max(...lines.map((line) => brush.measureText(line.trimEnd()).width))) + 1
    : 0;
  const w = wrapped ? kept || Math.max(inner * z, mw) : Math.max(mw + fs, fs * 2);
  const h = lines.length * lh;
  let X: number, Y: number;
  if (c) {
    const [cx, cy] = io.screen([num(c["x"]) + num(c["width"]) / 2, num(c["y"]) + num(c["height"]) / 2]);
    const spare = kept ? inner * z - w : 0;
    X = cx - w / 2 + (q["textAlign"] === "center" ? 0 : q["textAlign"] === "right" ? spare / 2 : -spare / 2);
    Y = q["verticalAlign"] === "middle" ? cy - h / 2 : io.screen([0, num(q["y"])])[1];
  } else {
    [X, Y] = io.screen([num(q["x"]), num(q["y"])]);
    const tw = num(q["width"]) * z;
    if (q["textAlign"] === "center") X -= (w - tw) / 2;
    else if (q["textAlign"] === "right") X -= w - tw;
  }
  // La tela mette la linea di base a 0,8 della riga; un campo centra il
  // carattere nella riga: la differenza dipende dal carattere.
  const box = brush?.measureText("x");
  if (box && Number.isFinite(box.fontBoundingBoxAscent)) {
    Y += lh * 0.8 - ((lh - box.fontBoundingBoxAscent - box.fontBoundingBoxDescent) / 2 + box.fontBoundingBoxAscent);
  }
  // La rotazione è quella dell'elemento, o della forma che porta il testo,
  // attorno al suo centro.
  const turned = c ?? q;
  const angle = num(turned["angle"]);
  const [ox, oy] = io.screen(center(turned));
  ta.style.transformOrigin = `${r2(ox - X)}px ${r2(oy - Y)}px`;
  ta.style.transform = angle ? `rotate(${angle}rad)` : "";
  ta.style.left = `${r2(X)}px`;
  ta.style.top = `${r2(Y)}px`;
  ta.style.width = `${r2(w)}px`;
  ta.style.height = `${r2(h + 4)}px`;
}

/** Il posto del cursore in `value` più vicino al punto `p` del disegno. */
export function typingCaret(ta: HTMLTextAreaElement, typing: ExvTyping, p: Pt): number {
  const { t: q, c } = typing;
  const value = ta.value;
  const turned = c ?? q;
  const angle = -num(turned["angle"]);
  const [ox, oy] = center(turned);
  const x = ox + (p[0] - ox) * Math.cos(angle) - (p[1] - oy) * Math.sin(angle);
  const y = oy + (p[0] - ox) * Math.sin(angle) + (p[1] - oy) * Math.cos(angle);
  const { lines } = shownLines(typing, value);
  const lh = lineOf(q);
  const top = c && q["verticalAlign"] === "middle" ? num(c["y"]) + num(c["height"]) / 2 - (lines.length * lh) / 2 : num(q["y"]);
  const row = Math.min(lines.length - 1, Math.max(0, Math.floor((y - top) / lh)));
  const line = lines[row]!;
  const size = num(q["fontSize"], 20) || 20;
  const by = pen(ta, size);
  const wide = (s: string): number => by?.measureText(s).width ?? s.length * size * 0.55;
  const slack = num(q["width"]) - wide(line);
  const left = num(q["x"]) + (q["textAlign"] === "center" ? slack / 2 : q["textAlign"] === "right" ? slack : 0);
  let column = 0;
  for (const letter of line) {
    const next = column + letter.length;
    if (x < left + (wide(line.slice(0, column)) + wide(line.slice(0, next))) / 2) break;
    column = next;
  }
  // Le righe andate a capo non hanno lo spazio che le divideva: ognuna si
  // ritrova nel testo dopo quella prima.
  let from = 0;
  for (const passed of lines.slice(0, row)) {
    from = Math.max(from, value.indexOf(passed, from)) + passed.length;
    if (value[from] === "\n") from += 1;
  }
  return Math.max(from, value.indexOf(line, from)) + column;
}
