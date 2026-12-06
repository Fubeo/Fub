// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  id: "fub.serie",
  catalog: [] as Array<{ manifest: { id: string; name: string } }>,
}));

vi.mock("../theme/theme", () => ({
  SERIES_THEME_ID: "fub.serie",
  currentThemeId: () => state.id,
  themeCatalog: async () => state.catalog,
}));

import { renderThemeStrip } from "./settings-temi";

describe("settings-temi (T11)", () => {
  it("mostra Scrittoio come tema attivo di serie e invoca il passaggio alla pagina Temi", async () => {
    state.id = "fub.serie";
    state.catalog = [];
    const onOpen = vi.fn();
    const strip = await renderThemeStrip(onOpen);
    expect(strip.className).toBe("prefs-theme-strip");
    expect(strip.querySelector(".prefs-theme-strip-name")?.textContent).toContain("Scrittoio");
    strip.querySelector<HTMLButtonElement>("button")!.click();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("mostra il nome del tema installato quando è attivo", async () => {
    state.id = "org.fub.carta";
    state.catalog = [{ manifest: { id: "org.fub.carta", name: "Carta calda" } }];
    const strip = await renderThemeStrip();
    expect(strip.dataset.themeId).toBe("org.fub.carta");
    expect(strip.querySelector(".prefs-theme-strip-name")?.textContent).toContain("Carta calda");
  });
});
