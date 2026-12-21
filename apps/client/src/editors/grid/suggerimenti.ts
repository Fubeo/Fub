// I suggerimenti dei tasti del foglio, da `xlsxHints` del simulatore
// (`PLAN-ui/src/xlsx-edit.js` 448): la riga dei suggerimenti (`hints-row.ts`)
// legge la fonte che `grid-mount.ts` apre con `openHintSource`. Quattro
// contesti, come il simulatore: Visualizzazione, cella chiusa, cella aperta
// con del testo, cella aperta con una formula. Solo i tasti che il foglio
// esegue davvero (`engine-keys.ts`, `shortcuts.ts`, il profilo della
// formula); «Un clic su una cella ne mette il riferimento» non ha un tasto e
// resta fuori.

import type { HintContext, HintItem } from "../core/hints";
import { catalog } from "../../i18n/strings";

const IT = {
  search: "cerca",
  wheelZoom: "+ rotella ingrandisce",
  edit: "modifica",
  formula: "comincia una formula",
  sum: "somma",
  confirmDown: "conferma e scende",
  confirmRight: "conferma e va a destra",
  confirm: "conferma",
  cancel: "annulla",
  lock: "blocca col $",
} as const;

const EN: Record<keyof typeof IT, string> = {
  search: "find",
  wheelZoom: "+ wheel zooms",
  edit: "edit",
  formula: "start a formula",
  sum: "sum",
  confirmDown: "confirm and move down",
  confirmRight: "confirm and move right",
  confirm: "confirm",
  cancel: "cancel",
  lock: "lock with $",
};

const HINTS = catalog(IT, { en: EN });
const text = (key: keyof typeof IT): string => HINTS.t(key);

/// I nomi dei quattro contesti, per i test e per il tema (`data-context`).
export const GRID_HINTS = {
  view: "grid.view",
  ready: "grid.ready",
  cell: "grid.cell",
  formula: "grid.formula",
} as const;

export interface GridHintState {
  readonly viewing: boolean;
  readonly editing: boolean;
  /// La bozza della cella aperta: con «=» in testa è una formula.
  readonly draft: string;
}

export function gridHints(state: GridHintState): HintContext {
  const item = (keys: string, say: keyof typeof IT): HintItem => ({ keys: [keys], say: text(say) });
  if (state.viewing) return { id: GRID_HINTS.view, items: [item("Mod-f", "search"), item("Mod", "wheelZoom")] };
  if (!state.editing) {
    return { id: GRID_HINTS.ready, items: [item("F2", "edit"), item("=", "formula"), item("Alt-=", "sum"), item("Mod-f", "search")] };
  }
  if (state.draft.startsWith("=")) {
    return { id: GRID_HINTS.formula, items: [item("F4", "lock"), item("Enter", "confirm"), item("Escape", "cancel")] };
  }
  return { id: GRID_HINTS.cell, items: [item("Enter", "confirmDown"), item("Tab", "confirmRight"), item("Escape", "cancel")] };
}
