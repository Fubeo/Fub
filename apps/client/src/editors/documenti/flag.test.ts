import { describe, expect, it } from "vitest";

import { editorDocumentiNuovo, packageFormatOf } from "./flag";

describe("la bandiera dell'editor nuovo dei documenti", () => {
  it("si accende con ?documenti=wordcraft in una build di sviluppo", () => {
    expect(editorDocumentiNuovo("?documenti=wordcraft", true)).toBe(true);
    expect(editorDocumentiNuovo("?documento=lettera&documenti=wordcraft", true)).toBe(true);
  });

  it("senza la query, o con un altro valore, resta spenta", () => {
    expect(editorDocumentiNuovo("", true)).toBe(false);
    expect(editorDocumentiNuovo("?documenti=rich", true)).toBe(false);
    expect(editorDocumentiNuovo("?documento=lettera", true)).toBe(false);
  });

  it("nella build vera non esiste", () => {
    expect(editorDocumentiNuovo("?documenti=wordcraft", false)).toBe(false);
  });

  it("accesa, i documenti si aprono a pacchetto col loro formato; spenta, nessuno", () => {
    expect(packageFormatOf("Lettere/Lettera.DOCX", true)).toBe("docx");
    expect(packageFormatOf("Verbale.odt#pagina-2", true)).toBe("odt");
    expect(packageFormatOf("Vecchio.doc", true)).toBe("doc");
    expect(packageFormatOf("Modello.dot", true)).toBe("dot");
    expect(packageFormatOf("Nota.md", true)).toBeNull();
    expect(packageFormatOf("docx", true)).toBeNull();
    expect(packageFormatOf("Lettera.docx", false)).toBeNull();
  });
});
