// Riquadro «Proprietà del file» del margine (Piano 7 T46, portato da `PLAN-ui/src/xlsx-side.js` 45–47).

import { createKvRow } from "./cella";
import { gridSideText } from "./strings";

export interface GridPropertiesData {
  readonly sheets: readonly string[];
  readonly activeSheet: string;
  readonly usedArea: string;
  readonly filledCells: number;
  readonly formulas: number;
  readonly comments: number;
  readonly tables: number;
  readonly folder: string;
}

export function renderPropertiesPanel(container: HTMLElement, data: GridPropertiesData): void {
  const doc = container.ownerDocument;
  container.textContent = "";
  const rows: readonly [string, string][] = [
    [gridSideText("sheets"), data.sheets.join(", ")],
    [gridSideText("activeSheet"), data.activeSheet],
    [gridSideText("usedArea"), data.usedArea || "—"],
    [gridSideText("filledCells"), String(data.filledCells)],
    [gridSideText("formulas"), String(data.formulas)],
    [gridSideText("comments"), String(data.comments)],
    [gridSideText("tables"), String(data.tables)],
    [gridSideText("folder"), data.folder],
  ];
  for (const [label, value] of rows) {
    container.append(createKvRow(doc, label, value));
  }
}
