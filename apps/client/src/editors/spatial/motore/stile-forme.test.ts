import { describe, expect, it } from "vitest";
import { formaConRiempimento, stilePerFormaClient, stilePerMotore, TINTA_OPACITY } from "./stile-forme";

describe("motore/stile-forme (Piano 8 T23)", () => {
  it("applica Vuoto, Tinta (0.14) e Pieno alle 5 forme chiuse e moltiplica le opacità a 3 decimali", () => {
    for (const tool of [
      "rect",
      "ellipse",
      { engine: { id: "roundedRectangle" } },
      { engine: { id: "polygon" } },
      { engine: { id: "star" } },
    ] as const) {
      expect(formaConRiempimento(tool)).toBe(true);
      expect(stilePerMotore(tool, { color: "#0072b2", width: 2, shapeFill: "vuoto" })).toEqual({
        stroke: "#0072b2",
        width: 2,
        fill: null,
      });
      expect(stilePerMotore(tool, { color: "#0072b2", width: 2, shapeFill: "tinta" })).toEqual({
        stroke: "#0072b2",
        width: 2,
        fill: "#0072b2",
        fill_opacity: TINTA_OPACITY,
      });
      expect(stilePerMotore(tool, { color: "#0072b2", width: 2, shapeFill: "pieno" })).toEqual({
        stroke: "#0072b2",
        width: 2,
        fill: "#0072b2",
      });
    }

    // Opacità moltiplicata e arrotondata a 3 decimali + colore di riempimento separato nel Completo.
    expect(
      stilePerMotore("rect", {
        color: "#112233",
        width: 3,
        shapeFill: "tinta",
        fillOpacity: 0.5,
        strokeOpacity: 0.75,
        fillColor: "#44aa88",
        fullWorkspace: true,
      }),
    ).toEqual({
      stroke: "#112233",
      width: 3,
      fill: "#44aa88",
      fill_opacity: 0.07,
      stroke_opacity: 0.75,
    });
  });

  it("lascia linee, frecce, testo, copertura e annotazioni PDF invariati senza riempimento", () => {
    expect(stilePerMotore("line", { color: "#0072b2", width: 2, shapeFill: "tinta" })).toEqual({
      stroke: "#0072b2",
      width: 2,
      fill: null,
    });
    expect(stilePerMotore("arrow", { color: "#0072b2", width: 2, shapeFill: "pieno" })).toEqual({
      stroke: "#0072b2",
      width: 2,
      fill: null,
    });
    expect(stilePerMotore("rect", { color: "#0072b2", width: 2, shapeFill: "tinta", isPdfFolio: true })).toEqual({
      stroke: "#0072b2",
      width: 2,
      fill: null,
    });
    expect(stilePerFormaClient("cover", { color: "#000000", width: 4, shapeFill: "tinta" })).toEqual({
      color: "#000000",
      width: 4,
    });
    expect(stilePerFormaClient("rect", { color: "#0072b2", width: 2, shapeFill: "tinta", isPdfFolio: true })).toEqual({
      color: "#0072b2",
      width: 2,
    });
  });
});
