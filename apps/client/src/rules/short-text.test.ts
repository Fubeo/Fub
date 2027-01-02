import { describe, expect, it } from "vitest";
import { cutText, shortText } from "./short-text";

describe("un testo accorciato", () => {
  it("resta com'è se ci sta", () => {
    expect(cutText("ciao", 4)).toBe("ciao");
    expect(shortText("ciao", 4)).toBe("ciao");
    expect(shortText("a😀", 3)).toBe("a😀");
  });

  it("si ferma al limite, puntini compresi", () => {
    expect(cutText("abcdef", 3)).toBe("abc");
    expect(shortText("abcdef", 4)).toBe("abc…");
  });

  it("non spezza un emoji a cavallo del limite", () => {
    expect(cutText("ab😀cd", 3)).toBe("ab");
    expect(cutText("ab😀cd", 4)).toBe("ab😀");
    expect(shortText("ab😀cd", 4)).toBe("ab…");
    expect(shortText("ab😀cd", 5)).toBe("ab😀…");
  });
});
