import { describe, expect, it } from "vitest";
import "../../../../i18n/strings";
import { LINK_TARGET_ICON, linkTargetKind, linkTargetWords, namesNote, type LinkTargetKind } from "./link-target";
import { IT_MENU } from "../../../../i18n/catalog-it-menu";
import { EN_MENU } from "../../../../i18n/catalog-en-menu";

// Che cosa c'è dall'altra parte di un link: dal documento risolto se l'indice
// l'ha detto, altrimenti dal nome scritto, come lo legge il kernel.

describe("la specie del destinatario di un link", () => {
  it("dal nome scritto, prima della risposta dell'indice", () => {
    const cases: [string, LinkTargetKind][] = [
      ["Sig. Rossi", "note"],
      ["Diario.md", "note"],
      ["Bando.pdf", "pdf"],
      ["Bando.PDF#page=3", "pdf"],
      ["mare.jpg", "image"],
      ["Conti.xlsx", "sheet"],
      ["Lettera.docx", "document"],
      ["Schema.svg", "drawing"],
      ["Mappa.canvas", "canvas"],
      ["Dati.base", "base"],
      ["canzone.mp3", "audio"],
      ["gita.mp4", "video"],
      // Un'estensione che Fub non conosce non nomina un file: è una pagina.
      ["v1.2 note", "note"],
    ];
    for (const [written, kind] of cases) expect(linkTargetKind(written), written).toBe(kind);
  });

  it("dal documento risolto, che vince sul nome", () => {
    expect(linkTargetKind("Mappa", "Mappa.canvas")).toBe("canvas");
    expect(linkTargetKind("Bando", "allegati/Bando.pdf")).toBe("pdf");
    expect(linkTargetKind("archivio.zip", "archivio.zip")).toBe("file");
    expect(linkTargetKind("Nota", "cartella/Nota.md")).toBe("note");
    // Un destinatario che manca (`null`) torna al nome scritto.
    expect(linkTargetKind("Scena.pdf", null)).toBe("pdf");
  });

  it("ogni specie ha le sue parole in italiano e in inglese, e la sua icona", () => {
    const kinds = Object.keys(LINK_TARGET_ICON) as LinkTargetKind[];
    for (const kind of kinds) {
      for (const group of ["embed", "missing", ...(kind === "note" ? [] : ["link", "open"])]) {
        const key = `link_target.${group}.${kind}` as keyof typeof IT_MENU;
        expect(IT_MENU[key], key).toBeTruthy();
        expect(EN_MENU[key], key).toBeTruthy();
      }
      expect(LINK_TARGET_ICON[kind]).toBeTruthy();
    }
    expect(linkTargetWords("pdf", { embed: false, missing: false })).toEqual({ head: "Link al PDF", open: "Apri il PDF" });
    expect(linkTargetWords("image", { embed: true, missing: false }).head).toBe("Immagine incorporata");
    expect(linkTargetWords("sheet", { embed: true, missing: true }).head).toBe("Foglio che manca");
    expect(linkTargetWords("note", { embed: false, missing: false })).toEqual({ head: "Link alla nota", open: "Apri" });
  });
});

describe("un link che non trova niente", () => {
  it.each(["Mostra", "Viaggi/Torino", "Versione 2.1", "Sig. Rossi", "Diario.md"])("«%s» può nascere come nota", (name) => {
    expect(namesNote(name)).toBe(true);
  });

  it.each(["", "  ", "foto.png", "Lettera.docx", "Conti.xlsx", "Bando.pdf", "Dati.base", "Schema.svg", "Lettera.rtf", "Modello.dot", "Modello.dotx", "../fuori", "./qui"])("«%s» no", (name) => {
    expect(namesNote(name)).toBe(false);
  });
});
