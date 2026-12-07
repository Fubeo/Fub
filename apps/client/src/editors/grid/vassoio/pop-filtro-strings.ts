// Testi del riquadro del filtro colonna (Piano 7 T48).
import { catalog } from "../../../i18n/strings";

const IT = {
  filterTitle: "Filtro: {col}",
  columnFallback: "colonna {col}",
  sortAscText: "Ordina dalla A alla Z",
  sortDescText: "Ordina dalla Z alla A",
  sortAscNum: "Ordina dal più piccolo al più grande",
  sortDescNum: "Ordina dal più grande al più piccolo",
  searchValues: "Cerca fra i valori",
  valuesGroup: "Valori da mostrare",
  selectAll: "(Seleziona tutto)",
  blanks: "(Vuote)",
  clearFilter: "Cancella filtro",
  done: "Fatto",
  readOnlyHint: "Disponibile solo in modifica",
} as const;

const EN: Record<keyof typeof IT, string> = {
  filterTitle: "Filter: {col}",
  columnFallback: "column {col}",
  sortAscText: "Sort A to Z",
  sortDescText: "Sort Z to A",
  sortAscNum: "Sort smallest to largest",
  sortDescNum: "Sort largest to smallest",
  searchValues: "Search values",
  valuesGroup: "Values to show",
  selectAll: "(Select all)",
  blanks: "(Blanks)",
  clearFilter: "Clear filter",
  done: "Done",
  readOnlyHint: "Available only while editing",
};

const FILTER_POP_CATALOG = catalog(IT, { en: EN });
export const filterPopText = FILTER_POP_CATALOG.t;
