// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { createPreviewPanel } from "./pannello";
import { registeredSceneIds } from "./scene";

describe("anteprima dal vivo e registro scene (T9/T12)", () => {
  it("registra la scena win e le sette scene aggiuntive", () => {
    const ids = registeredSceneIds();
    for (const id of ["win", "foglio", "scrittura", "formula", "griglia", "vault", "data", "firma"]) {
      expect(ids).toContain(id);
    }
  });

  it("mostra la scena richiesta, cambia scena, applica i valori ed evidenzia hl", () => {
    const handle = createPreviewPanel("win", {
      "appearance.density": "compact",
      "appearance.bars": "marked",
      "appearance.accent": 210,
    });
    const win = handle.element.querySelector<HTMLElement>(".pw-win")!;
    expect(win).not.toBeNull();
    expect(win.dataset.density).toBe("compact");
    expect(win.dataset.bars).toBe("marked");
    expect(win.style.getPropertyValue("--pv-hue")).toBe("210");

    handle.highlight(".pw-rail");
    expect(handle.element.querySelector<HTMLElement>(".pw-rail")!.dataset.pvHl).toBe("true");
    handle.highlight(null);
    expect(handle.element.querySelector("[data-pv-hl]")).toBeNull();

    handle.show("foglio", { "appearance.body": 18 });
    const foglio = handle.element.querySelector<HTMLElement>(".pv-scene--foglio")!;
    expect(foglio).not.toBeNull();
    expect(foglio.style.getPropertyValue("--pv-size")).toBe("18px");

    // Una scena sconosciuta ricade su `win`.
    handle.show("inesistente", {});
    expect(handle.element.querySelector(".pw-win")).not.toBeNull();
  });
});
