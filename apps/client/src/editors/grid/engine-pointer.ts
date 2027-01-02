// Il motore della griglia: il puntatore e il dito. Metodi della classe
// `GridEngine`, montati sul suo prototipo da `engine.ts`
// (`editors/core/mix-methods.ts`).

import { withRange } from "../../tabella/selection";
import { normalizedSelection, type GridPosition, type GridSelection } from "./model";
import { rangeA1, type GridRange } from "./merges";
import { cornerSeen } from "./marks";
import {
  DRAG_SCROLL_MAX,
  DRAG_SCROLL_MS,
  fillTarget,
  indexAt,
  samePosition,
  sameRange,
  tableRange,
  type AxisLayout,
  type CellDrag,
} from "./engine-geometry";
import { TAP_MOVE, LONG_PRESS_MS, DOUBLE_TAP_MS, GRIP_R, TouchPress, type EditingState } from "./engine-parts";
import type { HeldPress } from "./engine-leap";
import type { GridEngine } from "./engine";

export const pointerMethods = {
  _pointerDown(this: GridEngine, event: PointerEvent): void {
    // Solo il tasto principale; un evento senza tasto vale come quello.
    if (event.button > 0) return;
    // Un clic è già altrove: il salto che aspetta non porta più via da qui, e
    // dietro una formula in prova aspetta il suo turno. Il dito può soltanto
    // scorrere: conta quando sceglie (`_endTouch`), o se prende un oggetto.
    const onObject = event.target instanceof Element && event.target.closest(".grid-object") !== null;
    const touch = event.pointerType === "touch";
    if (!touch) {
      if (this._holdPress(event)) return;
    } else if (this._waitsFormula()) {
      if (!onObject || !this._holdPress(event)) this._holdTouch(event);
      return;
    }
    // La formula aperta si prova prima di scegliere altro: la pressione, coi
    // suoi movimenti, aspetta dietro di lei.
    if (this._pressTries(event)) {
      if (!touch || onObject) this._holdPress(event);
      else this._holdTouch(event);
      return;
    }
    if (this._pressTaken(event)) return;
    // Il pulsante del filtro non sceglie trascinando e non si trascina; col
    // dito apre quando si alza, come ogni tocco.
    const filter = this._filterButtonAt(event);
    if (filter !== null && event.pointerType !== "touch") {
      event.preventDefault();
      this._touchLast = false;
      this._grips = false;
      this._pressFilterButton(filter);
      return;
    }
    const object = onObject ? (event.target as Element).closest<HTMLElement>(".grid-object") : null;
    if (object && this._objectPointerDown(event, object)) return;
    // Col dito trascinare scorre e basta: la griglia sceglie solo al tocco.
    if (event.pointerType === "touch") {
      this._touchDown(event);
      return;
    }
    // Il mouse e la penna fanno ciò che fanno sempre; tolgono le maniglie del
    // tocco e rimettono il quadratino.
    if (this._touchLast || this._grips) {
      this._touchLast = false;
      this._grips = false;
      this._lastTap = null;
      this._render();
    }
    const edge = this._resizeEdge(event.clientX, event.clientY);
    if (edge) {
      event.preventDefault();
      const size = (edge.axis === "column" ? this._columns : this._rows).sizes[edge.index];
      this._resize = { ...edge, from: edge.axis === "column" ? event.clientX : event.clientY, size, now: size };
      this._capturePointer(event.pointerId);
      this._viewport.focus();
      this._render();
      return;
    }
    if (this._onSelectionEdge(event.clientX, event.clientY)) {
      const hit = this._hit(event.clientX, event.clientY, true);
      if (hit && hit.row !== null && hit.column !== null) {
        event.preventDefault();
        const source = this._selectedRange();
        // La cella presa dentro la selezione, più vicina al punto.
        const grab = {
          row: Math.min(source.rowEnd, Math.max(source.rowStart, hit.row)) - source.rowStart,
          column: Math.min(source.columnEnd, Math.max(source.columnStart, hit.column)) - source.columnStart,
        };
        this._drag = { kind: "move", source, grab, target: source, x: event.clientX, y: event.clientY };
        this._capturePointer(event.pointerId);
        this._viewport.focus();
        this._render();
        return;
      }
    }
    if (this._onFillHandle(event.clientX, event.clientY)) {
      event.preventDefault();
      const source = this._selectedRange();
      this._drag = { kind: "fill", source, target: source, x: event.clientX, y: event.clientY };
      this._capturePointer(event.pointerId);
      this._viewport.focus();
      this._render();
      return;
    }
    // Su una cella vale la cella; fuori (le intestazioni non prendono il
    // puntatore) vale il punto.
    const cell = this._eventPosition(event);
    const hit = cell ?? this._hit(event.clientX, event.clientY, false);
    if (!hit) return;
    event.preventDefault();
    if (this._selectedObject !== null) this._selectObject(null);
    const sheet = this._sheet();
    const lastRow = Math.max(0, sheet.rows.length - 1);
    const lastColumn = Math.max(0, sheet.columns.length - 1);
    // Sull'intestazione di una colonna si prende la colonna intera, su quella
    // di una riga la riga, sull'angolo il foglio, come in Excel.
    const kind = hit.row === null && hit.column === null ? "all" : hit.row === null ? "columns" : hit.column === null ? "rows" : "cells";
    // Ctrl+clic (e Ctrl+trascina) aggiunge un intervallo a quelli scelti;
    // Maiuscolo estende l'ultimo; un clic semplice ricomincia.
    const adding = (event.ctrlKey || event.metaKey) && !event.shiftKey && kind !== "all";
    if (adding) this._others = this._rangesOf(withRange(this._others.map(tableRange), tableRange(this._selectedRange())));
    else if (!event.shiftKey && !this._adding) this._others = [];
    if (kind === "all") {
      this._others = [];
      this._selection = {
        anchor: { row: lastRow, column: lastColumn },
        focus: { row: 0, column: 0 },
        active: { row: this._edgeVisible("row", false), column: this._edgeVisible("column", false) },
      };
    } else {
      const position = this._anchorOf({ row: hit.row ?? 0, column: hit.column ?? 0 });
      const anchor = event.shiftKey ? this._selection.anchor : position;
      this._tabStart = null;
      this._drag = { kind, anchor, x: event.clientX, y: event.clientY };
      this._dragSeen = this._viewportAt();
      this._selection = this._dragSelection(kind, anchor, position);
    }
    this._capturePointer(event.pointerId);
    this._viewport.focus();
    this._syncFormulaBar();
    this._render();
    this._selectionChanged();
  },

  /// Ciò che ogni pressione fa per prima a ciò che si scrive. Una casella di
  /// testo si conferma (le pressioni sul suo campo non arrivano qui). Una
  /// formula che aspetta un operando prende il riferimento, e la pressione è
  /// sua (vero); altrimenti si conferma prima di scegliere altro, come in un
  /// foglio di calcolo: il disegno che segue tiene la cella sotto il puntatore.
  _pressTaken(this: GridEngine, event: PointerEvent): boolean {
    this._finishObjectText(true);
    const editing = this._editing;
    if (!editing) return false;
    if (this._pointerReference(event)) return true;
    if (this._pressCloses(editing, event)) this._finishEditing(true, "input", false);
    return false;
  },

  /// Se la pressione chiude `editing`. Chi scrive nella barra può scorrere per
  /// guardare il foglio: un dito giù sulle celle, o il mouse dove non c'è
  /// niente da prendere (la barra di scorrimento), non la chiude. Lei si
  /// conferma quando il tocco sceglie, o il fuoco la lascia. Chi scrive nella
  /// cella scorre con la barra di scorrimento; ogni altra pressione la chiude.
  /// Rifacendo la coda il fuoco è già del foglio.
  _pressCloses(this: GridEngine, editing: EditingState, event: MouseEvent): boolean {
    if (this._leaping?.inside) return true;
    if (editing.owner === "cell") return !this._onScrollBar(event);
    if (event.target instanceof Element && event.target.closest(".grid-object.movable")) return true;
    return !("pointerType" in event && event.pointerType === "touch") && (this._eventPosition(event) ?? this._hit(event.clientX, event.clientY, false)) !== null;
  },

  /// Vero se il mouse o la penna premono una barra di scorrimento del foglio:
  /// l'evento è del riquadro, oltre lo spazio che resta alle celle.
  _onScrollBar(this: GridEngine, event: MouseEvent): boolean {
    const view = this._viewport;
    if (event.target !== view || ("pointerType" in event && event.pointerType === "touch")) return false;
    const rect = view.getBoundingClientRect();
    const x = event.clientX - rect.left - view.clientLeft;
    const y = event.clientY - rect.top - view.clientTop;
    return (view.clientWidth > 0 && x >= view.clientWidth) || (view.clientHeight > 0 && y >= view.clientHeight);
  },

  /// Una pressione che non chiude ciò che si scrive gli lascia il fuoco: il
  /// browser lo darebbe al foglio, e si confermerebbe perdendolo. La
  /// barra di scorrimento si trascina lo stesso.
  _keepBarFocus(this: GridEngine, event: MouseEvent): void {
    if (this._editing && !this._pressCloses(this._editing, event)) event.preventDefault();
  },

  /// Vero se la pressione chiude una cella aperta con una formula da provare, e
  /// la prova è partita. Un riferimento da puntare non la chiude.
  _pressTries(this: GridEngine, event: PointerEvent): boolean {
    const editing = this._editing;
    if (!editing || !this._pressCloses(editing, event)) return false;
    if (!this._needsTrial(editing) || this._pointedCell(event)) return false;
    this._confirmChecked(editing, () => this._finishEditing(true, "input", false));
    return true;
  },

  /// Un dito giù dietro una formula in prova: può ancora scorrere, e ciò che
  /// sceglie si sa quando si alza. Che cosa fa alla cella aperta invece vale
  /// da adesso, al suo turno.
  _holdTouch(this: GridEngine, event: PointerEvent): void {
    const down = this._pinned(event, this._under(event));
    this._touchDown(event);
    const touch = this._touch;
    const run = (): void => {
      const press = down();
      // Anche la cella aperta dietro la prima formula può averne una da
      // provare: il tocco aspetta pure quella, come `_holdPress`.
      const leap = this._leaping;
      if (leap && this._pressTries(press)) {
        leap.next.unshift({ run, moves: true });
        return;
      }
      if (!this._pressTaken(press) || !touch) return;
      touch.taken = true;
      // Il dito è ancora giù: il riferimento lo segue dal vivo.
      if (this._touch === touch) this._cancelTouch();
      else this._endDrag(false, false);
    };
    this._afterFormula(run, undefined, true, true);
  },

  /// Un dito giù sulla griglia (B4). Sulla presa di una maniglia del tocco
  /// lungo comincia a tirarla; altrove aspetta: alzato entro `TAP_MOVE` è un
  /// tocco (`_tap`), fermo per `LONG_PRESS_MS` un tocco lungo, e oltre
  /// `TAP_MOVE` scorre, col browser, senza scegliere niente. Non chiama
  /// `preventDefault`, che fermerebbe lo scorrimento.
  _touchDown(this: GridEngine, event: PointerEvent): void {
    this._cancelTouch();
    this._touchLast = true;
    const grip = this._waitsFormula() ? null : this._gripAt(event.clientX, event.clientY);
    if (grip) {
      event.preventDefault();
      const range = this._selectedRange();
      const fixed = grip === "b"
        ? { row: range.rowStart, column: range.columnStart }
        : { row: range.rowEnd, column: range.columnEnd };
      this._drag = { kind: "handle", fixed, x: event.clientX, y: event.clientY };
      this._dragSeen = this._viewportAt();
      this._capturePointer(event.pointerId);
      this._viewport.focus({ preventScroll: true });
      return;
    }
    const cell = this._eventPosition(event);
    const hit = cell ?? this._hit(event.clientX, event.clientY, false);
    if (!hit) return;
    const touch: TouchPress = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, hit, filter: this._filterButtonAt(event), timer: null, long: false, taken: false };
    touch.timer = setTimeout(() => this._longPress(touch), LONG_PRESS_MS);
    this._touch = touch;
  },

  /// Il tocco lungo su una cella: la sceglie, se non è già nella selezione,
  /// e mette le due maniglie agli angoli della selezione.
  _longPress(this: GridEngine, touch: TouchPress): void {
    if (this._touch !== touch) return;
    touch.timer = null;
    touch.long = true;
    const { row, column } = touch.hit;
    if (row === null || column === null) return;
    const choose = (): void => { if (!touch.taken) this._gripCell({ row, column }); };
    if (!this._afterFormula(choose, undefined, true, true)) choose();
  },

  _gripCell(this: GridEngine, at: GridPosition): void {
    const position = this._anchorOf(at);
    const range = this._selectedRange();
    const inside = position.row >= range.rowStart && position.row <= range.rowEnd
      && position.column >= range.columnStart && position.column <= range.columnEnd;
    if (!inside) {
      this._others = [];
      this._tabStart = null;
      this._selection = { anchor: position, focus: position };
      this._syncFormulaBar();
    }
    if (this._selectedObject !== null) this._selectObject(null);
    this._grips = true;
    this._lastTap = null;
    this._viewport.focus({ preventScroll: true });
    this._render();
    if (!inside) this._selectionChanged();
  },

  /// Il dito si alza (`commit`) o il browser se lo prende per scorrere.
  _endTouch(this: GridEngine, event: PointerEvent, commit: boolean): void {
    const touch = this._touch;
    if (!touch || event.pointerId !== touch.pointerId) return;
    this._cancelTouch();
    if (!commit) return;
    const now = performance.now();
    // Col pennello acceso anche un tocco cambia il foglio.
    const still = (): boolean => this._paint === null;
    const choose = (): void => {
      if (touch.taken) return;
      if (!touch.long && touch.filter !== null) {
        this._grips = false;
        this._pressFilterButton(touch.filter);
        return;
      }
      if (!touch.long) this._tap(touch.hit, now);
      // Il tocco lungo ha scelto la sua cella: il pennello posa anche lì.
      this._applyPaint();
    };
    if (!this._afterFormula(choose, undefined, still, true)) choose();
  },

  _cancelTouch(this: GridEngine): void {
    const touch = this._touch;
    if (!touch) return;
    if (touch.timer !== null) clearTimeout(touch.timer);
    touch.timer = null;
    this._touch = null;
  },

  /// Un tocco: sceglie la cella, la colonna, la riga o il foglio, come un
  /// clic, e toglie le maniglie; un secondo tocco sulla stessa cella entro
  /// `DOUBLE_TAP_MS` la apre. `now` è quando il dito si è alzato: un tocco
  /// tenuto dalla coda si rifà dopo.
  _tap(this: GridEngine, hit: { readonly row: number | null; readonly column: number | null }, now: number): void {
    this._grips = false;
    if (this._selectedObject !== null) this._selectObject(null);
    const sheet = this._sheet();
    const lastRow = Math.max(0, sheet.rows.length - 1);
    const lastColumn = Math.max(0, sheet.columns.length - 1);
    const kind = hit.row === null && hit.column === null ? "all" : hit.row === null ? "columns" : hit.column === null ? "rows" : "cells";
    const position = this._anchorOf({ row: hit.row ?? 0, column: hit.column ?? 0 });
    if (kind === "cells") {
      const last = this._lastTap;
      if (last && now - last.at < DOUBLE_TAP_MS && samePosition(last.position, position)) {
        this._lastTap = null;
        this._beginEditing("cell", position, undefined, "edit");
        return;
      }
      this._lastTap = { at: now, position };
    } else {
      this._lastTap = null;
    }
    this._others = [];
    this._tabStart = null;
    this._selection = kind === "all"
      ? {
          anchor: { row: lastRow, column: lastColumn },
          focus: { row: 0, column: 0 },
          active: { row: this._edgeVisible("row", false), column: this._edgeVisible("column", false) },
        }
      : this._dragSelection(kind, position, position);
    this._viewport.focus({ preventScroll: true });
    this._syncFormulaBar();
    this._render();
    this._selectionChanged();
  },

  /// La maniglia del tocco sotto il punto (dello schermo): `"a"` all'inizio
  /// della selezione, `"b"` alla fine, o `null`. La presa è un cerchio di
  /// `GRIP_R` attorno al suo angolo, come si vede adesso, anche dove una
  /// fascia ferma copre metà maniglia; non quando l'angolo stesso è passato
  /// sotto la fascia. Le maniglie non prendono il puntatore: decide questa
  /// prova.
  _gripAt(this: GridEngine, x: number, y: number): "a" | "b" | null {
    if (!this._grips) return null;
    const geometry = this._marks.shown() ?? this._markGeometry(this._selectedRange());
    if (!geometry) return null;
    const rect = this._viewport.getBoundingClientRect();
    const px = x - rect.left - this._viewport.clientLeft;
    const py = y - rect.top - this._viewport.clientTop;
    const bands = this._bands();
    const scroll = { left: this._viewport.scrollLeft, top: this._viewport.scrollTop };
    const corners: readonly (readonly ["a" | "b", number, number, boolean])[] = [
      ["b", geometry[2], geometry[3], false],
      ["a", geometry[0], geometry[1], true],
    ];
    for (const [grip, cx, cy, start] of corners) {
      const seen = cornerSeen(cx, cy, start, bands, scroll);
      if (seen && Math.hypot(px - (seen.x - 1), py - (seen.y - 1)) <= GRIP_R) return grip;
    }
    return null;
  },

  /// La cella attiva di una selezione da `anchor` a `focus` tirata con una
  /// maniglia: resta dov'era se ci sta dentro, sennò va al primo angolo.
  _activeWithin(this: GridEngine, anchor: GridPosition, focus: GridPosition): GridPosition {
    const active = this._active();
    const rowStart = Math.min(anchor.row, focus.row);
    const rowEnd = Math.max(anchor.row, focus.row);
    const columnStart = Math.min(anchor.column, focus.column);
    const columnEnd = Math.max(anchor.column, focus.column);
    const inside = active.row >= rowStart && active.row <= rowEnd && active.column >= columnStart && active.column <= columnEnd;
    return inside ? active : { row: rowStart, column: columnStart };
  },

  _pointerMove(this: GridEngine, event: PointerEvent): void {
    const press = this._heldPress(event);
    if (press) {
      press.move = this._pinned(event, null);
      return;
    }
    const touch = this._touch;
    if (touch && event.pointerId === touch.pointerId) {
      // Oltre `TAP_MOVE` il dito scorre il foglio (lo fa il browser): non è
      // più un tocco. Dopo un tocco lungo il dito non sceglie altro.
      if (!touch.long && Math.hypot(event.clientX - touch.x, event.clientY - touch.y) > TAP_MOVE) this._cancelTouch();
      return;
    }
    if (this._objectGesture) {
      this._objectPointerMove(event, this._objectGesture);
      return;
    }
    const resize = this._resize;
    if (resize) {
      if (event.buttons === 0) {
        this._endResize(false);
        return;
      }
      const point = resize.axis === "column" ? event.clientX : event.clientY;
      // Fino a zero, che nasconde, come in Excel.
      resize.now = Math.max(0, resize.size + point - resize.from);
      this._render();
      return;
    }
    const drag = this._drag;
    if (!drag) {
      const edge = this._resizeEdge(event.clientX, event.clientY);
      this._viewport.classList.toggle("resize-column", edge?.axis === "column");
      this._viewport.classList.toggle("resize-row", edge?.axis === "row");
      const fill = !edge && this._onFillHandle(event.clientX, event.clientY);
      this._viewport.classList.toggle("fill-handle", fill);
      this._viewport.classList.toggle("move-selection", !edge && !fill && this._onSelectionEdge(event.clientX, event.clientY));
      return;
    }
    if (event.buttons === 0) {
      this._endDrag(false, false);
      return;
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
    this._dragTo(drag);
    this._dragScrollIfOutside(drag);
  },

  /// Vero mentre si trascina nella griglia: la selezione non è ancora quella.
  dragging(this: GridEngine): boolean {
    return this._drag !== null;
  },

  /// Porta il gesto al punto `drag.x`, `drag.y`: fuori dalla griglia vale il
  /// bordo, perché il gesto continua mentre la griglia scorre.
  _dragTo(this: GridEngine, drag: CellDrag): void {
    const hit = this._hit(drag.x, drag.y, true);
    if (!hit) return;
    this._dragSeen = this._viewportAt();
    const position = { row: hit.row ?? 0, column: hit.column ?? 0 };
    if (drag.kind === "point") {
      const pointing = this._pointing;
      if (!pointing || samePosition(pointing.focus, position)) return;
      this._writeReference({ from: pointing.from, to: pointing.to }, drag.anchor, position);
      return;
    }
    if (drag.kind === "move") {
      const sheet = this._sheet();
      const rows = drag.source.rowEnd - drag.source.rowStart;
      const columns = drag.source.columnEnd - drag.source.columnStart;
      const rowStart = Math.max(0, Math.min(Math.max(0, sheet.rows.length - 1 - rows), position.row - drag.grab.row));
      const columnStart = Math.max(0, Math.min(Math.max(0, sheet.columns.length - 1 - columns), position.column - drag.grab.column));
      const target = { rowStart, columnStart, rowEnd: rowStart + rows, columnEnd: columnStart + columns };
      if (sameRange(target, drag.target)) return;
      drag.target = target;
      this._render();
      return;
    }
    if (drag.kind === "fill") {
      const target = fillTarget(drag.source, position);
      if (sameRange(target, drag.target)) return;
      drag.target = target;
      this._render();
      return;
    }
    if (drag.kind === "handle") {
      if (samePosition(position, this._selection.focus) && samePosition(drag.fixed, this._selection.anchor)) return;
      this._selection = { anchor: drag.fixed, focus: position, active: this._activeWithin(drag.fixed, position) };
      this._syncFormulaBar();
      this._render();
      this._selectionChanged();
      return;
    }
    const next = this._dragSelection(drag.kind, drag.anchor, position);
    if (samePosition(next.focus, this._selection.focus) && samePosition(next.anchor, this._selection.anchor)) return;
    this._selection = next;
    this._syncFormulaBar();
    this._render();
    this._selectionChanged();
  },

  /// La selezione di un gesto da `anchor` a `position`: righe e colonne
  /// intere vanno da un capo all'altro del foglio, con la cella attiva (il
  /// fuoco) sulla prima colonna o sulla prima riga, come in Excel.
  _dragSelection(this: GridEngine, kind: "cells" | "rows" | "columns", anchor: GridPosition, position: GridPosition): GridSelection {
    const sheet = this._sheet();
    const lastRow = Math.max(0, sheet.rows.length - 1);
    const lastColumn = Math.max(0, sheet.columns.length - 1);
    // Righe e colonne intere: la cella attiva è la prima visibile di quella
    // da cui si è partiti.
    if (kind === "rows") {
      return {
        anchor: { row: anchor.row, column: lastColumn },
        focus: { row: position.row, column: 0 },
        active: { row: anchor.row, column: this._edgeVisible("column", false) },
      };
    }
    if (kind === "columns") {
      return {
        anchor: { row: lastRow, column: anchor.column },
        focus: { row: 0, column: position.column },
        active: { row: this._edgeVisible("row", false), column: anchor.column },
      };
    }
    return { anchor, focus: position };
  },

  /// Fuori dal bordo la griglia scorre da sé verso il puntatore, più svelta
  /// quanto più è lontano, finché il gesto finisce o il puntatore rientra.
  _dragScrollIfOutside(this: GridEngine, drag: CellDrag): void {
    const step = this._dragScrollStep(drag);
    if (!step) {
      this._stopDragScroll();
      return;
    }
    if (this._dragScroll !== null) return;
    this._dragScroll = setInterval(() => {
      const current = this._drag;
      const next = current ? this._dragScrollStep(current) : null;
      if (!current || !next) {
        this._stopDragScroll();
        return;
      }
      this._viewport.scrollBy(next.x, next.y);
      this._dragTo(current);
    }, DRAG_SCROLL_MS);
  },

  _dragScrollStep(this: GridEngine, drag: CellDrag): { x: number; y: number } | null {
    const rect = this._viewport.getBoundingClientRect();
    const frame = this._frame;
    const left = rect.left + this._viewport.clientLeft + frame.rowHeader;
    const top = rect.top + this._viewport.clientTop + frame.columnHeader;
    const right = rect.left + this._viewport.clientLeft + this._viewport.clientWidth;
    const bottom = rect.top + this._viewport.clientTop + this._viewport.clientHeight;
    const speed = (distance: number) => Math.min(DRAG_SCROLL_MAX, Math.max(4, Math.round(distance / 2)));
    // Righe intere non scorrono di lato, colonne intere non scorrono in giù.
    const x = drag.kind === "rows" ? 0 : drag.x > right ? speed(drag.x - right) : drag.x < left ? -speed(left - drag.x) : 0;
    const y = drag.kind === "columns" ? 0 : drag.y > bottom ? speed(drag.y - bottom) : drag.y < top ? -speed(top - drag.y) : 0;
    return x === 0 && y === 0 ? null : { x, y };
  },

  _stopDragScroll(this: GridEngine): void {
    if (this._dragScroll === null) return;
    clearInterval(this._dragScroll);
    this._dragScroll = null;
  },

  /// Chiude il gesto. Il riempimento tirato fuori dalla sorgente dà
  /// `edit.autoFill`; con Ctrl tirato, il modo alternato di Excel (un numero
  /// solo conta, una serie si copia).
  ///
  /// Il rilascio in `point` conta come l'ultimo spostamento: la selezione
  /// finisce sulla cella sotto il punto dove il puntatore si è alzato.
  _endDrag(this: GridEngine, commit: boolean, alternate: boolean, point?: { readonly x: number; readonly y: number }): void {
    const drag = this._drag;
    this._stopDragScroll();
    if (!drag) return;
    // Solo se il punto è nuovo, o se sotto il punto fermo è passata un'altra
    // cella: un rilascio dove si è premuto non sposta.
    if (commit && point && (point.x !== drag.x || point.y !== drag.y || this._shiftedUnder(drag))) {
      drag.x = point.x;
      drag.y = point.y;
      this._dragTo(drag);
    }
    this._drag = null;
    this._dragSeen = null;
    this._footerSelection();
    if (drag.kind === "move") {
      if (commit && !sameRange(drag.source, drag.target)) this._moveRange(drag.source, drag.target, alternate);
      else this._render();
      return;
    }
    if (drag.kind !== "fill") {
      if (commit) this._applyPaint();
      return;
    }
    if (commit && !sameRange(drag.source, drag.target)) this._autoFill(drag.source, drag.target, alternate);
    else this._render();
  },

  /// Se sotto il punto fermo di una selezione col puntatore sta un'altra
  /// cella da quella che il gesto ha preso: ciò che sta sopra la griglia ha
  /// cambiato misura e l'ha spostata, senza che scorresse. Il riempimento e lo
  /// spostamento non si rifanno: un rilascio dove si è premuto non li avvia.
  _shiftedUnder(this: GridEngine, drag: CellDrag): boolean {
    if (drag.kind !== "cells" && drag.kind !== "rows" && drag.kind !== "columns") return false;
    const seen = this._dragSeen;
    const now = this._viewportAt();
    if (!seen || (seen.left === now.left && seen.top === now.top)) return false;
    const hit = this._hit(drag.x, drag.y, true);
    if (!hit) return false;
    const focus = this._selection.focus;
    if (drag.kind === "rows") return (hit.row ?? 0) !== focus.row;
    if (drag.kind === "columns") return (hit.column ?? 0) !== focus.column;
    // Su un'unione conta l'unione: un clic dentro non sposta il fuoco.
    return !samePosition(this._anchorOf({ row: hit.row ?? 0, column: hit.column ?? 0 }), this._anchorOf(focus));
  },

  _viewportAt(this: GridEngine): { readonly left: number; readonly top: number } {
    const rect = this._viewport.getBoundingClientRect();
    return { left: rect.left, top: rect.top };
  },

  /// Il riempimento tirato fino a `target` (griglia T6): il contorno resta
  /// con le formiche in cammino finché il foglio non risponde (`_beginFill`),
  /// e la selezione resta sulla sorgente; il provider la mette sul
  /// riempimento, la cella attiva al primo angolo, e i segni ci scivolano.
  _autoFill(this: GridEngine, source: GridRange, target: GridRange, alternate: boolean): void {
    const params: Record<string, string> = { source: rangeA1(source), target: rangeA1(target) };
    if (alternate) params.mode = "alternate";
    this.command("edit.autoFill", JSON.stringify(params));
    this._render();
  },

  /// Il doppio clic sul quadratino, come in Excel: riempie in giù fin dove
  /// arriva la colonna accanto (quella a sinistra, o se è vuota quella a
  /// destra), nelle righe che la griglia ha letto.
  _fillToNeighbour(this: GridEngine): void {
    if (!this._fillServed()) return;
    const source = this._selectedRange();
    const filled = (column: number, row: number) => column >= 0 && (this._workbookCell({ row, column })?.cell.input ?? "") !== "";
    const reach = (column: number): number => {
      let row = source.rowEnd;
      while (row + 1 < this._sheet().rows.length && filled(column, row + 1)) row += 1;
      return row;
    };
    const last = Math.max(reach(source.columnStart - 1), reach(source.columnEnd + 1));
    if (last <= source.rowEnd) return;
    this._autoFill(source, { ...source, rowEnd: last }, false);
  },

  /// Se il quadratino di riempimento si può tirare: una sessione a comandi che
  /// serve `edit.autoFill`, nessuna cella aperta, nessun oggetto scelto.
  /// Mentre un riempimento aspetta il foglio, il quadratino non c'è.
  _fillServed(this: GridEngine): boolean {
    const waiting = this._waiting?.kind === "fill" && this._waiting.sheet === this._sheet().id;
    return this.commandable() && this._serves("edit.autoFill") && !this._editing && this._selectedObject === null && !this._others.length && !waiting;
  },

  /// La riga e la colonna sotto il punto `x`, `y` dello schermo; `null` dove
  /// c'è un'intestazione (la riga sull'intestazione delle colonne, la colonna
  /// su quella delle righe). Fuori dalla griglia, o sulle sue barre di
  /// scorrimento, niente; con `clampToGrid` vale il bordo più vicino, e le
  /// intestazioni contano come la prima riga o colonna che si vede.
  _hit(this: GridEngine, x: number, y: number, clampToGrid: boolean): { row: number | null; column: number | null } | null {
    const frame = this._frame;
    const rect = this._viewport.getBoundingClientRect();
    let px = x - rect.left - this._viewport.clientLeft;
    let py = y - rect.top - this._viewport.clientTop;
    const width = this._viewport.clientWidth;
    const height = this._viewport.clientHeight;
    if (clampToGrid) {
      px = Math.min(Math.max(px, frame.rowHeader), width - 1);
      py = Math.min(Math.max(py, frame.columnHeader), height - 1);
    } else if (px < 0 || py < 0 || px >= width || py >= height) {
      return null;
    }
    const axis = (point: number, header: number, frozen: number, scroll: number, layout: AxisLayout): number | null => {
      if (point < header) return null;
      const inside = point - header;
      const offset = inside < frozen ? inside : inside + scroll;
      if (!layout.sizes.length || offset >= layout.total) return clampToGrid ? Math.max(0, layout.sizes.length - 1) : null;
      return indexAt(layout, offset);
    };
    const column = axis(px, frame.rowHeader, frame.frozenWidth, this._viewport.scrollLeft, this._columns);
    const row = axis(py, frame.columnHeader, frame.frozenHeight, this._viewport.scrollTop, this._rows);
    // Oltre l'ultima riga o colonna del foglio non c'è niente da prendere.
    if (!clampToGrid && ((px >= frame.rowHeader && column === null) || (py >= frame.columnHeader && row === null))) return null;
    return { row, column };
  },

  /// La cella sotto il punto `x`, `y`, a partire dall'elemento premuto. Un
  /// testo che deborda (`.spill`) sta sopra le celle vuote accanto, e il
  /// browser gli dà il puntatore anche lì: per lui vale il punto, non la
  /// cella del testo, o il clic sceglierebbe la cella sbagliata (IMP-512).
  _pressedCell(this: GridEngine, element: EventTarget | null, x: number, y: number): GridPosition | null {
    const target = element instanceof Element ? element.closest<HTMLElement>(".grid-cell") : null;
    if (!target) return null;
    // Un evento senza punto (uno sintetico, da tastiera) vale per la cella.
    if (target.classList.contains("spill") && Number.isFinite(x) && Number.isFinite(y)) {
      const hit = this._hit(x, y, false);
      if (hit && hit.row !== null && hit.column !== null) return { row: hit.row, column: hit.column };
    }
    return this._positionOf(target);
  },

  _eventPosition(this: GridEngine, event: MouseEvent): GridPosition | null {
    return this._pressedCell(event.target, event.clientX, event.clientY);
  },

  /// Il puntatore si alza (`commit`), o il browser se lo prende.
  _pointerUp(this: GridEngine, event: PointerEvent, commit: boolean): void {
    const press = this._heldPress(event);
    if (press) {
      press.up = this._pinned(event, null);
      press.commit = commit;
      return;
    }
    this._endTouch(event, commit);
    this._endResize(commit);
    if (commit) this._endDrag(true, event.ctrlKey || event.metaKey, { x: event.clientX, y: event.clientY });
    else this._endDrag(false, false);
    this._endObjectGesture(event, commit);
  },

  /// Il puntatore resta della griglia finché non si alza. Rifacendo una
  /// pressione può essersi già alzato, e il browser rifiuta: non serve più.
  _capturePointer(this: GridEngine, pointer: number): void {
    try {
      this._viewport.setPointerCapture?.(pointer);
    } catch {
      // Si è già alzato.
    }
  },

  /// Una pressione dietro una formula in prova aspetta il suo turno, con ciò
  /// che il puntatore fa dopo; se quando tocca a lei non si è ancora alzato,
  /// il gesto continua dal vivo. Falso se niente la ferma: allora il salto
  /// che aspettava è annullato.
  _holdPress(this: GridEngine, event: PointerEvent): boolean {
    if (!this._waitsFormula()) {
      this._dropLeap();
      return false;
    }
    const filter = this._filterButtonAt(event);
    // Cambia il foglio col pennello acceso, o trascinando un oggetto; i bordi
    // e il quadratino non si prendono con una cella aperta.
    const object = event.target instanceof Element && event.target.closest(".grid-object") !== null;
    const moves = (): boolean => this._paint === null && !(object && press.move);
    const press: HeldPress = { pointer: event.pointerId, down: this._pinned(event, this._under(event)), move: null, up: null, commit: false };
    const run = (): void => {
      const down = press.down();
      const leap = this._leaping;
      if (leap && this._pressTries(down)) {
        leap.next.unshift({ run, moves });
        return;
      }
      if (leap?.press === press) leap.press = null;
      if (filter === null) this._pointerDown(down);
      else if (!this._pressTaken(down)) {
        this._touchLast = false;
        this._grips = false;
        this._pressFilterButton(filter);
      }
      if (press.move) this._pointerMove(press.move());
      if (press.up) this._pointerUp(press.up(), press.commit);
    };
    this._afterLeap(run, { moves, placed: true });
    if (this._leaping) this._leaping.press = press;
    event.preventDefault();
    this._capturePointer(event.pointerId);
    this._viewport.focus({ preventScroll: true });
    return true;
  },

  /// La pressione tenuta di cui `event` è il seguito, se c'è.
  _heldPress(this: GridEngine, event: PointerEvent): HeldPress | null {
    const press = this._leaping?.press;
    return press && !press.up && press.pointer === event.pointerId ? press : null;
  },

  /// Ciò che sta sotto il punto di `event`: col puntatore catturato il
  /// browser dà l'evento alla griglia, e lo dice il punto.
  _under(this: GridEngine, event: MouseEvent): Element | null {
    if (event.target === this._viewport) return document.elementFromPoint?.(event.clientX, event.clientY) ?? null;
    return event.target instanceof Element ? event.target : null;
  },

  /// `event` da rifare più tardi, sulla cella o sull'oggetto (`under`) che
  /// c'era sotto quando si è premuto: intanto il foglio può essersi scorso o
  /// ridisegnato, e il punto segue ciò che copriva.
  _pinned<E extends MouseEvent>(this: GridEngine, event: E, under: Element | null): () => E {
    const { clientX, clientY, button, buttons, shiftKey, ctrlKey, metaKey, altKey } = event;
    const key = under?.closest<HTMLElement>(".grid-object")?.dataset.object;
    const handle = under?.closest<HTMLElement>(".grid-object-handle")?.dataset.handle;
    const position = key ? null : this._pressedCell(under, clientX, clientY);
    const place = () => {
      const box = this._viewportAt();
      return { ...box, scrollLeft: this._viewport.scrollLeft, scrollTop: this._viewport.scrollTop };
    };
    const then = place();
    const { rowHeader, columnHeader, frozenWidth, frozenHeight } = this._frame;
    // Le intestazioni e le fasce ferme non scorrono.
    const across = clientX - then.left - this._viewport.clientLeft >= rowHeader + frozenWidth;
    const down = clientY - then.top - this._viewport.clientTop >= columnHeader + frozenHeight;
    const target = (): Element => {
      if (position) {
        const cell = this._findCell(position);
        if (cell) return cell;
        const gone = document.createElement("div");
        gone.className = "grid-cell";
        gone.dataset.row = String(position.row);
        gone.dataset.column = String(position.column);
        return gone;
      }
      const object = key ? [...this._viewport.querySelectorAll<HTMLElement>(".grid-object")].find((item) => item.dataset.object === key) : null;
      const grip = object && handle ? [...object.querySelectorAll<HTMLElement>(".grid-object-handle")].find((item) => item.dataset.handle === handle) : null;
      return grip ?? object ?? this._viewport;
    };
    return () => {
      const now = place();
      const init = {
        button, buttons, shiftKey, ctrlKey, metaKey, altKey,
        clientX: clientX + now.left - then.left + (across ? then.scrollLeft - now.scrollLeft : 0),
        clientY: clientY + now.top - then.top + (down ? then.scrollTop - now.scrollTop : 0),
      };
      const again = event instanceof PointerEvent
        ? new PointerEvent(event.type, { ...init, pointerId: event.pointerId, pointerType: event.pointerType })
        : new MouseEvent(event.type, init);
      Object.defineProperty(again, "target", { value: target() });
      return again as Event as E;
    };
  },

  /// Il doppio clic: apre la cella, adatta una riga o una colonna, riempie in
  /// giù dal quadratino, scrive in una casella di testo.
  _doubleClick(this: GridEngine, event: MouseEvent): void {
    // Col dito apre il doppio tocco (`_tap`), non il doppio clic che il
    // browser ne ricava.
    if (this._filterButtonAt(event) !== null) return;
    if (this._waitsFormula()) {
      const again = this._pinned(event, this._under(event));
      if (this._afterFormula(() => this._doubleClick(again()), undefined, true, true)) return;
    }
    if (this._touchLast) return;
    // Sul bordo di un'intestazione il doppio clic adatta la misura.
    const edge = this._resizeEdge(event.clientX, event.clientY);
    if (edge) {
      const id = edge.axis === "column" ? "home.autofitColumnWidth" : "home.autofitRowHeight";
      const lines = this._resizeLines(edge);
      if (this._serves(id)) this.command(id, JSON.stringify(edge.axis === "column" ? { cols: lines } : { rows: lines }));
      return;
    }
    // Il puntatore è catturato dalla griglia dal `pointerdown`: il browser
    // dà il doppio clic a lei, e ciò che c'era sotto lo dice il punto.
    // Due clic che puntano una formula non aprono un'altra cella.
    if (this._pointing) return;
    const target = this._under(event);
    if (!target || !this._viewport.contains(target)) return;
    if (target.closest(".grid-object-text-editor")) return;
    if (this._onFillHandle(event.clientX, event.clientY)) {
      this._fillToNeighbour();
      return;
    }
    const object = target.closest<HTMLElement>(".grid-object");
    if (object) {
      if (object.dataset.object) this._beginObjectText(object.dataset.object, { x: event.clientX, y: event.clientY });
      return;
    }
    const position = this._pressedCell(target, event.clientX, event.clientY);
    if (position) this._beginEditing("cell", this._anchorOf(position), undefined, "edit", { x: event.clientX, y: event.clientY });
  },

  /// Il menu del tasto destro dietro una formula in prova si apre al suo
  /// turno: dice e fa ciò che è scelto, e la scelta non c'è ancora. Prima di
  /// chi lo apre (la shell) l'evento si ferma; al suo turno se ne dà uno
  /// uguale dove si era premuto. Se dopo si è fatto altro il menu si sarebbe
  /// già chiuso: resta la scelta. Rifiutata la formula non si apre. Così anche
  /// se è il menu a chiudere la formula aperta: la prova comincia qui.
  _holdMenu(this: GridEngine, event: MouseEvent): void {
    const { target, button, buttons, clientX, clientY } = event;
    // Con Maiuscolo il menu è quello del sistema.
    if (event.shiftKey || !(target instanceof Element)) return;
    const sheet = this._sheetBar.contains(target) ? target.closest<HTMLElement>(".xl-st[data-sheet-id]")?.dataset.sheetId : undefined;
    const inside = this._viewport.contains(target);
    // Il dito sulle celle mette le maniglie, non il menu.
    if (!sheet && (!inside || this._touch || ("pointerType" in event && event.pointerType === "touch"))) return;
    // Dal tasto Menu o da Maiusc+F10 vale la cella attiva, non il punto.
    const pointed = button === 2 && (clientX !== 0 || clientY !== 0);
    const under = this._under(event);
    if (!this._waitsFormula()) {
      const editing = this._editing;
      if (!editing || this._leaping?.inside || !this._needsTrial(editing)) return;
      if (!pointed || !under || !this._menuCloses(under, clientX, clientY)) return;
      this._confirmChecked(editing, () => this._finishEditing(true, "input", false));
    }
    const again = pointed && !sheet ? this._pinned(event, under) : null;
    event.preventDefault();
    event.stopPropagation();
    this._afterFormula(this._closed(() => {
      let on: Element = this._viewport;
      let point = { clientX, clientY };
      if (sheet) {
        const tab = [...this._sheetBar.querySelectorAll<HTMLElement>(".xl-st[data-sheet-id]")].find((one) => one.dataset.sheetId === sheet);
        if (!tab) return;
        on = tab;
      } else if (again) {
        // La cella può essere uscita dalla vista mentre la formula entrava.
        const cell = this._eventPosition(again());
        if (cell) this._ensureVisible(cell);
        const now = again();
        point = { clientX: now.clientX, clientY: now.clientY };
        if (now.target instanceof Element && now.target.isConnected) on = now.target;
      }
      if (this._leaping?.next.length) {
        if (pointed) this.pointAt(point.clientX, point.clientY);
      } else on.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button, buttons, ...point }));
    }));
  },

  /// Il tasto destro nel punto `x`, `y` della finestra, come in Excel: su un
  /// oggetto lo seleziona; sulla linguetta di un foglio lo mostra; su una
  /// cella, una riga o una colonna fuori dalla selezione la sceglie, dentro
  /// la lascia com'è. Torna su cosa si è premuto, o `null` fuori dalla griglia
  /// e dietro una formula in prova, dove il menu aspetta (`_holdMenu`).
  pointAt(this: GridEngine, x: number, y: number): "cell" | "row" | "column" | "corner" | "sheet" | "object" | null {
    if (this._destroyed || !this._workbook || this._waitsFormula()) return null;
    const element = document.elementFromPoint(x, y);
    if (!element || !this._root.contains(element)) return null;
    if (this._menuCloses(element, x, y) && this._triedFirst(() => { this.pointAt(x, y); }, { moves: true })) return null;
    const tab = this._sheetBar.contains(element) ? element.closest<HTMLElement>(".xl-st[data-sheet-id]") : null;
    if (tab) {
      const index = this._workbook.sheets.findIndex((sheet) => sheet.id === tab.dataset.sheetId);
      if (index < 0) return null;
      this._showSheetAt(index);
      return "sheet";
    }
    const key = this._objectKeyAt(element);
    // Sul testo che si scrive il menu è della sua casella, già scelta: il
    // testo entra quando il menu prende il fuoco.
    if (key && key === this._objectText?.key) return "object";
    if (key && this._objectByKey(key)) {
      this._dropLeap();
      this._closeWriting();
      this._selectObject(key);
      return "object";
    }
    if (!this._viewport.contains(element)) return null;
    const hit = this._pressedCell(element, x, y) ?? this._hit(x, y, false);
    if (!hit) return null;
    this._dropLeap();
    this._chooseForMenu(hit);
    if (hit.row === null) return hit.column === null ? "corner" : "column";
    return hit.column === null ? "row" : "cell";
  },

  /// Se il tasto destro su `element` porta altrove, e chiude la cella aperta.
  _menuCloses(this: GridEngine, element: Element, x: number, y: number): boolean {
    if (this._sheetBar.contains(element)) {
      const tab = element.closest<HTMLElement>(".xl-st[data-sheet-id]");
      return tab !== null && tab.dataset.sheetId !== this._sheet().id;
    }
    if (!this._viewport.contains(element)) return false;
    if (this._objectByKey(this._objectKeyAt(element))) return true;
    const hit = this._pressedCell(element, x, y) ?? this._hit(x, y, false);
    return hit !== null && this._menuChoice(hit) !== null;
  },

  /// La scelta del tasto destro su `hit`: resta com'è (`null`) se ci sta dentro.
  _menuChoice(this: GridEngine, hit: { readonly row: number | null; readonly column: number | null }): GridSelection | null {
    const sheet = this._sheet();
    const lastRow = Math.max(0, sheet.rows.length - 1);
    const lastColumn = Math.max(0, sheet.columns.length - 1);
    const range = normalizedSelection(this._selection);
    if (hit.row === null && hit.column === null) {
      return { anchor: { row: lastRow, column: lastColumn }, focus: { row: 0, column: 0 } };
    }
    const kind = hit.row === null ? "columns" : hit.column === null ? "rows" : "cells";
    const position = { row: hit.row ?? 0, column: hit.column ?? 0 };
    const whole = kind === "rows"
      ? range.columnStart === 0 && range.columnEnd === lastColumn
      : kind === "columns" ? range.rowStart === 0 && range.rowEnd === lastRow : true;
    const inside = whole
      && (kind === "columns" || (position.row >= range.rowStart && position.row <= range.rowEnd))
      && (kind === "rows" || (position.column >= range.columnStart && position.column <= range.columnEnd));
    if (inside) return null;
    const anchor = this._anchorOf(position);
    return kind === "cells" ? { anchor, focus: anchor } : this._dragSelection(kind, anchor, position);
  },

  _chooseForMenu(this: GridEngine, hit: { readonly row: number | null; readonly column: number | null }): void {
    if (this._selectedObject !== null) this._selectObject(null);
    const next = this._menuChoice(hit);
    if (!next) return;
    this._closeWriting();
    this._others = [];
    this._selection = next;
    this._syncFormulaBar();
    this._render();
    this._selectionChanged();
  },
};
export type PointerMethods = typeof pointerMethods;
