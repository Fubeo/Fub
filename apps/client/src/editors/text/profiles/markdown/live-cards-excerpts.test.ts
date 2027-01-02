// @vitest-environment happy-dom
// Gli estratti delle schede vive (E25, T49): come si scrive la parte di un
// embed e dove va «Estrai» nella nota. Le schede montate in `live-cards.test.ts`.
import { describe, expect, it } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import { markdownGrammar } from "./grammar";
import { parsed } from "./test-support";
import { embedRangeAtLine, extractEmbedAt, liveCardPart, sheetExcerptPart } from "./live-cards";
import { pdfPassage } from "./media";
import { blockModel } from "./blocks/model";

/// Il testo dopo aver applicato `spec`, o quello di prima se non c'è.
function applied(state: EditorState, spec: TransactionSpec | null): string {
  return spec ? state.update(spec).state.doc.toString() : state.doc.toString();
}

/// Uno stato col Markdown letto e il modello dei blocchi, come nella Scrittura.
function mdState(doc: string): EditorState {
  return parsed(EditorState.create({ doc, extensions: [markdown({ base: markdownGrammar }), blockModel] }));
}

describe("gli estratti: la parte dell'embed", () => {
  it("un passo di PDF si legge come lo scrive Obsidian, col colore o senza", () => {
    expect(pdfPassage("#page=2&selection=4,0,4,163")).toEqual({ page: 2, selection: "4,0,4,163" });
    expect(pdfPassage("#page=12&selection=1,2,3,4&color=yellow")).toEqual({ page: 12, selection: "1,2,3,4" });
    expect(pdfPassage("#page=2")).toBeNull();
    expect(pdfPassage("#selection=4,0,4,163")).toBeNull();
    expect(pdfPassage("#page=0&selection=4,0,4,163")).toBeNull();
    expect(pdfPassage("#page=2&selection=4,0")).toBeNull();
    expect(pdfPassage("#page=2&selection=4,0,4,163&altro=1")).toBeNull();
    expect(pdfPassage("#Budget!A1")).toBeNull();
    expect(pdfPassage(null)).toBeNull();
    expect(liveCardPart("#page=2&selection=4,0,4,163")).toBe("p. 2 · un passo");
  });

  it("un estratto di foglio si scrive come in una formula; ciò che romperebbe il collegamento no", () => {
    expect(sheetExcerptPart("Budget", "B2:C4")).toBe("Budget!B2:C4");
    expect(sheetExcerptPart("Budget", "$b$2:$c$4")).toBe("Budget!B2:C4");
    expect(sheetExcerptPart("Conti 2025", "A1")).toBe("'Conti 2025'!A1");
    expect(sheetExcerptPart("L'anno", "A1")).toBe("'L''anno'!A1");
    // Un nome che sembra una cella va fra apici.
    expect(sheetExcerptPart("A1", "B2")).toBe("'A1'!B2");
    expect(sheetExcerptPart("Conti#2", "A1")).toBeNull();
    expect(sheetExcerptPart("Conti|2", "A1")).toBeNull();
    expect(sheetExcerptPart("Budget", "Totali")).toBeNull();
    expect(sheetExcerptPart("", "A1")).toBeNull();
  });

  it("«Estrai» scrive sotto la scheda, staccato da righe vuote; dentro un riquadro, sotto il riquadro", () => {
    const at = (doc: string, line: number, part: string): string => {
      const state = mdState(doc);
      // L'embed dove sta nella riga, anche dentro un riquadro `>`.
      const row = state.doc.line(line);
      const range = { from: row.from + row.text.indexOf("![["), to: row.from + row.text.lastIndexOf("]]") + 2 };
      return applied(state, extractEmbedAt(state, range, part));
    };
    expect(at("![[Conti.xlsx#Budget]]\n\nDopo\n", 1, "Budget!B2:C4"))
      .toBe("![[Conti.xlsx#Budget]]\n\n![[Conti.xlsx#Budget!B2:C4]]\n\nDopo\n");
    expect(at("![[Conti.xlsx|640x300]]\nDopo", 1, "'Conti 2025'!A1"))
      .toBe("![[Conti.xlsx|640x300]]\n\n![[Conti.xlsx#'Conti 2025'!A1]]\n\nDopo");
    expect(at("Prima\n\n![[Archivio/Conti.xlsx]]", 3, "A1:B2"))
      .toBe("Prima\n\n![[Archivio/Conti.xlsx]]\n\n![[Archivio/Conti.xlsx#A1:B2]]");
    // Un estratto di un estratto: un altro intervallo dello stesso file.
    expect(at("![[Conti.xlsx#Budget!A1:E7]]\n", 1, "Budget!B2:C3"))
      .toBe("![[Conti.xlsx#Budget!A1:E7]]\n\n![[Conti.xlsx#Budget!B2:C3]]\n");
    // Nelle colonne (T42) l'estratto va sotto il riquadro, non dentro.
    const columns = "> [!columns]\n> ![[Conti.xlsx]]\n>\n> ![[A.pdf]]\n\nDopo";
    expect(at(columns, 2, "Conti!A1"))
      .toBe("> [!columns]\n> ![[Conti.xlsx]]\n>\n> ![[A.pdf]]\n\n![[Conti.xlsx#Conti!A1]]\n\nDopo");
    const state = mdState("![[Conti.xlsx]]");
    const range = embedRangeAtLine(state, 0)!;
    expect(extractEmbedAt(state, range, "Bud|get!A1")).toBeNull();
    expect(extractEmbedAt(state, { from: 0, to: 4 }, "A1")).toBeNull();
  });
});
