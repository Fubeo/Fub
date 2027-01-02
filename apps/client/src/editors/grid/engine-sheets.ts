// Il motore della griglia: i fogli e le linguette. Metodi della classe
// `GridEngine`, montati sul suo prototipo da `engine.ts`
// (`editors/core/mix-methods.ts`).

import { resolvedLanguage, t } from "../../i18n/strings";
import { openLifetime } from "../../ui/lifetime";
import { CELL_SIDE, parseJson, SHEET_TABS } from "./engine-parts";
import { footerStats, footerTabColors, mountFooter } from "./piede";
import { workbookView } from "./workbook";
import { perche } from "./motivi";
import type { GridEngine } from "./engine";

export const sheetsMethods = {
  /// Ridisegna la cartella dalla sessione mostrata e dalle finestre lette.
  /// `loaded`: una finestra arrivata mentre si scorre. Si mostra subito, ma
  /// con le misure che il gestore dello scorrimento ha già letto, e le celle
  /// da misurare le misura il fotogramma chiesto: arriva fra uno scorrimento
  /// e il suo fotogramma, e non deve allungare quel giro.
  _showView(this: GridEngine, sheetId: string, top: boolean, loaded = false): void {
    const session = this._shownSession;
    if (!session) return;
    const view = workbookView(session, this._windows, this._view);
    this._view = view;
    this._workbook = view.workbook;
    const index = view.workbook.sheets.findIndex((sheet) => sheet.id === sheetId);
    this._sheetIndex = index >= 0 ? index : view.active;
    if (top) {
      this._selection = { anchor: { row: 0, column: 0 }, focus: { row: 0, column: 0 } };
      this._others = [];
    }
    this._showNotice();
    this._showSheetTabs();
    const moved = this._seeLayout() ? this._editing : null;
    this._showSheet(top, loaded);
    if (moved && this._editing) this._loseMoved(this._editing);
    this._checkObjectText();
    if (!loaded) this._footerSelection();
    this._options.onView?.();
  },

  /// Ridisegna il foglio `_sheetIndex`; `top` lo riporta in cima. `loaded`
  /// come in `_showView`.
  _showSheet(this: GridEngine, top: boolean, loaded = false): void {
    this._selection = this._clampedSelection(this._selection);
    this._rebuildLayout();
    this._selectFilteredHeader();
    this._selection = this._visibleSelection(this._selection);
    if (top) {
      this._viewport.scrollTop = 0;
      this._viewport.scrollLeft = 0;
    }
    if (!this._editing) this._syncFormulaBar();
    this._render(true, loaded && !top);
  },

  /// Il piede del foglio (`piede.ts`, Piano 7 T40): le linguette dei fogli
  /// mostrati, anche di uno solo come nel prototipo, il «+» e le somme della
  /// selezione. Si monta una volta; le linguette si rifanno soltanto se i
  /// fogli cambiano, e i colori si rileggono a ogni cartella aperta o
  /// riaperta e quando i fogli cambiano.
  _showSheetTabs(this: GridEngine): void {
    const sheets = this._workbook?.sheets ?? [];
    const names = JSON.stringify(sheets.map((sheet) => [sheet.id, sheet.name]));
    const selected = sheets[this._sheetIndex]?.id;
    if (!sheets.length || selected === undefined) {
      this._sheetTabs?.lifetime.close();
      this._sheetTabs = null;
      this._sheetBar.hidden = true;
      return;
    }
    let tabs = this._sheetTabs;
    if (!tabs) {
      const lifetime = openLifetime();
      const footer = mountFooter(this._sheetBar, {
        lifetime,
        readOnly: () => this._readOnly,
        canRename: () => this.offers("sheet.rename"),
        onSelect: (id) => this._chooseSheet(id),
        onInsertSheet: () => {
          this.command("home.insertSheet");
        },
        onRenameSheet: async (id, name) => {
          const sheet = this._workbook?.sheets.find((item) => item.id === id);
          if (!sheet || id !== this.activeSheetId()) return false;
          const run = await this.run("sheet.rename", JSON.stringify({ sheet: sheet.name, name }));
          if (!run.ok && run.error) this._refuse(t("grid.workbook.command_failed", { error: perche(run) ?? run.error }));
          return run.ok;
        },
        onDone: () => {
          if (this._destroyed) return;
          // Anche la linguetta del foglio di adesso chiude la cella aperta.
          this._afterFormula(this._closed(() => {}));
          this.focus();
        },
        fetchTabColors: async () => footerTabColors(parseJson(await this.query(SHEET_TABS))),
        fetchSelectionStats: async () => footerStats(parseJson(await this.query(CELL_SIDE)), resolvedLanguage()),
      });
      lifetime.add(() => {
        this._sheetBar.hidden = true;
      });
      tabs = { footer, names: "", colorsEpoch: -1, lifetime };
      this._sheetTabs = tabs;
    }
    this._sheetBar.hidden = false;
    if (tabs.names !== names) {
      tabs.names = names;
      tabs.footer.setSheets(sheets.map((sheet) => ({ id: sheet.id, name: sheet.name })), selected);
      tabs.colorsEpoch = -1;
    } else {
      tabs.footer.select(selected);
    }
    if (tabs.colorsEpoch !== this._bytesEpoch) {
      tabs.colorsEpoch = this._bytesEpoch;
      tabs.footer.refreshTabColors();
    }
  },

  /// Dice al piede che la selezione è cambiata: le somme si rileggono dopo
  /// un attimo di quiete, mai durante un trascinamento (lo dice la sua fine).
  _footerSelection(this: GridEngine): void {
    const footer = this._sheetTabs?.footer;
    if (!footer || this._drag || !this._workbook) return;
    const range = this._selectedRange();
    footer.notifySelection(this._others.length > 0 || range.rowStart !== range.rowEnd || range.columnStart !== range.columnEnd);
  },

  /// La linguetta `id` premuta: dopo ciò che si è premuto dietro una formula.
  /// Il piede l'ha già segnata: se il turno non arriva torna quella di prima.
  _chooseSheet(this: GridEngine, id: string | undefined): void {
    if (this._afterFormula(this._closed(() => this._chooseSheet(id)), () => {
      if (!this._destroyed) this._sheetTabs?.footer.select(this.activeSheetId() ?? "");
    })) return;
    const index = this._workbook?.sheets.findIndex((sheet) => sheet.id === id) ?? -1;
    if (index >= 0) this._showSheetAt(index);
  },

  /// Mostra il foglio `index`, dalla sua prima cella.
  _showSheetAt(this: GridEngine, index: number): void {
    if (index === this._sheetIndex) return;
    if (this._triedFirst(() => this._showSheetAt(index), {
      moves: true,
      // Il piede l'ha già segnata.
      drop: () => { if (!this._destroyed) this._sheetTabs?.footer.select(this.activeSheetId() ?? ""); },
    })) return;
    this._closeWriting();
    this._selectedObject = null;
    this._sheetIndex = index;
    this._selection = { anchor: { row: 0, column: 0 }, focus: { row: 0, column: 0 } };
    this._others = [];
    this._adding = false;
    this._showSheet(true);
    this._sheetTabs?.footer.select(this._sheet().id);
    void this._loadViewport();
    this._refreshFilter();
    this._selectionChanged();
  },
};
export type SheetsMethods = typeof sheetsMethods;
