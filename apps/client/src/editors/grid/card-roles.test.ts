// @vitest-environment happy-dom
// I ruoli delle celle della scheda di foglio: vengono solo dai dati della
// finestra (tabelle del file, valore, contenuto), mai da un'ipotesi.
import { describe, expect, it } from "vitest";
import type { GridBytesCell, GridTable, GridValue } from "../../host/contract";
import { cellRoles, markCell } from "./card-roles";

function cell(input: string, value: GridValue, stale = false): GridBytesCell {
  return {
    key: { sheet: "s1", row: "r", column: "c" },
    input,
    style: 0,
    value,
    display: input,
    lock: null,
    stale,
    conflict: false,
    data_bar: null,
    icon: null,
    comment: null,
    link: null,
  };
}

const TABLE: GridTable = {
  name: "Spese",
  row: 2,
  column: 1,
  rows: 4,
  columns: 3,
  header_row: true,
  totals_row: true,
  banded_rows: false,
  banded_columns: false,
  first_column: false,
  last_column: false,
  filter_button: false,
  style: "",
};

describe("cellRoles", () => {
  it("dà intestazione e totale solo dentro una tabella del file che li dichiara", () => {
    const text = cell("Voce", { kind: "text", value: "Voce" });
    expect(cellRoles(text, [TABLE], { row: 2, column: 1 })).toEqual(["header"]);
    expect(cellRoles(text, [TABLE], { row: 5, column: 3 })).toEqual(["total"]);
    expect(cellRoles(text, [TABLE], { row: 3, column: 2 })).toEqual([]);
    // Fuori dalla tabella, e senza tabelle, la prima riga non è un'intestazione.
    expect(cellRoles(text, [TABLE], { row: 2, column: 4 })).toEqual([]);
    expect(cellRoles(text, [], { row: 0, column: 0 })).toEqual([]);
    const plain = { ...TABLE, header_row: false, totals_row: false };
    expect(cellRoles(text, [plain], { row: 2, column: 1 })).toEqual([]);
    expect(cellRoles(text, [plain], { row: 5, column: 1 })).toEqual([]);
  });

  it("segna la riga sopra i totali, anche quando è l'intestazione", () => {
    const text = cell("Voce", { kind: "text", value: "Voce" });
    expect(cellRoles(text, [TABLE], { row: 4, column: 2 })).toEqual(["above-total"]);
    expect(cellRoles(text, [TABLE], { row: 4, column: 4 })).toEqual([]);
    expect(cellRoles(text, [{ ...TABLE, totals_row: false }], { row: 4, column: 2 })).toEqual([]);
    expect(cellRoles(text, [{ ...TABLE, rows: 2 }], { row: 2, column: 1 })).toEqual(["header", "above-total"]);
  });

  it("riconosce numero, formula ed errore dal valore e dal contenuto", () => {
    const at = { row: 0, column: 0 };
    expect(cellRoles(cell("800", { kind: "number", value: 800 }), [], at)).toEqual(["number"]);
    expect(cellRoles(cell("=SUM(B2:B3)", { kind: "number", value: 680 }), [], at)).toEqual(["number", "formula"]);
    expect(cellRoles(cell("=B3/B4", { kind: "error", value: "#DIV/0!" }), [], at)).toEqual(["formula", "error"]);
    expect(cellRoles(cell("#N/A", { kind: "error", value: "#N/A" }), [], at)).toEqual(["error"]);
    expect(cellRoles(cell("=A1&\"!\"", { kind: "text", value: "x!" }), [], at)).toEqual(["formula"]);
    expect(cellRoles(undefined, [], at)).toEqual([]);
  });

  it("non dà il ruolo di numero a un'intestazione, e tiene il totale col numero", () => {
    expect(cellRoles(cell("2026", { kind: "number", value: 2026 }), [TABLE], { row: 2, column: 2 })).toEqual(["header"]);
    expect(cellRoles(cell("=SUM(C3:C5)", { kind: "number", value: 9 }), [TABLE], { row: 5, column: 2 }))
      .toEqual(["total", "number", "formula"]);
  });
});

describe("markCell", () => {
  it("scrive le classi dei ruoli e il segno del valore non ricalcolato", () => {
    const element = document.createElement("div");
    markCell(element, cell("=B3/B4", { kind: "error", value: "#DIV/0!" }, true), [], { row: 0, column: 0 });
    expect([...element.classList]).toEqual(["cell-formula", "cell-error", "stale"]);
    expect(element.title).not.toBe("");
  });
});
