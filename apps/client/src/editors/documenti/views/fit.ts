// Gli adattamenti della carta al riquadro (piano dell'editor Word, T28):
// Automatico, Adatta larghezza e Pagina intera, da `dxFit` del prototipo
// (`PLAN-ui/src/docx-view.js`). Qui solo i conti, senza DOM: lo zoom
// (`zoom.ts`) li chiama con le misure del riquadro e delle pagine.
//
// Le misure delle pagine sono in punti; quelle del riquadro in px CSS. La
// carta si misura sulla pagina più larga e su quella più alta: così Pagina
// intera fa stare intera ogni pagina, anche in un documento che ne ha in
// orizzontale (il prototipo misura la sezione, che nel motore non si vede).

import { DX_PX } from "../attrs";

/** Lo zoom della carta nei modi impaginati (Pagina e Lettura) e i suoi gradini, in percento. */
export const DX_Z = { min: 0.25, max: 3, ticks: [50, 100, 150, 200, 300] } as const;
/** Lo zoom del testo in Scrittura e i suoi gradini: il testo, non la carta. */
export const DX_ZS = { min: 0.6, max: 2, ticks: [75, 100, 150] } as const;
/** Lo zoom che Automatico non supera: oltre, su uno schermo largo, la riga si legge male. */
export const FIT_MAX = 1.25;
/** Il margine orizzontale e verticale del palco (`.dx-scroll`, 20 + 20 px). */
export const SIDE_PX = 40;
/** La striscia dell'astuccio in piedi (`docx.css`, `[data-dxk]`): la carta le lascia posto. */
export const DOCK_PX = 48;

/** Come si adatta la carta: i tre del riquadro dello zoom, o lo zoom scelto a mano. */
export type ZoomFit = "auto" | "width" | "page";
export type ZoomMode = ZoomFit | "free";

/** Il riquadro che mostra la carta: le misure di `.dx-scroll` e dove sta l'astuccio. */
export interface FitBox {
  readonly width: number;
  readonly height: number;
  readonly dock: "basso" | "sinistra" | "destra" | null;
}

/**
 * Il riquadro di `scroller`. Nella scheda di una nota il palco non ha margini
 * a lato (`live-cards.css`): il loro posto torna alla carta.
 */
export function fitBox(scroller: HTMLElement, dock: FitBox["dock"], compact = false): FitBox {
  const width = scroller.clientWidth;
  return { width: compact && width > 0 ? width + SIDE_PX : width, height: scroller.clientHeight, dock };
}

/** La pagina più larga e quella più alta, in punti. */
export interface FitPage {
  readonly w: number;
  readonly h: number;
}

export const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** Le misure della carta: la pagina più larga e la più alta. `null` senza pagine. */
export function fitPage(widths: readonly number[], heights: readonly number[]): FitPage | null {
  const w = Math.max(0, ...widths);
  const h = Math.max(0, ...heights);
  return w > 0 && h > 0 ? { w, h } : null;
}

/**
 * Lo zoom che fa stare la carta nel riquadro: tutta la larghezza
 * (`width`), tutta la pagina (`page`) o la larghezza fino a `FIT_MAX`
 * (`auto`); sempre dentro `DX_Z`. Senza misure, 1.
 */
export function fitZoom(box: FitBox, page: FitPage | null, fit: ZoomFit): number {
  if (page === null || !(box.width > 0)) return 1;
  const side = box.dock !== null && box.dock !== "basso" ? DOCK_PX : 0;
  const w = (box.width - SIDE_PX - side) / (page.w * DX_PX);
  const h = (box.height - SIDE_PX) / (page.h * DX_PX);
  const z = fit === "page" ? Math.min(w, h) : fit === "width" ? w : Math.min(w, FIT_MAX);
  return clamp(Number.isFinite(z) ? z : 1, DX_Z.min, DX_Z.max);
}

/** La pagina più stretta del prototipo in Scrittura (`d.sw`), in punti. */
const WRITING_MIN_PAGE = 240;
/** I margini della colonna del prototipo in Scrittura, 36 + 36 punti. */
const WRITING_SIDES = 72;
/** I margini della colonna nella scheda di una nota: solo quelli della pagina Web del motore (`view.rs`). */
export const CARD_SIDES = 36;

/**
 * La colonna di testo più larga che il riquadro concede in Scrittura, in
 * punti interi, da `dxLay` e `dxLayout` del prototipo (`d.sw - 72`): la
 * superficie la manda al motore, che impagina una pagina sola su quella
 * colonna (la vista Web, `fub-docx-wasm/src/view.rs`), mai più larga del
 * testo della pagina stampata e non sotto i 160 punti. `null` senza misure.
 */
export function writingColumn(box: FitBox, zs: number, sides = WRITING_SIDES): number | null {
  if (!(box.width > 0)) return null;
  const z = clamp(zs, DX_ZS.min, DX_ZS.max);
  const side = box.dock !== null && box.dock !== "basso" ? DOCK_PX : 0;
  const page = Math.max(WRITING_MIN_PAGE, (box.width - SIDE_PX - side) / (z * DX_PX));
  return Math.round(page - sides);
}

/**
 * La scala della carta in Scrittura: lo zoom del testo, ma mai più larga del
 * riquadro. Il motore impagina la colonna sul riquadro (`writingColumn`), così
 * la carta ci sta già; si stringe solo nel riquadro più stretto della colonna
 * minima, o accanto a un riquadro sullo stesso documento che mostra le pagine
 * stampate, quando il motore resta impaginato.
 */
export function writingZoom(box: FitBox, page: FitPage | null, zs: number): number {
  const z = clamp(zs, DX_ZS.min, DX_ZS.max);
  if (page === null || !(box.width > 0)) return z;
  return z * Math.min(1, fitZoom(box, page, "width"));
}
