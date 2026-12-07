// Stato del filtro automatico del foglio e sue letture (`fub.filterState`, Piano 7 T48).
// Rilegge solo all'apertura, al cambio di foglio e dopo comandi che cambiano filtro,
// righe o celle; mai a ogni tasto. Le risposte vecchie fuori ordine vengono scartate.

export interface FilterRowsInfo {
  readonly shown: number;
  readonly total: number;
}

export interface FilterValueItem {
  readonly text: string;
  readonly shown: boolean;
  readonly count?: number;
}

export interface FilterBlanksInfo {
  readonly shown: boolean;
  readonly count: number;
}

export interface FilterColumnDetail {
  readonly header: string;
  readonly numeric: boolean;
  readonly values: readonly FilterValueItem[];
  readonly blanks?: FilterBlanksInfo;
}

export interface FilterBounds {
  readonly r1: number;
  readonly c1: number;
  readonly r2: number;
  readonly c2: number;
}

export interface FilterStateSummary {
  readonly range: string | null;
  readonly bounds: FilterBounds | null;
  readonly active: readonly string[];
  readonly rows: FilterRowsInfo | null;
}

export interface FilterStateResponse {
  readonly range: string | null;
  readonly active: readonly string[];
  readonly rows: FilterRowsInfo | null;
  readonly column?: FilterColumnDetail;
}

export interface FilterStateStore {
  snapshot(): FilterStateSummary;
  refresh(): Promise<FilterStateSummary | null>;
  readColumn(column: string): Promise<FilterColumnDetail | null>;
  isColumnFiltered(column: string): boolean;
  containsCell(row: number, col: number): boolean;
  onChange(listener: (state: FilterStateSummary) => void): () => void;
  reset(): void;
}

const EMPTY_SUMMARY: FilterStateSummary = {
  range: null,
  bounds: null,
  active: [],
  rows: null,
};

export function lettersToColIndex(letters: string): number {
  const s = letters.trim().toUpperCase();
  if (!/^[A-Z]{1,3}$/.test(s)) return -1;
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    n = n * 26 + (s.charCodeAt(i) - 64);
  }
  return n - 1;
}

export function colIndexToLetters(col: number): string {
  if (col < 0) return "";
  let n = col + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/// Converte un rettangolo A1 (`"A1:E40"`) in coordinate 0-based.
export function parseFilterRange(range: string | null): FilterBounds | null {
  if (!range) return null;
  const m = /^\$?([A-Za-z]{1,3})\$?(\d+)(?::\$?([A-Za-z]{1,3})\$?(\d+))?$/.exec(range.trim());
  if (!m) return null;
  const c1 = lettersToColIndex(m[1]!);
  const r1 = Number.parseInt(m[2]!, 10) - 1;
  const c2 = m[3] ? lettersToColIndex(m[3]) : c1;
  const r2 = m[4] ? Number.parseInt(m[4], 10) - 1 : r1;
  if (c1 < 0 || r1 < 0 || c2 < c1 || r2 < r1) return null;
  return { r1, c1, r2, c2 };
}

const REFRESH_PREFIXES = [
  "data.filter",
  "data.sort",
  "data.removeDuplicates",
  "row.",
  "rows.",
  "col.",
  "cols.",
  "sheet.",
  "range.clear",
] as const;

const REFRESH_EXACT = new Set([
  "edit.undo",
  "edit.redo",
  "range.setValues",
  "range.delete",
  "range.insert",
  "fub.pasteFrom",
]);

/// Vero se il comando può cambiare stato del filtro, righe nascoste o valori nel rettangolo.
export function shouldRefreshFilterAfterCommand(commandId: string): boolean {
  if (REFRESH_EXACT.has(commandId)) return true;
  return REFRESH_PREFIXES.some((prefix) => commandId.startsWith(prefix));
}

export function createFilterStateStore(deps: {
  readonly readState: (column?: string) => Promise<FilterStateResponse>;
}): FilterStateStore {
  let state: FilterStateSummary = EMPTY_SUMMARY;
  let refreshGen = 0;
  let colGen = 0;
  const listeners = new Set<(next: FilterStateSummary) => void>();

  const emit = () => {
    for (const fn of listeners) fn(state);
  };

  const applySummary = (res: FilterStateResponse): FilterStateSummary => {
    const next: FilterStateSummary = {
      range: res.range ?? null,
      bounds: parseFilterRange(res.range ?? null),
      active: Array.isArray(res.active) ? [...res.active] : [],
      rows: res.rows ? { shown: res.rows.shown, total: res.rows.total } : null,
    };
    state = next;
    emit();
    return next;
  };

  return {
    snapshot: () => state,

    async refresh(): Promise<FilterStateSummary | null> {
      const gen = ++refreshGen;
      const res = await deps.readState();
      if (gen !== refreshGen) return null;
      return applySummary(res);
    },

    async readColumn(column: string): Promise<FilterColumnDetail | null> {
      const gen = ++colGen;
      const res = await deps.readState(column);
      if (gen !== colGen) return null;
      applySummary(res);
      return res.column ?? null;
    },

    isColumnFiltered(column: string): boolean {
      const target = column.trim().toUpperCase();
      return state.active.some((c) => c.toUpperCase() === target);
    },

    containsCell(row: number, col: number): boolean {
      const b = state.bounds;
      if (!b) return false;
      return row >= b.r1 && row <= b.r2 && col >= b.c1 && col <= b.c2;
    },

    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    reset() {
      refreshGen += 1;
      colGen += 1;
      state = EMPTY_SUMMARY;
      emit();
    },
  };
}
