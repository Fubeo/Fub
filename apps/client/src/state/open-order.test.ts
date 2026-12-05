// Ordine d'uso dei file aperti in tutta la finestra (T16).
import { beforeEach, describe, expect, it } from "vitest";
import { defaultLayout, focusPane, openIn, split, type Layout } from "./layout";
import { openEntries, recordOpenEntry, resetOpenOrder } from "./open-order";

let lay: Layout;

beforeEach(() => {
  resetOpenOrder();
  lay = defaultLayout();
});

describe("open-order (T16)", () => {
  it("ordina i file aperti dal più recente e pota quelli chiusi", () => {
    openIn(lay.focus, "A.md", lay);
    recordOpenEntry(lay.focus, { k: "doc", doc: "A.md" });
    openIn(lay.focus, "B.md", lay);
    recordOpenEntry(lay.focus, { k: "doc", doc: "B.md" });
    openIn(lay.focus, "C.md", lay);
    recordOpenEntry(lay.focus, { k: "doc", doc: "C.md" });

    expect(openEntries(lay).map((e) => e.key)).toEqual(["doc:C.md", "doc:B.md", "doc:A.md"]);

    // Rimuove B.md dal riquadro -> sparisce dall'elenco.
    lay.panes[lay.focus]!.tabs = lay.panes[lay.focus]!.tabs.filter((t) => !(t.k === "doc" && t.doc === "B.md"));
    lay.panes[lay.focus]!.active = 1;
    expect(openEntries(lay).map((e) => e.key)).toEqual(["doc:C.md", "doc:A.md"]);
  });

  it("raccoglie i file aperti di più riquadri mettendo in testa quello a fuoco", () => {
    const p1 = lay.focus;
    openIn(p1, "Uno.md", lay);
    const p2 = split(p1, "row", lay)!;
    openIn(p2, "Due.md", lay);
    focusPane(p1, lay);
    expect(openEntries(lay).map((e) => e.key)).toEqual(["doc:Uno.md", "doc:Due.md"]);
  });
});
