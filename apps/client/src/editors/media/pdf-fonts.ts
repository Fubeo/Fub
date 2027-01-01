// Il `document` che pdf.js riceve per i caratteri di un PDF.
//
// pdf.js aspetta ogni faccia con `loaded` o `load()`: in WebKit chi chiede
// quelle promesse tiene viva la faccia, coi suoi byte, finché vive la finestra,
// anche a PDF chiuso (#920, `ui/font-face.ts`). Qui la faccia risponde da sé,
// dal suo `status`, e quella del sistema (`local()`) si carica passando da
// `document.fonts`, che non la trattiene.

type Faces = Pick<FontFaceSet, "add" | "delete" | "load">;

/** Dà a `face` un `loaded` e un `load()` suoi, al posto di quelli di WebKit. */
function answerForItself(face: FontFace, faces: Faces): void {
  const native = face.load;
  const ready = async (): Promise<FontFace> => {
    if (face.status === "unloaded" || face.status === "loading") {
      const family = face.family.replace(/^(["'])(.*)\1$/, "$2").replace(/["\\]/g, "\\$&");
      await faces.load(`16px "${family}"`);
    }
    if (face.status === "loaded") return face;
    if (face.status === "error") throw new Error("the browser cannot read this font");
    return native.call(face);
  };
  let asked: Promise<FontFace> | undefined;
  const once = () => (asked ??= ready());
  Object.defineProperty(face, "loaded", { configurable: true, get: once });
  Object.defineProperty(face, "load", { configurable: true, value: once });
}

/** `doc` com'è, tranne `fonts`: le facce che pdf.js vi aggiunge non restano in memoria. */
export function pdfOwnerDocument(doc: Document): Document {
  const faces: Faces | undefined = doc.fonts;
  if (!faces) return doc;
  const fonts = {
    add(face: FontFace) {
      // Prima in `document.fonts`: `load` cerca lì la famiglia.
      faces.add(face);
      answerForItself(face, faces);
      return fonts;
    },
    delete: (face: FontFace) => faces.delete(face),
  };
  return new Proxy(doc, {
    get(target, key) {
      if (key === "fonts") return fonts;
      const value: unknown = Reflect.get(target, key, target);
      // I metodi del DOM vogliono il vero `document` come `this`.
      return typeof value === "function" ? value.bind(target) : value;
    },
    set: (target, key, value) => Reflect.set(target, key, value, target),
  });
}
