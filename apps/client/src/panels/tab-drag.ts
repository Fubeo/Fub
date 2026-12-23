// Il trascinamento di una linguetta sopra un'altra (P06/F21): riordino dentro
// il riquadro, spostamento fra riquadri. Conta il lato su cui cade: la metà
// sinistra la mette prima, la destra dopo (UX-044). Mentre si trascina, un
// tratto dritto segna dove finirà: lo stesso dell'albero (`drop-before`,
// `drop-after`), stesso colore e stesso spessore, in verticale.
//
// Le appuntate non si trascinano via né ricevono: restano dov'erano. Il gesto
// col mouse ha gli stessi comandi del contestuale e della tastiera, che è la
// regola del §18.2 — un gesto che vive solo in un listener non compare da
// nessuna parte. Il resto del gesto (il corpo del foglio, la striscia fuori
// dalle linguette, fuori dalla finestra) sta in
// `shells/scrittoio/sheets/tab-drop.ts`.
import { moveTab, moveTabToPane, type Tab } from "../state/layout";
import { leaving } from "../state/leave-pane";
import { TAB_DRAG_TYPE } from "../ui/drag-types";

/// Da che lato della linguetta cade il rilascio.
export type TabSide = "before" | "after";

/// La linguetta in volo, ricordata alla partenza: durante `dragover` il
/// browser non lascia leggere i dati, e il tratto va disegnato solo per una
/// linguetta (non per una nota dell'albero o un file del sistema).
let lifted: { pane: string; index: number } | null = null;

/// Il lato di `item` sotto il puntatore: la metà sinistra è «prima».
export function sideOf(item: HTMLElement, clientX: number): TabSide {
  const box = item.getBoundingClientRect();
  return box.width > 0 && clientX >= box.left + box.width / 2 ? "after" : "before";
}

/// Dove finisce, con la semantica di `moveTab` (toglie, poi inserisce), una
/// linguetta presa in `from` e lasciata dal lato `side` di quella in `index`.
/// `null` se resterebbe dov'è.
export function reorderTarget(from: number, index: number, side: TabSide): number | null {
  const slot = side === "after" ? index + 1 : index;
  const to = slot > from ? slot - 1 : slot;
  return to === from ? null : to;
}

function clearMark(item: HTMLElement): void {
  item.classList.remove("drop-before", "drop-after");
}

/// Toglie ogni tratto rimasto sulle linguette: a fine gesto il `dragleave`
/// dell'ultima può non arrivare.
function clearAllMarks(): void {
  for (const each of document.querySelectorAll<HTMLElement>(".tab-entry.drop-before, .tab-entry.drop-after")) clearMark(each);
}

/// Collega il gesto alla linguetta `item`, la `index`-esima del riquadro
/// `pane`. `moved` ridisegna dopo uno spostamento riuscito.
export function wireTabDrag(pane: string, item: HTMLElement, index: number, target: Tab, moved: () => void): void {
  if (target.pinned) return;
  item.draggable = true;
  item.addEventListener("dragstart", (e) => {
    e.dataTransfer!.effectAllowed = "move";
    e.dataTransfer!.setData(TAB_DRAG_TYPE, JSON.stringify({ pane, index }));
    lifted = { pane, index };
    // Si solleva la linguetta d'origine; il fantasma resta quello del sistema.
    item.dataset.lifted = "";
  });
  item.addEventListener("dragend", () => {
    item.removeAttribute("data-lifted");
    lifted = null;
    clearAllMarks();
  });
  item.addEventListener("dragover", (e) => {
    e.preventDefault();
    e.dataTransfer!.dropEffect = "move";
    if (!lifted) return;
    const side = sideOf(item, e.clientX);
    // Sopra sé stessa, o dove resterebbe uguale, nessun tratto: non succede niente.
    const still = lifted.pane === pane && reorderTarget(lifted.index, index, side) === null;
    clearAllMarks();
    if (!still) item.classList.add(side === "before" ? "drop-before" : "drop-after");
  });
  item.addEventListener("dragleave", (e) => {
    if (e.relatedTarget instanceof Node && item.contains(e.relatedTarget)) return;
    clearMark(item);
  });
  item.addEventListener("drop", (e) => {
    e.preventDefault();
    clearAllMarks();
    lifted = null;
    let payload: { pane: string; index: number } | null = null;
    try {
      payload = JSON.parse(e.dataTransfer?.getData(TAB_DRAG_TYPE) ?? "") as { pane: string; index: number };
    } catch {
      payload = null;
    }
    if (!payload || typeof payload.pane !== "string" || typeof payload.index !== "number") return;
    const side = sideOf(item, e.clientX);
    if (payload.pane === pane) {
      const to = reorderTarget(payload.index, index, side);
      if (to !== null && moveTab(pane, payload.index, to)) moved();
    } else {
      const { pane: from, index: at } = payload;
      void leaving((l, now) => {
        // Accanto alla linguetta del rilascio; in coda, se intanto non c'è più.
        const near = now(pane, index);
        const slot = near < 0 ? undefined : side === "after" ? near + 1 : near;
        return moveTabToPane(from, now(from, at), pane, l, slot);
      }, (done) => { if (done) moved(); });
    }
  });
}
