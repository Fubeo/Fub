// Una riga del lanciatore si trascina fuori come la voce dell'albero che
// nomina: in una nota diventa un collegamento, sulla striscia delle schede si
// apre, nei segnalibri resta, fuori dall'app arriva il file.
import { isNoteDoc } from "../../../state/note-cards";
import { openVaultRoot, state } from "../../../state/store";
import { ENTRIES_DRAG_TYPE, offerNote, type DraggedEntry } from "../../../ui/drag-types";
import { offerOutside } from "../../../ui/vault-transfer";
import type { Lifetime } from "../../../ui/lifetime";

export interface RowDrag {
  /// Il lanciatore intero, velo compreso: si fa da parte durante il gesto.
  readonly layer: HTMLElement;
  readonly input: HTMLElement;
  readonly lifetime: Lifetime;
  /// Il gesto è finito, dovunque sia caduto.
  readonly done: () => void;
}

/// Vero se premere qui può cominciare un trascinamento: chi tiene il fuoco nel
/// campo annullando `mousedown` lo impedirebbe.
export function startsDrag(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[draggable="true"]') !== null;
}

/// Vero se il file si apre come documento, la stessa regola dell'albero: un
/// altro file si offre come allegato.
function isDocument(doc: string): boolean {
  const extension = doc.slice(doc.lastIndexOf(".") + 1).toLowerCase();
  return isNoteDoc(doc) || state.handledExtensions.includes(extension);
}

export function offerRows(drag: RowDrag): (cell: HTMLElement, doc: string) => void {
  // Premere una riga che si trascina toglie il fuoco al campo: al rilascio
  // torna lì, se il lanciatore è ancora aperto.
  drag.lifetime.listen(window, "mouseup", (event) => {
    if (startsDrag(event.target) && drag.layer.contains(event.target as Node)) drag.input.focus();
  });
  return (cell, doc) => {
    cell.setAttribute("draggable", "true");
    cell.ondragstart = (event) => {
      const transfer = event.dataTransfer;
      if (!transfer) return;
      offerOutside(transfer, openVaultRoot(), [doc]);
      if (isDocument(doc)) offerNote(transfer, doc);
      else {
        transfer.effectAllowed = "copy";
        transfer.setData(ENTRIES_DRAG_TYPE, JSON.stringify([{ id: doc, note: false } satisfies DraggedEntry]));
      }
      // Al primo `drag` l'immagine del trascinamento è già presa: il lanciatore
      // si fa trasparente ai puntatori e il rilascio arriva a ciò che copre.
      // Stile in riga e non del tema: è il comportamento del gesto.
      cell.addEventListener("drag", () => {
        Object.assign(drag.layer.style, { pointerEvents: "none", opacity: "0" });
      }, { once: true });
      // Sulla cella e non sulla finestra: se l'elenco si rifà a metà gesto, la
      // cella tolta dalla pagina riceve ancora il suo evento.
      cell.addEventListener("dragend", () => drag.done(), { once: true });
    };
  };
}
