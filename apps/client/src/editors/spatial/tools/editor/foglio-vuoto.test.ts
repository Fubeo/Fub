import { describe, expect, it } from "vitest";
import { open } from "../test-support";
import { fraseLatoStrumenti, haInchiostro } from "./foglio-vuoto";

function svgModel(body: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" width="400" height="300">${body}</svg>`;
  return open(svg).engine.model!;
}

describe("tools/editor/foglio-vuoto (Piano 8 T14)", () => {
  it("considera vuoto un disegno con soli defs, title, gruppi vuoti e carta di Fub, e pieno con un oggetto anche nascosto", () => {
    expect(haInchiostro(null)).toBe(false);
    expect(
      haInchiostro(
        svgModel(
          `<title>Vuoto</title><defs><linearGradient id="g1"><stop offset="0" stop-color="#000"/></linearGradient></defs><rect id="fub-paper" fub:role="paper" x="0" y="0" width="400" height="300" fill="#ffffff"/><g id="l1" fub:layer="Livello 1"><g id="empty-group"></g></g>`,
        ),
      ),
    ).toBe(false);

    // Un oggetto nascosto conta come inchiostro (il foglio non è vuoto).
    expect(
      haInchiostro(
        svgModel(`<g id="l1" fub:layer="Livello 1"><rect id="r1" x="10" y="10" width="20" height="20" display="none"/></g>`),
      ),
    ).toBe(true);

    // Un'immagine conta come inchiostro.
    expect(
      haInchiostro(
        svgModel(`<g id="l1" fub:layer="Livello 1"><image id="i1" x="0" y="0" width="10" height="10" href="data:image/png;base64,"/></g>`),
      ),
    ).toBe(true);

    expect(fraseLatoStrumenti("basso")).toBe("qui sotto");
    expect(fraseLatoStrumenti("sinistra")).toBe("qui a sinistra");
    expect(fraseLatoStrumenti("destra")).toBe("qui a destra");
  });
});
