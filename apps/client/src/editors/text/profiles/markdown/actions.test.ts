import { describe, expect, it } from "vitest";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorSelection, EditorState, type Transaction } from "@codemirror/state";
import { loadDiagramTemplates, MARKDOWN_ACTIONS, markdownActionState, relinkImage } from "./actions";
import { markdownKeymap } from "./commands";
import { t } from "../../../../i18n/strings";
import { parsed } from "./test-support";

// Stesse convenzioni di `commands.test.ts`: `|` è il cursore, `‹…›` la
// selezione, e i comandi si provano su un `EditorState` senza view.

function mk(spec: string): EditorState {
  const open = spec.indexOf("‹");
  if (open !== -1) {
    const stripped = spec.replace("‹", "");
    const close = stripped.indexOf("›");
    return parsed(EditorState.create({
      doc: stripped.replace("›", ""),
      selection: EditorSelection.single(open, close),
      extensions: [markdown({ base: markdownLanguage })],
    }));
  }
  const bar = spec.indexOf("|");
  return parsed(EditorState.create({
    doc: spec.replace("|", ""),
    selection: EditorSelection.single(bar === -1 ? 0 : bar),
    extensions: [markdown({ base: markdownLanguage })],
  }));
}

function show(state: EditorState): string {
  const doc = state.doc.toString();
  const { from, to } = state.selection.main;
  if (from === to) return `${doc.slice(0, from)}|${doc.slice(from)}`;
  return `${doc.slice(0, from)}‹${doc.slice(from, to)}›${doc.slice(to)}`;
}

function action(id: string) {
  const found = MARKDOWN_ACTIONS.get(id);
  if (!found) throw new Error(`${id} non è nel catalogo`);
  return found;
}

/// Esegue l'azione e restituisce il testo che ne esce; lo stato di partenza
/// se l'azione non ha scritto niente.
function run(id: string, spec: string): string {
  const state = mk(spec);
  let tr: Transaction | null = null;
  action(id).run({ state, dispatch: (transaction) => { tr = transaction; } });
  return show(tr === null ? state : (tr as Transaction).state);
}

function stateAt(id: string, spec: string) {
  return markdownActionState(action(id), mk(spec));
}

describe("titoli e paragrafo", () => {
  it("un titolo Setext diventa ATX o paragrafo senza lasciare la sottolineatura", () => {
    expect(run("markdown.heading.2", "Tito|lo\n======")).toBe("## Tito|lo");
    expect(run("markdown.paragraph", "Tito|lo\n======")).toBe("Tito|lo");
    expect(run("markdown.paragraph", "Titolo\n---|---")).toBe("Titolo|");
    expect(run("markdown.heading.1", "Due| righe\ndi titolo\n---")).toBe("# Due| righe di titolo");
    expect(stateAt("markdown.heading.1", "Tito|lo\n===").active).toBe(true);
    expect(stateAt("markdown.heading.2", "Tito|lo\n---").active).toBe(true);
    expect(run("markdown.heading.1", "Tito|lo\n===")).toBe("Tito|lo");
  });

  it("fanno della riga un titolo, col cursore dove si stava scrivendo", () => {
    expect(run("markdown.heading.2", "Ciao| mondo")).toBe("## Ciao| mondo");
    expect(run("markdown.heading.1", "|")).toBe("# |");
  });

  it("cambiano livello, e sullo stesso livello tornano paragrafo", () => {
    expect(run("markdown.heading.1", "### Ciao|")).toBe("# Ciao|");
    expect(run("markdown.heading.2", "## Ciao|")).toBe("Ciao|");
    expect(run("markdown.paragraph", "## Titolo|")).toBe("Titolo|");
  });

  it("tengono il pallino di una voce e saltano le righe vuote di una selezione", () => {
    expect(run("markdown.heading.2", "- voce|")).toBe("- ## voce|");
    expect(run("markdown.heading.1", "‹uno\n\ndue›")).toBe("# ‹uno\n\n# due›");
  });

  it("dicono il livello della riga del cursore", () => {
    expect(stateAt("markdown.heading.2", "## Ciao|")).toEqual({ enabled: true, active: true });
    expect(stateAt("markdown.heading.1", "## Ciao|")).toEqual({ enabled: true, active: false });
    expect(stateAt("markdown.paragraph", "Ciao|")).toEqual({ enabled: true, active: true });
  });
});

describe("testo in riga", () => {
  it("il grassetto è premuto dentro, non subito fuori, e non confonde il corsivo", () => {
    expect(stateAt("markdown.bold", "**gra|ssetto**").active).toBe(true);
    expect(stateAt("markdown.bold", "**grassetto**|").active).toBe(false);
    expect(stateAt("markdown.italic", "**gra|ssetto**").active).toBe(false);
    expect(stateAt("markdown.italic", "*cor|sivo*").active).toBe(true);
  });

  it("evidenziato e commento si riconoscono dai loro delimitatori", () => {
    expect(stateAt("markdown.highlight", "==im|portante==").active).toBe(true);
    expect(stateAt("markdown.highlight", "niente| qui").active).toBe(false);
    expect(stateAt("markdown.comment", "%%na|scosto%%").active).toBe(true);
    expect(run("markdown.highlight", "paro|la")).toBe("==paro|la==");
  });

  it("la formula in riga è premuta dentro `$…$`", () => {
    expect(stateAt("markdown.math", "vale $x|^2$ qui").active).toBe(true);
    expect(stateAt("markdown.math", "costa 5|$").active).toBe(false);
    expect(stateAt("markdown.math", "vale $x +\ny|$ qui").active).toBe(true);
    expect(stateAt("markdown.math", "vale $x|$2").active).toBe(false);
    expect(stateAt("markdown.math", "dopo $$x|$$ qui").active).toBe(false);
    expect(stateAt("markdown.math", "vale $a *b|* c$").active).toBe(true);
    expect(stateAt("markdown.math", "vale |$x$ qui").active).toBe(false);
    expect(stateAt("markdown.math", "vale $x$| qui").active).toBe(false);
    expect(stateAt("markdown.math", "vale ‹$x$› qui").active).toBe(true);
  });

  it("dentro il codice si spengono, tranne il codice stesso", () => {
    const fence = "```\nx|\n```";
    expect(stateAt("markdown.bold", fence)).toEqual({ enabled: false, active: false });
    expect(stateAt("markdown.codeblock", fence)).toEqual({ enabled: true, active: true });
  });

  it("cancellare la formattazione toglie i marcatori dei tratti presi per intero", () => {
    expect(run("markdown.clear", "‹**grassetto** e *corsivo*›")).toBe("‹grassetto e corsivo›");
    expect(run("markdown.clear", "**gras|setto**")).toBe("gras|setto");
    expect(run("markdown.clear", "==ev|id==")).toBe("ev|id");
    expect(stateAt("markdown.clear", "te|sto").enabled).toBe(false);
  });
});

describe("collegamenti e rimandi", () => {
  it("un link prende la parola come testo e lascia il cursore sull'indirizzo", () => {
    expect(run("markdown.link", "paro|la")).toBe("[parola](|)");
    expect(run("markdown.link", "‹https://fub.app›")).toBe("[|](https://fub.app)");
    expect(run("markdown.link", "|")).toBe("[|]()");
  });

  it("un link protegge le parentesi dell'etichetta e quelle dell'indirizzo (D02, D25)", () => {
    expect(run("markdown.link", "‹a[b›")).toBe("[a\\[b](|)");
    expect(run("markdown.link", "‹https://example.com/a)›")).toBe("[|](https://example.com/a%29)");
    expect(run("markdown.image", "‹x]›")).toBe("![x\\]](|)");
  });

  it("dentro un link lo toglie, e resta il testo", () => {
    expect(stateAt("markdown.link", "[te|sto](https://x.y)").active).toBe(true);
    expect(run("markdown.link", "[te|sto](https://x.y)")).toBe("‹testo›");
  });

  it("un'immagine usa la selezione come testo alternativo", () => {
    expect(run("markdown.image", "‹gatto›")).toBe("![gatto](|)");
    expect(run("markdown.image", "|")).toBe("![|]()");
  });

  it("dentro un wikilink non lo spezza: ciò che si inserisce va subito dopo", () => {
    expect(run("markdown.image", "[[No|ta]] e")).toBe("[[Nota]]![|]() e");
    expect(run("markdown.image", "![[No|ta]]")).toBe("![[Nota]]![|]()");
    expect(run("markdown.image", "a ‹b [[No›ta]]")).toBe("a b [[Nota]]![|]()");
    expect(run("markdown.footnote", "[[No|ta]] fine")).toBe("[[Nota]][^1] fine\n\n[^1]: |");
    // Al bordo il posto è quello del cursore.
    expect(run("markdown.image", "[[Nota]]|")).toBe("[[Nota]]![|]()");
    expect(run("markdown.image", "|[[Nota]]")).toBe("![|]()[[Nota]]");
  });

  it("dentro un wikilink il pulsante del link è spento", () => {
    expect(stateAt("markdown.link", "[[No|ta]]").enabled).toBe(false);
    expect(stateAt("markdown.link", "[[Nota]]|").enabled).toBe(true);
  });

  it("una nota prende il primo numero libero e si scrive in fondo", () => {
    expect(run("markdown.footnote", "Testo|")).toBe("Testo[^1]\n\n[^1]: |");
    expect(run("markdown.footnote", "Uno[^1] e due|\n\n[^1]: prima\n")).toBe(
      "Uno[^1] e due[^2]\n\n[^1]: prima\n\n[^2]: |",
    );
  });

  it("eliminare una nota toglie i richiami e la definizione, e chiude il fondo", () => {
    expect(run("markdown.footnote.delete", "Uno[^1|] e due[^1]\n\n[^1]: prima\n")).toBe("Uno| e due\n");
    expect(run("markdown.footnote.delete", "Uno[^a] e[^b]\n\n[^a]: prima|\n    seguito\n[^b]: seconda\n")).toBe(
      "Uno e[^b]\n\n|[^b]: seconda\n",
    );
    expect(run("markdown.footnote.delete", "Testo[^1]|\n\n[^1]: x")).toBe("Testo|");
    expect(stateAt("markdown.footnote.delete", "Testo| [^1]").enabled).toBe(false);
    expect(stateAt("markdown.footnote.delete", "Testo [^1|]").enabled).toBe(true);
  });

  it("eliminare una nota lascia com'è il codice e il testo con escape", () => {
    expect(run("markdown.footnote.delete", "Testo[^a|]\n\n`[^a]`\n\n[^a]: vera\n")).toBe("Testo|\n\n`[^a]`\n");
    expect(run("markdown.footnote.delete", "Testo[^a|] e \\[^a]\n\n```\n[^a]\n[^a]: finta\n```\n\n[^a]: vera\n"))
      .toBe("Testo| e \\[^a]\n\n```\n[^a]\n[^a]: finta\n```\n");
    expect(stateAt("markdown.footnote.delete", "Testo `[^a|]`\n\n[^a]: x").enabled).toBe(false);
    expect(stateAt("markdown.footnote.delete", "Testo \\[^a|]\n\n[^a]: x").enabled).toBe(false);
  });

  it("eliminare una nota toglie anche i blocchi rientrati che la continuano dopo una riga vuota", () => {
    expect(run("markdown.footnote.delete", "Testo[^a|]\n\n[^a]: primo\n\n    secondo\n")).toBe("Testo|\n");
    expect(run("markdown.footnote.delete", "Testo[^a|]\n\n[^a]: primo\n\n    secondo\n\nDopo.\n"))
      .toBe("Testo|\n\nDopo.\n");
  });
});

describe("liste", () => {
  it("un'attività nasce da una riga o da una voce, e torna voce", () => {
    expect(run("markdown.list.task", "compra il pane|")).toBe("- [ ] compra il pane|");
    expect(run("markdown.list.task", "- voce|")).toBe("- [ ] voce|");
    expect(run("markdown.list.task", "- [ ] voce|")).toBe("- voce|");
  });

  it("puntato, numerato e attività si escludono nello stato", () => {
    expect(stateAt("markdown.list.bullet", "- vo|ce").active).toBe(true);
    expect(stateAt("markdown.list.bullet", "- [ ] vo|ce").active).toBe(false);
    expect(stateAt("markdown.list.task", "- [ ] vo|ce").active).toBe(true);
    expect(stateAt("markdown.list.ordered", "1. vo|ce").active).toBe(true);
  });

  it("il rientro vale soltanto sulle voci", () => {
    expect(stateAt("markdown.list.indent", "- vo|ce").enabled).toBe(true);
    expect(stateAt("markdown.list.indent", "para|grafo").enabled).toBe(false);
  });
});

describe("blocchi", () => {
  it("la citazione commuta, e tiene dentro le righe vuote", () => {
    expect(run("markdown.quote", "uno|")).toBe("> uno|");
    expect(run("markdown.quote", "> uno|")).toBe("uno|");
    expect(run("markdown.quote", "‹uno\n\ndue›")).toBe("> ‹uno\n>\n> due›");
    expect(stateAt("markdown.quote", "> uno|").active).toBe(true);
  });

  it("il callout mette l'intestazione sopra le righe e seleziona il tipo", () => {
    expect(run("markdown.callout", "|")).toBe("> [!note]\n> |");
    expect(run("markdown.callout", "Nota|")).toBe("> [!‹note›]\n> Nota");
  });

  it("il ripiegabile mette il sommario sopra le righe, col cursore nel sommario", () => {
    expect(run("markdown.details", "|")).toBe("<details>\n<summary>|</summary>\n\n\n\n</details>");
    expect(run("markdown.details", "‹uno\ndue›")).toBe("<details>\n<summary>|</summary>\n\nuno\ndue\n\n</details>");
  });

  it("l'indice è un recinto `toc` vuoto, col cursore sotto (K4)", () => {
    expect(run("markdown.toc", "Testo|")).toBe("Testo\n\n```toc\n```\n|");
  });

  it("persona e data scrivono una `@` staccata dalla parola prima (K5, K6)", () => {
    expect(run("markdown.mention", "Con|")).toBe("Con @|");
    expect(run("markdown.date", "Entro |")).toBe("Entro @|");
    expect(run("markdown.mention", "|")).toBe("@|");
  });

  it("il segnalibro web apre un paragrafo con `https://` (K8)", () => {
    expect(run("markdown.linkcard", "Testo|")).toBe("Testo\n\nhttps://|\n");
    expect(run("markdown.linkcard", "|")).toBe("https://|\n");
  });

  it("le colonne mettono un blocco per colonna, da due a quattro (K3)", () => {
    expect(run("markdown.columns", "|")).toBe("> [!columns]\n> > [!column]\n> > |\n>\n> > [!column]\n> > ");
    expect(run("markdown.columns", "‹uno\n\ndue\ntre›")).toBe("> [!columns]\n> > [!column]\n> > uno|\n>\n> > [!column]\n> > due\n> > tre");
    expect(run("markdown.columns", "‹a\n\nb\n\nc\n\nd\n\ne›")).toBe("‹a\n\nb\n\nc\n\nd\n\ne›");
  });

  it("nelle colonne ogni blocco resta col suo indirizzo, staccato o attaccato", () => {
    const columns = (...bodies: string[]) => `> [!columns]\n${bodies.map((body) => `> > [!column]\n${body.split("\n").map((line) => `> > ${line}`).join("\n")}`).join("\n>\n")}`;
    const made = (spec: string) => run("markdown.columns", spec).replace("|", "");
    expect(made("‹uno\n\ndue\n^b›")).toBe(columns("uno", "due\n^b"));
    expect(made("‹uno\n\ndue\n\n^b›")).toBe(columns("uno", "due\n\n^b"));
    expect(made("‹uno\n^a\n\ndue\n^b\n\ntre›")).toBe(columns("uno\n^a", "due\n^b", "tre"));
    expect(made("‹uno\n\ndue\n\n^b\n^c›")).toBe(columns("uno", "due\n\n^b\n^c"));
    expect(made("‹uno\n\ndue\n^b\n^c›")).toBe(columns("uno", "due\n^b\n^c"));
  });

  it("nelle colonne una riga vuota dentro un blocco non lo spezza, e nessuna riga si perde", () => {
    const code = "```js\nuno();\n\n\ndue();\n```";
    expect(run("markdown.columns", `‹${code}\n\nfine›`).replace("|", "")).toBe(
      "> [!columns]\n> > [!column]\n> > ```js\n> > uno();\n> > \n> > \n> > due();\n> > ```\n>\n> > [!column]\n> > fine");
    // Il paragrafo di una voce resta nella voce; due voci sono due blocchi.
    expect(run("markdown.columns", "‹- a\n\n  ancora a\n\n- b›").replace("|", "")).toBe(
      "> [!columns]\n> > [!column]\n> > - a\n> > \n> >   ancora a\n>\n> > [!column]\n> > - b");
    // Più righe vuote fra due blocchi restano fra le due colonne.
    expect(run("markdown.columns", "‹uno\n\n\ndue›").replace("|", "")).toBe(
      "> [!columns]\n> > [!column]\n> > uno\n>\n>\n> > [!column]\n> > due");
  });

  it("con più selezioni le colonne tengono anche il testo che sta in mezzo", () => {
    const doc = "uno\n\nmezzo\n\ndue";
    const state = parsed(EditorState.create({
      doc,
      selection: EditorSelection.create([EditorSelection.range(0, 3), EditorSelection.range(12, 15)]),
      extensions: [EditorState.allowMultipleSelections.of(true), markdown({ base: markdownLanguage })],
    }));
    let after = doc;
    action("markdown.columns").run({ state, dispatch: (tr) => { after = tr.state.doc.toString(); } });
    expect(after).toContain("> > mezzo");
  });

  it("le colonne lasciano fuori le righe vuote ai bordi: il testo dopo non ci entra", () => {
    expect(run("markdown.columns", "‹\nuno\n\ndue\n\n›tre").replace("|", "")).toBe(
      "\n> [!columns]\n> > [!column]\n> > uno\n>\n> > [!column]\n> > due\n\ntre");
  });

  it("dentro un callout lo toglie e lascia il testo, titolo compreso", () => {
    expect(stateAt("markdown.callout", "> [!tip] Consiglio\n> uno|").active).toBe(true);
    expect(stateAt("markdown.callout", "> solo citazione|").active).toBe(false);
    expect(run("markdown.callout", "> [!tip]- Consiglio\n> uno|\n>\n> due\n\nfuori"))
      .toBe("Consiglio\nuno|\n\ndue\n\nfuori");
    expect(run("markdown.callout", "> [!note]\n> c|orpo")).toBe("c|orpo");
    expect(run("markdown.callout", "> [!note]|")).toBe("|");
    // Annidato: si toglie quello di fuori, quello dentro resta un callout.
    expect(run("markdown.callout", "> [!note] Fuori\n> > [!tip] Dentro\n> > te|sto"))
      .toBe("Fuori\n> [!tip] Dentro\n> te|sto");
  });

  it("il blocco di codice avvolge la selezione e si toglie da dentro", () => {
    expect(run("markdown.codeblock", "|")).toBe("```\n|\n```");
    expect(run("markdown.codeblock", "‹let x = 1›")).toBe("```\n‹let x = 1›\n```");
    expect(run("markdown.codeblock", "```\nlet| x\n```")).toBe("let| x");
    expect(run("markdown.codeblock", "````\n```|\n````")).toBe("```|");
  });

  it("il blocco di formula è premuto fra i suoi `$$`, e non fra due blocchi", () => {
    expect(run("markdown.mathblock", "|")).toBe("$$\n|\n$$");
    expect(stateAt("markdown.mathblock", "$$\nx|\n$$").active).toBe(true);
    expect(stateAt("markdown.mathblock", "$$\na\n$$\n\ntesto|").active).toBe(false);
    expect(run("markdown.mathblock", "$$\nx|\n$$")).toBe("x|");
  });

  it("il blocco di formula accoppia i `$$` in ordine, attraversa le righe vuote e ignora il codice", () => {
    expect(run("markdown.mathblock", "$$\na\n\nb|\n$$")).toBe("a\n\nb|");
    expect(stateAt("markdown.mathblock", "$$\na\n$$\ntesto| esterno\n$$\nb\n$$").active).toBe(false);
    expect(run("markdown.mathblock", "$$\na\n$$\ntesto| esterno\n$$\nb\n$$"))
      .toBe("$$\na\n$$\n\n$$\ntesto| esterno\n$$\n\n$$\nb\n$$");
    expect(stateAt("markdown.mathblock", "```text\n$$\nx|\n$$\n```").active).toBe(false);
    expect(run("markdown.mathblock", "```text\n$$\nx|\n$$\n```")).toBe("```text\n$$\nx|\n$$\n```");
    expect(run("markdown.mathblock", "$$\nb\n$|$")).toBe("b|");
  });

  it("la linea sta su righe sue, con una riga vuota sopra", () => {
    expect(run("markdown.rule", "Testo|")).toBe("Testo\n\n---\n|");
    expect(run("markdown.rule", "uno|\ndue")).toBe("uno\n\n---\n|\ndue");
    expect(run("markdown.rule", "|")).toBe("---\n|");
    expect(run("markdown.rule", "Testo\n|")).toBe("Testo\n\n---\n|");
  });

  it("la linea non chiude il testo fra due `---`, che diventerebbe le proprietà", () => {
    expect(run("markdown.rule", "|\nOra: le tre\n\n---\nfine")).toBe("***\n|\nOra: le tre\n\n---\nfine");
    expect(run("markdown.rule", "---\nOra: le tre\n|")).toBe("---\nOra: le tre\n\n***\n|");
    expect(run("markdown.rule", "---\na: 1\n---\nTesto|")).toBe("---\na: 1\n---\nTesto\n\n---\n|");
  });
});

describe("tabelle", () => {
  const table = "| a | b |\n| --- | --- |\n| 1| 2 |";

  it("si inserisce con la prima intestazione selezionata", () => {
    const first = t("editor.table.column", { n: 1 });
    const second = t("editor.table.column", { n: 2 });
    expect(run("markdown.table", "|")).toBe(`| ‹${first}› | ${second} |\n| --- | --- |\n|  |  |\n`);
  });

  it("righe separate da tabulazioni diventano la tabella", () => {
    expect(run("markdown.table", "‹nome\tvoto\nAda\t10›")).toBe("‹| nome | voto |\n| --- | --- |\n| Ada | 10 |›");
    expect(run("markdown.table", "‹a|b\tc\\|d›").replace(/[‹›]/g, "")).toBe("| a\\|b | c\\|d |\n| --- | --- |");
  });

  it("le operazioni valgono dentro una tabella e sono spente fuori", () => {
    // `|` è sintassi della tabella: il cursore qui è una selezione vuota.
    expect(stateAt("markdown.table.row.after", table.replace("| 1", "| 1‹›")).enabled).toBe(true);
    expect(stateAt("markdown.table.column.delete", table.replace("| 1", "| 1‹›")).enabled).toBe(true);
    expect(stateAt("markdown.table.row.after", "fuori|").enabled).toBe(false);
    expect(stateAt("markdown.table.column.delete", "fuori|").enabled).toBe(false);
  });
});

describe("il catalogo", () => {
  it("ogni accordo suggerito è quello della keymap del profilo", () => {
    const keys = new Set(markdownKeymap.map((binding) => binding.key));
    for (const [id, entry] of MARKDOWN_ACTIONS) {
      if (entry.chord) expect(keys.has(entry.chord), `${id}: ${entry.chord}`).toBe(true);
    }
  });

  it("in sola lettura niente si esegue", () => {
    const state = EditorState.create({
      doc: "parola",
      extensions: [markdown({ base: markdownLanguage }), EditorState.readOnly.of(true)],
    });
    for (const [id, entry] of MARKDOWN_ACTIONS) {
      let wrote = false;
      entry.run({ state, dispatch: () => { wrote = true; } });
      expect(wrote, id).toBe(false);
    }
  });
});

describe("un'immagine remota scaricata nel vault (L04)", () => {
  function relink(doc: string, url: string, link: string): string | null {
    let out: string | null = null;
    relinkImage(url, link)({
      state: mk(doc),
      dispatch: (transaction: Transaction) => { out = transaction.state.doc.toString(); },
    });
    return out;
  }
  const url = "https://e.it/a.png";

  it("riscrive le destinazioni in riga e lascia alt, titolo e link", () => {
    expect(relink(`![un *gatto*](${url} "t") e [la pagina](${url}) e ![](<${url}>)`, url, "attachments/a%201.png"))
      .toBe('![un *gatto*](attachments/a%201.png "t") e [la pagina](https://e.it/a.png) e ![](attachments/a%201.png)');
  });

  it("riscrive la definizione soltanto se la usano solo immagini", () => {
    expect(relink(`![a][r]\n\n[r]: ${url}\n`, url, "a.png")).toBe("![a][r]\n\n[r]: a.png\n");
    expect(relink(`![a][r] e [b][R]\n\n[r]: ${url}\n`, url, "a.png")).toBeNull();
  });

  it("non scrive niente se l'indirizzo non c'è più", () => {
    expect(relink("![a](https://e.it/b.png)", url, "a.png")).toBeNull();
  });
});

describe("le azioni con gli argomenti dei comandi rapidi", () => {
  function runWith(id: string, params: Record<string, unknown>, spec: string): string | null {
    const command = action(id).withParams?.(params);
    if (!command) return null;
    let out: Transaction | null = null;
    const ran = command({ state: mk(spec), dispatch: (tr) => { out = tr; } });
    return ran && out ? show((out as Transaction).state) : null;
  }

  it("una tabella di righe per colonne, intestazione compresa, col cursore nella prima", () => {
    const [a, b, c] = [1, 2, 3].map((n) => t("editor.table.column", { n }));
    expect(runWith("markdown.table", { rows: 3, cols: 3 }, "|"))
      .toBe(`| ‹${a}› | ${b} | ${c} |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n`);
    expect(runWith("markdown.table", { rows: 99, cols: 99 }, "|")!.split("\n").length).toBe(52);
    expect(runWith("markdown.table", { rows: "tre" }, "|")).toBeNull();
  });

  it("le colonne quante se ne chiedono, da due a quattro", () => {
    expect(runWith("markdown.columns", { count: 3 }, "|")!.match(/\[!column\]/g)).toHaveLength(3);
    expect(runWith("markdown.columns", { count: 9 }, "|")).toBeNull();
  });

  it("il blocco di codice col suo linguaggio", () => {
    expect(runWith("markdown.codeblock", { language: "python" }, "|")).toBe("```python\n|\n```");
    expect(runWith("markdown.codeblock", { language: "py thon" }, "|")).toBeNull();
  });

  it("il riquadro del tipo chiesto, col cursore nel corpo", () => {
    expect(runWith("markdown.callout", { type: "warning" }, "|")).toBe("> [!warning]\n> |");
    expect(runWith("markdown.callout", { type: "nonesiste" }, "|")).toBeNull();
  });

  it("il link a una nota scelta, e l'incorporo, staccati dal testo prima", () => {
    expect(runWith("markdown.wikilink", { target: "Statistica/Media" }, "Vedi|")).toBe("Vedi [[Statistica/Media]] |");
    expect(runWith("markdown.embed", { target: "Media#Formula" }, "|")).toBe("![[Media#Formula]] |");
    expect(runWith("markdown.wikilink", { target: "a]]b" }, "|")).toBeNull();
  });

  it("la data detta: il link alla giornaliera col giorno per esteso", () => {
    expect(runWith("markdown.date", { target: "Diario/2026-10-30", text: "30 ottobre 2026" }, "Entro |"))
      .toBe("Entro [[Diario/2026-10-30|30 ottobre 2026]] |");
    expect(runWith("markdown.date", { target: "Diario/2026-10-30" }, "|")).toBeNull();
  });

  it("il diagramma dal suo modello, quando i modelli sono arrivati; prima, il recinto vuoto", async () => {
    expect(runWith("markdown.diagram", { template: "flowchart" }, "|")).toBe("```mermaid\n|\n```");
    await loadDiagramTemplates();
    expect(runWith("markdown.diagram", { template: "flowchart" }, "|")).toMatch(/^```mermaid\nflowchart[^]*\n```$/);
    expect(runWith("markdown.diagram", { template: "nessuno" }, "|")).toBeNull();
  });

  it("senza argomenti, le stesse azioni della barra", () => {
    expect(action("markdown.table").withParams?.({})).toBe(action("markdown.table").run);
  });
});

describe("il testo che un'azione non deve toccare", () => {
  it("il collegamento dentro un wikilink o un incorporamento non fa niente", () => {
    expect(run("markdown.link", "Vedi [[No|ta]] ora")).toBe("Vedi [[No|ta]] ora");
    expect(run("markdown.link", "![[No|ta]]")).toBe("![[No|ta]]");
  });

  it("il blocco di codice col linguaggio lascia scelto il testo, non il linguaggio", () => {
    const state = mk("‹hello›");
    let tr: Transaction | null = null;
    action("markdown.codeblock").withParams!({ language: "python" })!({ state, dispatch: (made) => { tr = made; } });
    expect(show((tr as unknown as Transaction).state)).toBe("```python\n‹hello›\n```");
  });

  it("il diagramma da modello sotto una citazione non porta i suoi segni nel recinto", async () => {
    await loadDiagramTemplates();
    const state = mk("> testo|");
    let tr: Transaction | null = null;
    action("markdown.diagram").withParams!({ template: "flowchart" })!({ state, dispatch: (made) => { tr = made; } });
    const doc = (tr as unknown as Transaction).state.doc.toString();
    expect(doc).toMatch(/^> testo\n```mermaid\nflowchart/);
    expect(doc.split("\n").slice(1).filter((line) => line.startsWith(">"))).toEqual([]);
  });

  it("la nota a piè di pagina in fondo alla nota ha la definizione staccata dal richiamo", () => {
    expect(run("markdown.footnote", "|")).toBe("[^1]\n\n[^1]: |");
    expect(run("markdown.footnote", "Testo\n\n|")).toBe("Testo\n\n[^1]\n\n[^1]: |");
    expect(run("markdown.footnote", "Te|sto\n")).toBe("Te[^1]sto\n\n[^1]: |");
  });

  it("«Togli la formattazione» vale su ogni riga scelta, e non nel codice né nei commenti", () => {
    expect(run("markdown.clear", "‹==uno==\n==due==\n%%tre%%›")).toBe("‹uno\ndue\ntre›");
    expect(run("markdown.clear", "‹a `==foo==` b\nc›")).toBe("‹a ==foo== b\nc›");
  });
});
