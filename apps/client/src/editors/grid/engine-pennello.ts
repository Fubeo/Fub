// Il motore della griglia: il pennello (Copia formato). Metodi della classe
// `GridEngine`, montati sul suo prototipo da `engine.ts`
// (`editors/core/mix-methods.ts`).
//
// Porting di `xlPaintOn`, `xlPaintOff` e `xlPaintApply` (`PLAN-ui/src/xlsx-ops.js`
// 82-84): prende il formato della cella attiva e lo posa una volta sulla
// prossima selezione finita col puntatore o col dito. Una selezione da
// tastiera non lo posa, come in Excel.

import { XL_ATTR } from "./attrs-xlsx";
import { PASTE_FROM } from "./engine-parts";
import { cellA1 } from "./merges";
import type { GridEngine } from "./engine";

/// Da dove il pennello ha preso il formato.
export interface PaintSource {
  readonly sheet: string;
  readonly cell: string;
}

export const pennelloMethods = {
  /// Accende il pennello sulla cella attiva; se è già acceso lo spegne. Falso
  /// se alla fine è spento: la cartella non si modifica, o non lo serve.
  startPaint(this: GridEngine): boolean {
    if (this._paint) {
      this.stopPaint();
      return false;
    }
    if (!this._workbook || !this.offers(PASTE_FROM)) return false;
    if (this._afterLeap(() => { this.startPaint(); })) return true;
    if (this._triedFirst(() => { this.startPaint(); })) return true;
    // La cella aperta si conferma prima: il formato è quello che si vedrà.
    this._finishEditing(true, "input", false);
    // Il prossimo tocco sceglie dove posare: non è il secondo di un doppio tocco.
    this._lastTap = null;
    this._paint = { sheet: this._sheet().id, cell: cellA1(this._active()) };
    this._root.dataset[XL_ATTR.paint] = "";
    this._options.onPaint?.(true);
    return true;
  },

  /// Vero se il pennello è acceso.
  painting(this: GridEngine): boolean {
    return this._paint !== null;
  },

  /// Spegne il pennello senza posare. Falso se era già spento.
  stopPaint(this: GridEngine): boolean {
    if (!this._paint) return false;
    this._paint = null;
    delete this._root.dataset[XL_ATTR.paint];
    this._options.onPaint?.(false);
    return true;
  },

  /// Una selezione col puntatore o col dito è finita: il pennello posa lì il
  /// formato preso, con un comando solo, e si spegne. Gli appunti restano
  /// quelli di prima (`_give` lascia stare la copia per `PASTE_FROM`).
  _applyPaint(this: GridEngine): void {
    const source = this._paint;
    if (!source) return;
    this.stopPaint();
    this._command(PASTE_FROM, JSON.stringify({ source: source.cell, sourceSheet: source.sheet, what: "formats" }));
  },
};
export type PennelloMethods = typeof pennelloMethods;
