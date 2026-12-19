// @vitest-environment happy-dom
// La notte della carta (T28): l'inchiostro scuro solo di notte e non sulla
// carta del file, e il pittore che porta i colori del file sulla carta scura.
import { afterEach, describe, expect, it } from "vitest";
import type { Theme } from "../../../theme/theme";
import { viewsFixture, type ViewsFixture } from "./context.test-data";
import { inkOf, lookOf, mountNight, paperOf } from "./night";

const DARK_PAPER = { bg: "rgb(30, 30, 30)", ink: "rgb(230, 230, 230)" };
const tick = (): Promise<void> => new Promise((resolve) => queueMicrotask(resolve));

let open: ViewsFixture | null = null;
afterEach(() => {
  open?.close();
  open = null;
});

function night(look: "file" | "adattato" | null, theme: { value: Theme }, paper = DARK_PAPER) {
  const fx = (open = viewsFixture({ look }));
  const watch = document.createElement("div");
  const dispose = mountNight(fx.context, { theme: () => theme.value, paper: () => paper, watch });
  return { fx, watch, dispose };
}

describe("l'aspetto, l'inchiostro e la carta", () => {
  it("senza un aspetto detto dalla shell, Scrittura veste il tema e la carta resta quella del file", () => {
    expect(lookOf(null, "scrittura")).toBe("tema");
    expect(lookOf(null, "pagina")).toBe("file");
    expect(lookOf(null, "lettura")).toBe("file");
    expect(lookOf("adattato", "pagina")).toBe("adattato");
  });

  it("l'inchiostro è scuro solo di notte, e mai sulla carta del file", () => {
    expect(inkOf("dark", "adattato", "pagina")).toBe("dark");
    expect(inkOf("dark", null, "scrittura")).toBe("dark");
    expect(inkOf("dark", "file", "pagina")).toBe("light");
    expect(inkOf("dark", null, "lettura")).toBe("light");
    expect(inkOf("light", "adattato", "pagina")).toBe("light");
  });

  it("la carta è bianca quella del file, adattata le altre", () => {
    expect(paperOf("file", "pagina")).toBe("white");
    expect(paperOf(null, "pagina")).toBe("white");
    expect(paperOf("adattato", "lettura")).toBe("adapt");
    expect(paperOf(null, "scrittura")).toBe("adapt");
  });
});

describe("mountNight", () => {
  it("di notte, sulla carta adattata, scrive l'inchiostro scuro e dà al pittore la carta scura", async () => {
    const { fx } = night("adattato", { value: "dark" });
    expect(fx.context.state.get().ink).toBe("dark");
    await tick();
    expect(fx.setTone).toHaveBeenCalledTimes(1);
    expect(fx.setTone.mock.calls[0]![0]).not.toBeNull();
  });

  it("sulla carta del file il pittore dipinge i colori del file, anche di notte", async () => {
    const { fx } = night("file", { value: "dark" });
    expect(fx.context.state.get().ink).toBe("light");
    await tick();
    // Il tono era già nessuno: niente da ridipingere.
    expect(fx.setTone).not.toHaveBeenCalled();
  });

  it("segue l'aspetto che la shell cambia, e il modo", async () => {
    const { fx } = night("file", { value: "dark" });
    fx.context.state.set({ look: "adattato" });
    expect(fx.context.state.get().ink).toBe("dark");
    await tick();
    expect(fx.setTone).toHaveBeenLastCalledWith(expect.anything());
    fx.context.state.set({ look: "file" });
    await tick();
    expect(fx.context.state.get().ink).toBe("light");
    expect(fx.setTone).toHaveBeenLastCalledWith(null);
  });

  it("più cambi nello stesso giro ridipingono una volta sola", async () => {
    const { fx } = night("file", { value: "dark" });
    fx.context.state.set({ look: "adattato" });
    fx.context.state.set({ mode: "lettura" });
    fx.context.state.set({ mode: "pagina" });
    await tick();
    expect(fx.setTone).toHaveBeenCalledTimes(1);
  });

  it("il cambio di tema rilegge la carta anche a inchiostro fermo", async () => {
    const theme = { value: "dark" as Theme };
    const { fx, watch } = night("adattato", theme);
    await tick();
    expect(fx.setTone).toHaveBeenCalledTimes(1);
    watch.setAttribute("data-contrast", "high");
    await new Promise((resolve) => setTimeout(resolve, 0));
    await tick();
    expect(fx.setTone).toHaveBeenCalledTimes(2);
    theme.value = "light";
    watch.setAttribute("data-theme", "light");
    await new Promise((resolve) => setTimeout(resolve, 0));
    await tick();
    expect(fx.context.state.get().ink).toBe("light");
    expect(fx.setTone).toHaveBeenLastCalledWith(null);
  });

  it("smontata non ascolta più né lo stato né il tema", async () => {
    const { fx, watch, dispose } = night("file", { value: "dark" });
    dispose();
    fx.context.state.set({ look: "adattato" });
    watch.setAttribute("data-theme", "light");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fx.context.state.get().ink).toBe("light");
    expect(fx.setTone).not.toHaveBeenCalled();
  });
});
