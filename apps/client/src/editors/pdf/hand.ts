// La «mano» condivisa dell'astuccio PDF: una sola per tutti i fogli aperti (T19).
// Portata da `PDF_HAND` di `PLAN-ui/src/pdf-tools.js` (riga 16), persistita in `pdf.hand`.
import { viewStateHere } from "../../state/here";
import { openVaultRoot } from "../../state/store";
import { isPenId, MAX_PEN_SIZE, MIN_PEN_SIZE, PENS, type PenId } from "../../ink/pens";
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

const isColor = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
const isSize = (value: unknown): value is number =>
  typeof value === "number" && value >= MIN_PEN_SIZE && value <= MAX_PEN_SIZE;

const listeners = new Set<() => void>();
/// Il vault di cui si è letta la mano; `null` prima della prima lettura.
let loaded: string | null = null;
/// I valori scelti mentre la mano salvata è in arrivo («tool», «pen.c»…);
/// `null` quando nessuna lettura è in volo.
let chosen: Set<string> | null = null;

/// Ciò che una scelta cambia nella mano.
export type PdfHandChoice = Partial<Omit<PdfHandState, "style">> & {
  readonly style?: { readonly [G in PdfStyleGroup]?: Partial<PdfHandState["style"][G]> };
};

export function toolStyleGroup(tool: PdfToolId): PdfStyleGroup | null {
  if (tool === "pen" || tool === "hi" || tool === "note" || tool === "cover") return tool;
  if (tool === "rect" || tool === "ellipse" || tool === "line" || tool === "arrow") return "shape";
  return null;
}

/// Mette `choice` nella mano, la salva e lo dice. È la sola strada per
/// cambiarla: una scelta uguale a quella che c'è conta lo stesso, contro una
/// mano salvata che arriva dopo.
export function chooseHand(choice: PdfHandChoice): void {
  const { style, ...rest } = choice;
  Object.assign(PDF_HAND, rest);
  for (const key of Object.keys(rest)) chosen?.add(key);
  for (const [group, values] of Object.entries(style ?? {})) {
    Object.assign(PDF_HAND.style[group as PdfStyleGroup], values);
    for (const key of Object.keys(values)) chosen?.add(`${group}.${key}`);
  }
  notifyHandChange();
}

function notifyHandChange(): void {
  void viewStateHere().write(PDF_HAND_KEY, JSON.stringify(PDF_HAND)).catch(() => {});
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
  if (tool === "hand" || tool === "zoom") chooseHand({ tool, nav: tool });
  else if (tool === "rect" || tool === "ellipse" || tool === "line" || tool === "arrow") chooseHand({ tool, shape: tool });
  else chooseHand({ tool });
}

export function setHandSide(side: PdfDockSide): void {
  if (!VALID_SIDES.has(side) || (PDF_HAND.side === side && chosen === null)) return;
  chooseHand({ side });
}

/// Rilegge la mano salvata. Ogni valore si controlla da solo, e uno scelto
/// mentre la lettura era in volo resta quello di chi l'ha scelto.
export async function loadPdfHand(): Promise<void> {
  const vault = openVaultRoot() ?? "";
  if (loaded === vault) return;
  loaded = vault;
  const mine = new Set<string>();
  chosen = mine;
  try {
    const raw = await viewStateHere().read<unknown>(PDF_HAND_KEY);
    if (loaded !== vault) return;
    if (typeof raw !== "string") return;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return;
    const saved = parsed as Record<keyof PdfHandState, unknown>;
    const take = <T extends object, K extends keyof T & string>(now: T, from: unknown, key: K, ok: (value: unknown) => boolean, group = ""): void => {
      const value = (from as Partial<Record<K, unknown>> | null | undefined)?.[key];
      if (!mine.has(group + key) && ok(value)) now[key] = value as T[K];
    };
    take(PDF_HAND, saved, "tool", (v) => VALID_TOOLS.has(v as string));
    take(PDF_HAND, saved, "nav", (v) => v === "hand" || v === "zoom");
    take(PDF_HAND, saved, "shape", (v) => v === "rect" || v === "ellipse" || v === "line" || v === "arrow");
    take(PDF_HAND, saved, "side", (v) => VALID_SIDES.has(v as string));
    take(PDF_HAND, saved, "penKind", (v) => typeof v === "string" && isPenId(v) && PENS[v].tool === "pen");
    const style = saved.style as Partial<Record<PdfStyleGroup, unknown>> | null | undefined;
    for (const g of ["pen", "hi", "shape"] as const) {
      take(PDF_HAND.style[g], style?.[g], "c", isColor, `${g}.`);
      take(PDF_HAND.style[g], style?.[g], "s", isSize, `${g}.`);
    }
    take(PDF_HAND.style.note, style?.note, "c", (v) => VALID_NOTES.has(v as string), "note.");
    take(PDF_HAND.style.cover, style?.cover, "c", (v) => v === "carta" || isColor(v), "cover.");
    // La scelta arrivata prima ha salvato gli altri valori di serie: si riscrivono i suoi.
    if (mine.size > 0) notifyHandChange();
    else for (const listener of [...listeners]) listener();
  } catch {
    // Stato salvato illeggibile: restano i valori del prototipo
  } finally {
    if (chosen === mine) chosen = null;
  }
}
