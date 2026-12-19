// @vitest-environment happy-dom
// Ciò che il cambio di modo porta con sé (T28): Lettura posa l'attrezzo, fuori
// da Pagina l'intestazione si chiude, fra carta e Scrittura si torna in cima,
// e il palco entra con la molla `soft`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { viewsFixture, type ViewsFixture } from "./context.test-data";

const runs: { el: Element; spec: unknown }[] = [];
vi.mock("../../../moto", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../../moto")>();
  return {
    ...real,
    animate: (el: Element, spec: unknown) => {
      runs.push({ el, spec });
      return { cancel: vi.fn(), finished: Promise.resolve() };
    },
  };
});

const { mountModes, pagedMode } = await import("./modes");

let fx: ViewsFixture;
beforeEach(() => {
  runs.length = 0;
  fx = viewsFixture();
});
afterEach(() => fx.close());

describe("mountModes", () => {
  it("la carta è impaginata in Pagina e Lettura, non in Scrittura", () => {
    expect(pagedMode("pagina")).toBe(true);
    expect(pagedMode("lettura")).toBe(true);
    expect(pagedMode("scrittura")).toBe(false);
  });

  it("Lettura posa l'attrezzo dell'inchiostro e chiude l'intestazione", () => {
    mountModes(fx.context);
    fx.context.state.set({ tool: "pen", hf: true });
    fx.context.state.set({ mode: "lettura" });
    expect(fx.context.state.get()).toMatchObject({ tool: null, hf: false });
  });

  it("Scrittura chiude l'intestazione e lascia l'attrezzo", () => {
    mountModes(fx.context);
    fx.context.state.set({ tool: "pen", hf: true });
    fx.context.state.set({ mode: "scrittura" });
    expect(fx.context.state.get()).toMatchObject({ tool: "pen", hf: false });
  });

  it("fra la carta e Scrittura torna in cima; fra Pagina e Lettura resta dov'è", () => {
    mountModes(fx.context);
    fx.scroller.scrollTop = 300;
    fx.context.state.set({ mode: "lettura" });
    expect(fx.scroller.scrollTop).toBe(300);
    fx.context.state.set({ mode: "scrittura" });
    expect(fx.scroller.scrollTop).toBe(0);
  });

  it("il palco entra dal basso con la molla soft, e senza moto nel livello ridotto", () => {
    mountModes(fx.context);
    fx.context.state.set({ zoom: 2 });
    expect(runs).toEqual([]);
    fx.context.state.set({ mode: "scrittura" });
    expect(runs).toEqual([{ el: fx.stage, spec: { from: { opacity: 0, y: 8 }, spring: "soft", whenReduced: "none" } }]);
  });

  it("smontata non fa più niente al cambio di modo", () => {
    const dispose = mountModes(fx.context);
    dispose();
    fx.context.state.set({ hf: true });
    fx.context.state.set({ mode: "scrittura" });
    expect(fx.context.state.get().hf).toBe(true);
    expect(runs).toEqual([]);
  });
});
