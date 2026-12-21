// Miniatura 18×5 del foglio di calcolo per il commutatore (Piano 7 T45, portata
// da `xlsxThumb` in `PLAN-ui/src/xlsx-edit.js` 457–465).
// Apre una sola finestra 18×5 in sola lettura, chiude sempre la sessione in
// `finally`, limita a 2 lavori concorrenti e memorizza le ultime 32 miniature
// per `(path, revision)`.

import type { GridBytesCell, GridBytesWindow, GridMerge, GridTable } from "../../host/contract";
import { onWhite, tableLook, themeColors } from "./comandi/palette";
import { openReadOnlyGrid, type ReadOnlyGridPort } from "./sola-lettura";
import { gridThumbText } from "./thumb-strings";
import { validateBytesWindow } from "./workbook";

export interface GridThumbResult {
  readonly element: HTMLElement;
  readonly info: string;
}

const THUMB_ROWS = 18;
const THUMB_COLS = 5;
const DEFAULT_COL_WIDTH = 96;
const COL_SCALE = 0.44;
const MAX_CACHE_ENTRIES = 32;
const MAX_CONCURRENT = 2;

interface CacheEntry {
  readonly revision: string;
  readonly info: string;
  readonly template: HTMLElement;
}

const cache = new Map<string, CacheEntry>();
let activeCount = 0;
const waitQueue: (() => void)[] = [];

export function clearGridThumbCache(): void {
  cache.clear();
}

function acquireSlot(): Promise<void> {
  if (activeCount < MAX_CONCURRENT) {
    activeCount += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    waitQueue.push(() => {
      activeCount += 1;
      resolve();
    });
  });
}

function releaseSlot(): void {
  activeCount = Math.max(0, activeCount - 1);
  const next = waitQueue.shift();
  if (next) next();
}

function cacheGet(path: string, revision: string): GridThumbResult | null {
  const hit = cache.get(path);
  if (!hit || hit.revision !== revision) return null;
  // Rinnova posizione LRU
  cache.delete(path);
  cache.set(path, hit);
  return {
    element: hit.template.cloneNode(true) as HTMLElement,
    info: hit.info,
  };
}

function cacheSet(path: string, entry: CacheEntry): void {
  cache.delete(path);
  cache.set(path, entry);
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
    else break;
  }
}

function isHiddenByMerge(merges: readonly GridMerge[], row: number, col: number): boolean {
  for (const m of merges) {
    if (
      row >= m.row &&
      row < m.row + m.rows &&
      col >= m.column &&
      col < m.column + m.columns &&
      (row !== m.row || col !== m.column)
    ) {
      return true;
    }
  }
  return false;
}

/// La tabella che ha in `row`, `col` una cella dell'intestazione.
function tableHeaderAt(tables: readonly GridTable[], row: number, col: number): GridTable | null {
  for (const tb of tables) {
    if (tb.header_row && row === tb.row && col >= tb.column && col < tb.column + tb.columns) {
      return tb;
    }
  }
  return null;
}

/// Il fondo dell'intestazione: il colore dello stile della tabella al 16% sul
/// bianco, come `xlMix` del simulatore. `null` per una tabella senza stile.
function headerTint(table: GridTable, theme: readonly string[]): string | null {
  if (table.style === "") return null;
  const look = tableLook(table.style, theme);
  const color = look.headerFill ?? look.line;
  return color === null ? null : onWhite(color, 0.16);
}

function naturalAlign(cell: GridBytesCell | undefined): "left" | "right" | "center" {
  if (!cell) return "left";
  if (cell.value.kind === "number") return "right";
  if (cell.value.kind === "boolean" || cell.value.kind === "error") return "center";
  return "left";
}

function buildThumbDom(doc: Document, win: GridBytesWindow, theme: readonly string[]): HTMLElement {
  const wrap = doc.createElement("div");
  wrap.className = "xl-th";
  const table = doc.createElement("table");
  const colgroup = doc.createElement("colgroup");

  const rowIndexById = new Map<string, number>();
  for (const r of win.rows) rowIndexById.set(r.id, r.index);
  const colIndexById = new Map<string, number>();
  const colWidthByIndex = new Map<number, number>();
  for (const c of win.columns) {
    colIndexById.set(c.id, c.index);
    if (typeof c.width === "number" && c.width > 0) {
      colWidthByIndex.set(c.index, c.width);
    }
  }

  // Le righe e le colonne nascoste non si vedono nel foglio, e nemmeno qui.
  const hiddenRows = new Set(win.rows.filter((row) => row.hidden).map((row) => row.index));
  const hiddenCols = new Set(win.columns.filter((column) => column.hidden).map((column) => column.index));

  for (let c = 0; c < THUMB_COLS; c++) {
    if (hiddenCols.has(c)) continue;
    const col = doc.createElement("col");
    const widthPx = Math.round((colWidthByIndex.get(c) ?? DEFAULT_COL_WIDTH) * COL_SCALE);
    col.style.width = `${widthPx}px`;
    colgroup.append(col);
  }
  table.append(colgroup);

  const cellMap = new Map<string, GridBytesCell>();
  for (const cell of win.cells) {
    const r = rowIndexById.get(cell.key.row);
    const c = colIndexById.get(cell.key.column);
    if (r !== undefined && c !== undefined) {
      cellMap.set(`${r}:${c}`, cell);
    }
  }

  const tbody = doc.createElement("tbody");
  for (let r = 0; r < THUMB_ROWS; r++) {
    if (hiddenRows.has(r)) continue;
    const tr = doc.createElement("tr");
    for (let c = 0; c < THUMB_COLS; c++) {
      if (hiddenCols.has(c)) continue;
      const td = doc.createElement("td");
      if (!isHiddenByMerge(win.merges, r, c)) {
        const cell = cellMap.get(`${r}:${c}`);
        const style = cell ? win.styles[cell.style] : undefined;
        const align =
          style?.horizontal === "end"
            ? "right"
            : style?.horizontal === "center"
              ? "center"
              : style?.horizontal === "start"
                ? "left"
                : naturalAlign(cell);
        td.style.textAlign = align;
        const header = tableHeaderAt(win.tables, r, c);
        if (style?.bold || header) td.style.fontWeight = "600";
        const tint = header ? headerTint(header, theme) : null;
        if (tint) {
          td.style.background = tint;
          td.style.color = "#1d1d1b";
        }
        td.textContent = cell?.display ?? "";
      }
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(tbody);
  wrap.append(table);
  return wrap;
}

export async function gridThumb(
  path: string,
  port: ReadOnlyGridPort,
  signal?: AbortSignal,
  doc: Document = document,
): Promise<GridThumbResult | null> {
  if (signal?.aborted) return null;

  await acquireSlot();
  try {
    if (signal?.aborted) return null;

    let opened: Awaited<ReturnType<typeof openReadOnlyGrid>>;
    try {
      opened = await openReadOnlyGrid(port, path);
    } catch {
      return null;
    }
    if (opened === null) return null;

    const { surface, session } = opened;
    try {
      if (signal?.aborted) return null;

      const cached = cacheGet(path, session.revision);
      if (cached) return cached;

      const win = await port.host.gridBytesWindow(surface, session.instance, {
        revision: session.revision,
        sheet: session.active,
        row_start: 0,
        row_count: THUMB_ROWS,
        column_start: 0,
        column_count: THUMB_COLS,
        known_media: [],
      });
      validateBytesWindow(win, session);
      if (signal?.aborted) return null;

      const sheetCount = session.sheets.length;
      const info =
        sheetCount === 1
          ? gridThumbText("sheetOne")
          : gridThumbText("sheetOther", { n: sheetCount });

      const template = buildThumbDom(doc, win, themeColors(session.book?.theme_colors));
      cacheSet(path, { revision: session.revision, info, template });

      return {
        element: template.cloneNode(true) as HTMLElement,
        info,
      };
    } catch {
      return null;
    } finally {
      void port.host.closeGridBytes(surface, session.instance).catch(() => {});
    }
  } finally {
    releaseSlot();
  }
}
