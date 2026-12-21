// La colonna di Scrittura sul riquadro (`writingColumn`), con i numeri del prototipo.
import { describe, expect, it } from "vitest";
import { CARD_SIDES, fitBox, writingColumn } from "./fit";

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

describe("la colonna nella scheda di una nota", () => {
  const scroller = (clientWidth: number) => ({ clientWidth, clientHeight: 300 }) as HTMLElement;

  it("nel riquadro la misura è quella che scorre; nella scheda il palco non toglie i suoi margini", () => {
    expect(fitBox(scroller(800), null)).toEqual({ width: 800, height: 300, dock: null });
    const pane = writingColumn(fitBox(scroller(640), null), 1)!;
    const card = writingColumn(fitBox(scroller(640), null, true), 1, CARD_SIDES)!;
    // Tutta la larghezza della scheda (640 px sono 480 punti) meno i soli margini della sua pagina.
    expect(card).toBe(480 - CARD_SIDES);
    expect(card).toBeGreaterThan(pane);
  });

  it("una scheda non ancora misurata resta senza misure", () => {
    expect(fitBox(scroller(0), null, true).width).toBe(0);
    expect(writingColumn(fitBox(scroller(0), null, true), 1, CARD_SIDES)).toBeNull();
  });
});
