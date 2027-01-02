import { describe, expect, it } from "vitest";
import { reflowsText } from "./ink-reflow";
import type { CanvasNode } from "./model";

const card = (rest: Partial<CanvasNode>): CanvasNode => ({ id: "n", type: "file", x: 0, y: 0, width: 240, height: 120, ...rest });

describe("quali schede mandano a capo il testo sotto l'inchiostro", () => {
  it("una scheda di testo e una nota, con ognuna delle sue estensioni e con una sezione", () => {
    expect(reflowsText(card({ type: "text", text: "ciao" }))).toBe(true);
    for (const file of ["Appunti.md", "Appunti.MD", "Appunti.markdown", "Appunti.md#Uno"]) {
      expect(reflowsText(card({ file })), file).toBe(true);
    }
  });

  it("non un'immagine, un PDF, un gruppo o una pagina web", () => {
    for (const file of ["foto.png", "atti.pdf", "cartella.md/foto.png"]) expect(reflowsText(card({ file })), file).toBe(false);
    expect(reflowsText(card({ type: "group" }))).toBe(false);
    expect(reflowsText(card({ type: "link", url: "https://esempio.it/pagina.md" }))).toBe(false);
  });
});
