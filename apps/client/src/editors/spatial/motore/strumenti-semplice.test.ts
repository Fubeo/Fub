import { describe, expect, it, vi } from "vitest";
import { DRAWING_COMMAND_FAMILY_PREPARE } from "../../../host/contract";
import { DEFAULT_SHAPES, shapesOf } from "../preferences";
import {
  allineaFormaDaStatoMotore,
  formaSempliceSpec,
  inviaOpzioneFormaSemplice,
  preparaStrumentoSemplice,
  STRUMENTI_DEL_MOTORE,
  strumentoRichiedeMotore,
  strumentoSempliceDisponibile,
} from "./strumenti-semplice";
import type { MotoreDelDisegno } from "./gesti";
import type { SessioneMotore } from "./sessione";

function mockMotore(reading: unknown = { stato: "pronta" }, refused: string | null = null): MotoreDelDisegno {
  const comando = vi.fn().mockResolvedValue({ refused, reading });
  const sessione = { comando } as unknown as SessioneMotore;
  return {
    adesso: () => sessione,
    pronta: async () => sessione,
    assente: () => null,
    riapri: () => {},
    perdite: () => [],
    trovate: () => {},
    quandoCambia: () => () => {},
  };
}

describe("motore/strumenti-semplice (Piano 8 T4)", () => {
  it("mappa rettangolo arrotondato, poligono e stella sugli id del motore e li prepara con la famiglia forme", async () => {
    expect(STRUMENTI_DEL_MOTORE.get("roundedRect")).toEqual({ engine: { id: "roundedRectangle" } });
    expect(STRUMENTI_DEL_MOTORE.get("polygon")).toEqual({ engine: { id: "polygon" } });
    expect(STRUMENTI_DEL_MOTORE.get("star")).toEqual({ engine: { id: "star" } });
    expect(strumentoRichiedeMotore("roundedRect")).toBe(true);
    expect(strumentoRichiedeMotore("rect")).toBe(false);
    expect(formaSempliceSpec("star")?.optionKey).toBe("points");

    const motore = mockMotore({ stato: "pronta" });
    expect(strumentoSempliceDisponibile("polygon", motore)).toBe(true);
    expect(strumentoSempliceDisponibile("polygon", undefined)).toBe(false);
    expect(await preparaStrumentoSemplice(motore, "roundedRect")).toBe("pronta");
    const sessione = motore.adesso() as SessioneMotore;
    expect(sessione.comando).toHaveBeenCalledWith({
      id: DRAWING_COMMAND_FAMILY_PREPARE,
      selection: [],
      value: { famiglia: "forme" },
    });
  });

  it("rifiuta in modo pulito quando il motore è spento o la famiglia non ha memoria", async () => {
    expect(await preparaStrumentoSemplice(undefined, "star")).toEqual({ errore: "motore" });
    const noMem = mockMotore(null, "no_memory");
    expect(await preparaStrumentoSemplice(noMem, "polygon")).toEqual({ errore: "no-memory" });
  });

  it("valida draw.shapes con limiti 0–400 e 3–24, invia le opzioni al motore e riallinea se il motore le adatta", () => {
    expect(shapesOf(null)).toEqual(DEFAULT_SHAPES);
    expect(shapesOf({ radius: -5, sides: 2, points: 99 })).toEqual(DEFAULT_SHAPES);
    expect(shapesOf({ radius: "abc", sides: 6.5, points: 8 })).toEqual({ radius: 12, sides: 6, points: 8 });
    expect(shapesOf({ radius: 24, sides: 8, points: 7 })).toEqual({ radius: 24, sides: 8, points: 7 });

    const opzione = vi.fn();
    expect(inviaOpzioneFormaSemplice(opzione, "roundedRect", { radius: 20, sides: 6, points: 5 })).toBe(true);
    expect(opzione).toHaveBeenCalledWith("roundedRectangle", "cornerRadius", 20);
    expect(inviaOpzioneFormaSemplice(opzione, "polygon", { radius: 20, sides: 8, points: 5 })).toBe(true);
    expect(opzione).toHaveBeenCalledWith("polygon", "sides", 8);
    expect(inviaOpzioneFormaSemplice(opzione, "star", { radius: 20, sides: 8, points: 7 })).toBe(true);
    expect(opzione).toHaveBeenCalledWith("star", "points", 7);

    expect(
      allineaFormaDaStatoMotore(
        "polygon",
        { options: { sides: 10 } } as never,
        { radius: 20, sides: 8, points: 7 },
      ),
    ).toEqual({ radius: 20, sides: 10, points: 7 });
  });
});
