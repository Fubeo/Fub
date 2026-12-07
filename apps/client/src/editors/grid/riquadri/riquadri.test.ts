// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { renderCellPanel, type CellTraceLink } from "./cella";
import { renderCommentsPanel, type GridCommentItem } from "./commenti";
import { renderPropertiesPanel } from "./proprieta";

describe("editors/grid/riquadri (Piano 7 T46)", () => {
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
        dependents: [{ sheetId: "s1", label: "C7", range: "C7", preview: "240" }],
      },
      { onGo, onOpenComment },
    );

    expect(host.querySelectorAll(".xl-sf code span.xl-r0")).toHaveLength(1);
    expect(host.querySelectorAll(".xl-sf code span.xl-r1")).toHaveLength(1);
    expect(host.querySelector(".xl-sf small")).not.toBeNull();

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
        stats: { sum: "100", average: "25", min: "10", max: "40" },
      },
      { onGo },
    );
    expect(host.querySelectorAll(".xl-kv")).toHaveLength(6);
  });

  it("rende Commenti (vuoto, aria-current, clic, elimina, sola lettura) e Proprietà", () => {
    const host = document.createElement("div");
    const onSelect = vi.fn();
    const onDelete = vi.fn();

    renderCommentsPanel(host, {
      items: [],
      activeSheet: "s1",
      activeCell: "A1",
      onSelect,
      onDelete,
    });
    expect(host.querySelector(".empty")).not.toBeNull();

    const items: GridCommentItem[] = [
      {
        sheet: "s1",
        sheetName: "Uno",
        cell: "B3",
        cellPreview: "42",
        author: "Luca",
        text: "Verifica cifra",
        replies: [{ author: "Anna", text: "Controllata" }],
        resolved: false,
      },
    ];

    renderCommentsPanel(host, {
      items,
      activeSheet: "s1",
      activeCell: "B3",
      onSelect,
      onDelete,
    });

    const card = host.querySelector<HTMLDivElement>(".note-card.click.dx-card")!;
    expect(card.getAttribute("aria-current")).toBe("true");
    expect(card.querySelectorAll(".dx-re")).toHaveLength(1);
    card.querySelector<HTMLButtonElement>(".dx-ca")!.click();
    expect(onDelete).toHaveBeenCalledWith(items[0]);
    expect(onSelect).not.toHaveBeenCalled();

    card.click();
    expect(onSelect).toHaveBeenCalledWith(items[0]);

    // Sola lettura: nessun pulsante elimina
    renderCommentsPanel(host, {
      items,
      activeSheet: "s1",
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
});
