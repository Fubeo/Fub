// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { BROKEN, webkitFaces } from "../../ui/font-face-test-support";
import { makePdfJsLoader, PDFJS_VERSION, type PdfJsModule } from "./pdf-engine";
import { pdfOwnerDocument } from "./pdf-fonts";

/// `document.fonts` col solo necessario: `load` carica le facce della famiglia.
function fontSet() {
  const held = new Set<FontFace>();
  const load = vi.fn(async (font: string) => {
    for (const face of held) if (font.includes(`"${face.family}"`)) Object.assign(face, { status: "loaded" });
    return [...held];
  });
  const set = { add: (face: FontFace) => held.add(face), delete: (face: FontFace) => held.delete(face), load };
  Object.defineProperty(document, "fonts", { configurable: true, value: set });
  return { held, load };
}

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "fonts");
});

describe("i caratteri di un PDF (#920)", () => {
  it("aperti come fa pdf.js, non restano in memoria a PDF chiuso", async () => {
    const { kept } = webkitFaces();
    const { held } = fontSet();
    const fonts = pdfOwnerDocument(document).fonts;
    const face = new FontFace("g_d0_f1", new Uint8Array([1]));
    fonts.add(face);
    expect(held.has(face)).toBe(true);
    expect(await face.loaded).toBe(face);
    fonts.delete(face);
    expect(held.size).toBe(0);
    expect(kept.size).toBe(0);
  });

  it("uno che non si legge si rifiuta ancora, e pdf.js ripiega", async () => {
    const { kept } = webkitFaces();
    fontSet();
    const face = new FontFace("rotto", new Uint8Array([BROKEN]));
    pdfOwnerDocument(document).fonts.add(face);
    await expect(face.loaded).rejects.toThrow();
    expect(kept.size).toBe(0);
  });

  it("uno del sistema si carica passando da `document.fonts`", async () => {
    const { kept } = webkitFaces();
    const { load } = fontSet();
    const face = Object.assign(new FontFace("g_d0_sf1", new Uint8Array([1])), { status: "unloaded" });
    pdfOwnerDocument(document).fonts.add(face);
    expect(await face.load()).toBe(face);
    expect(load).toHaveBeenCalledWith('16px "g_d0_sf1"');
    expect(kept.size).toBe(0);
  });

  it("il resto del documento è quello vero", () => {
    fontSet();
    const owner = pdfOwnerDocument(document);
    const made = owner.createElement("div");
    owner.body.append(made);
    expect(made.ownerDocument).toBe(document);
    expect(made.parentNode).toBe(document.body);
    expect(owner.defaultView).toBe(document.defaultView);
    made.remove();
  });

  it("il motore lo dà a pdf.js", async () => {
    fontSet();
    const getDocument = vi.fn<PdfJsModule["getDocument"]>(() => {
      throw new Error("basta così");
    });
    const load = makePdfJsLoader(async () => ({ version: PDFJS_VERSION, GlobalWorkerOptions: { workerSrc: "" }, getDocument }), `${location.origin}/pdf.worker.js`);
    await expect(load(new Uint8Array([1]))).rejects.toThrow();
    const owner = getDocument.mock.calls[0]?.[0].ownerDocument;
    expect(owner?.fonts).toBeDefined();
    expect(owner?.fonts).not.toBe(document.fonts);
  });
});
