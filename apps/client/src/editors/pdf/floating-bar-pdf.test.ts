// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import { mountPdfFloatingBar, pdfStyleGroup, type PdfBarHandState } from "./floating-bar-pdf";

function makeHand(overrides: Partial<PdfBarHandState> = {}): PdfBarHandState {
  return {
    tool: "pen",
    side: "sinistra",
    penKind: "ballpoint",
    style: {
      pen: { c: "#1c1f1e", s: 1.5 },
      hi: { c: "#ffe45c", s: 12 },
      shape: { c: "#d2332b", s: 2 },
      note: { c: "giallo" },
      cover: { c: "carta" },
    },
    ...overrides,
  };
}

describe("editors/pdf/floating-bar-pdf (Piano 9 T17)", () => {
  it("espone 2 schede, 6 moduli con nomi penna canonici, pastiglia nota .pdk-leaf e rispetta sola lettura / DocMDP", () => {
    const life = openLifetime();
    const el = document.createElement("div");
    const bar = document.createElement("div");
    const stage = document.createElement("div");
    const dock = document.createElement("div");
    const thumbs = document.createElement("aside");
    thumbs.className = "pdv-thumbs";
    stage.append(thumbs, dock);
    el.append(bar, stage);
    document.body.append(el);

    const hand = makeHand({ tool: "note" });
    let certified = false;
    let writable = true;
    const selectPen = vi.fn((pk) => { hand.penKind = pk; });
    const selectTool = vi.fn((tool) => { hand.tool = tool; });
    const openStylePop = vi.fn();
    const onInsetsChange = vi.fn();

    const ctrl = mountPdfFloatingBar(
      {
        state: { mode: "edit", fit: "page", thumbsOpen: true },
        el,
        bar,
        dock,
        stage,
        thumbsEl: () => thumbs,
        hand,
        penCase: {
          selectTool,
          selectPen,
          openStylePop,
          canUndo: () => true,
          canRedo: () => false,
          undo: vi.fn(),
          redo: vi.fn(),
        },
        isWritable: () => writable,
        isCertifiedLocked: () => certified,
        onToggleThumbs: vi.fn(),
        onFitPage: vi.fn(),
        onInsetsChange,
      },
      life,
    );

    expect(ctrl.key).toBe("pdf");
    expect(ctrl.state.tabs.map((tab) => tab.id)).toEqual(["write", "shapes"]);
    expect(ctrl.state.tabs.flatMap((tab) => tab.boxes.map((b) => b.id))).toEqual([
      "ink",
      "pens",
      "notes",
      "shapes",
      "nav",
      "doc",
    ]);
    expect(ctrl.state.items).toEqual(["undo", "redo", "sep", "select", "pen", "hi", "eraser", "note"]);

    // Pastiglia stile in modalità Nota usa .pdk-leaf[data-pn="giallo"]
    const styleBtn = dock.querySelector<HTMLButtonElement>(".fb7-fav-style");
    expect(styleBtn).not.toBeNull();
    expect(styleBtn?.querySelector('.pdk-leaf[data-pn="giallo"]')).not.toBeNull();
    styleBtn?.click();
    expect(openStylePop).toHaveBeenCalledTimes(1);

    // Certificato DocMDP: strumenti di scrittura bloccati, navigazione attiva
    certified = true;
    ctrl.sync();
    const penBtn = dock.querySelector<HTMLButtonElement>('.fav-btn[data-fb-id="pen"]');
    const selectBtn = dock.querySelector<HTMLButtonElement>('.fav-btn[data-fb-id="select"]');
    expect(penBtn?.getAttribute("aria-disabled")).toBe("true");
    expect(selectBtn?.getAttribute("aria-disabled")).toBe("false");

    // Sola lettura: idem
    certified = false;
    writable = false;
    ctrl.sync();
    expect(dock.querySelector<HTMLButtonElement>('.fav-btn[data-fb-id="hi"]')?.getAttribute("aria-disabled")).toBe("true");
    expect(dock.querySelector<HTMLButtonElement>('.fav-btn[data-fb-id="select"]')?.getAttribute("aria-disabled")).toBe("false");

    // Riapri modificabile e scegli una penna dal ripiano
    writable = true;
    ctrl.setPinned(true);
    ctrl.openTab("write");
    const fountainBtn = el.querySelector<HTMLButtonElement>('[data-fb-id="pk:fountain"]');
    expect(fountainBtn).not.toBeNull();
    fountainBtn?.click();
    expect(selectPen).toHaveBeenCalledWith("fountain");
    expect(selectTool).toHaveBeenCalledWith("pen");
    expect(onInsetsChange).toHaveBeenCalled();
    expect(pdfStyleGroup("arrow")).toBe("shape");
    expect(pdfStyleGroup("select")).toBeNull();

    life.close();
    el.remove();
  });
});
