// I testi del menu del tasto destro del foglio col vassoio (`menu.ts`) e
// della sua mini-barra (`mini.ts`).
//
// I nomi in italiano sono quelli del simulatore (`xlCtx`, `PLAN-ui/src/
// xlsx-ops.js`): il menu di una colonna o di una riga dice quante ne tocca
// («Elimina 3 colonne»), quello di una cella dice dove va la riga nuova.
import { catalog } from "../../../i18n/strings";

const IT = {
  mini: "Formato rapido",
  "col.insert.one": "Inserisci colonna",
  "col.insert.many": "Inserisci {count} colonne",
  "col.delete.one": "Elimina colonna",
  "col.delete.many": "Elimina {count} colonne",
  "col.fit": "Adatta larghezza colonne",
  "row.insert.one": "Inserisci riga",
  "row.insert.many": "Inserisci {count} righe",
  "row.delete.one": "Elimina riga",
  "row.delete.many": "Elimina {count} righe",
  "row.fit": "Adatta altezza righe",
  clear: "Cancella contenuto",
  hide: "Nascondi",
  unhide: "Scopri",
  "cell.row.insert": "Inserisci riga sopra",
  "cell.col.insert": "Inserisci colonna a sinistra",
  "cell.row.delete": "Elimina riga",
  "cell.col.delete": "Elimina colonna",
  "comment.open": "Apri il commento",
  "comment.new": "Nuovo commento",
  "sort.az": "Ordina dalla A alla Z",
  "sort.za": "Ordina dalla Z alla A",
  filter: "Filtro",
};

const EN: Record<keyof typeof IT, string> = {
  mini: "Quick format",
  "col.insert.one": "Insert column",
  "col.insert.many": "Insert {count} columns",
  "col.delete.one": "Delete column",
  "col.delete.many": "Delete {count} columns",
  "col.fit": "AutoFit column width",
  "row.insert.one": "Insert row",
  "row.insert.many": "Insert {count} rows",
  "row.delete.one": "Delete row",
  "row.delete.many": "Delete {count} rows",
  "row.fit": "AutoFit row height",
  clear: "Clear contents",
  hide: "Hide",
  unhide: "Unhide",
  "cell.row.insert": "Insert row above",
  "cell.col.insert": "Insert column to the left",
  "cell.row.delete": "Delete row",
  "cell.col.delete": "Delete column",
  "comment.open": "Open comment",
  "comment.new": "New comment",
  "sort.az": "Sort A to Z",
  "sort.za": "Sort Z to A",
  filter: "Filter",
};

export const trayMenuStrings = catalog(IT, { en: EN });
export const { t, plural } = trayMenuStrings;
export type TrayMenuKey = keyof typeof IT;
