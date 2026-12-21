// Le penne salvate nell'astuccio del PDF (`inkSave`, `inkUse`, `inkUnsave` del prototipo,
// `PLAN-ui/src/ink-core.js` 341-356). L'elenco è quello delle penne salvate dei disegni
// (`state/saved-pens.ts`, chiave `draw.pens`): una penna salvata nel PDF si ritrova nella lavagna
// e viceversa. Lo spessore è lo stesso numero, in punti della pagina qui e in unità della scena
// là; l'opacità di una penna dei disegni il PDF non la usa, e una penna salvata qui copre tutto.
import { resolvedLanguage, t } from "../../i18n/strings";
import { MAX_SAVED_PENS, type PenId, type SavedPen } from "../../ink/pens";
import type { PenCaseSaved } from "../../kit/pen-case";
import { currentSavedPens, saveSavedPens } from "../../state/saved-pens";
import { penCaseText } from "../../ui/astuccio-testi";
import { notify } from "../../ui/notify";
import { notifyHandChange, PDF_HAND, setHandTool, toolStyleGroup } from "./hand";

/// Ciò che si ha in mano: la penna, l'evidenziatore o altro. Nel PDF lo dice la mano (`handGroup`),
/// nel documento il suo stato (`documenti/ink/strip.ts`); colori e spessori sono gli stessi.
export type PenGroup = "pen" | "hi" | null;

export function handGroup(): PenGroup {
  const g = toolStyleGroup(PDF_HAND.tool);
  return g === "pen" || g === "hi" ? g : null;
}

/// La penna di sistema, il colore e lo spessore che si salverebbero.
function inHand(g: PenGroup): { readonly pen: PenId; readonly color: string; readonly size: number } | null {
  if (g === "hi") return { pen: "highlighter", color: PDF_HAND.style.hi.c.toLowerCase(), size: PDF_HAND.style.hi.s };
  if (g === "pen") return { pen: PDF_HAND.penKind, color: PDF_HAND.style.pen.c.toLowerCase(), size: PDF_HAND.style.pen.s };
  return null;
}

/// Il nome che il PDF dà a una penna che salva, come il prototipo: «Stilografica blu, 1,75 pt».
export function savedPenName(pen: PenId, color: string, size: number): string {
  const text = penCaseText();
  const name = pen === "highlighter" ? text.tools.hi : text.pens[pen];
  const colorName = text.colors[color]?.toLocaleLowerCase() ?? color;
  const shown = new Intl.NumberFormat(resolvedLanguage(), { maximumFractionDigits: 2 }).format(size);
  return t("pen_case.saved.name", { pen: name, color: colorName, size: shown });
}

/// Le penne salvate come le mostra l'astuccio, con premute quelle uguali a ciò che si ha in mano;
/// `tint` dà il colore di un inchiostro sulla carta di adesso. Niente fuori dalla penna e
/// dall'evidenziatore.
export function savedForHand(tint: (color: string) => string, group: PenGroup = handGroup()): PenCaseSaved | undefined {
  const hand = inHand(group);
  if (hand === null) return undefined;
  const pens = currentSavedPens();
  return {
    pens: pens.map((p) => ({
      pen: p.pen,
      // L'evidenziatore resta del suo colore anche di notte, come il suo segno sotto la punta.
      color: p.pen === "highlighter" ? p.color : tint(p.color),
      width: p.size,
      name: p.name,
      pressed: p.pen === hand.pen && p.color === hand.color && p.size === hand.size,
    })),
    full: pens.length >= MAX_SAVED_PENS,
  };
}

/// Prende la penna salvata `index`: l'evidenziatore, o la penna col suo tipo, il colore e lo
/// spessore. `take` mette l'attrezzo in mano dove si scrive.
export function useSavedPen(index: number, take: (tool: "pen" | "hi") => void = takeInPdf): void {
  const p = currentSavedPens()[index];
  if (p === undefined) return;
  if (p.pen === "highlighter") {
    PDF_HAND.style.hi.c = p.color;
    PDF_HAND.style.hi.s = p.size;
    take("hi");
    return;
  }
  PDF_HAND.penKind = p.pen;
  PDF_HAND.style.pen.c = p.color;
  PDF_HAND.style.pen.s = p.size;
  take("pen");
}

function takeInPdf(tool: "pen" | "hi"): void {
  if (PDF_HAND.tool !== tool) setHandTool(tool);
  else notifyHandChange();
}

/// Salva ciò che si ha in mano. Una penna uguale già salvata, o l'elenco pieno, lo dice un avviso.
export function saveHandPen(group: PenGroup = handGroup()): void {
  const hand = inHand(group);
  if (hand === null) return;
  const pens = currentSavedPens();
  if (pens.some((p) => p.pen === hand.pen && p.color === hand.color && p.size === hand.size)) {
    notify(t("pen_case.saved.duplicate"));
    return;
  }
  if (pens.length >= MAX_SAVED_PENS) {
    notify(t("pen_case.saved.limit", { max: String(MAX_SAVED_PENS) }));
    return;
  }
  // Il nome è la chiave dell'elenco: uno uguale, di una penna diversa salvata nella lavagna,
  // prende un numero.
  const base = savedPenName(hand.pen, hand.color, hand.size);
  let name = base;
  for (let n = 2; pens.some((p) => p.name === name); n++) name = `${base} (${n})`;
  const saved: SavedPen = { name, pen: hand.pen, size: hand.size, color: hand.color, opacity: 1 };
  saveSavedPens([...pens, saved]);
}

/// Toglie la penna salvata `index`, e lo dice.
export function unsavePen(index: number): void {
  const pens = currentSavedPens();
  const p = pens[index];
  if (p === undefined) return;
  saveSavedPens(pens.filter((_, k) => k !== index));
  notify(t("pen_case.saved.removed", { name: p.name }));
}
