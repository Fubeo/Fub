import { describe, expect, it } from "vitest";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorSelection, EditorState, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { CompletionContext, insertCompletionText, type CompletionResult } from "@codemirror/autocomplete";
import {
  blockContext,
  blockIds,
  blockSource,
  diagramFenceContext,
  diagramTemplateSource,
  emojiContext,
  emojiSource,
  matchEmoji,
  headingContext,
  headingSource,
  noteCompletions,
  tagCompletions,
  tagContext,
  tagSource,
  tagSegment,
  vaultBlockContext,
  vaultBlockQuery,
  vaultBlockSource,
  VAULT_BLOCKS_MAX,
  vaultHeadingContext,
  vaultHeadingSource,
  wikilinkContext,
  wikilinkSource,
} from "./completions";
import type { VaultBlockNote, VaultBlockPort } from "./blocks/vault-blocks";
import { parsed } from "./test-support";

// Niente `EditorView` qui (vitest gira in node, senza DOM): le sorgenti CM6 si
// esercitano headless con un `CompletionContext` costruito su un
// `EditorState`, che è pura struttura dati.
function ctxAt(doc: string, pos: number, explicit = false): CompletionContext {
  return new CompletionContext(
    parsed(EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] })),
    pos,
    explicit,
  );
}

describe("wikilinkContext", () => {
  it("riconosce un [[ aperto e la query digitata", () => {
    expect(wikilinkContext("vedi [[Alp")).toEqual({ from: 7, query: "Alp" });
  });

  it("subito dopo [[ la query è vuota ma il contesto è attivo", () => {
    expect(wikilinkContext("[[")).toEqual({ from: 2, query: "" });
  });

  it("un link già chiuso non è un contesto", () => {
    expect(wikilinkContext("vedi [[Alpha]] e altro")).toBeNull();
  });

  it("in una riga con altri link conta l'ULTIMO [[ aperto", () => {
    expect(wikilinkContext("vedi [[Alpha]] e [[Be")).toEqual({ from: 19, query: "Be" });
  });

  it("gli accenti passano intatti nella query", () => {
    expect(wikilinkContext("[[Città")).toEqual({ from: 2, query: "Città" });
  });

  it("un a-capo dopo il [[ spegne il contesto", () => {
    expect(wikilinkContext("[[Alpha\nriga dopo")).toBeNull();
  });

  it("senza [[ non c'è contesto", () => {
    expect(wikilinkContext("testo qualsiasi")).toBeNull();
  });
});

describe("tagContext", () => {
  it("riconosce un tag a metà riga", () => {
    expect(tagContext("nota su #ru")).toEqual({ from: 8, query: "ru" });
  });

  it("supporta le gerarchie", () => {
    expect(tagContext("#area/lav")).toEqual({ from: 0, query: "area/lav" });
  });

  it("il # degli heading seguito da spazio non è un tag", () => {
    expect(tagContext("# Heading")).toBeNull();
    expect(tagContext("## ")).toBeNull();
  });

  it("un # dentro una parola (a#b) non è un tag", () => {
    expect(tagContext("a#b")).toBeNull();
  });

  it("un # nudo a inizio riga apre il contesto (heading o tag lo decide il seguito)", () => {
    expect(tagContext("#")).toEqual({ from: 0, query: "" });
  });

  it("guarda solo la riga corrente", () => {
    expect(tagContext("#altro\ntesto #qui")).toEqual({ from: 13, query: "qui" });
  });
});

describe("noteCompletions", () => {
  const docs = ["Alpha.md", "Progetti/Beta.md", "Progetti/Alpha.md", "Note.backup"];

  it("label = nome pagina, detail = path", () => {
    const beta = noteCompletions(docs, false).find((c) => c.label === "Beta");
    expect(beta).toMatchObject({ label: "Beta", detail: "Progetti/Beta.md", apply: "Beta]]" });
  });

  it("gli omonimi in cartelle diverse si inseriscono col path senza estensione", () => {
    const [root, nested] = noteCompletions(docs, false).filter((c) => c.label === "Alpha");
    expect(root.apply).toBe("Alpha]]");
    expect(nested.apply).toBe("Progetti/Alpha]]");
  });

  it("con ]] già presente l'inserimento non chiude di nuovo", () => {
    const beta = noteCompletions(docs, true).find((c) => c.label === "Beta")!;
    expect(afterChoice("[[B]]", { from: 2, options: [beta] }, 3)).toBe("[[Beta]]¦");
  });

  it("una nota col # nel nome prende un link Markdown al posto di tutto il [[", () => {
    const [open] = noteCompletions(["Corsi/C #.md"], false);
    expect(afterChoice("vedi [[C", { from: 7, options: [open!] }, 8)).toBe("vedi [C #](/Corsi/C%20%23.md)¦");
    const [closed] = noteCompletions(["Corsi/C #.md"], true);
    expect(afterChoice("[[C]] e poi", { from: 2, options: [closed!] }, 3)).toBe("[C #](/Corsi/C%20%23.md)¦ e poi");
    expect(afterChoice("[[C#Le basi|corso]]", { from: 2, options: [closed!] }, 3)).toBe("[corso](/Corsi/C%20%23.md#Le%20basi)¦");
  });

  it("il nome pagina segue la regola di pageName anche sui nomi ostili", () => {
    const backup = noteCompletions(docs, false).find((c) => c.detail === "Note.backup");
    expect(backup?.label).toBe("Note");
  });
});

describe("tagCompletions", () => {
  it("label = #nome, detail = conteggio", () => {
    expect(tagCompletions([{ name: "rust", count: 2 }])).toEqual([
      { label: "#rust", detail: "2", type: "keyword" },
    ]);
    expect(tagCompletions([{ name: "area/lavoro", count: 7 }])[0].label).toBe("#area/lavoro");
  });
});

/// Il testo dopo la scelta della prima voce, col cursore al posto di `¦`.
function afterChoice(doc: string, res: CompletionResult, pos: number): string {
  const option = res.options[0]!;
  const to = res.to ?? pos;
  let state = EditorState.create({ doc, selection: { anchor: pos } });
  if (typeof option.apply === "function") {
    const view = { get state() { return state; }, dispatch(spec: TransactionSpec) { state = state.update(spec).state; } };
    option.apply(view as unknown as EditorView, option, res.from, to);
  } else {
    state = state.update(insertCompletionText(state, option.apply ?? option.label, res.from, to)).state;
  }
  const text = state.doc.toString();
  return `${text.slice(0, state.selection.main.head)}¦${text.slice(state.selection.main.head)}`;
}

describe("wikilinkSource (headless)", () => {
  const searchNotes = async () => ["Alpha.md", "Progetti/Beta.md"];

  it("dentro [[ propone le note, dal punto giusto", async () => {
    const doc = "vedi [[Al";
    const res = (await wikilinkSource(searchNotes)(ctxAt(doc, doc.length))) as CompletionResult;
    expect(res).not.toBeNull();
    expect(res.from).toBe(7);
    // In fondo «Crea «Al»»: nessuna nota si chiama così (scrittura #95).
    expect(res.options.map((o) => o.label)).toEqual(["Alpha", "Beta", "Al"]);
    expect(res.options[0].apply).toBe("Alpha]]");
  });

  it("con ]] subito dopo il cursore non chiude di nuovo, e il cursore esce dal link", async () => {
    const doc = "vedi [[Al]] fine";
    const res = (await wikilinkSource(searchNotes)(ctxAt(doc, 9))) as CompletionResult;
    expect(afterChoice(doc, res, 9)).toBe("vedi [[Alpha]]¦ fine");
    const alias = "vedi [[Al|lei]] fine";
    const named = (await wikilinkSource(searchNotes)(ctxAt(alias, 9))) as CompletionResult;
    expect(afterChoice(alias, named, 9)).toBe("vedi [[Alpha|lei]]¦ fine");
  });

  it("una nota col `#` nel nome resta fra le proposte scritto il `#`", async () => {
    const notes = async () => ["Corsi/C #.md", "C.md"];
    const at = async (doc: string) => wikilinkSource(notes)(ctxAt(doc, doc.length));
    const res = (await at("vedi [[c #")) as CompletionResult;
    expect(res.from).toBe(7);
    expect(res.options.map((o) => o.label)).toEqual(["C #"]);
    expect(await at("vedi [[C#Tit")).toBeNull();
    expect(await at("vedi [[#")).toBeNull();
    expect(await at("vedi [[C #|a")).toBeNull();
  });

  it("con più cursori la scelta vale per tutti, come prima", async () => {
    const doc = "[[Al]]\n[[Al]]";
    const res = (await wikilinkSource(searchNotes)(ctxAt(doc, 4))) as CompletionResult;
    let state = EditorState.create({
      doc,
      selection: EditorSelection.create([EditorSelection.cursor(4), EditorSelection.cursor(11)]),
      extensions: EditorState.allowMultipleSelections.of(true),
    });
    const view = { get state() { return state; }, dispatch(spec: TransactionSpec) { state = state.update(spec).state; } };
    (res.options[0]!.apply as (...args: unknown[]) => void)(view, res.options[0], res.from, res.to);
    expect(state.doc.toString()).toBe("[[Alpha]]\n[[Alpha]]");
  });

  it("fuori dalla prima riga il range resta sulla riga del cursore", async () => {
    // Il range finiva a `inizio riga + posizione`: oltre la fine del
    // documento, e Invio falliva lasciando il posto all'a capo.
    const closed = "prima riga\nvedi [[Al]] fine";
    const atClose = closed.indexOf("]]");
    const res = (await wikilinkSource(searchNotes)(ctxAt(closed, atClose))) as CompletionResult;
    expect(res.from).toBe(closed.indexOf("[[") + 2);
    expect(res.to).toBe(atClose);
    expect(afterChoice(closed, res, atClose)).toBe("prima riga\nvedi [[Alpha]]¦ fine");

    const open = "prima riga\nvedi [[Al";
    const tail = (await wikilinkSource(searchNotes)(ctxAt(open, open.length))) as CompletionResult;
    expect(tail.to).toBe(open.length);
  });

  /// La riga dopo la scelta della prima voce col cursore al `¦`; `null` senza proposte.
  async function chosen(spec: string, source = wikilinkSource(searchNotes)): Promise<string | null> {
    const at = spec.indexOf("¦");
    const doc = spec.slice(0, at) + spec.slice(at + 1);
    const res = (await source(ctxAt(doc, at))) as CompletionResult | null;
    return res && afterChoice(doc, res, at).replace("¦", "");
  }

  it("dopo l'alias o dopo un titolo già scritto non propone note, che li cancellerebbero", async () => {
    for (const spec of ["[[Nota|ali¦", "[[Nota|ali¦as]]", "[[Nota|¦]]", "[[Nota#Uno#Due¦]]", "[[Nota#^due parole¦]]", "[[Nota#Uno|ali¦]]"]) {
      expect(await chosen(spec), spec).toBeNull();
    }
    // Sul nome, l'alias e il titolo che seguono restano.
    expect(await chosen("[[Al¦|alias]] fine")).toBe("[[Alpha|alias]] fine");
    expect(await chosen("[[A¦l#Uno]] fine")).toBe("[[Alpha#Uno]] fine");
  });

  it("un link aperto in mezzo a una riga non si porta via il testo che segue", async () => {
    expect(await chosen("vedi [[Al¦ e poi altro")).toBe("vedi [[Alpha]] e poi altro");
    expect(await chosen("vedi [[Al¦ e poi #tag")).toBe("vedi [[Alpha]] e poi #tag");
    expect(await chosen("vedi [[Al¦ e [[Beta]]")).toBe("vedi [[Alpha]] e [[Beta]]");
    const headings = headingSource(async () => [{ text: "Piano", level: 1 }]);
    expect(await chosen("vedi [[Alpha#Pi¦ e poi altro", headings)).toBe("vedi [[Alpha#Piano]] e poi altro");
    expect(await chosen("vedi [[Alpha#Pi¦ e [[Beta]]", headings)).toBe("vedi [[Alpha#Piano]] e [[Beta]]");
    const blocks = blockSource(async () => [{ id: "abc", text: "x" }]);
    expect(await chosen("vedi [[Alpha#^a¦ e poi altro", blocks)).toBe("vedi [[Alpha#^abc]] e poi altro");
  });

  it("in una cella di tabella la barra resta protetta: `\\|` finisce il campo dalla `\\`", async () => {
    expect(await chosen(String.raw`| [[Al¦\|al]] | b |`)).toBe(String.raw`| [[Alpha\|al]] | b |`);
    expect(await chosen(String.raw`| [[A¦l\|al]] | b |`)).toBe(String.raw`| [[Alpha\|al]] | b |`);
    const headings = headingSource(async () => [{ text: "Piano", level: 1 }]);
    expect(await chosen(String.raw`| [[Alpha#Pi¦\|al]] | b |`, headings)).toBe(String.raw`| [[Alpha#Piano\|al]] | b |`);
    const vault = vaultHeadingSource(async () => [{ doc: "Alpha.md", text: "Piano", level: 1 }]);
    expect(await chosen(String.raw`| [[##Pi¦\|al]] | b |`, vault)).toBe(String.raw`| [[Alpha#Piano\|al]] | b |`);
    const blocks = blockSource(async () => [{ id: "abc", text: "x" }]);
    expect(await chosen(String.raw`| [[Alpha#^a¦\|al]] | b |`, blocks)).toBe(String.raw`| [[Alpha#^abc\|al]] | b |`);
  });

  it("un titolo scelto prima di un altro titolo non chiude il link nel mezzo", async () => {
    const headings = headingSource(async () => [{ text: "Piano", level: 1 }]);
    expect(await chosen("[[Alpha#Pi¦#Sotto]] fine", headings)).toBe("[[Alpha#Piano#Sotto]] fine");
  });

  it("la barra della cella dopo un link non chiuso non è la sua: il link si chiude", async () => {
    expect(await chosen("| [[Al¦| b |")).toBe("| [[Alpha]]| b |");
  });

  it("fuori contesto risponde null: nessun popup", async () => {
    const doc = "testo normale";
    expect(await wikilinkSource(searchNotes)(ctxAt(doc, doc.length))).toBeNull();
  });

  // --- il §21.5, e le due righe che lo rendono vero ------------------------

  it("la sorgente riceve il PREFISSO digitato, non una domanda senza argomenti", async () => {
    // È tutta la voce: prima la sorgente chiedeva l'elenco intero e il filtro
    // lo faceva CodeMirror; adesso la domanda porta con sé ciò che si è
    // scritto, e a filtrare è chi ha l'indice.
    const requestedPrefixes: string[] = [];
    const source = async (prefix: string) => {
      requestedPrefixes.push(prefix);
      return ["Alpha.md"];
    };
    const doc = "vedi [[Alp";
    await wikilinkSource(source)(ctxAt(doc, doc.length));
    expect(requestedPrefixes).toEqual(["Alp"]);
  });

  it("su [[ appena aperto il prefisso è vuoto: cosa proporre lo decide chi inietta", async () => {
    const requestedPrefixes: string[] = [];
    const source = async (prefix: string) => {
      requestedPrefixes.push(prefix);
      return ["Recente.md"];
    };
    const doc = "vedi [[";
    const res = (await wikilinkSource(source)(ctxAt(doc, doc.length))) as CompletionResult;
    expect(requestedPrefixes).toEqual([""]);
    expect(res.options.map((o) => o.label)).toEqual(["Recente"]);
  });

  it("niente validFor e filter: false — CM6 non rifiltra e non riordina", async () => {
    // Le due metà della stessa decisione. `validFor` faceva ripartire la
    // sorgente una volta per `[[`: con la query sul prefisso deve ripartire a
    // ogni battuta, o si rifiltrerebbe una finestra vecchia. E `filter: false`
    // difende l'ordine del kernel: senza, il fuzzy di CodeMirror rimescolerebbe
    // una rilevanza calcolata dove ci sono i dati per calcolarla.
    const doc = "vedi [[Al";
    const res = (await wikilinkSource(searchNotes)(ctxAt(doc, doc.length))) as CompletionResult;
    expect(res.validFor).toBeUndefined();
    expect(res.filter).toBe(false);
  });

  it("l'ordine di chi cerca è l'ordine proposto", async () => {
    // Il kernel ordina per pertinenza, e `noteCompletions` è un map: se un
    // giorno diventasse un sort, questo banco diventa rosso.
    const source = async () => ["Zeta.md", "Alpha.md", "Mu.md"];
    const doc = "vedi [[a";
    const res = (await wikilinkSource(source)(ctxAt(doc, doc.length))) as CompletionResult;
    expect(res.options.map((o) => o.label)).toEqual(["Zeta", "Alpha", "Mu", "a"]);
  });
});

describe("tagSource (headless)", () => {
  const listTags = async () => [
    { name: "rust", count: 2 },
    { name: "area/lavoro", count: 1 },
  ];

  it("su un token # propone i tag con il conteggio", async () => {
    const doc = "nota #ru";
    const res = (await tagSource(listTags)(ctxAt(doc, doc.length))) as CompletionResult;
    expect(res).not.toBeNull();
    expect(res.from).toBe(5);
    expect(res.options).toEqual([
      { label: "#rust", detail: "2", type: "keyword" },
      { label: "#area/lavoro", detail: "1", type: "keyword" },
    ]);
  });

  it("un tag Unicode fuori dal codice conserva gli offset in code unit", async () => {
    const doc = "nota 🎯 #città";
    const res = (await tagSource(listTags)(ctxAt(doc, doc.length))) as CompletionResult;
    expect(res.from).toBe(8);
    expect(res.to).toBe(doc.length);
  });

  it("dentro un link aperto non propone tag, dopo il link sì", async () => {
    for (const doc of ["vedi [[C #", "vedi [[#ru", "vedi [[C #ru]]"]) {
      const pos = doc.endsWith("]]") ? doc.length - 2 : doc.length;
      expect(await tagSource(listTags)(ctxAt(doc, pos)), doc).toBeNull();
    }
    const after = "vedi [[C]] #ru";
    expect(await tagSource(listTags)(ctxAt(after, after.length))).not.toBeNull();
  });

  it("dentro il codice inline non propone tag", async () => {
    const doc = "`🎯 #città`";
    expect(await tagSource(listTags)(ctxAt(doc, doc.length - 1))).toBeNull();
  });

  it("dentro una fence non propone tag", async () => {
    const doc = "```\n#città\n```";
    const pos = doc.indexOf("#") + "#città".length;
    expect(await tagSource(listTags)(ctxAt(doc, pos))).toBeNull();
  });

  it("su un heading risponde null", async () => {
    const doc = "# Heading";
    expect(await tagSource(listTags)(ctxAt(doc, doc.length))).toBeNull();
  });
});

describe("tagSegment", () => {
  it("completa fino alla prossima barra, poi il resto intero", () => {
    expect(tagSegment("#pro", "#progetti/fub/alfa")).toBe("#progetti/");
    expect(tagSegment("#progetti", "#progetti/fub")).toBe("#progetti/");
    expect(tagSegment("#progetti/", "#progetti/fub/alfa")).toBe("#progetti/fub/");
    expect(tagSegment("#progetti/", "#progetti/fub")).toBeNull();
    expect(tagSegment("#ru", "#rust")).toBeNull();
  });

  it("le maiuscole non contano, e un'etichetta trovata altrove parte dal primo segmento", () => {
    expect(tagSegment("#PRO", "#progetti/fub")).toBe("#progetti/");
    expect(tagSegment("#fub", "#progetti/fub")).toBe("#progetti/");
  });
});

describe("diagramFenceContext", () => {
  const at = (doc: string, pos = doc.length) => diagramFenceContext(ctxAt(doc, pos).state, pos);

  it("nel corpo di un recinto mermaid ancora aperto, con la chiusura da aggiungere", () => {
    expect(at("```mermaid\nfl")).toEqual({ from: 11, to: 13, query: "fl", indent: "", close: "\n```" });
  });

  it("in un recinto chiuso non aggiunge niente, e tiene la marca d'apertura", () => {
    const doc = "```mermaid\nfl\n```";
    expect(at(doc, 13)).toMatchObject({ query: "fl", close: "" });
    expect(at("~~~~Mermaid\nse")).toMatchObject({ query: "se", close: "\n~~~~" });
  });

  it("su una riga vuota del corpo la parola è vuota", () => {
    const doc = "Testo.\n\n```mermaid\n\n```";
    expect(at(doc, doc.indexOf("\n```", 10))).toMatchObject({ query: "", close: "" });
  });

  it("i commenti %% e le righe vuote non contano: la direttiva di stile può stare prima", () => {
    expect(at("```mermaid\n%% stile: aurora\n\nga")).toMatchObject({ query: "ga" });
  });

  it("dentro una lista o una citazione porta il rientro della riga", () => {
    expect(at("- voce\n\n  ```mermaid\n  fl")).toMatchObject({ query: "fl", indent: "  ", close: "\n  ```" });
    expect(at("> ```mermaid\n> pi")).toMatchObject({ query: "pi", indent: "> ", close: "\n> ```" });
  });

  it("un corpo che ha già un diagramma non è un contesto", () => {
    const doc = "```mermaid\nflowchart LR\n  A --> B\nx\n```";
    expect(at(doc, doc.indexOf("x\n") + 1)).toBeNull();
    const after = "```mermaid\nfl\n  A --> B\n```";
    expect(at(after, 13)).toBeNull();
  });

  it("né la riga d'apertura, né la chiusura, né testo dopo il cursore, né un altro linguaggio", () => {
    expect(at("```mermaid")).toBeNull();
    expect(at("```mermaid\n\n```", 12)).toBeNull();
    expect(at("```mermaid\n\n```", 15)).toBeNull();
    expect(at("```mermaid\nfl altro", 13)).toBeNull();
    expect(at("```python\nfl")).toBeNull();
    expect(at("fl")).toBeNull();
  });
});

describe("diagramTemplateSource (headless)", () => {
  const today = () => new Date(2026, 9, 1);

  it("scrivendo la prima parola propone i modelli che nomina, già pronti da inserire", async () => {
    const doc = "```mermaid\nseq";
    const res = await diagramTemplateSource(today)(ctxAt(doc, doc.length)) as CompletionResult;
    expect(res).toMatchObject({ from: 11, to: doc.length, filter: false });
    expect(res.options.map((option) => [option.label, option.detail, option.section])).toEqual([
      ["Sequenza", "sequenceDiagram", "Modelli di diagramma"],
    ]);
    expect(res.options[0]!.info).toBe("Messaggi fra partecipanti, nel tempo");
    const apply = res.options[0]!.apply as string;
    expect(apply.startsWith("sequenceDiagram\n  autonumber\n")).toBe(true);
    expect(apply.endsWith("il giro completo\n```")).toBe(true);
  });

  it("su una riga vuota solo a richiesta, e allora tutti e quattordici", async () => {
    const doc = "```mermaid\n\n```";
    // Senza richiesta risponde subito, senza caricare i modelli.
    expect(diagramTemplateSource(today)(ctxAt(doc, 11))).toBeNull();
    const res = await diagramTemplateSource(today)(ctxAt(doc, 11, true)) as CompletionResult;
    expect(res.options).toHaveLength(14);
    expect(res.options[0]!.label).toBe("Diagramma di flusso");
  });

  it("il Gantt parte dal giorno iniettato, rientrato come la riga", async () => {
    const doc = "- piano\n\n  ```mermaid\n  gan";
    const res = await diagramTemplateSource(today)(ctxAt(doc, doc.length)) as CompletionResult;
    const apply = res.options[0]!.apply as string;
    expect(apply).toContain("\n      Ricerca :done, r1, 2026-10-01, 5d\n");
    expect(apply.endsWith("\n  ```")).toBe(true);
  });

  it("una parola che non nomina niente non apre il popup", async () => {
    const doc = "```mermaid\nzzz";
    expect(await diagramTemplateSource(today)(ctxAt(doc, doc.length))).toBeNull();
  });

  it("dentro il recinto le note e i tag restano zitti", async () => {
    const doc = "```mermaid\n[[Al";
    expect(await wikilinkSource(async () => ["Alpha.md"])(ctxAt(doc, doc.length))).toBeNull();
  });
});

describe("titoli nei wikilink", () => {
  it("riconosce il titolo di una nota e quello della nota stessa", () => {
    expect(headingContext("vedi [[Alpha#Pia")).toEqual({ from: 13, query: "Pia", page: "Alpha" });
    expect(headingContext("[[#")).toEqual({ from: 3, query: "", page: "" });
    expect(headingContext("[[Alpha#^blo")).toBeNull();
    expect(headingContext("[[Alpha|alias#x")).toBeNull();
    expect(headingContext("[[##tutto")).toBeNull();
    expect(headingContext("[[Alpha]] #tag")).toBeNull();
  });

  it("riconosce [[## come titolo del vault", () => {
    expect(vaultHeadingContext("vedi [[##pia")).toEqual({ from: 7, query: "pia" });
    expect(vaultHeadingContext("[[#pia")).toBeNull();
  });

  it("propone i titoli della nota nominata e chiude il link", async () => {
    const asked: string[] = [];
    const source = headingSource(async (page) => {
      asked.push(page);
      return [{ text: "Piano [bozza]", level: 2 }];
    });
    const result = (await source(ctxAt("[[Alpha#", 8))) as CompletionResult;
    expect(asked).toEqual(["Alpha"]);
    expect(result.from).toBe(8);
    expect(result.options).toEqual([{ label: "Piano bozza", detail: "H2", apply: "Piano bozza]]", type: "text" }]);
    const closed = (await source(ctxAt("[[#]]", 3))) as CompletionResult;
    expect(asked[1]).toBe("");
    expect(afterChoice("[[#]]", closed, 3)).toBe("[[#Piano bozza]]¦");
  });

  it("dopo # la sorgente delle note tace", async () => {
    const source = wikilinkSource(async () => ["Alpha.md"]);
    expect(await source(ctxAt("[[Alpha#", 8))).toBeNull();
    expect(await source(ctxAt("[[##x", 5))).toBeNull();
  });

  it("[[## scrive Nota#Titolo, col percorso per le omonime", async () => {
    const source = vaultHeadingSource(async (text) => {
      expect(text).toBe("pia");
      return [
        { doc: "a/Alpha.md", text: "Piano", level: 1 },
        { doc: "b/Alpha.md", text: "Piano", level: 1 },
        { doc: "Beta.md", text: "Il piano", level: 2 },
      ];
    });
    const result = (await source(ctxAt("vedi [[##pia", 12))) as CompletionResult;
    expect(result.from).toBe(7);
    expect(result.options.map((o) => o.apply)).toEqual(["a/Alpha#Piano]]", "b/Alpha#Piano]]", "Beta#Il piano]]"]);
    expect(result.filter).toBe(false);
  });

  it("[[## senza testo non cerca", async () => {
    let asked = false;
    const source = vaultHeadingSource(async () => { asked = true; return []; });
    const result = (await source(ctxAt("[[##", 4))) as CompletionResult;
    expect(asked).toBe(false);
    expect(result.options).toEqual([]);
  });
});

describe("blocchi", () => {
  it("riconosce [[Nota#^ e [[#^, non i titoli né l'alias", () => {
    expect(blockContext("vedi [[Nota#^ab")).toEqual({ from: 13, query: "ab", page: "Nota" });
    expect(blockContext("[[#^")).toEqual({ from: 4, query: "", page: "" });
    expect(blockContext("[[Nota#tit")).toBeNull();
    expect(blockContext("[[Nota#^ab|alias")).toBeNull();
    expect(blockContext("[[Nota#^ab]] dopo")).toBeNull();
  });

  it("legge gli id in coda o su una riga loro, fuori da frontmatter e codice", () => {
    const note = [
      "---", "id: ^finto", "---",
      "Primo paragrafo ^uno",
      "- [ ] un compito ^due",
      "```", "codice ^tre", "```",
      "> Una citazione", "",
      "^quattro",
      "Di nuovo ^uno",
    ].join("\n");
    expect(blockIds(note)).toEqual([
      { id: "uno", text: "Primo paragrafo" },
      { id: "due", text: "un compito" },
      { id: "quattro", text: "Una citazione" },
    ]);
  });

  it("le proprietà si riconoscono come nel resto dell'editor: BOM, spazi in coda, e un divisore non lo è", () => {
    const ids = (note: string) => blockIds(note).map((each) => each.id);
    for (const note of ["\ufeff---\nid: ^finto\n---\nTesto ^uno", "---  \nid: ^finto\n--- \nTesto ^uno", "---\r\nid: ^finto\r\n---\r\nTesto ^uno"]) {
      expect(ids(note), JSON.stringify(note)).toEqual(["uno"]);
    }
    expect(ids("---\nTesto ^uno\n\n---\nAltro ^due")).toEqual(["uno", "due"]);
  });

  it("la sorgente propone gli id della nota nominata e chiude il link", async () => {
    let asked = "";
    const blocksOf = async (page: string) => {
      asked = page;
      return [{ id: "uno", text: "Primo paragrafo" }];
    };
    const doc = "vedi [[Nota#^u";
    const res = (await blockSource(blocksOf)(ctxAt(doc, doc.length))) as CompletionResult;
    expect(asked).toBe("Nota");
    expect(res.from).toBe(13);
    expect(res.options.map((o) => [o.label, o.detail, o.apply])).toEqual([["uno", "Primo paragrafo", "uno]]"]]);
    expect(await wikilinkSource(async () => ["Nota.md"])(ctxAt(doc, doc.length))).toBeNull();
  });
});

describe("le emoji (H14)", () => {
  it("`:nome` vale a inizio riga e dopo uno spazio, non dopo una lettera o una cifra", () => {
    expect(emojiContext(":fu")).toEqual({ from: 0, query: "fu" });
    expect(emojiContext("Che bello :fuo")).toEqual({ from: 10, query: "fuo" });
    expect(emojiContext("(:ok")).toEqual({ from: 1, query: "ok" });
    expect(emojiContext("ore 10:30")).toBeNull();
    expect(emojiContext("http:ab")).toBeNull();
    expect(emojiContext("chiave:valore")).toBeNull();
    expect(emojiContext(":f")).toBeNull();
    expect(emojiContext(": fuoco")).toBeNull();
  });

  it("cerca nei nomi italiani e inglesi, prima quelli della lingua", async () => {
    const { EMOJI } = await import("./emoji-data");
    expect(matchEmoji(EMOJI, "fuoco", "it")[0]).toEqual({ char: "🔥", name: "fuoco" });
    expect(matchEmoji(EMOJI, "fire", "it")[0]).toEqual({ char: "🔥", name: "fire" });
    expect(matchEmoji(EMOJI, "tada", "en")[0]!.char).toBe("🎉");
    // Una parola dentro un nome composto.
    expect(matchEmoji(EMOJI, "check", "en").map((hit) => hit.char)).toContain("✅");
    expect(matchEmoji(EMOJI, "zzzzqq", "it")).toEqual([]);
  });

  it("i dati non hanno emoji ripetute né righe senza nomi", async () => {
    const { EMOJI } = await import("./emoji-data");
    expect(EMOJI.length).toBeGreaterThan(200);
    expect(new Set(EMOJI.map((entry) => entry.char)).size).toBe(EMOJI.length);
    for (const entry of EMOJI) {
      expect(entry.it.length * entry.en.length, entry.char).toBeGreaterThan(0);
    }
  });

  it("la sorgente scrive il carattere al posto di `:nome`, e del `:` di chiusura", async () => {
    const doc = "Brucia :fuoco:";
    const res = await emojiSource()(ctxAt(doc, doc.length - 1)) as CompletionResult;
    expect(res.from).toBe(7);
    expect(res.to).toBe(doc.length);
    expect(res.options[0]!.apply).toBe("🔥");
  });

  it("dentro il codice tace", () => {
    const doc = "```\n:fuoco\n```";
    expect(emojiSource()(ctxAt(doc, doc.indexOf("co") + 2))).toBeNull();
    const inline = "`a :fuoco`";
    expect(emojiSource()(ctxAt(inline, inline.length - 1))).toBeNull();
  });
});

// `[[^^parole` (E13, T31): il contesto, la riga per l'indice e la sorgente,
// che cerca una volta per pausa. La scelta (l'id, il conflitto) la provano
// `completions.dom.test.ts` e `blocks/vault-blocks.test.ts`, con una vista.
describe("i blocchi del vault (T31)", () => {
  const RIUNIONE = "# Riunione\n\nLe chiavi le tiene Sara.\n\n- Chiavi di riserva ^riserva\n- Altro\n";

  function port(notes: (words: string) => Promise<readonly VaultBlockNote[]>): VaultBlockPort {
    return { notes, current: () => null, source: async () => "", giveId: async () => null, notify: () => {} };
  }

  it("[[^^ seguito da parole è il suo contesto; chiuso, con # o | no", () => {
    expect(vaultBlockContext("vedi [[^^chiavi Sa")).toEqual({ from: 7, query: "chiavi Sa" });
    expect(vaultBlockContext("[[^^")).toEqual({ from: 2, query: "" });
    expect(vaultBlockContext("[[^^chiavi]] e")).toBeNull();
    expect(vaultBlockContext("[[^^a#b")).toBeNull();
    expect(vaultBlockContext("[[^^a|b")).toBeNull();
    expect(vaultBlockContext("[[Nota#^id")).toBeNull();
    expect(vaultBlockContext("[[^id")).toBeNull();
  });

  it("la riga dell'indice: tutte le parole nello stesso blocco, senza i segni della sintassi", () => {
    expect(vaultBlockQuery("chiavi")).toBe("block:(chiavi)");
    expect(vaultBlockQuery(" rosa (spina) \"x\" ")).toBe("block:(rosa spina x)");
    expect(vaultBlockQuery("  ")).toBeNull();
    expect(vaultBlockQuery("()")).toBeNull();
    expect(vaultBlockQuery("a".repeat(500))!.length).toBeLessThan(220);
  });

  it("[[^^ non chiede le note per nome", async () => {
    let asked = false;
    const source = wikilinkSource(async () => { asked = true; return []; });
    expect(await source(ctxAt("[[^^chiavi", 10))).toBeNull();
    expect(asked).toBe(false);
  });

  it("cerca dopo la pausa, una volta: la risposta superata non arriva", async () => {
    const asked: string[] = [];
    const source = vaultBlockSource(port(async (words) => {
      asked.push(words);
      return [{ doc: "Riunioni/Riunione.md", text: RIUNIONE }];
    }), 20);
    const first = source(ctxAt("vedi [[^^ch", 11));
    const second = source(ctxAt("vedi [[^^chiavi", 15));
    expect(await first).toBeNull();
    const result = (await second) as CompletionResult;
    expect(asked).toEqual(["chiavi"]);
    expect(result.from).toBe(7);
    expect(result.filter).toBe(false);
    // Il testo del blocco e la nota; l'id non si mostra.
    expect(result.options.map((o) => [o.label, o.detail])).toEqual([
      ["Le chiavi le tiene Sara.", "Riunione"],
      ["Chiavi di riserva", "Riunione"],
    ]);
  });

  it("niente parole, niente ricerca; nel codice nemmeno", async () => {
    let asked = false;
    const source = vaultBlockSource(port(async () => { asked = true; return []; }), 0);
    expect(await source(ctxAt("[[^^ ", 5))).toBeNull();
    expect(await source(ctxAt("`[[^^chiavi`", 11))).toBeNull();
    expect(asked).toBe(false);
  });

  it("una nota che non si legge non rompe il menu; due note omonime col percorso", async () => {
    const failing = vaultBlockSource(port(async () => { throw new Error("indice"); }), 0);
    expect(await failing(ctxAt("[[^^chiavi", 10))).toBeNull();
    const twins = vaultBlockSource(port(async () => [
      { doc: "a/Riunione.md", text: "Chiavi qui.\n" },
      { doc: "b/Riunione.md", text: "Chiavi là.\n" },
    ]), 0);
    const result = (await twins(ctxAt("[[^^chiavi", 10))) as CompletionResult;
    expect(result.options.map((o) => o.detail)).toEqual(["a/Riunione", "b/Riunione"]);
  });

  it("diecimila blocchi trovati: ne arriva al menu un tetto", async () => {
    const many = Array.from({ length: 10_000 }, (_, n) => `- chiave ${n}`).join("\n");
    const source = vaultBlockSource(port(async () => [{ doc: "Tante.md", text: many }]), 0);
    const result = (await source(ctxAt("[[^^chiave", 10))) as CompletionResult;
    expect(result.options).toHaveLength(VAULT_BLOCKS_MAX);
  });
});
