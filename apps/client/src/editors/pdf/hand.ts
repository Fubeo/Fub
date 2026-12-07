// La «mano» condivisa dell'astuccio PDF: una sola per tutti i fogli aperti (T19).
// Portata da `PDF_HAND` di `PLAN-ui/src/pdf-tools.js` (riga 16), persistita in `pdf.hand`.
import { api } from "../../host/ipc";
import type { PenId } from "../../ink/pens";
import type { Teardown } from "../../ui/lifetime";
import type { PdfNoteColorIt } from "./annotations";

export type PdfToolId =
  | "select"
  | "hand"
  | "zoom"
  | "pen"
  | "hi"
  | "eraser"
  | "lasso"
  | "rect"
  | "ellipse"
  | "line"
  | "arrow"
  | "note"
  | "cover";

export type PdfDockSide = "sinistra" | "basso" | "destra";
export type PdfNavTool = "hand" | "zoom";
export type PdfShapeTool = "rect" | "ellipse" | "line" | "arrow";
export type PdfStyleGroup = "pen" | "hi" | "shape" | "note" | "cover";

export interface PdfToolStyle {
  c: string;
  s: number;
}

export interface PdfHandState {
  tool: PdfToolId;
  nav: PdfNavTool;
  shape: PdfShapeTool;
  side: PdfDockSide;
  penKind: PenId;
  style: {
    pen: PdfToolStyle;
    hi: PdfToolStyle;
    shape: PdfToolStyle;
    note: { c: PdfNoteColorIt };
    cover: { c: string };
  };
}

export const PDF_HAND_KEY = "pdf.hand";

export const PDF_HAND: PdfHandState = {
  tool: "hi",
  nav: "hand",
  shape: "rect",
  side: "basso",
  penKind: "ballpoint",
  style: {
    pen: { c: "#1c1f1e", s: 1.25 },
    hi: { c: "#ffe45c", s: 12 },
    shape: { c: "#d2332b", s: 2 },
    note: { c: "giallo" },
    cover: { c: "carta" },
  },
};

const VALID_TOOLS: ReadonlySet<string> = new Set([
  "select", "hand", "zoom", "pen", "hi", "eraser", "lasso",
  "rect", "ellipse", "line", "arrow", "note", "cover",
]);
const VALID_SIDES: ReadonlySet<string> = new Set(["sinistra", "basso", "destra"]);
const VALID_NOTES: ReadonlySet<string> = new Set(["giallo", "menta", "rosa", "azzurro", "lilla", "pesca"]);

const listeners = new Set<() => void>();
let loaded = false;

export function toolStyleGroup(tool: PdfToolId): PdfStyleGroup | null {
  if (tool === "pen" || tool === "hi" || tool === "note" || tool === "cover") return tool;
  if (tool === "rect" || tool === "ellipse" || tool === "line" || tool === "arrow") return "shape";
  return null;
}

export function notifyHandChange(): void {
  void api.setViewState(PDF_HAND_KEY, JSON.stringify(PDF_HAND)).catch(() => {});
  for (const listener of [...listeners]) listener();
}

export function onHandChange(listener: () => void): Teardown {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setHandTool(tool: PdfToolId): void {
  if (!VALID_TOOLS.has(tool)) return;
  if (tool === "hand" || tool === "zoom") PDF_HAND.nav = tool;
  if (tool === "rect" || tool === "ellipse" || tool === "line" || tool === "arrow") PDF_HAND.shape = tool;
  PDF_HAND.tool = tool;
  notifyHandChange();
}

export function setHandSide(side: PdfDockSide): void {
  if (!VALID_SIDES.has(side) || PDF_HAND.side === side) return;
  PDF_HAND.side = side;
  notifyHandChange();
}

export async function loadPdfHand(): Promise<void> {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await api.viewState<unknown>(PDF_HAND_KEY);
    if (typeof raw !== "string") return;
    const parsed = JSON.parse(raw) as Partial<PdfHandState>;
    if (parsed.tool && VALID_TOOLS.has(parsed.tool)) PDF_HAND.tool = parsed.tool;
    if (parsed.nav === "hand" || parsed.nav === "zoom") PDF_HAND.nav = parsed.nav;
    if (parsed.shape === "rect" || parsed.shape === "ellipse" || parsed.shape === "line" || parsed.shape === "arrow") {
      PDF_HAND.shape = parsed.shape;
    }
    if (parsed.side && VALID_SIDES.has(parsed.side)) PDF_HAND.side = parsed.side;
    if (parsed.style?.note?.c && VALID_NOTES.has(parsed.style.note.c)) {
      PDF_HAND.style.note.c = parsed.style.note.c;
    }
    for (const listener of [...listeners]) listener();
  } catch {
    // Stato salvato illeggibile: restano i valori del prototipo
  }
}
