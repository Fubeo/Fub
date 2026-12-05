import { describe, expect, it } from "vitest";
import { ANCHOR_TOLERANCE_PX, chooseReadingAnchor, readingCorrection } from "./embed-anchor";

// La regola del punto di lettura (UX-019): quale riga resta ferma quando un
// incorporato arriva, e di quanto scorrere perché ci resti.
describe("il punto di lettura all'arrivo di un incorporato", () => {
  const arriving = { from: 100, to: 140 };
  const after = { from: 141, to: 200, top: 1300 };

  it("se il punto di lettura cade sull'incorporato, tiene ferma la prima riga dopo", () => {
    // La vista parte a 1000; l'incorporato va da 1100 a 1171, il punto di
    // lettura (a un terzo) cade dentro di lui.
    const reading = { from: 100, to: 140, top: 1100 };
    expect(chooseReadingAnchor(arriving, reading, after, 1000)).toEqual({ pos: 141, offset: 300 });
  });

  it("se il punto di lettura sta su un'altra riga, tiene ferma quella", () => {
    const reading = { from: 40, to: 99, top: 1020 };
    expect(chooseReadingAnchor(arriving, reading, after, 1000)).toEqual({ pos: 40, offset: 20 });
    const below = { from: 141, to: 200, top: 1250 };
    expect(chooseReadingAnchor(arriving, below, after, 1000)).toEqual({ pos: 141, offset: 250 });
  });

  it("un incorporato in fondo alla nota non ha niente sotto da tenere fermo", () => {
    expect(chooseReadingAnchor(arriving, { from: 100, to: 140, top: 1100 }, null, 1000)).toBeNull();
  });

  it("la correzione riporta la riga dov'era: l'incorporato è cresciuto di 90 px sopra di lei", () => {
    const anchor = { pos: 141, offset: 300 };
    // La riga è scesa da 1300 a 1390 con la vista ferma: si scorre di 90.
    expect(readingCorrection(anchor, 1390, 1000)).toBe(90);
    // Una scheda che si accorcia: si scorre indietro.
    expect(readingCorrection(anchor, 1240, 1000)).toBe(-60);
    // Già corretta (la vista è scesa con lei): niente.
    expect(readingCorrection(anchor, 1390, 1090)).toBe(0);
  });

  it("un arrotondamento entro la tolleranza non è un salto", () => {
    const anchor = { pos: 141, offset: 300 };
    expect(readingCorrection(anchor, 1300 + ANCHOR_TOLERANCE_PX, 1000)).toBe(0);
    expect(readingCorrection(anchor, 1300 + ANCHOR_TOLERANCE_PX + 1, 1000)).toBe(ANCHOR_TOLERANCE_PX + 1);
  });
});
