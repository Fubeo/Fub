// I gruppi del blocco nella barra di formato (T11): quale blocco c'è sotto il
// cursore, e che cosa fanno i gesti di ciascuno sul testo.
import { describe, expect, it } from "vitest";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorSelection, EditorState, type TransactionSpec } from "@codemirror/state";
import type { SurfaceBlockGroup } from "../../../core/registry";
import type { SurfaceMenuEntry, SurfaceMenuItem } from "../../../core/editor-menu";
import { blockAt, markdownBlockGroup, selectionBlock, toggleCalloutFoldable, type BlockGroupHost } from "./block-groups";
import { parsed } from "./test-support";

const stateOf = (doc: string, anchor = 0, head = anchor): EditorState => {
  return parsed(EditorState.create({ doc, selection: EditorSelection.single(anchor, head), extensions: [markdown({ base: markdownLanguage })] }));
};

/// Una superficie finta: tiene lo stato, applica le modifiche, ricorda copie e
/// link aperti.
function hostOf(doc: string, at: number, { editable = true } = {}) {
  let state = stateOf(doc, at);
  const copied: string[] = [];
  const opened: [string, string | null, string | null][] = [];
  const host: BlockGroupHost = {
    read: (read) => read(state),
    write: (change) => {
      if (!editable) return false;
      const spec: TransactionSpec | null = change(state);
      if (!spec) return false;
      state = parsed(state.update(spec).state);
      return true;
    },
    view: () => false,
    editable: () => editable,
    copy: (text) => copied.push(text),
    openLink: (page, heading, block) => opened.push([page, heading, block]),
  };
  return { host, copied, opened, text: () => state.doc.toString() };
}

const item = (group: SurfaceBlockGroup | null, id: string): SurfaceMenuItem => {
  const found = group?.items.find((entry): entry is SurfaceMenuItem => typeof entry !== "string" && entry.id === id);
  if (!found) throw new Error(`nessuna voce ${id}`);
  return found;
};
const ids = (group: SurfaceBlockGroup | null): string[] =>
  (group?.items ?? []).map((entry: SurfaceMenuEntry) => (typeof entry === "string" ? entry : entry.id));

describe("il blocco sotto il cursore", () => {
  it("un compito in una citazione o in un riquadro ha il gruppo «Compito»", () => {
    const doc = "> [!tip] Titolo\n> testo\n> - [ ] uno\n\n> - [ ] due\n";
    expect(blockAt(stateOf(doc), doc.indexOf("uno"))?.kind).toBe("task");
    expect(blockAt(stateOf(doc), doc.indexOf("due"))?.kind).toBe("task");
    expect(blockAt(stateOf(doc), doc.indexOf("testo"))?.kind).toBe("callout");
  });

  it("dopo un riquadro annidato, la riga è di quello di fuori", () => {
    const doc = "> [!note] Fuori\n> > [!tip] Dentro\n> > interno\n>\n> esterno\n\n> citata\n> [!tip] in mezzo\n";
    const startAt = (text: string) => blockAt(stateOf(doc), doc.indexOf(text))?.start;
    expect(startAt("interno")).toBe(doc.indexOf("> > [!tip]"));
    expect(startAt("Dentro")).toBe(doc.indexOf("> > [!tip]"));
    expect(startAt("esterno")).toBe(0);
    // `[!tipo]` a metà di una citazione è testo, non una testata.
    expect(blockAt(stateOf(doc), doc.indexOf("in mezzo"))).toBeNull();

    const { host, text } = hostOf(doc, doc.indexOf("esterno"));
    const type = item(markdownBlockGroup(host, null), "markdown.callout.type");
    type.items!.find((entry): entry is SurfaceMenuItem => typeof entry !== "string" && entry.id === "markdown.callout.type.warning")!.run!();
    expect(text()).toBe(doc.replace("[!note]", "[!warning]"));
  });

  it("le colonne non hanno un tipo da cambiare, un riquadro dentro sì", () => {
    const doc = "> [!columns]\n> > [!column]\n> > testo\n> >\n> > > [!tip] Consiglio\n> > > corpo\n";
    expect(blockAt(stateOf(doc), doc.indexOf("testo"))).toBeNull();
    expect(blockAt(stateOf(doc), 4)).toBeNull();
    expect(blockAt(stateOf(doc), doc.indexOf("corpo"))?.start).toBe(doc.indexOf("> > > [!tip]"));
  });

  it("fra due blocchi, su un titolo o in un paragrafo non c'è un gruppo", () => {
    const doc = "- [ ] uno\n\n```js\nx\n```\n## Titolo\ntesto\n";
    expect(blockAt(stateOf(doc), doc.indexOf("\n\n") + 1)).toBeNull();
    expect(blockAt(stateOf(doc), doc.indexOf("Titolo"))).toBeNull();
    expect(blockAt(stateOf(doc), doc.indexOf("testo"))).toBeNull();
    expect(blockAt(stateOf(doc), 3)?.kind).toBe("task");
    expect(blockAt(stateOf(doc), doc.indexOf("x\n"))?.kind).toBe("code");
  });

  it("una selezione su più blocchi non ha gruppo; dentro un blocco sì", () => {
    const doc = "- [ ] uno\n- [ ] due\n\n> [!tip] Testa\n> corpo\n";
    expect(selectionBlock(stateOf(doc, 2, doc.indexOf("corpo")))).toBeNull();
    const head = doc.indexOf("Testa");
    expect(selectionBlock(stateOf(doc, head, doc.indexOf("corpo") + 2))?.kind).toBe("callout");
    const multi = EditorState.create({ doc, selection: EditorSelection.create([EditorSelection.cursor(2), EditorSelection.cursor(12)]), extensions: [markdown(), EditorState.allowMultipleSelections.of(true)] });
    expect(selectionBlock(multi)).toBeNull();
  });

  it("un recinto scelto coi Blocchi, che finisce subito dopo i ``` di chiusura, ha il suo gruppo", () => {
    const doc = "Testo\n\n```js\nx\n```\n\nDopo.\n";
    const from = doc.indexOf("```js");
    const to = doc.indexOf("```\n\nDopo") + 3;
    expect(selectionBlock(stateOf(doc, from, to))?.kind).toBe("code");
    expect(selectionBlock(stateOf(doc, to, from))?.kind).toBe("code");
    // Fino all'inizio del paragrafo dopo, la selezione prende anche lui.
    expect(selectionBlock(stateOf(doc, from, doc.indexOf("Dopo") + 1))).toBeNull();
  });
});

describe("i gruppi", () => {
  it("Compito: «Scadenza» porta il cursore in fondo al compito e apre il calendario della scadenza (#134)", () => {
    const doc = "- [ ] comprare il pane\naltro\n";
    const { host, text } = hostOf(doc, 4);
    const group = markdownBlockGroup(host, null);
    expect(group?.id).toBe("task");
    expect(group?.label).toBe("Compito");
    const due = item(group, "markdown.due");
    expect(due.label).toBe("Scadenza");
    expect(due.action).toBe("markdown.due");
    due.run?.();
    expect(host.read((state) => state.selection.main.head)).toBe(doc.indexOf("\n"));
    expect(text()).toBe(doc);
  });

  it("Compito: «Promemoria» porta il cursore in fondo al compito e apre la scelta del giorno e dell'ora", () => {
    const doc = "- [ ] comprare il pane\naltro\n";
    const { host, text } = hostOf(doc, 4);
    const group = markdownBlockGroup(host, null);
    expect(ids(group)).toEqual(["markdown.due", "markdown.reminder"]);
    const reminder = item(group, "markdown.reminder");
    expect(reminder.label).toBe("Promemoria");
    expect(reminder.icon).toBe("fmt-alarm");
    expect(reminder.action).toBe("markdown.reminder");
    reminder.run?.();
    expect(host.read((state) => state.selection.main.head)).toBe(doc.indexOf("\n"));
    expect(text()).toBe(doc);
  });

  it("Riquadro: il tipo si sceglie fra quelli noti, e «Ripiegabile» scrive e toglie il segno", () => {
    const doc = "> [!tip] Il punto\n> corpo\n";
    const { host, text } = hostOf(doc, doc.indexOf("corpo"));
    const group = markdownBlockGroup(host, null);
    expect(group?.id).toBe("callout");
    expect(ids(group)).toEqual(["markdown.callout.type", "markdown.callout.fold"]);
    const type = item(group, "markdown.callout.type");
    const warning = type.items!.find((entry): entry is SurfaceMenuItem => typeof entry !== "string" && entry.id === "markdown.callout.type.warning")!;
    expect(type.items!.some((entry) => typeof entry !== "string" && entry.checked === true && entry.id === "markdown.callout.type.tip")).toBe(true);
    warning.run?.();
    expect(text()).toBe("> [!warning] Il punto\n> corpo\n");
    const fold = item(markdownBlockGroup(host, null), "markdown.callout.fold");
    expect(fold.checked).toBe(false);
    fold.run?.();
    expect(text()).toBe("> [!warning]+ Il punto\n> corpo\n");
    expect(item(markdownBlockGroup(host, null), "markdown.callout.fold").checked).toBe(true);
    item(markdownBlockGroup(host, null), "markdown.callout.fold").run?.();
    expect(text()).toBe("> [!warning] Il punto\n> corpo\n");
  });

  it("la ripiegatura chiusa (`-`) si toglie come quella aperta", () => {
    const state = stateOf("> [!note]- Chiuso\n");
    const spec = toggleCalloutFoldable(state, 0)!;
    expect(state.update(spec).state.doc.toString()).toBe("> [!note] Chiuso\n");
  });

  it("Base: «A tutta pagina» apre la base", () => {
    const { host, opened } = hostOf("![[Opere.base]]\n", 3);
    const group = markdownBlockGroup(host, null);
    expect(group?.id).toBe("base");
    item(group, "markdown.link.open").run?.();
    expect(opened).toEqual([["Opere.base", null, null]]);
  });

  it("Trasclusione: «Apri l'origine» porta alla nota, al blocco", () => {
    const { host, opened } = hostOf("![[Riunioni/2026-11-04#^decisioni]]\n", 3);
    const group = markdownBlockGroup(host, null);
    expect(group?.id).toBe("transclusion");
    // Il blocco di un'altra nota è il blocco sincronizzato (T30).
    expect(group?.label).toBe("Blocco sincronizzato");
    item(group, "markdown.link.open").run?.();
    expect(opened).toEqual([["Riunioni/2026-11-04", null, "decisioni"]]);
    // Un PDF incorporato non è una trasclusione: è una scheda viva (T41).
    expect(markdownBlockGroup(hostOf("![[Atto.pdf]]\n", 3).host, null)?.id).toBe("card");
    // Un'immagine non è né l'una né l'altra.
    expect(markdownBlockGroup(hostOf("![[foto.png]]\n", 3).host, null)?.id).not.toBe("card");
    // Un disegno SVG sì (T46): si disegna sul posto.
    expect(markdownBlockGroup(hostOf("![[Schizzo.svg]]\n", 3).host, null)?.id).toBe("card");
  });

  it("Scheda: «Apri» alla parte, «Togli dalla nota» toglie l'embed e non il file", () => {
    const { host, opened, text } = hostOf("Prima\n\n![[Conti.xlsx#Budget]]\n\nDopo\n", 8);
    const group = markdownBlockGroup(host, null);
    expect(group?.label).toBe("Scheda");
    // T42: «Mostra come», la larghezza e «Affianca» prima di togliere; senza
    // un'altezza scritta, niente «Altezza normale», e senza un'altra scheda
    // vicina «Affianca» è spenta e dice perché.
    expect(ids(group)).toEqual([
      "markdown.link.open",
      "markdown.card.show",
      "markdown.card.width",
      "markdown.card.beside",
      "markdown.card.remove",
    ]);
    expect(item(group, "markdown.card.beside").enabled).toBe(false);
    expect(item(group, "markdown.card.beside").description).toBe("Serve un'altra scheda subito sopra o sotto.");
    item(group, "markdown.link.open").run?.();
    expect(opened).toEqual([["Conti.xlsx", "Budget", null]]);
    item(group, "markdown.card.remove").run?.();
    expect(text()).toBe("Prima\n\nDopo\n");
  });

  it("Scheda di un intervallo di foglio: «Stacca come tabella» c'è dove la superficie la sa fare (T52)", () => {
    const detached: unknown[] = [];
    const withDetach = (doc: string) => {
      const made = hostOf(doc, 8);
      made.host.detachCard = (card) => detached.push(card);
      return made.host;
    };
    const group = markdownBlockGroup(withDetach("Prima\n\n![[Conti.xlsx#'Conti 2025'!A1:C7]]\n\nDopo\n"), null);
    expect(ids(group)).toContain("markdown.card.detach");
    item(group, "markdown.card.detach").run?.();
    expect(detached).toEqual([{ start: 7, page: "Conti.xlsx", part: "'Conti 2025'!A1:C7" }]);
    // Un foglio intero, una cella sola, un PDF: niente.
    for (const doc of ["Prima\n\n![[Conti.xlsx]]\n", "Prima\n\n![[Conti.xlsx#Budget!C7]]\n", "Prima\n\n![[Atto.pdf#A1:B2]]\n"]) {
      expect(ids(markdownBlockGroup(withDetach(doc), null))).not.toContain("markdown.card.detach");
    }
    // Senza la superficie che legge i valori la voce non c'è.
    expect(ids(markdownBlockGroup(hostOf("Prima\n\n![[Conti.xlsx#A1:B2]]\n", 8).host, null))).not.toContain("markdown.card.detach");
  });

  it("Scheda di una cella sola: «Mostra come» offre «Valore nel testo» e lo scrive (T53)", () => {
    const { host, text } = hostOf("Prima\n\n![[Conti.xlsx#Budget!C7]]\n\nDopo\n", 8);
    const group = markdownBlockGroup(host, null);
    const show = (item(group, "markdown.card.show").items ?? []).filter((entry): entry is SurfaceMenuItem => typeof entry !== "string");
    expect(show.map((entry) => entry.id)).toEqual([
      "markdown.card.show.card",
      "markdown.card.show.link",
      "markdown.card.show.row",
      "markdown.card.show.value",
    ]);
    expect(show[3]).toMatchObject({ label: "Valore nel testo", checked: false });
    show[3]!.run?.();
    expect(text()).toBe("Prima\n\n![[Conti.xlsx#Budget!C7|value]]\n\nDopo\n");
    // Mostrata come valore: niente larghezza né «Affianca», ed è la voce scelta.
    const shown = markdownBlockGroup(hostOf("Prima\n\n![[Conti.xlsx#Budget!C7|value]]\n\nDopo\n", 8).host, null);
    expect(ids(shown)).toEqual(["markdown.link.open", "markdown.card.show", "markdown.card.remove"]);
    expect((item(shown, "markdown.card.show").items ?? [])[3]).toMatchObject({ checked: true });
    // Un intervallo non è una cella: niente «Valore nel testo».
    const range = markdownBlockGroup(hostOf("![[Conti.xlsx#Budget!A1:C7]]\n", 3).host, null);
    expect((item(range, "markdown.card.show").items ?? []).map((entry) => typeof entry === "string" ? entry : entry.id)).not.toContain("markdown.card.show.value");
  });

  it("Trasclusione: «Modifica qui» c'è per una sezione o un blocco, dove si scrive", () => {
    const edited: number[] = [];
    const withEdit = (doc: string, editable = true) => {
      const made = hostOf(doc, 3, { editable });
      made.host.editHere = (start) => {
        edited.push(start);
        return true;
      };
      return made.host;
    };
    const group = markdownBlockGroup(withEdit("testo\n\n![[Riunioni/2026-11-04#^decisioni]]\n"), "testo\n\n".length + 2);
    expect(ids(group)).toEqual(["markdown.link.open", "markdown.transclusion.edit"]);
    // Il blocco è un blocco sincronizzato (T30): si scrive dove sta.
    expect(group?.label).toBe("Blocco sincronizzato");
    expect(item(group, "markdown.transclusion.edit").label).toBe("Scrivi qui");
    item(group, "markdown.transclusion.edit").run?.();
    expect(edited).toEqual(["testo\n\n".length]);
    const section = markdownBlockGroup(withEdit("![[Diario#Riunione]]\n"), null);
    expect(section?.label).toBe("Trasclusione");
    expect(item(section, "markdown.transclusion.edit").label).toBe("Modifica qui");
    // La nota intera si apre e basta; in sola lettura non si scrive niente.
    expect(ids(markdownBlockGroup(withEdit("![[Diario]]\n"), null))).toEqual(["markdown.link.open"]);
    expect(ids(markdownBlockGroup(withEdit("![[Diario#^a1]]\n", false), null))).toEqual(["markdown.link.open"]);
    // Senza la trasclusione viva della superficie la voce non c'è.
    expect(ids(markdownBlockGroup(hostOf("![[Diario#^a1]]\n", 3).host, null))).toEqual(["markdown.link.open"]);
  });

  it("Tabella: Riga, Ordina e In foglio, i tre pulsanti del prototipo", () => {
    const doc = "| a | b |\n| - | - |\n| 1 | 2 |\n";
    const { host } = hostOf(doc, doc.indexOf("1"));
    const group = markdownBlockGroup(host, null);
    expect(group?.id).toBe("table");
    expect(group!.items.map((entry) => (typeof entry === "string" ? entry : [entry.label, entry.icon, entry.action]))).toEqual([
      ["Riga", "fmt-plus", "markdown.table.row.after"],
      ["Ordina", "fmt-sort", "markdown.table.sort.ascending"],
      // «In foglio» (T52): un'azione della tabella, spenta dove non si scrive.
      ["In foglio", "fmt-base", "markdown.table.sheet"],
    ]);
    // Tutte le righe della tabella sono lo stesso blocco.
    expect(blockAt(host.read((s) => s), 1)?.start).toBe(blockAt(host.read((s) => s), doc.indexOf("2"))?.start);
  });

  it("Codice: il linguaggio si riscrive dopo il recinto, e «Copia» copia il contenuto", () => {
    const doc = "```python\nprint(1)\n```\n";
    const { host, copied, text } = hostOf(doc, doc.indexOf("print"));
    const group = markdownBlockGroup(host, null);
    expect(group?.id).toBe("code");
    const language = item(group, "markdown.code.language");
    expect(language.label).toBe("Python");
    const rust = language.items!.find((entry): entry is SurfaceMenuItem => typeof entry !== "string" && entry.id === "markdown.code.language.rust")!;
    rust.run?.();
    expect(text()).toBe("```rust\nprint(1)\n```\n");
    item(markdownBlockGroup(host, null), "markdown.code.copy").run?.();
    expect(copied).toEqual(["print(1)"]);
  });

  it("Immagine: larghezza e testo alternativo, misurati soltanto quando il menu si apre", async () => {
    const { host } = hostOf("![Gatto](gatto.png)\n", 3);
    const group = markdownBlockGroup(host, null);
    expect(group?.id).toBe("image");
    expect(ids(group)).toEqual(["markdown.image.width", "markdown.image.replace"]);
    const width = item(group, "markdown.image.width");
    expect(width.items).toBeUndefined();
    const choices = await width.load!();
    expect(choices.length).toBeGreaterThan(0);
  });

  it("in sola lettura restano soltanto i gesti che non scrivono", () => {
    expect(markdownBlockGroup(hostOf("- [ ] uno\n", 3, { editable: false }).host, null)).toBeNull();
    expect(markdownBlockGroup(hostOf("> [!tip] x\n", 3, { editable: false }).host, null)).toBeNull();
    expect(markdownBlockGroup(hostOf("![Gatto](gatto.png)\n", 3, { editable: false }).host, null)).toBeNull();
    const code = markdownBlockGroup(hostOf("```js\nx\n```\n", 7, { editable: false }).host, null);
    expect(ids(code)).toEqual(["markdown.code.copy"]);
    expect(ids(markdownBlockGroup(hostOf("![[Opere.base]]\n", 3, { editable: false }).host, null))).toEqual(["markdown.link.open"]);
  });

  it("un punto dato (il tasto destro) sceglie il blocco lì, non quello del cursore", () => {
    const doc = "- [ ] uno\n\n```js\nx\n```\n";
    const { host } = hostOf(doc, 3);
    expect(markdownBlockGroup(host, doc.indexOf("x\n"))?.id).toBe("code");
  });
});
