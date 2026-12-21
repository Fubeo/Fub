// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { setMotionPreference } from "../../moto/level";
import { openLifetime } from "../../ui/lifetime";
import { parsePageInput, wireBar } from "./bar";
import type { PdfDoc, PdfTileHandle } from "./doc";
import { layoutView } from "./pages";
import { mountPdfView } from "./view";

function makeDoc(pageCount: number): PdfDoc {
  const pages: [number, number][] = Array.from({ length: pageCount }, () => [595, 842]);
  return {
    key: "bar.pdf",
    state: "ready",
    error: "",
    pageCount,
    pages,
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
  setMotionPreference("system");
  document.body.replaceChildren();
});

describe("editors/pdf/bar", () => {
  it("parsePageInput valida e clampa l'intervallo 1..totalPages", () => {
    expect(parsePageInput("1", 10)).toBe(1);
    expect(parsePageInput("0", 10)).toBe(1);
    expect(parsePageInput("-3", 10)).toBe(1);
    expect(parsePageInput("999", 10)).toBe(10);
    expect(parsePageInput(" 7 ", 10)).toBe(7);
    expect(parsePageInput("abc", 10)).toBeNull();
    expect(parsePageInput("", 10)).toBeNull();
    expect(parsePageInput("3", 0)).toBeNull();
  });

  it("gestisce Enter, Escape, blur, guardia del fuoco e moto ridotto", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const view = mountPdfView(host, {
      title: "bar.pdf",
      documentId: "Libri/bar.pdf",
      doc: makeDoc(20),
      annotations: null,
      openExternal: null,
      retry: () => {},
    });
    layoutView(view.state);

    const scrollToSpy = vi.spyOn(view.state.els.scroll, "scrollTo");
    const pgIn = view.state.els.pgIn;

    // Enter con pagina valida vicina (< 3 schermate) in moto pieno -> smooth
    setMotionPreference("system");
    pgIn.focus();
    pgIn.value = "2";
    pgIn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(scrollToSpy).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "smooth" }));
    // Lo scorrimento morbido non è un salto: la pagina corrente la dice lui, quando arriva.
    await vi.waitFor(() => expect(view.state.els.scroll.scrollTop).toBeGreaterThan(0));
    view.state.els.scroll.dispatchEvent(new Event("scroll"));
    expect(view.state.cur).toBe(1);

    // Moto ridotto -> mai smooth
    setMotionPreference("reduced");
    pgIn.focus();
    pgIn.value = "3";
    pgIn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(view.state.cur).toBe(2);
    expect(scrollToSpy).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "auto" }));

    // Oltre 3 schermate -> sempre auto
    setMotionPreference("system");
    pgIn.focus();
    pgIn.value = "18";
    pgIn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(view.state.cur).toBe(17);
    expect(scrollToSpy).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "auto" }));

    // Escape ripristina la pagina corrente
    pgIn.focus();
    pgIn.value = "abc";
    pgIn.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(pgIn.value).toBe("18");

    // Guardia focus durante scroll
    pgIn.focus();
    pgIn.value = "99";
    view.state.els.scroll.dispatchEvent(new Event("scroll"));
    expect(pgIn.value).toBe("99");

    // Blur riallinea
    pgIn.dispatchEvent(new Event("blur"));
    expect(pgIn.value).toBe("18");

    view.destroy();
  });

  it("mostra/nasconde e trascina la barretta orizzontale .pdv-hbar con clamp e cleanup", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const view = mountPdfView(host, {
      title: "bar.pdf",
      documentId: "Libri/bar.pdf",
      doc: makeDoc(3),
      annotations: null,
      openExternal: null,
      retry: () => {},
    });
    const life = openLifetime();
    const bar = wireBar(view.state, life);

    const { scroll, hbar } = view.state.els;
    Object.defineProperty(scroll, "clientWidth", { configurable: true, value: 400 });
    Object.defineProperty(scroll, "scrollWidth", { configurable: true, value: 1000 });
    Object.defineProperty(hbar, "clientWidth", { configurable: true, value: 400 });
    bar.syncHbar();
    expect(hbar.hidden).toBe(false);

    // Drag oltre il bordo destro -> clampato a maxScroll (600)
    hbar.dispatchEvent(new PointerEvent("pointerdown", { button: 0, clientX: 10, pointerId: 1 }));
    expect(hbar.dataset.drag).toBe("");
    hbar.dispatchEvent(new PointerEvent("pointermove", { clientX: 900, pointerId: 1 }));
    expect(scroll.scrollLeft).toBe(600);
    hbar.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1 }));
    expect(hbar.dataset.drag).toBeUndefined();

    // Foglio largo -> barretta sparisce
    Object.defineProperty(scroll, "scrollWidth", { configurable: true, value: 400 });
    view.state.layout = { ...view.state.layout, columnWidth: 400 };
    bar.syncHbar();
    expect(hbar.hidden).toBe(true);

    life.close();
    view.destroy();
  });
});
