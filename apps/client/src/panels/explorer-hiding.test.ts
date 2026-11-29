// Le regole pure di ciò che l'albero nasconde o allunga: le annotazioni di un
// PDF dietro il PDF (UX-411) e l'estensione dei nomi uguali (UX-415).
import { describe, expect, it } from "vitest";
import { annotatedPdfOf, extensionOf, hiddenInTree, namesWithExtension, TREE_SHOWS_BY_DEFAULT } from "./explorer-hiding";

describe("le annotazioni di un PDF nell'albero", () => {
  it("sono di un PDF per nome, come il visore le cerca", () => {
    expect(annotatedPdfOf("Studio/Bando.pdf.fubann")).toBe("Studio/Bando.pdf");
    expect(annotatedPdfOf("Bando.PDF.fubann")).toBe("Bando.PDF");
    // Il visore cerca `${pdf}.fubann`: un'estensione scritta diversa non è sua.
    expect(annotatedPdfOf("Bando.pdf.FUBANN")).toBeNull();
    expect(annotatedPdfOf("Studio/.pdf.fubann")).toBeNull();
    expect(annotatedPdfOf("Schizzo.svg.fubann")).toBeNull();
    expect(annotatedPdfOf("Bando.pdf")).toBeNull();
  });

  it("di serie stanno dietro il PDF solo se il PDF è nello stesso livello", () => {
    const level = new Set(["Studio/Bando.pdf", "Studio/Bando.pdf.fubann", "Studio/Vecchio.pdf.fubann"]);
    expect(hiddenInTree("Studio/Bando.pdf.fubann", level, TREE_SHOWS_BY_DEFAULT)).toBe(true);
    // Il PDF rinominato, spostato o cestinato: le annotazioni restano una voce.
    expect(hiddenInTree("Studio/Vecchio.pdf.fubann", level, TREE_SHOWS_BY_DEFAULT)).toBe(false);
    expect(hiddenInTree("Studio/Bando.pdf", level, TREE_SHOWS_BY_DEFAULT)).toBe(false);
    expect(hiddenInTree("Studio/Bando.pdf.fubann", level, { xmp: true, annotations: true })).toBe(false);
  });

  it("gli XMP seguono la loro impostazione", () => {
    const level = new Set(["Foto/IMG.xmp"]);
    expect(hiddenInTree("Foto/IMG.xmp", level, TREE_SHOWS_BY_DEFAULT)).toBe(false);
    expect(hiddenInTree("Foto/IMG.xmp", level, { xmp: false, annotations: false })).toBe(true);
  });
});

describe("i nomi uguali nell'albero", () => {
  it("la Base accanto alla nota col suo nome mostra l'estensione, la nota no", () => {
    const ids = ["Letture/Indice letture.md", "Letture/Indice letture.base", "Letture/Dune.md", "Letture/Altro.base"];
    expect([...namesWithExtension(ids)]).toEqual(["Letture/Indice letture.base"]);
    expect(extensionOf("Letture/Indice letture.base")).toBe(".base");
  });

  it("senza distinguere le maiuscole, e due formati diversi la mostrano entrambi", () => {
    const ids = ["Verbale.docx", "verbale.odt", "Verbale.MD"];
    expect([...namesWithExtension(ids)].sort()).toEqual(["Verbale.docx", "verbale.odt"]);
  });

  it("un documento col nome della sua cartella, o di una cartella accanto, mostra l'estensione (UX-1809)", () => {
    const ids = ["Progetti/Progetti.base", "Progetti/Bando.md", "Progetti/Archivio.docx", "Progetti/progetti.md"];
    // La Base ha il nome della cartella che la contiene; il Word quello di una
    // cartella dello stesso livello. La nota Markdown resta col nome nudo.
    expect([...namesWithExtension(ids, ["Progetti", "archivio"])].sort()).toEqual(["Progetti/Archivio.docx", "Progetti/Progetti.base"]);
    // La radice non ha nome, e un nome vuoto non fa ombra a nessuno.
    expect(namesWithExtension(["Progetti.base"], [""]).size).toBe(0);
  });

  it("un nome solo resta com'è", () => {
    expect(namesWithExtension(["A.base", "B.md"]).size).toBe(0);
    expect(extensionOf("Cartella/.nascosto")).toBe("");
  });
});
