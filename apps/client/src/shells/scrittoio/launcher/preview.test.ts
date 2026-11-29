// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

vi.mock("../../../host/query", () => ({ renderPreview: async () => ({ html: "" }) }));

import { openLifetime } from "../../../ui/lifetime";
import { createPreview } from "./preview";

describe("il quadro di un comando nell'anteprima della palette (UX-024)", () => {
  it("la descrizione si legge come prosa: il grassetto senza asterischi, la sintassi in codice", () => {
    const lifetime = openLifetime();
    const preview = createPreview(lifetime);
    preview.describe({
      key: "c:settings.export",
      title: "Esporta le impostazioni",
      text: "Scrive le scelte **decise** in `fub-settings.json`.",
      facts: [],
    });
    const text = preview.element.querySelector(".launcher-preview-text")!;
    expect(text.textContent).toBe("Scrive le scelte decise in fub-settings.json.");
    expect(text.querySelector("strong")!.textContent).toBe("decise");
    expect(text.querySelector("code")!.textContent).toBe("fub-settings.json");
    lifetime.close();
  });
});
