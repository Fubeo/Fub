import { describe, expect, it } from "vitest";
import { EditorSelection, EditorState } from "@codemirror/state";
import { insertReferencesAt, insertReferencesAtCursor, markdownReference } from "./references";

const attachment = (link: string) => markdownReference({ kind: "attachment", link });

describe("il Markdown di un rimando", () => {
  it("incorpora ciò che la lettura sa mostrare e collega il resto col suo nome", () => {
    expect(attachment("allegati/foto.png")).toBe("![](allegati/foto.png)");
    expect(attachment("allegati/voce.mp3")).toBe("![](allegati/voce.mp3)");
    expect(attachment("allegati/relazione.pdf")).toBe("![](allegati/relazione.pdf)");
    expect(attachment("allegati/dati%20grezzi.zip")).toBe("[dati grezzi.zip](allegati/dati%20grezzi.zip)");
    expect(attachment("allegati/[bozza].docx")).toBe("[\\[bozza\\].docx](allegati/[bozza].docx)");
  });

  it("scrive una nota come wikilink col nome che la risolve", () => {
    expect(markdownReference({ kind: "note", name: "Progetti/Alpha" })).toBe("[[Progetti/Alpha]]");
  });

  it("scrive una nota come link Markdown col titolo quando il vault vuole i percorsi", () => {
    expect(markdownReference({ kind: "note", name: "Alpha [v2]", link: "../Progetti/Alpha%20%5Bv2%5D.md" }))
      .toBe("[Alpha \\[v2\\]](../Progetti/Alpha%20%5Bv2%5D.md)");
  });

  it("scrive una pagina web come link col titolo, e chiude fra <> un indirizzo con spazi o parentesi", () => {
    expect(markdownReference({ kind: "web", title: "Sito [beta]", url: "https://example.org/a" })).toBe("[Sito \\[beta\\]](https://example.org/a)");
    expect(markdownReference({ kind: "web", title: "W", url: "https://it.wikipedia.org/wiki/Fub_(app)" })).toBe("[W](<https://it.wikipedia.org/wiki/Fub_(app)>)");
  });
});

describe("i rimandi scritti al cursore", () => {
  /// `|` segna il cursore nel documento di partenza e in quello d'arrivo.
  const drop = (marked: string, text: string): string => {
    const at = marked.indexOf("|");
    let state = EditorState.create({ doc: marked.replace("|", ""), selection: EditorSelection.cursor(at) });
    const ran = insertReferencesAtCursor(text)({ state, dispatch: (tr) => { state = tr.state; } });
    expect(ran).toBe(true);
    const head = state.selection.main.head;
    return `${state.sliceDoc(0, head)}|${state.sliceDoc(head)}`;
  };
  const image = "![](attachments/schizzo.png)";

  it("un'immagine depositata in testa a una riga non si attacca al testo (IMP-720)", () => {
    expect(drop("|Il flusso lo disegno qui sotto.", image)).toBe(`${image}\n\n|Il flusso lo disegno qui sotto.`);
  });

  it("in mezzo o in fondo a una riga va in un blocco suo, staccata dalle righe vicine", () => {
    expect(drop("Prima |dopo", image)).toBe(`Prima\n\n${image}\n\n|dopo`);
    expect(drop("Testo|", image)).toBe(`Testo\n\n${image}|`);
    expect(drop("Sopra\n|\nSotto", image)).toBe(`Sopra\n\n${image}\n|\nSotto`);
    expect(drop("Sopra\n\n|\n\nSotto", image)).toBe(`Sopra\n\n${image}|\n\nSotto`);
    expect(drop("|", `${image}\n${image}`)).toBe(`${image}\n${image}|`);
  });

  it("in una voce, una citazione o una tabella resta dove cade, e un link resta nel testo", () => {
    expect(drop("- voce |", image)).toBe(`- voce ${image}|`);
    expect(drop("> citata |", image)).toBe(`> citata ${image}|`);
    expect(drop("|Vedi qui", "[dati.zip](a/dati.zip)")).toBe("[dati.zip](a/dati.zip)|Vedi qui");
  });

  it("lasciata dall'albero in un punto del testo, va in un blocco suo lì, non al cursore (IMP-720)", () => {
    // `^` è dove la voce cade, `|` il cursore prima e dopo.
    const at = (marked: string, text: string): string => {
      const point = marked.replace("|", "").indexOf("^");
      const plain = marked.replace("^", "");
      let state = EditorState.create({ doc: plain.replace("|", ""), selection: EditorSelection.cursor(plain.indexOf("|")) });
      const ran = insertReferencesAt(text, point)({ state, dispatch: (tr) => {
        expect(tr.isUserEvent("input.drop")).toBe(true);
        state = tr.state;
      } });
      expect(ran).toBe(true);
      const head = state.selection.main.head;
      return `${state.sliceDoc(0, head)}|${state.sliceDoc(head)}`;
    };
    expect(at("|Il flusso ^lo disegno qui sotto.", image)).toBe(`Il flusso\n\n${image}\n\n|lo disegno qui sotto.`);
    expect(at("Prima riga.|\n\n^Il flusso.", image)).toBe(`Prima riga.\n\n${image}\n\n|Il flusso.`);
    expect(at("Vedi ^qui|", "[[Alpha]]")).toBe("Vedi [[Alpha]]|qui");
  });

  it("una nota di sola lettura non cambia", () => {
    const state = EditorState.create({ doc: "x", extensions: EditorState.readOnly.of(true) });
    expect(insertReferencesAtCursor(image)({ state, dispatch: () => { throw new Error("scritto"); } })).toBe(false);
  });
});
