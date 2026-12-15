// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { createSimpleMoveTracker, formatMovePill, numeroDellaMossa, traslazioneDi } from "./sposta-copia";

describe("editors/spatial/tools/editor/sposta-copia (Piano 8 T5)", () => {
  it("registra, ignora spostamenti nulli o non finiti e azzera l'ultima mossa", () => {
    const tracker = createSimpleMoveTracker();
    expect(tracker.get()).toBeNull();
    tracker.record(0, 0, false);
    tracker.record(Number.NaN, 3, false);
    expect(tracker.get()).toBeNull();
    tracker.record(12, -4, true);
    expect(tracker.get()).toEqual({ dx: 12, dy: -4, copia: true });
    tracker.clear();
    expect(tracker.get()).toBeNull();
  });

  it("la pastiglia dice il verso con le frecce e i valori assoluti come la banda: un decimale, la virgola", () => {
    expect(formatMovePill(12, 4)).toBe("→ 12  ↓ 4");
    expect(formatMovePill(-8, -3)).toBe("← 8  ↑ 3");
    expect(numeroDellaMossa(-12.345)).toBe("12,3");
    expect(numeroDellaMossa(1234.56)).toBe("1234,6");
    expect(formatMovePill(-0.25, 7.04)).toBe("← 0,3  ↓ 7");
  });

  it("dalla matrice dell'anteprima prende solo una traslazione pura", () => {
    expect(traslazioneDi([1, 0, 0, 1, 12, -4])).toEqual([12, -4]);
    expect(traslazioneDi([2, 0, 0, 2, 12, -4])).toBeNull();
    expect(traslazioneDi([0.866, 0.5, -0.5, 0.866, 0, 0])).toBeNull();
    expect(traslazioneDi(null)).toBeNull();
  });
});
