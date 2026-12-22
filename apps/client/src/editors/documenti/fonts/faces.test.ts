import { afterEach, describe, expect, it, vi } from "vitest";
import { BROKEN, webkitFaces } from "../../../ui/font-face-test-support";
import { createDocFontRegistry, faceWeight, type FontFaceLike, type FontFaceSetLike } from "./faces";

function setup(opts: { readonly failLoads?: number; readonly digest?: false } = {}) {
  const added = new Set<FontFaceLike>();
  const fontSet: FontFaceSetLike = { add: (f) => added.add(f), delete: (f) => added.delete(f) };
  let fail = opts.failLoads ?? 0;
  const createFace = vi.fn((name: string, _bytes: Uint8Array, _descriptors: { readonly weight: string; readonly style: string }) => {
    const face: FontFaceLike = {
      family: name,
      load: async () => {
        if (fail > 0) {
          fail -= 1;
          throw new Error("not a font");
        }
        return face;
      },
    };
    return face;
  });
  const digest = opts.digest === false ? undefined : async (bytes: Uint8Array) => [...bytes].join(".");
  const reg = createDocFontRegistry({ createFace, fontSet, ...(digest ? { digest } : {}) });
  return { reg, createFace, added };
}

afterEach(() => vi.unstubAllGlobals());

describe("le facce del motore nella finestra (T19)", () => {
  it("aprire e chiudere tante volte non lascia nessuna faccia, nemmeno quelle che il browser rifiuta (#920)", async () => {
    const { kept, made } = webkitFaces();
    const added = new Set<FontFaceLike>();
    const fontSet: FontFaceSetLike = { add: (f) => added.add(f), delete: (f) => added.delete(f) };
    for (let i = 0; i < 10; i++) {
      const reg = createDocFontRegistry({ fontSet });
      const name = await reg.register(1, new Uint8Array([1, 2, 3]), { weight: 400, italic: false });
      expect(reg.resolve(1)).toBe(name);
      expect(added.size).toBe(1);
      await expect(reg.register(2, new Uint8Array([BROKEN]), { weight: 400, italic: false })).rejects.toThrow();
      expect(reg.resolve(2)).toBeNull();
      reg.dispose();
    }
    expect(made()).toBe(20);
    expect(added.size).toBe(0);
    expect(kept.size).toBe(0);
  });

  it("gli stessi byte con lo stesso peso e stile: un FontFace e un nome, sotto ogni numero", async () => {
    const { reg, createFace, added } = setup();
    const bytes = new Uint8Array([1, 2, 3]);
    const regular = await reg.register(5, bytes, { weight: 400, italic: false });
    expect(await reg.register(9, bytes.slice(), { weight: 400, italic: false })).toBe(regular);
    expect(createFace).toHaveBeenCalledTimes(1);
    expect(reg.resolve(5)).toBe(regular);
    expect(reg.resolve(9)).toBe(regular);
    expect(reg.resolve(6)).toBeNull();
    // Gli stessi byte con un altro peso (un'istanza di un carattere variabile): un FontFace suo.
    const bold = await reg.register(6, bytes, { weight: 700, italic: false });
    expect(bold).not.toBe(regular);
    expect(createFace).toHaveBeenLastCalledWith(bold, bytes, { weight: "700", style: "normal" });
    expect(added.size).toBe(2);
    expect(reg.size()).toBe(2);

    reg.dispose();
    expect(added.size).toBe(0);
    expect(reg.size()).toBe(0);
    expect(reg.resolve(5)).toBeNull();
    await expect(reg.register(1, bytes, { weight: 400, italic: false })).rejects.toThrow("disposed");
  });

  it("un worker nuovo: i numeri si dimenticano e i FontFace restano; una registrazione nata prima non lega il suo numero", async () => {
    const { reg, createFace } = setup();
    const bytes = new Uint8Array([7]);
    const italic = await reg.register(1, bytes, { weight: 400, italic: true });
    const late = reg.register(2, new Uint8Array([8]), { weight: 400, italic: false });
    reg.forgetIds();
    await late;
    expect(reg.resolve(1)).toBeNull();
    expect(reg.resolve(2)).toBeNull();
    expect(await reg.register(3, bytes, { weight: 400, italic: true })).toBe(italic);
    expect(reg.resolve(3)).toBe(italic);
    expect(createFace).toHaveBeenCalledTimes(2);
  });

  it("byte che il browser non legge: rifiuta, non resta niente, e un'altra volta si riprova", async () => {
    const { reg, createFace, added } = setup({ failLoads: 1 });
    const bytes = new Uint8Array([4, 4]);
    await expect(reg.register(1, bytes, { weight: 400, italic: false })).rejects.toThrow("not a font");
    expect(reg.resolve(1)).toBeNull();
    expect(added.size).toBe(0);
    expect(await reg.register(1, bytes, { weight: 400, italic: false })).toMatch(/^fub-doc-/);
    expect(createFace).toHaveBeenCalledTimes(2);
  });

  it("l'impronta di serie distingue i byte", async () => {
    const { reg } = setup({ digest: false });
    const a = await reg.register(1, new Uint8Array([1, 2, 3]), { weight: 400, italic: false });
    const b = await reg.register(2, new Uint8Array([1, 2, 4]), { weight: 400, italic: false });
    expect(a).not.toBe(b);
    expect(await reg.register(3, new Uint8Array([1, 2, 3]), { weight: 400, italic: false })).toBe(a);
  });

  it("il peso: un intero fra 1 e 1000, lo stesso per il FontFace e per la tela", () => {
    expect(faceWeight(399.6)).toBe(400);
    expect(faceWeight(0)).toBe(1);
    expect(faceWeight(5000)).toBe(1000);
    expect(faceWeight(Number.NaN)).toBe(400);
  });
});
