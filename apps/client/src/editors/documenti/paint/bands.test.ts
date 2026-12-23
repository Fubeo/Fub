import { describe, expect, it } from "vitest";
import type { PageDisplay } from "../engine/display";
import { bandFor, covers, LONG_PAGE_PT } from "./bands";

const list = (h: number, y?: readonly [number, number]): PageDisplay => ({ w: 595, h, skip: 0, d: [], ...(y ? { y } : {}) });

describe("le fasce di una pagina lunga", () => {
  it("una pagina corta si chiede intera", () => {
    expect(bandFor(842, [0, 600], 800)).toEqual({ need: [0, 842], ask: null });
    expect(bandFor(LONG_PAGE_PT, [0, 600], 800).ask).toBeNull();
  });

  it("una lunga si chiede con più margine di quello che serve, dentro la pagina in alto", () => {
    expect(bandFor(90_000, [5000.4, 6000.2], 800)).toEqual({ need: [4600, 6401], ask: [4200, 6801] });
    expect(bandFor(90_000, [0, 1000], 800)).toEqual({ need: [0, 1400], ask: [0, 1800] });
  });

  it("la lista intera ha tutto; quella di una fascia ciò che ci sta, e il bordo della pagina non conta", () => {
    expect(covers(list(842), [-100, 5000])).toBe(true);
    const band = list(9000, [4000, 6000]);
    expect(covers(band, [4000, 6000])).toBe(true);
    expect(covers(band, [3999, 5000])).toBe(false);
    expect(covers(band, [5000, 6001])).toBe(false);
    expect(covers(list(5500, [4000, 6000]), [5000, 7000])).toBe(true);
    expect(covers(list(9000, [0, 2000]), [-50, 1000])).toBe(true);
  });
});
