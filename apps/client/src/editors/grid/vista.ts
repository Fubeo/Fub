// La vista che i controlli della barra dei fogli leggono dal motore: lo stile
// della cella attiva, la vista del foglio, la tabella della cella, l'oggetto
// scelto, i colori del tema. La leggono il nastro (`ribbon/ribbon.ts`) e il
// vassoio (`vassoio/vassoio.ts`), con lo stesso codice.
import { readResult } from "./dialogs/result";
import type { GridTable } from "../../host/contract";
import { themeColors } from "./ribbon/palette";
import type { RibbonEngine } from "./ribbon/ribbon";
import type { RibbonView } from "./ribbon/tabs";

/// La tabella che contiene la cella attiva.
export function tableAt(tables: readonly GridTable[], at: { readonly row: number; readonly column: number }): GridTable | null {
  return (
    tables.find(
      (table) => at.row >= table.row && at.row < table.row + table.rows && at.column >= table.column && at.column < table.column + table.columns,
    ) ?? null
  );
}

/// La vista di adesso, letta dal motore.
export function readView(engine: RibbonEngine): RibbonView {
  const book = engine.book();
  return {
    style: engine.activeStyle(),
    sheet: engine.sheetView(),
    book,
    table: tableAt(engine.tables(), engine.selection().focus),
    object: engine.selectedObject(),
    theme: themeColors(book?.theme_colors),
    hidden: engine.hiddenSheets(),
    get viewport() {
      return engine.viewportSize();
    },
    query: async (id, params) => readResult(await engine.query(id, JSON.stringify(params))),
  };
}
