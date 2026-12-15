// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { renderCellPanel, type CellTraceLink } from "./cella";
import { renderCommentsPanel, type GridCommentItem } from "./commenti";
import { renderPropertiesPanel } from "./proprieta";
import { cellSideData, folderOf, rangeLabelText, sheetComments } from "./pannelli";

describe("editors/grid/riquadri", () => {
  it("rende Cella (singola con formula colorata, Legge da / Usata da max 12 e intervallo)", () => {
    const host = document.createElement("div");
    const onGo = vi.fn();
    const onOpenComment = vi.fn();

    const precedents: CellTraceLink[] = Array.from({ length: 15 }, (_, i) => ({
      sheetId: "s1",
      label: `A${i + 1}`,
      range: `A${i + 1}`,
      preview: String(i + 1),
    }));

    renderCellPanel(
      host,
      {
        kind: "single",
        sheetName: "Budget",
        cellRef: "B7",
        display: "120,00 €",
        valueKind: "number",
        formatLabel: "Valuta",
        formula: "=SUM(A1:A5)+B2",
        formulaRefs: [
          { start: 4, end: 9, colorIndex: 0 },
          { start: 11, end: 13, colorIndex: 1 },
        ],
        stale: true,
        comment: { author: "Anna", repliesCount: 2 },
        precedents,
        precedentsTotal: 15,
        dependents: [{ sheetId: "s1", label: "C7", range: "C7", preview: "240" }],
      },
      { onGo, onOpenComment },
    );

    expect(host.querySelectorAll(".xl-sf code span.xl-r0")).toHaveLength(1);
    expect(host.querySelectorAll(".xl-sf code span.xl-r1")).toHaveLength(1);
    expect(host.querySelector(".xl-sf small")).not.toBeNull();
    expect(host.querySelector(".xl-sf code")!.textContent).toBe("=SUM(A1:A5)+B2");
    // Le righe nome e valore non si premono; i titoli dicono quanti sono in tutto.
    expect(host.querySelectorAll(".tree-row.quiet.xl-kv")).toHaveLength(4);
    expect(Array.from(host.querySelectorAll(".sub"), (sub) => sub.textContent)).toEqual(["Legge da 15", "Usata da 1"]);

    // 1 riga commento + max 12 precedents + 1 dependent = 14 righe .xl-go
    const links = Array.from(host.querySelectorAll<HTMLDivElement>(".tree-row.xl-go"));
    expect(links).toHaveLength(14);
    links[0]!.click();
    expect(onOpenComment).toHaveBeenCalledTimes(1);

    // Navigazione da tastiera (Enter) sul primo precedente
    links[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onGo).toHaveBeenCalledWith(precedents[0]);

    // Modalità intervallo
    renderCellPanel(
      host,
      {
        kind: "range",
        rangeLabel: "B2:D9",
        filledCount: 12,
        stats: { sum: "100", average: "25", min: "10", max: "40", numbers: 4 },
      },
      { onGo },
    );
    expect(host.querySelectorAll(".xl-kv")).toHaveLength(7);
  });

  it("rende Commenti (vuoto, aria-current, clic, elimina, sola lettura) e Proprietà", () => {
    const host = document.createElement("div");
    const onSelect = vi.fn();
    const onDelete = vi.fn();

    renderCommentsPanel(host, {
      items: [],
      activeCell: "A1",
      onSelect,
      onDelete,
    });
    expect(host.querySelector(".vuoto b")?.textContent).toBe("Nessun commento in questo foglio.");
    expect(host.querySelector(".vuoto kbd")?.textContent).toBe("Maiusc F2");

    const items: GridCommentItem[] = [
      {
        sheet: "s1",
        cell: "B3",
        author: "Luca",
        text: "Verifica cifra",
        when: "2 ore fa",
        replies: [{ author: "Anna", text: "Controllata", when: "" }],
        resolved: false,
      },
    ];

    renderCommentsPanel(host, {
      items,
      activeCell: "B3",
      onSelect,
      onDelete,
    });

    const card = host.querySelector<HTMLDivElement>(".note-card.click.dx-card")!;
    expect(card.getAttribute("aria-current")).toBe("true");
    expect(card.querySelectorAll(".dx-re")).toHaveLength(1);
    expect(card.querySelector(".dx-card-head time")?.textContent).toBe("2 ore fa");
    expect(card.querySelector(".dx-re time")).toBeNull();
    expect(card.querySelector(".dx-ca")!.hasAttribute("data-dx-drop")).toBe(true);
    card.querySelector<HTMLButtonElement>(".dx-ca")!.click();
    expect(onDelete).toHaveBeenCalledWith(items[0]);
    expect(onSelect).not.toHaveBeenCalled();

    card.click();
    expect(onSelect).toHaveBeenCalledWith(items[0]);

    // Sola lettura: nessun pulsante elimina
    renderCommentsPanel(host, {
      items,
      activeCell: "B3",
      readOnly: true,
      onSelect,
      onDelete,
    });
    expect(host.querySelector(".dx-ca")).toBeNull();

    renderPropertiesPanel(host, {
      sheets: ["Uno", "Due"],
      activeSheet: "Uno",
      usedArea: "A1:E20",
      filledCells: 48,
      formulas: 7,
      comments: 1,
      tables: 2,
      folder: "Documenti",
    });
    expect(host.querySelectorAll(".xl-kv")).toHaveLength(8);
  });

  it("legge le risposte del provider: intervalli, misure, commenti del foglio e cartella", () => {
    expect(rangeLabelText({ kind: "all", range: "1:1048576" })).toBe("Tutto il foglio");
    expect(rangeLabelText({ kind: "columns", range: "B:B", from: [0, 1], to: [1048575, 1] })).toBe("Colonna B");
    expect(rangeLabelText({ kind: "columns", range: "B:D", from: [0, 1], to: [1048575, 3] })).toBe("Colonne B–D");
    expect(rangeLabelText({ kind: "rows", range: "3:7", from: [2, 0], to: [6, 16383] })).toBe("Righe 3–7");
    expect(rangeLabelText({ kind: "range", range: "A1:B2,C3" })).toBe("A1:B2, C3");

    const range = cellSideData({
      kind: "range",
      label: { kind: "range", range: "A1:A4", from: [0, 0], to: [3, 0] },
      filled: 3,
      stats: { sum: 1234.5, average: 411.5, min: 4, max: 1000, numbers: 3, formatted: null },
      partial: false,
    }, "it");
    expect(range).toMatchObject({ kind: "range", rangeLabel: "A1:A4", filledCount: 3, stats: { sum: "1234,5", numbers: 3 } });

    const money = cellSideData({
      kind: "range",
      label: { kind: "range", range: "A1:A2" },
      filled: 2,
      stats: { sum: 3, average: 1.5, min: 1, max: 2, numbers: 2, formatted: { sum: "3,00 €", average: "1,50 €", min: "1,00 €", max: "2,00 €" } },
    });
    expect(money.kind === "range" && money.stats?.sum).toBe("3,00 €");

    const single = cellSideData({
      kind: "single", sheetName: "Uno", cell: "C3", display: "7", value: "number", format: "date",
      formula: "=A1+$B$2", stale: false, comment: null,
      precedents: [{ sheet: null, label: "A1", range: "A1", cells: 1, text: "3" }], precedentsTotal: 1,
      dependents: [], dependentsTotal: 0,
    });
    expect(single).toMatchObject({ kind: "single", formatLabel: "Data in cifre", valueKind: "number" });
    expect(single.kind === "single" && single.formulaRefs).toEqual([
      { start: 0, end: 2, colorIndex: 0 },
      { start: 3, end: 7, colorIndex: 1 },
    ]);
    expect(single.kind === "single" && single.precedents?.[0]).toEqual({ sheetId: null, label: "A1", range: "A1", preview: "3" });

    const now = Date.parse("2026-12-09T12:00:00Z");
    const comments = sheetComments({
      comments: [
        { sheet: "x0", cell: "A1", author: "Anna", text: "uno", replies: [], resolved: false, when: null },
        { sheet: "x1", cell: "B2", author: "Luca", text: "due", replies: [{ author: "Anna", text: "sì", when: "bad" }], resolved: true, when: "2026-12-09T11:59:50Z" },
      ],
    }, "x1", now);
    expect(comments).toHaveLength(1);
    expect(comments[0]).toMatchObject({ cell: "B2", resolved: true, replies: [{ when: "" }] });
    expect(comments[0]!.when).not.toBe("");

    expect(folderOf("Lavoro/Conti/budget.xlsx")).toBe("Lavoro / Conti");
    expect(folderOf("budget.xlsx")).toBe("Vault");
  });
});
