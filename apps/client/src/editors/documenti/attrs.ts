/** I pixel CSS di un punto a zoom 1: la scala della carta (`surface.ts`) e i suoi adattamenti (`views/fit.ts`). */
export const DX_PX = 96 / 72;

/** Gli attributi che `skin/docx.css` veste sull'editor dei documenti: chi li scrive usa queste costanti. */
export const DX_ATTR = {
  mode: "mode",
  ink: "ink",
  paper: "paper",
  cur: "cur",
  guides: "guides",
  loading: "loading",
  broken: "broken",
  k: "k",
  on: "on",
  h: "h",
  done: "done",
  paged: "paged",
  auto: "auto",
  tool: "tool",
  drag: "drag",
  dxk: "dxk",
  dxAcc: "dxAcc",
  dxRej: "dxRej",
  dxDrop: "dxDrop",
} as const;

export type DxMode = "pagina" | "scrittura" | "lettura";
export type DxInk = "light" | "dark";
export type DxPaper = "white" | "adapt";
export type DxCursor = "text" | "pointer" | "move" | "default";
export type DxBandKind = "kept" | "readonly";
export type DxDockSide = "basso" | "sinistra" | "destra";

/**
 * Lo spazio fra una pagina e l'altra, in punti. Sta qui e non in `surface.ts`: il puntatore
 * (`input/clicks.ts`) lo legge, e la superficie importa il puntatore.
 */
export const DX_GAP = 14;
