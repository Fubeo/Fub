// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import {
  computeXlsxUnpinnedFloatTop,
  mapXlsxSectionToTab,
  mountXlsxFloatingBar,
} from "./floating-bar-xlsx";
import type { OfficeBarControllerLike, OfficeBarSpecLike } from "../../kit/floating-bar/office-bridge";

describe("editors/grid/floating-bar-xlsx (Piano 9 T16)", () => {
  it("monta 3 schede e 10 moduli, 13 preferiti, gestisce floatTop sotto .xl-fx e blocca comandi in sola lettura", () => {
    const life = openLifetime();
    const el = document.createElement("div");
    const barEl = document.createElement("div");
    const fxEl = document.createElement("div");
    fxEl.className = "xl-fx";
    const body = document.createElement("div");
    const tabsEl = document.createElement("div");
    tabsEl.className = "xl-tabs";
    el.append(barEl, fxEl, body, tabsEl);
    document.body.append(el);

    vi.spyOn(el, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 100, 1000, 600));
    vi.spyOn(fxEl, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 140, 1000, 32));

    let serves = true;
    let inTable = false;
    const sumRun = vi.fn();
    const relayout = vi.fn();

    const spec: OfficeBarSpecLike = {
      left: [
        { id: "undo", name: "Annulla", icon: "undo", run: vi.fn() },
        { id: "redo", name: "Ripeti", icon: "redo", run: vi.fn() },
      ],
      sections: [
        {
          id: "home",
          name: "Home",
          icon: "o-home",
          items: [
            { id: "b", name: "Grassetto", icon: "bold", on: () => true, run: vi.fn() },
            { id: "i", name: "Corsivo", icon: "italic", on: () => false, run: vi.fn() },
            { id: "ink", name: "Colore testo", icon: "ink", color: () => "#111", arrow: vi.fn() },
            { id: "fill", name: "Riempimento", icon: "fill", color: () => "#ffe", arrow: vi.fn() },
            { id: "bord", name: "Bordi", icon: "border", run: vi.fn() },
            { id: "cur", name: "Valuta", icon: "currency", run: vi.fn() },
            { id: "pct", name: "Percentuale", icon: "pct", run: vi.fn() },
            { id: "sum", name: "Somma", icon: "sum", run: sumRun },
            { id: "sortf", name: "Ordina", icon: "sort", run: vi.fn() },
          ],
        },
        {
          id: "formulas",
          name: "Formule",
          icon: "fx",
          items: [
            { id: "f-sum", name: "Somma", icon: "sum", run: vi.fn() },
            { id: "f-c-math", name: "Matematica", icon: "fx", run: vi.fn() },
          ],
        },
        {
          id: "table",
          name: "Tabella",
          icon: "table",
          ctx: true,
          when: () => inTable,
          items: [{ id: "t-head", name: "Intestazione", icon: "table", run: vi.fn() }],
        },
      ],
    };

    const barObj: OfficeBarControllerLike = {
      el: barEl,
      sync: vi.fn(),
      say: vi.fn(),
      setSection: vi.fn(),
    };

    const ctrl = mountXlsxFloatingBar(
      {
        el,
        body,
        formulaBarEl: fxEl,
        sheetTabsEl: tabsEl,
        barObj,
        spec,
        engine: {
          servesCommands: () => serves,
          readOnlyReason: () => "Foglio in sola lettura",
        },
        onLayoutRelayout: relayout,
      },
      life,
    );

    expect(ctrl.key).toBe("xlsx");
    expect(ctrl.state.tabs.map((tab) => tab.id)).toEqual(["home", "formulas", "insert"]);
    expect(ctrl.state.tabs.flatMap((tab) => tab.boxes.map((b) => b.id))).toHaveLength(10);
    expect(ctrl.state.items).toEqual(["undo", "redo", "sep", "b", "i", "ink", "fill", "bord", "sep", "cur", "pct", "sum", "sortf"]);

    // Pinned di serie: il ripiano sta in flusso sopra .xl-fx (nessun --fb7-float-top)
    expect(computeXlsxUnpinnedFloatTop(el, fxEl)).toBe(78);
    expect(el.style.getPropertyValue("--fb7-float-top")).toBe("");

    // Unpinned: floatTop = (140 + 32) - 100 + 6 = 78px (sotto .xl-fx)
    ctrl.setPinned(false);
    expect(el.style.getPropertyValue("--fb7-float-top")).toBe("78px");

    // Torna pinned: rimuove --fb7-float-top
    ctrl.setPinned(true);
    expect(el.style.getPropertyValue("--fb7-float-top")).toBe("");

    // Mappatura sezioni legacy
    expect(mapXlsxSectionToTab("data")).toBe("formulas");
    expect(mapXlsxSectionToTab("view")).toBe("insert");
    barObj.setSection("data");
    expect(ctrl.state.lastTab).toBe("formulas");

    // Sezione contestuale Tabella
    inTable = true;
    barObj.sync();
    expect(el.querySelector('.svb-head[data-tab-id="table"][data-ctx="true"]')).not.toBeNull();

    // Motore sola lettura disabilita i comandi
    serves = false;
    ctrl.sync();
    const sumBtn = body.querySelector<HTMLButtonElement>('.fav-btn[data-fb-id="sum"]');
    expect(sumBtn?.getAttribute("aria-disabled")).toBe("true");
    sumBtn?.click();
    expect(sumRun).not.toHaveBeenCalled();

    expect(relayout).toHaveBeenCalled();
    life.close();
    el.remove();
  });
});
