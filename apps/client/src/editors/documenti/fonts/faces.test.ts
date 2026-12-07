import { describe, expect, it, vi } from "vitest";
import { createDocFontRegistry, type FontFaceLike, type FontFaceSetLike } from "./faces";

describe("editors/documenti/fonts/faces (Piano 7 T19)", () => {
  it("registra una sola volta per gli stessi byte, risolve per stile e rimuove tutto allo smontaggio", async () => {
    const added = new Set<FontFaceLike>();
    const fontSet: FontFaceSetLike = {
      add: (f) => added.add(f),
      delete: (f) => added.delete(f),
    };
    const createFace = vi.fn((internalName: string) => {
      const face: FontFaceLike = {
        family: internalName,
        load: async () => face,
      };
      return face;
    });

    const reg = createDocFontRegistry({ createFace, fontSet });
    const bytesA = new Uint8Array([1, 2, 3, 4]);
    const bytesB = new Uint8Array([1, 2, 3, 5]);

    const name1 = await reg.register({ family: "Carlito", bold: false, italic: false }, bytesA);
    const name2 = await reg.register({ family: "carlito", bold: false, italic: false }, bytesA);
    expect(name1).toBe(name2);
    expect(createFace).toHaveBeenCalledTimes(1);
    expect(reg.size()).toBe(1);
    expect(reg.resolve({ family: "Carlito", bold: false, italic: false })).toBe(name1);

    const nameBold = await reg.register({ family: "Carlito", bold: true, italic: false }, bytesB);
    expect(nameBold).not.toBe(name1);
    expect(reg.size()).toBe(2);
    expect(added.size).toBe(2);

    reg.dispose();
    expect(reg.size()).toBe(0);
    expect(added.size).toBe(0);
  });
});
