// L'esploratore: i tasti dentro l'albero. Le frecce, Invio, F2, Canc, il tasto
// Menu e gli appunti dei file; l'ascoltatore è uno, sul contenitore.
import type { Lifetime } from "../ui/lifetime";
import { trashWithConfirm } from "./trash";
import { fileListEl, toggleFolder, treeEntries } from "./explorer";
import { entryRow, folderRowOf, openRowMenu, renameEntry, reorderAdjacent } from "./explorer-rows";
import {
  copyEntries,
  parentPath,
  pasteEntries,
  pickedOr,
  renameFolderRow,
  trashFolderWithConfirm,
} from "./explorer-entries";

/// Le frecce dentro l'albero (§12.4).
///
/// Sono i tasti di un elenco di file, e sono quelli che chiunque prova per
/// primo: su e giù per scorrere, destra per aprire, sinistra per chiudere o per
/// risalire, Invio per aprire la nota. L'ascoltatore è **uno**, sul contenitore
/// — le voci si ridisegnano a ogni giro, e un ascoltatore per riga sarebbe un
/// ascoltatore in più a ogni ridisegno su elementi già buttati via.
///
/// **Un ascoltatore solo sul contenitore vede anche i tasti che non sono suoi**,
/// ed è il prezzo di quella scelta: la rinomina in posto mette un campo di testo
/// *dentro* una voce dell'albero (`startRename`), quindi ogni battuta là dentro
/// risaliva fin qui. Invio confermava la rinomina **e** faceva il `click` sulla
/// riga, cioè riapriva il path vecchio — che dopo la rinomina non esiste più:
/// una tab fantasma, e il salvataggio successivo che **ricrea il file appena
/// rinominato**. Le frecce erano lo stesso difetto in tono minore: il `preventDefault`
/// impediva di muovere il cursore nel nome che si stava scrivendo. La regola sta
/// qui e non nel campo — chi mette un input dentro l'albero non deve saperlo —
/// ed è la stessa che vale per ogni contenitore che ascolta la tastiera dei
/// propri figli: **i tasti di un campo sono del campo**.
export function treeArrows(lifetime: Lifetime): void {
  lifetime.listen(fileListEl, "keydown", (e) => {
    const target = e.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.closest("input, textarea, select, [contenteditable]")) return;
    if ((e.key === "Enter" || e.key === " ") && target.closest("button, a[href]")) return;
    const current = target.closest<HTMLElement>('li[role="treeitem"]');
    if (!current) return;
    // I binding rimappabili prevalgono: un accordo con modificatori (anche su
    // Invio, Spazio o frecce) è della tastiera globale, non dell'albero.
    // Ctrl-C e Ctrl-V copiano file da una cartella all'altra, come nel file
    // manager del sistema. Nessuno dei due è un accordo della tastiera globale.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === "c" || e.key === "v")) {
      const path = current.dataset.path;
      if (path === undefined) return;
      // Una cartella vuota non ha `aria-expanded`: lo dice la riga, non lo stato.
      const folder = folderRowOf(path) !== null;
      e.preventDefault();
      if (e.key === "c") copyEntries(folder ? [] : pickedOr(path));
      else void pasteEntries(folder ? path : parentPath(path));
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // Tasto Menu / Shift+F10: il contestuale della voce a fuoco, per la stessa
    // strada del click destro — stesse voci, stessa disponibilità.
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault();
      openRowMenu(current);
      return;
    }
    // Shift+arrows reorder the same siblings as drag-before/after.
    if (e.shiftKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      reorderAdjacent(current, e.key === "ArrowUp" ? -1 : 1);
      return;
    }

    const entries = treeEntries();
    const i = entries.indexOf(current);
    const expanded = current.getAttribute("aria-expanded");
    const path = current.dataset.path;

    const move = (n: HTMLElement | undefined) => {
      if (!n) return;
      for (const v of entries) v.tabIndex = v === n ? 0 : -1;
      n.focus();
    };

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        move(entries[i + 1]);
        return;
      case "ArrowUp":
        e.preventDefault();
        move(entries[i - 1]);
        return;
      case "Home":
        e.preventDefault();
        move(entries[0]);
        return;
      case "End":
        e.preventDefault();
        move(entries[entries.length - 1]);
        return;
      case "ArrowRight":
        e.preventDefault();
        // Chiusa: si apre. Aperta: si scende dentro. È la stessa freccia con
        // due significati, e sono l'uno la continuazione dell'altro.
        if (expanded === "false" && path !== undefined) toggleFolder(path);
        else if (expanded === "true") move(entries[i + 1]);
        return;
      case "ArrowLeft": {
        e.preventDefault();
        if (expanded === "true" && path !== undefined) {
          toggleFolder(path);
          return;
        }
        // Altrimenti si risale al genitore, che è il `treeitem` che contiene
        // questo — non il precedente nell'elenco, che sarebbe un fratello.
        move(current.parentElement?.closest<HTMLElement>('li[role="treeitem"]') ?? undefined);
        return;
      }
      case "Enter":
      case " ":
        e.preventDefault();
        current.querySelector<HTMLElement>(":scope > .tree-row")?.click();
        return;
      // I tasti nudi della keymap dell'albero: un accordo globale non può
      // esserlo. L'azione è quella di `shell.explorer.rename/trash`.
      case "F2": {
        if (path && (renameEntry(path) || renameFolderRow(path))) e.preventDefault();
        return;
      }
      case "Delete": {
        if (path && entryRow(path)) {
          e.preventDefault();
          void trashWithConfirm(path);
        } else if (path && folderRowOf(path)) {
          e.preventDefault();
          void trashFolderWithConfirm(path);
        }
        return;
      }
      default:
    }
  });
}
