import { describe, expect, it } from "vitest";
import "../../../../../i18n/strings";
import { plainText } from "../../../../../ui/notify";
import { commentWrittenNotice, replyWrittenNotice, shortened } from "./notice";

// Gli avvisi dopo un commento o una risposta: il sorgente scritto nel file,
// accorciato a 24 caratteri come il prototipo, dentro un pezzo di codice.

describe("gli avvisi dei commenti", () => {
  it("accorcia passo e testo a 24 caratteri, con «…» solo se taglia", () => {
    expect(shortened("breve")).toBe("breve");
    expect(shortened("a".repeat(24))).toBe("a".repeat(24));
    expect(shortened("a".repeat(30))).toBe(`${"a".repeat(24)}…`);
    // Un carattere fuori dal piano base conta uno, non due.
    expect(shortened("😀".repeat(25))).toBe(`${"😀".repeat(24)}…`);
  });

  it("il commento su un passo mostra passo e messaggio; su un punto solo il messaggio", () => {
    const long = "Da confermare con il fornitore entro venerdì";
    const parts = commentWrittenNotice("la data dell'inaugurazione del museo", "Anna", "2026-11-09 11:48", long, false);
    expect(parts[0]).toBe("Commento scritto nel testo: ");
    expect(parts[1]).toEqual({ code: "{==la data dell'inaugurazio…==}{>>@Anna 2026-11-09 11:48: Da confermare con il for…<<}" });
    expect(plainText(commentWrittenNotice(null, null, "2026-11-09 11:48", "Qui", false))).toBe("Commento scritto nel testo: {>>2026-11-09 11:48: Qui<<}");
  });

  it("la risposta mostra il messaggio accodato", () => {
    expect(plainText(replyWrittenNotice("Marta Rinaldi", "2026-11-09 11:50", "Va bene", false))).toBe("Risposta aggiunta in coda: {>>@Marta Rinaldi 2026-11-09 11:50: Va bene<<}");
  });
});
