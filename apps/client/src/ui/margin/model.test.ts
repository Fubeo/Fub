import { describe, expect, it } from "vitest";
import {
  allowedIn,
  BOX_MAX,
  BOX_MIN,
  boxToTab,
  currentTab,
  DEFAULT_TABS,
  defaultLayout,
  FILL_FALLBACK,
  fromInspectorTab,
  marginGroup,
  movedBox,
  movedTab,
  parseLayout,
  picked,
  renamedTab,
  shownBoxes,
  TAB_ICONS,
  TAB_NAME_MAX,
  withBox,
  withHeight,
  withIcon,
  withoutBox,
  withoutTab,
  withSeededGroups,
  withTab,
  type MarginView,
} from "./model";

describe("margin/model", () => {
  it("classifies file paths into margin groups, with .excalidraw.md before .md", () => {
    expect(marginGroup("Schema.excalidraw.md")).toBe("ex");
    expect(marginGroup("Schema.EXCALIDRAW")).toBe("ex");
    expect(marginGroup("Note/Diario.MD")).toBe("nota");
    expect(marginGroup("Disegno.svg")).toBe("svg");
    expect(marginGroup("Lavagna.canvas")).toBe("canvas");
    expect(marginGroup("Relazione.docx")).toBe("docx");
    expect(marginGroup("Bilancio.xlsx")).toBe("xlsx");
    expect(marginGroup("Documenti/Verbale.odt")).toBe("docx");
    expect(marginGroup("Lettera.RTF")).toBe("docx");
    expect(marginGroup("Vecchio.doc")).toBe("docx");
    expect(marginGroup("Macro.xlsm")).toBe("xlsx");
    expect(marginGroup("Manuale.pdf")).toBe("pdf");
    expect(marginGroup("Foto.png")).toBe("img");
    expect(marginGroup("Clip.mp4")).toBe("img");
    expect(marginGroup("Voce.mp3")).toBe("img");
    expect(marginGroup("README")).toBeNull();
  });

  it("enforces allowedIn for vault, document, and surface views", () => {
    const vaultView: MarginView = { id: "tasks", kind: "vault" };
    const docView: MarginView = { id: "outline", kind: "document" };
    const svgView: MarginView = { id: "draw.layers", kind: "surface", group: "svg" };

    expect(allowedIn(vaultView, "vault")).toBe(true);
    expect(allowedIn(vaultView, "nota")).toBe(false);
    expect(allowedIn(docView, "nota")).toBe(true);
    expect(allowedIn(docView, "svg")).toBe(true);
    expect(allowedIn(docView, "docx")).toBe(true);
    expect(allowedIn(docView, "vault")).toBe(false);
    expect(allowedIn(svgView, "svg")).toBe(true);
    expect(allowedIn(svgView, "nota")).toBe(false);
  });

  it("i disegni di Excalidraw hanno la loro scheda, anche in una disposizione salvata prima", () => {
    const e1 = DEFAULT_TABS.find((t) => t.id === "e1")!;
    expect(e1.group).toBe("ex");
    expect(e1.boxes.map((b) => b.view)).toEqual(["ex.layers", "ex.design", "ex.history"]);
    const old = { ...defaultLayout(), tabs: defaultLayout().tabs.filter((t) => t.group !== "ex"), last: { nota: "n1" } };
    const seeded = withSeededGroups(old);
    expect(seeded.tabs.filter((t) => t.group === "ex").map((t) => t.id)).toEqual(["e1"]);
    expect(seeded.last.ex).toBe("e1");
  });

  it("i fogli hanno «Cella» coi commenti sotto, e le proprietà in una scheda loro", () => {
    expect(marginGroup("Dati/Conti.xlsx")).toBe("xlsx");
    expect(DEFAULT_TABS.filter((tab) => tab.group === "xlsx").map(({ id, icon, boxes }) => ({ id, icon, boxes }))).toEqual([
      { id: "c1", icon: "f-xlsx", boxes: [{ view: "grid.side.cell", h: "fit" }, { view: "grid.side.comments", h: "fill" }] },
      { id: "c2", icon: "properties", boxes: [{ view: "grid.side.properties", h: "fit" }] },
    ]);
  });

  it("le schede di serie hanno al più un riquadro a filo, e rilette dal disco sono le stesse", () => {
    for (const tab of DEFAULT_TABS) {
      expect(tab.boxes.filter((b) => b.h === "fill").length, tab.id).toBeLessThanOrEqual(1);
    }
    expect(parseLayout(JSON.parse(JSON.stringify(defaultLayout())))).toEqual(defaultLayout());
  });

  it("keeps draw.resources in s1 between draw.design and draw.history and skips unavailable views", () => {
    const s1 = DEFAULT_TABS.find((t) => t.id === "s1")!;
    expect(s1.boxes.map((b) => b.view)).toEqual([
      "draw.layers",
      "draw.design",
      "draw.resources",
      "draw.history",
    ]);
    const available = new Set(["draw.layers", "draw.design", "draw.history"]);
    expect(shownBoxes(s1, available).map((b) => b.view)).toEqual([
      "draw.layers",
      "draw.design",
      "draw.history",
    ]);
    // Il modello non perde la view mancante.
    expect(s1.boxes).toHaveLength(4);
    expect(TAB_ICONS).toHaveLength(30);
  });

  it("parses defensively: null, wrong version, duplicate fill, out-of-range heights, and missing seeded groups", () => {
    expect(parseLayout(null)).toEqual(defaultLayout());
    expect(parseLayout({ v: 2 })).toEqual(defaultLayout());

    const parsed = parseLayout({
      v: 1,
      side: "file",
      vtab: "v1",
      last: { nota: "n1" },
      seq: 3,
      tabs: [
        {
          id: "n1",
          group: "nota",
          name: "Nome lunghissimo che supera venti caratteri",
          icon: "outline",
          boxes: [
            { view: "outline", h: "fill" },
            { view: "history", h: "fill" },
            { view: "properties", h: 12 },
            { view: "backlinks", h: 9999 },
            { view: "outline", h: "fit" },
          ],
        },
      ],
    });
    const n1 = parsed.tabs.find((t) => t.id === "n1")!;
    expect(n1.name).toHaveLength(TAB_NAME_MAX);
    expect(n1.boxes).toEqual([
      { view: "outline", h: "fill" },
      { view: "history", h: FILL_FALLBACK },
      { view: "properties", h: BOX_MIN },
      { view: "backlinks", h: BOX_MAX },
    ]);
    // I gruppi con schede di serie mancanti (es. svg, docx, canvas, vault) vengono aggiunti.
    expect(parsed.tabs.some((t) => t.group === "svg")).toBe(true);
    expect(parsed.tabs.some((t) => t.group === "vault")).toBe(true);
  });

  it("enforces at most one fill box per tab via withHeight and boxToTab", () => {
    const base = defaultLayout();
    const measured = new Map<string, number>([["history", 310]]);
    const next = withHeight(base, "n1", "outline", "fill", measured);
    const n1 = next.tabs.find((t) => t.id === "n1")!;
    expect(n1.boxes).toEqual([
      { view: "outline", h: "fill" },
      { view: "history", h: 310 },
    ]);

    // Spostare un riquadro `fill` verso una scheda che ne ha già uno lo porta a FILL_FALLBACK.
    const moved = boxToTab(base, "n1", "history", "n2");
    const n2 = moved.tabs.find((t) => t.id === "n2")!;
    expect(n2.boxes.find((b) => b.view === "history")?.h).toBe(FILL_FALLBACK);
    expect(n2.boxes.filter((b) => b.h === "fill")).toHaveLength(1);

    // Spostare fra gruppi diversi è rifiutato.
    expect(boxToTab(base, "n1", "outline", "v1")).toBe(base);
  });

  it("refuses deleting the last tab of a group and updates last/vtab when deleting an active tab", () => {
    const base = defaultLayout();
    // canvas ha una sola scheda (l1): non si toglie.
    expect(withoutTab(base, "l1")).toBe(base);

    const after = withoutTab(base, "n1");
    expect(after.tabs.some((t) => t.id === "n1")).toBe(false);
    expect(after.last.nota).toBe("n2");

    const afterVault = withoutTab(base, "v1");
    expect(afterVault.vtab).toBe("v2");
  });

  it("un riquadro lasciato fra quelli che si vedono cade lì, anche con uno che manca in mezzo", () => {
    // Il disegno senza il Completo: fra Design e Cronologia ci sono le Risorse, che non si vedono.
    const available = new Set(["draw.layers", "draw.design", "draw.history"]);
    const after = (view: string, to: number) => {
      const tab = movedBox(defaultLayout(), "s1", view, to, available).tabs.find((t) => t.id === "s1")!;
      expect(tab.boxes).toHaveLength(4);
      return shownBoxes(tab, available).map((b) => b.view);
    };
    expect(after("draw.layers", 2)).toEqual(["draw.design", "draw.history", "draw.layers"]);
    expect(after("draw.history", 1)).toEqual(["draw.layers", "draw.history", "draw.design"]);
    expect(after("draw.history", 0)).toEqual(["draw.history", "draw.layers", "draw.design"]);
    // Lasciato dov'era, non cambia niente.
    const base = defaultLayout();
    expect(movedBox(base, "s1", "draw.history", 2, available)).toBe(base);
  });

  it("adds, renames, re-icons, moves tabs and boxes, and converts inspector.tab", () => {
    const base = defaultLayout();
    const { layout: withNew, id } = withTab(base, "nota", "  Appunti  ", "pin");
    expect(id).toBe("m1");
    expect(withNew.seq).toBe(1);
    const renamed = renamedTab(withNew, id, "");
    expect(renamed.tabs.find((t) => t.id === id)?.name).toBeNull();
    const iconed = withIcon(renamed, id, "book");
    expect(iconed.tabs.find((t) => t.id === id)?.icon).toBe("book");

    const reorderedTabs = movedTab(iconed, id, 0);
    expect(reorderedTabs.tabs.filter((t) => t.group === "nota")[0]?.id).toBe(id);

    const reorderedBoxes = movedBox(base, "n1", "history", 0);
    expect(reorderedBoxes.tabs.find((t) => t.id === "n1")?.boxes.map((b) => b.view)).toEqual([
      "history",
      "outline",
    ]);

    const vaultView: MarginView = { id: "tasks", kind: "vault" };
    const docView: MarginView = { id: "properties", kind: "document" };
    expect(withBox(base, "n1", vaultView, "fit")).toBe(base);
    const added = withBox(base, "n1", docView, "fit");
    expect(added.tabs.find((t) => t.id === "n1")?.boxes.some((b) => b.view === "properties")).toBe(true);
    expect(withoutBox(added, "n1", "properties").tabs.find((t) => t.id === "n1")?.boxes).toHaveLength(2);

    const pickedVault = picked(base, "v2");
    expect(currentTab(pickedVault, "nota")?.id).toBe("v2");
    expect(currentTab(base, null)).toBeNull();

    const converted = fromInspectorTab(base, "tags", [{ id: "tags", kind: "vault" }]);
    expect(converted.side).toBe("vault");
    expect(converted.vtab).toBe("v2");

    // withSeededGroups è idempotente su un layout già completo.
    expect(withSeededGroups(base)).toBe(base);
  });
});
