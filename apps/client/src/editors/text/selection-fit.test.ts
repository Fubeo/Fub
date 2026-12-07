import { describe, expect, it } from "vitest";
import { clampSelectionRect } from "./selection-fit";

describe("clampSelectionRect", () => {
  it("ritaglia lo sbordo a sinistra e a destra dentro la colonna di testo", () => {
    expect(clampSelectionRect(0, 800, 104, 704)).toEqual({ left: 104, width: 600 });
  });

  it("lascia invariata una selezione già dentro la colonna di testo", () => {
    expect(clampSelectionRect(140, 220, 104, 704)).toEqual({ left: 140, width: 220 });
  });

  it("azzera la larghezza se il rettangolo è interamente fuori dalla colonna", () => {
    expect(clampSelectionRect(0, 80, 104, 704)).toEqual({ left: 104, width: 0 });
    expect(clampSelectionRect(720, 60, 104, 704)).toEqual({ left: 720, width: 0 });
  });
});
