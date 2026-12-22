// Dalle misure del riquadro (`PaneView`, in punti) ai punti e ai rettangoli sulla carta, e ritorno. Le
// parti del documento non si importano fra loro: quello che serve a più d'una sta qui.
import { DX_GAP } from "./attrs";
import type { DxPartContext, PaneView } from "./context";
import type { DocCaret, DocPageBand } from "./engine/protocol";

/** Un punto sulla carta: la pagina e dove, in punti dalla sua cima. */
export interface PagePoint {
  readonly page: number;
  readonly x: number;
  readonly y: number;
}

/** La pagina di un punto della carta continua: a metà dello spazio fra due pagine si passa alla seguente. */
export function pointAt(view: PaneView, x: number, y: number): PagePoint {
  let page = 0;
  while (page < view.tops.length - 1 && y > (view.tops[page] ?? 0) + (view.heights[page] ?? 0) + DX_GAP / 2) page++;
  return { page, x, y: y - (view.tops[page] ?? 0) };
}

export interface Click {
  readonly t: number;
  readonly x: number;
  readonly y: number;
  readonly b: number;
  readonly n: number;
}

/** Quanto può tardare il clic dopo per contare insieme a quello prima. */
export const MULTI_CLICK_MS = 500;

/** I clic ravvicinati: `pointerdown` ha sempre `detail` 0, quindi si contano qui (5 px, stesso tasto). */
export function countClick(last: Click | null, e: { timeStamp: number; clientX: number; clientY: number; button: number }): Click {
  const near = last !== null && e.timeStamp - last.t < MULTI_CLICK_MS && e.button === last.b && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 5;
  return { t: e.timeStamp, x: e.clientX, y: e.clientY, b: e.button, n: near ? last.n + 1 : 1 };
}

/** Il riquadro di un'intestazione o di un piè di pagina, in punti dalla cima della pagina: le sue righe e un po' d'aria. */
export function bandBox(band: DocPageBand): readonly [number, number] {
  return [band.y[0] - 4, band.y[1] + 4];
}

/** La zona sotto un punto della carta: l'intestazione o il piè di pagina, o `null` nel corpo (`dxHFAt` del prototipo). */
export function headerZoneAt(view: PaneView, point: PagePoint): "hdr" | "ftr" | null {
  const page = view.pages?.[point.page];
  if (!page) return null;
  const header = bandBox(page.header);
  if (point.y >= header[0] - 8 && point.y <= Math.max(page.body[0] - 4, header[1])) return "hdr";
  const footer = bandBox(page.footer);
  return point.y >= Math.min(page.body[1] + 4, footer[0]) && point.y <= footer[1] + 8 ? "ftr" : null;
}

const n2 = (v: number): string => v.toFixed(2);
/** Le variabili di un rettangolo: `y` dalla cima della sua pagina, nella carta continua. */
export function boxStyle(view: PaneView, r: { readonly page: number; readonly x: number; readonly y: number; readonly w: number; readonly h: number }): string {
  return `--x:${n2(r.x)};--y:${n2((view.tops[r.page] ?? 0) + r.y)};--w:${n2(r.w)};--h:${n2(r.h)}`;
}

/** Le pagine che si vedono nello scorrimento, con `margin` pagine in più sopra e sotto. */
export function visiblePages(view: PaneView, top: number, height: number, count: number, margin = 1): number[] {
  const out: number[] = [];
  const y0 = top / view.u;
  const y1 = (top + height) / view.u;
  for (let i = 0; i < Math.min(count, view.tops.length); i++) {
    const t = view.tops[i] ?? 0;
    const b = t + (view.heights[i] ?? 0);
    if (b >= y0 && t <= y1) out.push(i);
  }
  if (out.length === 0) return out;
  const first = Math.max(0, out[0]! - margin);
  const last = Math.min(count - 1, out[out.length - 1]! + margin);
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

/** Scorre il riquadro finché un punto della carta si vede, con un po' d'aria sopra e sotto. */
export function revealCaret(ctx: Pick<DxPartContext, "pane" | "layers">, c: Pick<DocCaret, "page" | "x" | "top" | "height">): void {
  const view = ctx.pane.view();
  const sc = ctx.pane.scroller;
  const stage = ctx.layers.stage;
  const y0 = ((view.tops[c.page] ?? 0) + c.top) * view.u + stage.offsetTop;
  const y1 = y0 + c.height * view.u;
  const x = c.x * view.u + stage.offsetLeft;
  if (y0 < sc.scrollTop + 40) sc.scrollTop = y0 - 80;
  else if (y1 > sc.scrollTop + sc.clientHeight - 60) sc.scrollTop = y1 - sc.clientHeight + 100;
  if (x < sc.scrollLeft + 20) sc.scrollLeft = x - 60;
  else if (x > sc.scrollLeft + sc.clientWidth - 20) sc.scrollLeft = x - sc.clientWidth + 60;
}
