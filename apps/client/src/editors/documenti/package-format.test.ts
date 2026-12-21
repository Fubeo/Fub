import { describe, expect, it } from "vitest";
import { packageFormatOf } from "./package-format";

describe("i file che si aprono a pacchetto", () => {
  it("sono i documenti, qualunque sia la cartella, il maiuscolo o la parte dell'indirizzo", () => {
    expect(packageFormatOf("Lettere/Lettera.DOCX")).toBe("docx");
    expect(packageFormatOf("Verbale.odt#pagina-2")).toBe("odt");
    expect(packageFormatOf("Appunti.rtf")).toBe("rtf");
    expect(packageFormatOf("Vecchio.doc")).toBe("doc");
    expect(packageFormatOf("Modello.dot")).toBe("dot");
  });

  it("e niente altro", () => {
    expect(packageFormatOf("Nota.md")).toBeNull();
    expect(packageFormatOf("Conti.xlsx")).toBeNull();
    expect(packageFormatOf("docx")).toBeNull();
    expect(packageFormatOf("Lettera.docx.md")).toBeNull();
  });
});
