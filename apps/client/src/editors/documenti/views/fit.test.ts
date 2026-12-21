// La colonna di Scrittura sul riquadro (`writingColumn`), con i numeri del prototipo.
import { describe, expect, it } from "vitest";
import { writingColumn } from "./fit";

const box = (width: number, dock: "basso" | "sinistra" | "destra" | null = null) => ({ width, height: 600, dock });

describe("la colonna di Scrittura", () => {
  it("è il riquadro meno il palco, in punti, meno i margini del prototipo", () => {
    expect(writingColumn(box(800), 1)).toBe(498);
    expect(writingColumn(box(800), 2)).toBe(213);
  });

  it("l'astuccio in piedi le toglie la sua striscia, quello in basso no", () => {
    expect(writingColumn(box(800, "sinistra"), 1)).toBe(462);
    expect(writingColumn(box(800, "basso"), 1)).toBe(498);
  });

  it("non va sotto la pagina più stretta del prototipo; lo zoom resta nei suoi limiti", () => {
    expect(writingColumn(box(300), 1)).toBe(168);
    expect(writingColumn(box(800), 5)).toBe(writingColumn(box(800), 2));
  });

  it("senza misure non dice niente", () => {
    expect(writingColumn(box(0), 1)).toBeNull();
  });
});
