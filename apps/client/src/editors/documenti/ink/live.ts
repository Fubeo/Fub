// Il canvas vivo dell'inchiostro (`.dx-inkl`, grande quanto il corpo): ci
// passano il tratto che si sta scrivendo, i segni presi col lazo mentre si
// spostano e quelli che Riproduci riscrive (`dxInkFrame`, `dxInkClear` del
// prototipo). Qui solo il disegno; chi lo usa decide quando.
import type { DisplayInk } from "../engine/display";
import type { DxPartContext } from "../context";
import { inkOutline } from "../paint/ink";

/** La trasparenza con cui il motore scrive ogni penna (`freeform.rs`): il tratto vivo è già come resterà. */
export const INK_ALPHA = { pen: 1, pencil: 0.85, highlighter: 0.5 } as const;

export type InkPen = keyof typeof INK_ALPHA;

export function liveCanvas(ctx: DxPartContext): HTMLCanvasElement | null {
  return ctx.layers.chrome.querySelector<HTMLCanvasElement>(".dx-inkl");
}

export function clearLive(canvas: HTMLCanvasElement | null): void {
  const g = canvas?.getContext("2d") ?? null;
  if (!canvas || !g) return;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, canvas.width, canvas.height);
}

export interface LiveFrameOptions {
  /** Lo spostamento, in punti (i segni presi che si trascinano). */
  readonly dx?: number;
  readonly dy?: number;
  /** Non svuota: si aggiunge a ciò che c'è (Riproduci, con segni su più pagine). */
  readonly keep?: boolean;
}

/**
 * Prepara il canvas per dipingere in punti della pagina `page`: lo misura sul suo riquadro, lo svuota (se
 * non `keep`) e mette la trasformazione. Dove sta la pagina si rilegge ogni volta, coi decimali: cambia se
 * si scorre a metà gesto.
 */
export function liveFrame(ctx: DxPartContext, canvas: HTMLCanvasElement | null, page: number, o: LiveFrameOptions = {}): CanvasRenderingContext2D | null {
  const { dx = 0, dy = 0 } = o;
  const g = canvas?.getContext("2d") ?? null;
  if (!canvas || !g) return null;
  const k = Math.max(1, globalThis.devicePixelRatio || 1);
  const w = Math.round(canvas.clientWidth * k);
  const h = Math.round(canvas.clientHeight * k);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  } else if (!o.keep) clearLive(canvas);
  const s = ctx.layers.stage.getBoundingClientRect();
  const b = canvas.getBoundingClientRect();
  const view = ctx.pane.view();
  const ox = s.left - b.left - canvas.clientLeft + dx * view.u;
  const oy = s.top - b.top - canvas.clientTop + ((view.tops[page] ?? 0) + dy) * view.u;
  g.setTransform(view.u * k, 0, 0, view.u * k, ox * k, oy * k);
  return g;
}

/** Dipinge un tratto come lo dipinge la pagina: l'evidenziatore si moltiplica con la carta. */
export function fillInk(g: CanvasRenderingContext2D, item: DisplayInk, highlighter: boolean): void {
  const d = inkOutline(item);
  if (d === "") return;
  g.globalAlpha = item.a;
  g.fillStyle = item.c;
  if (highlighter) g.globalCompositeOperation = "multiply";
  g.fill(new Path2D(d));
  g.globalCompositeOperation = "source-over";
  g.globalAlpha = 1;
}
