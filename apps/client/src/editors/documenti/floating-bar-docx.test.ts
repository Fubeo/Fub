// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import { mapDocxSectionToTab, mountDocxFloatingBar, type DocxInkBridge } from "./floating-bar-docx";
import type { OfficeBarControllerLike, OfficeBarSpecLike } from "../../kit/floating-bar/office-bridge";

describe("editors/documenti/floating-bar-docx (Piano 9 T15)", () => {
  it("monta 3 schede e 11 moduli, 12 preferiti, sezioni contestuali, inchiostro dxk:* e padding sicuro su .dx-scroll", () => {
    const life = openLifetime();
    const el = document.createElement("div");
    const barEl = document.createElement("div");
    const bands = document.createElement("div");
    bands.className = "dx-bands";
    const body = document.createElement("div");
    const scroll = document.createElement("div");
    scroll.className = "dx-scroll";
    body.append(scroll);
    el.append(barEl, bands, body);
    document.body.append(el);

    let inTable = false;
    let broken = false;
    let mode: "pagina" | "scrittura" | "lettura" = "pagina";
    let boldOn = false;
    let inkTool: "select" | "pen" | "hi" | "eraser" | "lasso" | null = "pen";
    let inkPen: "ballpoint" | "fountain" | "brush" | "marker" | "pencil" | "calligraphy" = "ballpoint";
    let unifiedDock = false;

    const boldRun = vi.fn(() => { boldOn = !boldOn; });
    const afterCmd = vi.fn();
    const relayout = vi.fn();
    const openStylePop = vi.fn();

    const inkHost: DocxInkBridge = {
      activeTool: () => inkTool,
      activePen: () => inkPen,
      styleColor: () => "#1c1f1e",
      styleSize: () => 1.5,
      setUnifiedDock: (u) => { unifiedDock = u; },
      selectTool: (tool) => { inkTool = tool; },
      selectPen: (p) => { if (p !== "highlighter") inkPen = p; },
      openStylePop,
    };

    const spec: OfficeBarSpecLike = {
      left: [
        { id: "undo", name: "Annulla", icon: "undo", run: vi.fn() },
        { id: "redo", name: "Ripeti", icon: "redo", run: vi.fn() },
      ],
      sections: [
        {
          id: "home",
          name: "Scrittura",
          icon: "o-home",
          items: [
            { id: "b", name: "Grassetto", icon: "bold", on: () => boldOn, run: boldRun },
            { id: "i", name: "Corsivo", icon: "italic", on: () => false, run: vi.fn() },
            { id: "u", name: "Sottolineato", icon: "underline", on: () => false, run: vi.fn() },
            { id: "ink", name: "Colore testo", icon: "ink", color: () => "#222", arrow: vi.fn() },
            { id: "hl", name: "Evidenzia", icon: "hi", color: () => "#ff0", arrow: vi.fn() },
            { id: "ul", name: "Elenco puntato", icon: "ul", run: vi.fn() },
            { id: "link", name: "Collegamento", icon: "link", run: vi.fn() },
          ],
        },
        {
          id: "review",
          name: "Revisioni",
          icon: "o-review",
          items: [{ id: "cm", name: "Commento", icon: "cm", run: vi.fn() }],
        },
        {
          id: "table",
          name: "Tabella",
          icon: "table",
          ctx: true,
          when: () => inTable,
          items: [{ id: "t-row", name: "Aggiungi riga", icon: "plus", run: vi.fn() }],
        },
      ],
    };

    const barObj: OfficeBarControllerLike = {
      el: barEl,
      sync: vi.fn(),
      say: vi.fn(),
      setSection: vi.fn(),
    };

    const ctrl = mountDocxFloatingBar(
      {
        el,
        body,
        scroll,
        barObj,
        spec,
        isBroken: () => broken,
        isReadOnly: () => false,
        mode: () => mode,
        inkHost,
        bandsEl: () => bands,
        onLayoutRelayout: relayout,
        onAfterCommand: afterCmd,
      },
      life,
    );

    expect(unifiedDock).toBe(true);
    expect(ctrl.key).toBe("docx");
    expect(ctrl.state.tabs.map((tab) => tab.id)).toEqual(["home", "insert", "draw"]);
    expect(ctrl.state.tabs.flatMap((tab) => tab.boxes.map((b) => b.id))).toHaveLength(11);
    expect(ctrl.state.items).toEqual(["undo", "redo", "sep", "b", "i", "u", "ink", "hl", "sep", "ul", "link", "cm"]);

    // Clic su grassetto esce pulitamente dalla penna attiva
    const bBtn = body.querySelector<HTMLButtonElement>('.fav-btn[data-fb-id="b"]');
    expect(bBtn).not.toBeNull();
    bBtn?.click();
    expect(boldRun).toHaveBeenCalledTimes(1);
    expect(inkTool).toBeNull();
    expect(afterCmd).toHaveBeenCalled();

    // Padding sicuro su .dx-scroll: pinned con etichette 102px, solo icone 84px, unpinned 16px
    expect(scroll.style.getPropertyValue("--dx-scroll-pad-top")).toBe("102px");
    ctrl.setRibLabels(false);
    expect(scroll.style.getPropertyValue("--dx-scroll-pad-top")).toBe("84px");
    ctrl.setPinned(false);
    expect(scroll.style.getPropertyValue("--dx-scroll-pad-top")).toBe("16px");

    // Mapping sezioni legacy
    expect(mapDocxSectionToTab("layout")).toBe("insert");
    expect(mapDocxSectionToTab("review")).toBe("draw");
    barObj.setSection("review");
    expect(ctrl.state.lastTab).toBe("draw");

    // Sezione contestuale Tabella appare al sync
    inTable = true;
    barObj.sync();
    expect(el.querySelector('.svb-head[data-tab-id="table"][data-ctx="true"]')).not.toBeNull();

    // Documento in lettura o rotto spegne la barra
    mode = "lettura";
    ctrl.sync();
    expect(el.getAttribute("data-fb")).toBe("off");
    mode = "pagina";
    broken = true;
    ctrl.sync();
    expect(el.getAttribute("data-fb")).toBe("off");

    expect(relayout).toHaveBeenCalled();
    life.close();
    expect(unifiedDock).toBe(false);
    el.remove();
  });
});
