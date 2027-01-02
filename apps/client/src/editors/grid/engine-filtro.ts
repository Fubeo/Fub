// Il motore della griglia: il filtro automatico nelle intestazioni delle
// colonne. Metodi della classe `GridEngine`, montati sul suo prototipo da
// `engine.ts` (`editors/core/mix-methods.ts`).
//
// Porting di `xlPaintFilter` (`PLAN-ui/src/xlsx.js` 180-187): il simulatore
// dipinge il pulsante sulla tela, qui è un `button` dentro la cella
// d'intestazione, così segue da sé lo zoom, il blocco dei riquadri, le
// colonne nascoste e le unioni. Le celle si rifanno copiando l'HTML
// (`_refillCell`): il pulsante non ha ascoltatori suoi, lo sente il riquadro
// (`_pointerDown`), e ciò che mostra sta nella firma della cella.

import { catalog, t } from "../../i18n/strings";
import { colIndexToLetters, createFilterStateStore, lettersToColIndex, type FilterColumnDetail, type FilterStateResponse, type FilterStateStore } from "./filtro";
import { FILTER_STATE, parseJson } from "./engine-parts";
import type { GridPosition } from "./model";
import { perche } from "./motivi";
import type { GridEngine } from "./engine";

const SVG_NS = "http://www.w3.org/2000/svg";
/// Il lato del pulsante e quanto sta staccato dal bordo destro, al 100%.
const BUTTON_SIZE = 14;
const BUTTON_GAP = 4;
/// Quanto dell'intestazione, dal bordo destro, vale il pulsante: la zona
/// `filter` di `xlHit` (`PLAN-ui/src/xlsx-edit.js` 255).
const BUTTON_ZONE = 21;

const IT = {
  colFilter: "Filtro della colonna {col}",
  colFilterNamed: "Filtro della colonna {col} ({header})",
} as const;

const EN: Record<keyof typeof IT, string> = {
  colFilter: "Filter column {col}",
  colFilterNamed: "Filter column {col} ({header})",
};

const text = catalog(IT, { en: EN }).t;

/// Un pulsante premuto: la colonna da mostrare, e dove sta la sua intestazione.
export interface ColumnFilterRequest {
  /// La lettera della colonna.
  readonly column: string;
  /// L'intestazione nella finestra del browser, al momento della richiesta.
  readonly at: DOMRect;
}

/// Ciò che `data.filterBy` vuole, oltre alla colonna.
export type ColumnFilter = { readonly clear: true } | { readonly values: readonly string[]; readonly blanks: boolean };

/// Lo stato del filtro che la griglia tiene per il foglio mostrato.
export interface FilterTracking {
  readonly store: FilterStateStore;
  /// Il foglio dell'ultima lettura.
  sheet: string | null;
  /// La colonna col riquadro aperto.
  open: string | null;
  /// La colonna appena filtrata, finché le righe nuove non sono arrivate.
  /// `params` dice di quale comando è, se ne parte un altro prima.
  hiding: { readonly column: number; readonly params: string } | null;
  /// La colonna col riquadro chiuso dalla pressione in corso: premere di
  /// nuovo il suo pulsante lo chiude e basta.
  shut: string | null;
  /// Finita la pressione in corso, `shut` si dimentica.
  shutTimer?: ReturnType<typeof setTimeout>;
}

/// Il pulsante del filtro premuto: la sua colonna, e se la pressione ha
/// appena chiuso il suo riquadro.
export interface FilterPress {
  readonly column: number;
  readonly shut: boolean;
}

/// I segni di `xlPaintFilter`: tre righe che si stringono se la colonna è
/// filtrata, la punta in giù se no.
function filterSign(active: boolean): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 14 14");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", active ? "M 3.5 4.6 H 10.5 M 5 7 H 9 M 6.3 9.4 H 7.7" : "M 4.2 5.8 L 7 8.8 L 9.8 5.8");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.4");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  return svg;
}

export const filtroMethods = {
  /// Rilegge lo stato del filtro del foglio mostrato: dopo l'apertura, al
  /// cambio di foglio e dopo ogni modifica confermata. Chi non mostra il
  /// filtro (la scheda della lavagna) non lo legge mai.
  _refreshFilter(this: GridEngine): void {
    if (this._destroyed || !this._options.onColumnFilter || !this._workbook || !this._serves(FILTER_STATE)) return;
    const sheet = this._sheet().id;
    const tracking = (this._filter ??= this._trackFilter());
    if (tracking.sheet !== sheet) {
      tracking.sheet = sheet;
      tracking.open = null;
      tracking.hiding = null;
      if (tracking.store.snapshot().bounds) tracking.store.reset();
    }
    void tracking.store.refresh();
  },

  /// Il filtro del foglio mostrato: `null` finché ciò che si è letto è di un
  /// altro foglio.
  _shownFilter(this: GridEngine): FilterTracking | null {
    return this._filter && this._filter.sheet === this._sheet().id ? this._filter : null;
  },

  _trackFilter(this: GridEngine): FilterTracking {
    const store = createFilterStateStore({
      readState: async (column) => {
        const read = await this.query(FILTER_STATE, column === undefined ? "{}" : JSON.stringify({ column }));
        return parseJson(read) as FilterStateResponse | null;
      },
    });
    this._life.add(store.onChange(() => {
      if (this._destroyed) return;
      this._redrawFilter();
      this._options.onFilter?.();
    }));
    const tracking: FilterTracking = { store, sheet: null, open: null, hiding: null, shut: null };
    this._life.add(() => clearTimeout(tracking.shutTimer));
    return tracking;
  },

  _redrawFilter(this: GridEngine): void {
    this._rowsBehind = true;
    this._scheduleRender();
  },

  /// Che pulsante ha la cella in `position`: niente fuori dalle intestazioni
  /// del filtro, o come si mostra.
  _filterButton(this: GridEngine, position: GridPosition): "" | "off" | "on" | "off open" | "on open" {
    const tracking = this._shownFilter();
    const bounds = tracking?.store.snapshot().bounds;
    if (!tracking || !bounds) return "";
    if (position.row !== bounds.r1 || position.column < bounds.c1 || position.column > bounds.c2) return "";
    const column = colIndexToLetters(position.column);
    const state = tracking.store.isColumnFiltered(column) ? "on" : "off";
    return tracking.open === column ? `${state} open` : state;
  },

  /// Mette il pulsante `state` nella cella d'intestazione `cell`, che lascia
  /// al suo testo il posto che resta.
  _appendFilterButton(this: GridEngine, cell: HTMLElement, position: GridPosition, state: string, header: string): void {
    const on = state.startsWith("on");
    const column = colIndexToLetters(position.column);
    const zoom = this._frame.zoom;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "grid-filter-button";
    button.dataset.column = column;
    // Si arriva con Alt+freccia giù dall'intestazione: la griglia è una
    // fermata sola di Tab.
    button.tabIndex = -1;
    button.toggleAttribute("data-on", on);
    button.setAttribute("aria-haspopup", "dialog");
    button.setAttribute("aria-expanded", String(state.endsWith("open")));
    const name = header.trim();
    button.setAttribute("aria-label", name ? text("colFilterNamed", { col: column, header: name }) : text("colFilter", { col: column }));
    button.style.right = `${BUTTON_GAP * zoom}px`;
    button.style.width = `${BUTTON_SIZE * zoom}px`;
    button.style.height = `${BUTTON_SIZE * zoom}px`;
    button.style.borderRadius = `${BUTTON_GAP * zoom}px`;
    button.append(filterSign(on));
    cell.style.paddingInlineEnd = `calc(0.45rem + ${(BUTTON_SIZE + 1) * zoom}px)`;
    cell.append(button);
  },

  /// Il pulsante del filtro sotto un evento del puntatore.
  _filterButtonAt(this: GridEngine, event: PointerEvent | MouseEvent): FilterPress | null {
    const target = event.target instanceof Element ? event.target : null;
    let button = target?.closest<HTMLElement>(".grid-filter-button") ?? null;
    if (!button) {
      const cell = target?.closest<HTMLElement>(".grid-cell");
      const inside = cell?.querySelector<HTMLElement>(":scope > .grid-filter-button");
      const box = cell && inside ? cell.getBoundingClientRect() : null;
      if (box && box.width > 0 && event.clientX >= box.right - BUTTON_ZONE * this._frame.zoom) button = inside ?? null;
    }
    const letters = button?.dataset.column;
    const column = letters ? lettersToColIndex(letters) : -1;
    return column < 0 ? null : { column, shut: this._filter?.shut === letters };
  },

  /// Un pulsante premuto: sceglie l'intestazione e apre il suo riquadro, o
  /// lo lascia chiuso se era già aperto.
  _pressFilterButton(this: GridEngine, press: FilterPress): void {
    const bounds = this._shownFilter()?.store.snapshot().bounds;
    if (!bounds) return;
    if (this._selectedObject !== null) this._selectObject(null);
    this._others = [];
    this._lastTap = null;
    this._select({ row: bounds.r1, column: press.column }, false);
    this._viewport.focus({ preventScroll: true });
    if (!press.shut) this._openFilter(press.column);
  },

  _openFilter(this: GridEngine, column: number): boolean {
    const tracking = this._shownFilter();
    const bounds = tracking?.store.snapshot().bounds;
    if (!tracking || !bounds || !this._options.onColumnFilter) return false;
    const at = { row: bounds.r1, column };
    const box = this._rangeBox({ rowStart: at.row, rowEnd: at.row, columnStart: column, columnEnd: column });
    if (!box) return false;
    const view = this._viewport.getBoundingClientRect();
    // Un'intestazione scorsa via lascia il riquadro al bordo del foglio.
    const left = box.left - (column < this._frame.frozenColumns ? 0 : this._viewport.scrollLeft);
    const top = box.top - (at.row < this._frame.frozenRows ? 0 : this._viewport.scrollTop);
    const inside = (value: number, size: number) => Math.min(Math.max(value, 0), Math.max(0, size));
    tracking.open = colIndexToLetters(column);
    this._redrawFilter();
    this._options.onColumnFilter({
      column: tracking.open,
      at: new DOMRect(view.left + inside(left, view.width - box.width), view.top + inside(top, view.height - box.height), box.width, box.height),
    });
    return true;
  },

  /// Alt+freccia giù sull'intestazione di una colonna filtrabile.
  _keyOpensFilter(this: GridEngine): boolean {
    const active = this._active();
    return this._filterButton(active) !== "" && this._openFilter(active.column);
  },

  /// Apre il riquadro della colonna della cella attiva, se sta nel filtro.
  openActiveFilter(this: GridEngine): boolean {
    if (this._afterLeap(this._closed(() => { this.openActiveFilter(); }), { moves: true })) return true;
    const active = this._active();
    if (!this._shownFilter()?.store.containsCell(active.row, active.column)) return false;
    if (this._triedFirst(() => { this.openActiveFilter(); }, { moves: true })) return true;
    this._closeWriting();
    return this._openFilter(active.column);
  },

  /// Il riquadro della colonna `column` si è chiuso.
  columnFilterClosed(this: GridEngine, column: string): void {
    if (this._destroyed || this._filter?.open !== column) return;
    const tracking = this._filter;
    tracking.open = null;
    // Chi preme fuori chiude il riquadro prima che la pressione arrivi alla
    // griglia, nello stesso evento.
    tracking.shut = column;
    clearTimeout(tracking.shutTimer);
    tracking.shutTimer = setTimeout(() => {
      tracking.shut = null;
    }, 0);
    this._redrawFilter();
  },

  /// Vero se il foglio mostrato ha il filtro automatico.
  filtering(this: GridEngine): boolean {
    return Boolean(this._shownFilter()?.store.snapshot().bounds);
  },

  /// Quante righe del filtro si vedono, se una colonna ne nasconde.
  filteredRows(this: GridEngine): { readonly shown: number; readonly total: number } | null {
    const state = this._shownFilter()?.store.snapshot();
    return state?.rows && state.active.length > 0 && state.rows.shown < state.rows.total ? state.rows : null;
  },

  /// I valori della colonna `column` e se ha un criterio, per il suo riquadro.
  async readColumnFilter(this: GridEngine, column: string): Promise<{ readonly detail: FilterColumnDetail; readonly filtered: boolean } | null> {
    const store = this._shownFilter()?.store;
    const detail = await store?.readColumn(column);
    return store && detail && !this._destroyed ? { detail, filtered: store.isColumnFiltered(column) } : null;
  },

  /// Filtra la colonna `column`. Se le righe nascoste portano via la cella
  /// attiva, la selezione va sulla sua intestazione (`_selectFilteredHeader`).
  filterColumn(this: GridEngine, column: string, filter: ColumnFilter): void {
    const tracking = this._filter;
    const params = JSON.stringify({ column, ...filter });
    if (tracking) tracking.hiding = { column: lettersToColIndex(column), params };
    void this.run("data.filterBy", params).then((run) => {
      // Preso, si aspettano le righe rilette (`_filterRead`): solo allora si sa
      // se la cella attiva è fra quelle nascoste.
      if (!run.ok) this._filterRead(params);
      if (!run.ok && run.error && !this._destroyed) this._refuse(t("grid.workbook.command_failed", { error: perche(run) ?? run.error }));
    });
  },

  /// Le righe del filtro dato con `params` sono arrivate, o non è cambiato
  /// niente. Un filtro dato dopo aspetta ancora le sue.
  _filterRead(this: GridEngine, params: string): void {
    if (this._filter?.hiding?.params === params) this._filter.hiding = null;
  },

  /// La cella attiva che il filtro ha appena nascosto passa sull'intestazione
  /// della colonna filtrata, come nel simulatore (`xlRowOK`).
  _selectFilteredHeader(this: GridEngine): void {
    const tracking = this._filter;
    const column = tracking?.hiding?.column;
    const bounds = tracking?.store.snapshot().bounds;
    if (tracking == null || column == null || !bounds || tracking.sheet !== this._sheet().id) return;
    if (this._rows.sizes[this._active().row] !== 0) return;
    const header = { row: bounds.r1, column };
    this._others = [];
    this._selection = { anchor: header, focus: header };
    tracking.hiding = null;
  },
};
export type FiltroMethods = typeof filtroMethods;
