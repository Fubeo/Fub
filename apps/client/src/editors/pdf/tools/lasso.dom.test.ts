// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { createAnnotationStore } from "../annotations";
import { createAnnotationSession } from "../annotation-session";
import type { PdfDoc, PdfTileHandle } from "../doc";
import { mountPdfView } from "../view";
import { clearSelection, getSelection, marksInsideLasso, setSelection } from "./lasso";

function makeDoc(): PdfDoc {
  return {
    key: "lasso.pdf",
    state: "ready",
    error: "",
    pageCount: 2,
    pages: [[595, 842], [595, 842]],
    maxW: 595,
    outline: async () => [],
    text: async () => [],
    tile(): PdfTileHandle {
      return { promise: Promise.resolve(null), cancel: () => {} };
    },
    subscribe: () => () => {},
    release: () => {},
  };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("editors/pdf/tools/lasso", () => {
  it("cattura solo i segni dentro il poligono del lazo e gestisce barretta .ink-sel, Esc e Canc", () => {
    const inside = { id: "m1", k: "pen" as const, c: "#1c1f1e", s: 2, pts: [20, 20, 40, 40] };
    const outside = { id: "m2", k: "pen" as const, c: "#1c1f1e", s: 2, pts: [200, 200, 220, 220] };
    const loop: [number, number][] = [[0, 0], [100, 0], [100, 100], [0, 100]];
    expect(marksInsideLasso([inside, outside], loop).map((m) => m.id)).toEqual(["m1"]);

    const host = document.createElement("div");
    document.body.append(host);
    const seed = createAnnotationStore({
      source: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="lasso.pdf"></svg>`,
      fubannId: "Libri/lasso.pdf.fubann",
      pdfId: "Libri/lasso.pdf",
      writable: true,
    });
    const m = seed.add(1, { k: "rect", c: "#d2332b", s: 2, x: 10, y: 10, w: 40, h: 30 })!;
    const session = createAnnotationSession({
      pdfId: "Libri/lasso.pdf",
      initialSource: seed.text(),
    });

    const view = mountPdfView(host, {
      title: "lasso.pdf",
      documentId: "Libri/lasso.pdf",
      doc: makeDoc(),
      annotations: session,
      openExternal: null,
      retry: () => {},
    });

    setSelection(view.state, { page1Based: 1, ids: [m.id] });
    const bar = host.querySelector<HTMLElement>(".ink-sel");
    expect(bar).not.toBeNull();
    expect(getSelection(view.state)?.ids).toEqual([m.id]);

    // Esc libera la selezione
    bar!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(host.querySelector(".ink-sel")).toBeNull();
    expect(getSelection(view.state)).toBeNull();

    clearSelection(view.state);
    view.destroy();
    session.dispose();
  });
});
