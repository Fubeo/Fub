// Il motore della griglia: lo zoom che si vede prima che il foglio risponda.
// Metodi della classe `GridEngine`, montati sul suo prototipo da `engine.ts`
// (`editors/core/mix-methods.ts`).
//
// Porting di `xlZoomSet`, `xlZoomTo` e `xlZoomSel` (`PLAN-ui/src/xlsx-ops.js`
// 415-426). Lo zoom sta nel file, quindi lo scrive un comando: mentre il
// cursore si trascina, la molla corre o la rotella gira, la griglia si disegna
// con un'anteprima sua, e alla fine parte un comando solo. L'anteprima se ne
// va quando la vista nuova è arrivata, così in mezzo niente torna indietro.

import { springValue, type SpringValue } from "../../moto";
import { indexAt } from "./engine-geometry";
import type { GridEngine } from "./engine";

/// Lo zoom che un file può avere (`view.zoom` del motore).
export const ZOOM_MIN = 10;
export const ZOOM_MAX = 400;
/// Un passo della rotella con Ctrl.
export const ZOOM_STEP = 10;
/// Quanto la rotella deve stare ferma prima che lo zoom si scriva.
export const ZOOM_QUIET_MS = 400;
/// Quanto deve scorrere un trackpad, che manda tanti spostamenti piccoli, per
/// valere un passo. Uno scatto di una rotella è più lungo, e ne vale uno.
const WHEEL_STEP = 40;

export interface ZoomState {
  /// Lo zoom mostrato al posto di quello del foglio `sheet`.
  preview: { readonly sheet: string; readonly percent: number } | null;
  /// Cambia a ogni anteprima nuova: la risposta a un comando vecchio non
  /// toglie quella di un gesto cominciato dopo.
  turn: number;
  /// L'anteprima che un comando sta già scrivendo.
  sent: number;
  spring: SpringValue | null;
  /// Dove la molla arriva, finché corre.
  target: number | null;
  wheel: ReturnType<typeof setTimeout> | null;
  /// Lo scorrimento del trackpad che non vale ancora un passo.
  rest: number;
}

export function newZoomState(): ZoomState {
  return { preview: null, turn: 0, sent: -1, spring: null, target: null, wheel: null, rest: 0 };
}

const clampZoom = (percent: number): number => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, percent));

export const zoomMethods = {
  /// Lo zoom del foglio mostrato, in percentuale: l'anteprima se c'è, o
  /// quello del file.
  zoomPercent(this: GridEngine): number {
    const preview = this._zoom.preview;
    if (preview && this._workbook && preview.sheet === this._sheet().id) return preview.percent;
    return this._sheetView().zoom;
  },

  /// Mostra il foglio a `percent` senza scriverlo; `null` torna a quello del
  /// file. Non manda comandi: li manda `commitZoom`.
  previewZoom(this: GridEngine, percent: number | null): void {
    this._stopZoomGesture();
    this._drawZoom(percent);
  },

  /// Scrive lo zoom mostrato in anteprima, con un comando solo: chiederlo
  /// due volte per la stessa anteprima ne manda uno.
  commitZoom(this: GridEngine): void {
    this._stopZoomGesture();
    const { preview, turn, sent } = this._zoom;
    if (!preview || sent === turn) return;
    const percent = Math.round(preview.percent);
    // Un altro foglio nel frattempo: il comando zoomerebbe quello.
    if (!this._workbook || preview.sheet !== this._sheet().id || percent === this._sheetView().zoom) {
      this._drawZoom(null);
      return;
    }
    this._zoomCommand("view.zoom", { percent });
  },

  /// Porta lo zoom a `percent` con la molla, poi lo scrive.
  zoomTo(this: GridEngine, percent: number): void {
    this._springZoom(percent, () => this.commitZoom());
  },

  /// Torna al 100% con la molla, poi lo scrive.
  zoom100(this: GridEngine): void {
    this._springZoom(100, () => {
      if (this._sheetView().zoom === 100) this._drawZoom(null);
      else this._zoomCommand("view.zoom100", {});
    });
  },

  /// Riempie la griglia con la selezione, con la molla. La misura da dare al
  /// motore è quella che resta tolte le intestazioni, che crescono anche loro
  /// con lo zoom, e un filo d'aria attorno: la regola di `xlZoomSel`. Il
  /// motore calcola da lì la percentuale, e la molla arriva alla stessa.
  zoomSelection(this: GridEngine): void {
    if (!this._workbook || this._afterLeap(this._closed(() => this.zoomSelection()), { moves: true })) return;
    const range = this._selectedRange();
    const zoom = this._frame.zoom;
    const width = (this._columns.offsets[range.columnEnd + 1] - this._columns.offsets[range.columnStart]) / zoom;
    const height = (this._rows.offsets[range.rowEnd + 1] - this._rows.offsets[range.rowStart]) / zoom;
    if (!(width > 0) || !(height > 0)) return;
    const size = this.viewportSize();
    const fit = (extent: number, length: number, header: number): number =>
      Math.max(1, Math.round((Math.max(1, extent - 24) * length) / (length + header / zoom)));
    const viewWidth = fit(size.width, width, this._frame.rowHeader);
    const viewHeight = fit(size.height, height, this._frame.columnHeader);
    const reveal = (): void => {
      this._ensureVisible({ row: range.rowEnd, column: range.columnEnd });
      this._ensureVisible({ row: range.rowStart, column: range.columnStart });
    };
    this._springZoom(
      Math.floor(Math.min(viewWidth / width, viewHeight / height) * 100),
      () => this._zoomCommand("view.zoomToSelection", { viewWidth, viewHeight }, reveal),
      reveal,
    );
  },

  /// Muove l'anteprima con la molla fino a `percent`, poi chiama `done`;
  /// `each` a ogni passo. Col moto ridotto ci arriva subito.
  _springZoom(this: GridEngine, percent: number, done: () => void, each?: () => void): void {
    if (!this._workbook) return;
    this._stopZoomGesture();
    const zoom = this._zoom;
    const target = clampZoom(percent);
    const from = this.zoomPercent();
    if (target === from) {
      done();
      return;
    }
    const sheet = this._sheet().id;
    zoom.target = target;
    zoom.spring = springValue({
      spring: "snap",
      initial: from,
      onUpdate: (value) => {
        if (zoom.target === null) return;
        // Un altro foglio nel frattempo: come `commitZoom`, non è il suo zoom.
        if (this._sheet().id !== sheet) {
          this.previewZoom(null);
          return;
        }
        this._drawZoom(value);
        each?.();
        if (value !== target) return;
        this._stopZoomGesture();
        done();
      },
      lifetime: this._life,
    });
    zoom.spring.set(target);
  },

  /// Ctrl (o Cmd) e la rotella sopra la griglia: un passo alla volta
  /// sull'anteprima, e un comando solo quando la rotella si ferma. Senza
  /// Ctrl, o dove lo zoom non c'è (la scheda della lavagna), la rotella resta
  /// di chi l'aveva. In sola lettura lo zoom si guarda e basta: niente
  /// comando, e se ne va tornando in Modifica (`setReadOnly`).
  _wheelZoom(this: GridEngine, event: WheelEvent): void {
    if (!(event.ctrlKey || event.metaKey) || !this._workbook) return;
    const looking = this._readOnly && this._serves("view.zoom");
    if (!looking && !this.offers("view.zoom")) return;
    event.preventDefault();
    const zoom = this._zoom;
    const coarse = event.deltaMode !== 0 || Math.abs(event.deltaY) >= WHEEL_STEP;
    if (!coarse) {
      if (Math.sign(zoom.rest) !== Math.sign(event.deltaY)) zoom.rest = 0;
      zoom.rest += event.deltaY;
      if (Math.abs(zoom.rest) < WHEEL_STEP) return;
    }
    const down = (coarse ? event.deltaY : zoom.rest) > 0;
    const from = zoom.target ?? this.zoomPercent();
    if (coarse && event.deltaY === 0) return;
    this._stopZoomGesture();
    this._drawZoom(clampZoom(Math.round(from) + (down ? -ZOOM_STEP : ZOOM_STEP)));
    if (!looking) zoom.wheel = setTimeout(() => this.commitZoom(), ZOOM_QUIET_MS);
  },

  /// Dà un comando di zoom e tiene l'anteprima finché la griglia non ha
  /// riletto la vista; se il comando non parte o non riesce, la toglie.
  _zoomCommand(this: GridEngine, id: string, params: Readonly<Record<string, unknown>>, reveal?: () => void): void {
    const turn = this._zoom.turn;
    this._zoom.sent = turn;
    const settle = (applied: boolean): void => {
      if (this._destroyed) return;
      if (this._zoom.turn === turn) this._drawZoom(null);
      if (applied) reveal?.();
    };
    if (!this._command(id, JSON.stringify(params), settle)) settle(false);
  },

  /// Ferma la molla e l'attesa della rotella, senza scrivere.
  _stopZoomGesture(this: GridEngine): void {
    const zoom = this._zoom;
    zoom.target = null;
    zoom.spring?.stop();
    zoom.spring = null;
    zoom.rest = 0;
    if (zoom.wheel !== null) clearTimeout(zoom.wheel);
    zoom.wheel = null;
  },

  /// Mette o toglie l'anteprima e ridisegna, tenendo ferme la prima riga e la
  /// prima colonna che si vedono.
  _drawZoom(this: GridEngine, percent: number | null): void {
    const zoom = this._zoom;
    if (percent === null && !zoom.preview) return;
    const before = this._frame.zoom;
    zoom.turn += 1;
    zoom.preview = percent === null || !this._workbook ? null : { sheet: this._sheet().id, percent: clampZoom(percent) };
    if (!this._workbook) return;
    if (this.zoomPercent() / 100 !== before) {
      const view = this._viewport;
      const { frozenRows, frozenColumns, frozenHeight, frozenWidth } = this._frame;
      const row = indexAt(this._rows, view.scrollTop + frozenHeight + 1);
      const column = indexAt(this._columns, view.scrollLeft + frozenWidth + 1);
      this._rebuildLayout();
      view.scrollTop = (this._rows.offsets[row] ?? 0) - (this._rows.offsets[frozenRows] ?? 0);
      view.scrollLeft = (this._columns.offsets[column] ?? 0) - (this._columns.offsets[frozenColumns] ?? 0);
      this._marksJump = true;
      this._render();
      void this._loadViewport();
    }
    // La barra mostra la percentuale che si vede.
    this._options.onCommands?.();
  },
};
export type ZoomMethods = typeof zoomMethods;
