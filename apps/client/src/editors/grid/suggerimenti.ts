// Suggerimenti contestuali della barra di stato del foglio (Piano 7 T42, portati
// da `xlsxHints` in `PLAN-ui/src/xlsx-edit.js` 447).

import { catalog } from "../../i18n/strings";

const IT = {
  view: "Si guarda, si seleziona, si copia · Ctrl F cerca · Ctrl + rotella ingrandisce",
  editFormula: "Un clic su una cella ne mette il riferimento · F4 lo blocca col $ · ↵ conferma · Esc annulla",
  editCell: "↵ conferma e scende · Tab conferma e va a destra · Esc annulla",
  ready: "F2 modifica · = comincia una formula · Alt = somma · Ctrl F cerca",
} as const;

const EN: Record<keyof typeof IT, string> = {
  view: "View, select, copy · Ctrl F find · Ctrl + wheel zooms",
  editFormula: "Click a cell to insert its reference · F4 locks with $ · ↵ confirm · Esc cancel",
  editCell: "↵ confirm and move down · Tab confirm and move right · Esc cancel",
  ready: "F2 edit · = start a formula · Alt = sum · Ctrl F find",
};

const HINTS_CATALOG = catalog(IT, { en: EN });

export interface GridHintContext {
  readonly viewing: boolean;
  readonly editing: boolean;
  readonly draftText: string;
}

export function gridStatusHint(ctx: GridHintContext): string {
  if (ctx.viewing) return HINTS_CATALOG.t("view");
  if (ctx.editing) {
    return ctx.draftText.startsWith("=") ? HINTS_CATALOG.t("editFormula") : HINTS_CATALOG.t("editCell");
  }
  return HINTS_CATALOG.t("ready");
}
