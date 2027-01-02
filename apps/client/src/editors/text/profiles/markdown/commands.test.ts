import { describe, expect, it } from "vitest";
import { smartLists } from "../../smart-lists";
import { undo, history } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import type { EditorView } from "@codemirror/view";
import { liveReveal } from "../../live-reveal";
import { EditorSelection, EditorState, type StateCommand, type Transaction } from "@codemirror/state";
import {
  autoPairDecision,
  dedentListItem,
  deleteTableColumn,
  deleteTableRow,
  insertTableColumn,
  insertTableRow,
  moveTableColumn,
  moveTableRow,
  sortTableRows,
  sortTableColumns,
  indentListItem,
  markdownKeymap,
  obsidianKeymap,
  smartListEnter,
  toggleBold,
  toggleBulletList,
  toggleCheckbox,
  toggleComment,
  toggleInlineCode,
  toggleItalic,
  toggleOrderedList,
  toggleStrikethrough,
  toggleWikilink,
} from "./commands";
import { renderMarkdown } from "./render";
import { parsed } from "./test-support";

// I comandi sono `StateCommand` puri: si testano creando un `EditorState` e
// catturando la transazione dal dispatch, senza mai istanziare una view (i
// test girano in node, niente DOM). Nelle stringhe-fixture `|` marca il
// cursore e `‹…›` la selezione: prima e dopo si leggono alla pari.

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

function run(cmd: StateCommand, spec: string): { handled: boolean; out: string } {
  const state = mk(spec);
  let out = show(state);
  const handled = cmd({
    state,
    dispatch: (tr) => {
      out = show(tr.state);
    },
  });
  return { handled, out };
}

function runReadOnly(cmd: StateCommand, spec: string): { handled: boolean; out: string } {
  const initial = mk(spec);
  const state = EditorState.create({
    doc: initial.doc,
    selection: initial.selection,
    extensions: [markdown({ base: markdownLanguage }), EditorState.readOnly.of(true)],
  });
  let out = show(state);
  const handled = cmd({ state, dispatch: (tr) => { out = show(tr.state); } });
  return { handled, out };
}

describe("formattazione inline", () => {
  it("gli spazi ai bordi della selezione restano fuori dai marcatori", () => {
    expect(run(toggleBold, "‹parola ›x").out).toBe("**‹parola›** x");
    expect(run(toggleItalic, "‹ parola›").out).toBe(" *‹parola›*");
    expect(run(toggleBold, "a‹  ›b").out).toBe("a  **|**b");
    expect(run(toggleBold, "‹**parola** ›").out).toBe("‹parola› ");
  });

  it("nel codice gli accordi di prosa passano la mano", () => {
    const bold = markdownKeymap.find((binding) => binding.key === "Mod-b")!.run as StateCommand;
    const bullet = markdownKeymap.find((binding) => binding.key === "Mod-Shift-8")!.run as StateCommand;
    expect(run(bold, "```js\nconst ‹x› = 1\n```").handled).toBe(false);
    expect(run(bullet, "```\nr|iga\n```").handled).toBe(false);
    expect(run(bold, "testo ‹x›").out).toBe("testo **‹x›**");
  });

  it("avvolge la selezione", () => {
    expect(run(toggleBold, "ciao ‹mondo›").out).toBe("ciao **‹mondo›**");
  });

  it("avvolge la parola sotto il cursore", () => {
    expect(run(toggleBold, "ciao mon|do").out).toBe("ciao **mon|do**");
  });

  it("toglie i marcatori se la parola è già formattata", () => {
    expect(run(toggleBold, "**gras|setto** x").out).toBe("gras|setto x");
  });

  it("toglie i marcatori inclusi nella selezione", () => {
    expect(run(toggleBold, "‹**x**›").out).toBe("‹x›");
  });

  it("senza parola inserisce la coppia col cursore in mezzo", () => {
    // Coi segni a vista la coppia è quella che si legge, `**|**`.
    expect(run(toggleBold, "|").out).toBe("**|**");
    // Con `mai`, da sola nella riga, vuota, `****` sarebbe una linea: aspetta
    // coi tag, e la prima lettera li riporta ai segni (`signsOnFirstLetter`).
    let hidden = "";
    toggleBold({ state: EditorState.create({ extensions: [markdown({ base: markdownLanguage }), liveReveal.of("mai")] }), dispatch: (tr) => { hidden = show(tr.state); } });
    expect(hidden).toBe("<strong>|</strong>");
    expect(run(toggleBold, "a |").out).toBe("a **|**");
    expect(run(toggleWikilink, "vedi |").out).toBe("vedi [[|]]");
  });

  it("il corsivo non scambia il ** del grassetto per un *", () => {
    expect(run(toggleItalic, "**gras|setto**").out).toBe("***gras|setto***");
  });

  it("da ***…*** il corsivo toglie solo il suo *", () => {
    expect(run(toggleItalic, "***en|trambi***").out).toBe("**en|trambi**");
  });

  it("corsivo semplice: avvolge e toglie", () => {
    expect(run(toggleItalic, "cor|sivo").out).toBe("*cor|sivo*");
    expect(run(toggleItalic, "*cor|sivo*").out).toBe("cor|sivo");
  });

  it("barrato e codice inline", () => {
    expect(run(toggleStrikethrough, "‹via›").out).toBe("~~‹via›~~");
    expect(run(toggleStrikethrough, "~~vi|a~~").out).toBe("vi|a");
    expect(run(toggleInlineCode, "co|de").out).toBe("`‹code›`");
    expect(run(toggleInlineCode, "`co|de`").out).toBe("‹code›");
  });

  it("wikilink: avvolge la parola e la libera", () => {
    expect(run(toggleWikilink, "vedi No|ta").out).toBe("vedi [[‹Nota›]]");
    expect(run(toggleWikilink, "vedi [[No|ta]]").out).toBe("vedi ‹Nota›");
  });

  it("gli accenti fanno parte della parola e le emoji non spostano gli offset", () => {
    expect(run(toggleBold, "🎯 per|ò!").out).toBe("🎯 **per|ò**!");
    expect(run(toggleItalic, "città 🎯 è|à").out).toBe("città 🎯 *è|à*");
  });

  it("codice inline con backtick dentro: usa il fence doppio", () => {
    expect(run(toggleInlineCode, "‹a`b›").out).toBe("``‹a`b›``");
    expect(run(toggleInlineCode, "``‹a`b›``").out).toBe("‹a`b›");
  });

  it("il codice conserva corse lunghe di backtick e torna alla sorgente", () => {
    expect(run(toggleInlineCode, "‹a``b›").out).toBe("```‹a``b›```");
    expect(run(toggleInlineCode, "```‹a``b›```").out).toBe("‹a``b›");
    expect(run(toggleInlineCode, "‹`a›").out).toBe("`` ‹`a› ``");
    expect(run(toggleInlineCode, "`` ‹`a› ``").out).toBe("‹`a›");
  });

  it("la selezione inversa resta inversa dopo il toggle", () => {
    const state = EditorState.create({
      doc: "mondo",
      selection: EditorSelection.single(5, 0),
      extensions: [markdown({ base: markdownLanguage })],
    });
    let after = state;
    toggleBold({ state, dispatch: (tr) => { after = tr.state; } });
    expect(after.sliceDoc()).toBe("**mondo**");
    expect(after.selection.main.anchor).toBe(7);
    expect(after.selection.main.head).toBe(2);
  });

  it("in sola lettura non scrive", () => {
    expect(runReadOnly(toggleBold, "‹mondo›")).toEqual({ handled: false, out: "‹mondo›" });
    expect(runReadOnly(toggleInlineCode, "‹a`b›")).toEqual({ handled: false, out: "‹a`b›" });
  });
});

describe("smartListEnter", () => {
  it("con gli elenchi intelligenti spenti cede il passo all'Invio normale", () => {
    const state = EditorState.create({
      doc: "- uno",
      selection: EditorSelection.single(5),
      extensions: [markdown({ base: markdownLanguage }), smartLists.of(false)],
    });
    let dispatched = false;
    const handled = smartListEnter({ state, dispatch: () => { dispatched = true; } });
    expect(handled).toBe(false);
    expect(dispatched).toBe(false);
  });

  it("continua i puntati con lo stesso pallino", () => {
    expect(run(smartListEnter, "- uno|").out).toBe("- uno\n- |");
    expect(run(smartListEnter, "* uno|").out).toBe("* uno\n* |");
    expect(run(smartListEnter, "+ uno|").out).toBe("+ uno\n+ |");
  });

  it("conserva l'indentazione", () => {
    expect(run(smartListEnter, "  - a|").out).toBe("  - a\n  - |");
  });

  it("spezza la voce al cursore", () => {
    expect(run(smartListEnter, "- ab|cd").out).toBe("- ab\n- |cd");
  });

  it("numerate: la voce nuova prende il numero dopo e la coda rinumera", () => {
    expect(run(smartListEnter, "1. a|\n2. b\n3. c").out).toBe("1. a\n2. |\n3. b\n4. c");
  });

  it("rinumera anche numeri sballati, e col delimitatore `)`", () => {
    expect(run(smartListEnter, "1) a|\n7) b").out).toBe("1) a\n2) |\n3) b");
  });

  it("la rinumerazione scavalca le sottoliste e si ferma a fine lista", () => {
    expect(run(smartListEnter, "1. a|\n   1. x\n2. b\n\nTesto\n\n5. altra").out).toBe(
      "1. a\n2. |\n   1. x\n3. b\n\nTesto\n\n5. altra",
    );
  });

  it("la rinumerazione segue le voci sorelle oltre righe vuote e continuazioni", () => {
    expect(run(smartListEnter, "1. a|\n\n2. b").out).toBe("1. a\n2. |\n\n3. b");
    expect(run(smartListEnter, "1. a|\n   segue\n2. b\n\n\n3. c").out).toBe("1. a\n2. |\n   segue\n3. b\n\n\n4. c");
  });

  it("todo: la voce nuova nasce non spuntata", () => {
    expect(run(smartListEnter, "- [x] fatto|").out).toBe("- [x] fatto\n- [ ] |");
    expect(run(smartListEnter, "1. [x] fatto|").out).toBe("1. [x] fatto\n2. [ ] |");
  });

  it("una citazione vuota scende di un livello invece di restare ferma", () => {
    expect(run(smartListEnter, "> |").out).toBe("|");
    expect(run(smartListEnter, "> testo\n>\n> |").out).toBe("> testo\n>\n|");
    expect(run(smartListEnter, "> > |").out).toBe("> |");
    expect(run(smartListEnter, ">|").out).toBe("|");
  });

  it("citazioni: continua il >", () => {
    expect(run(smartListEnter, "> ciao|").out).toBe("> ciao\n> |");
  });

  it("voce vuota: toglie il marcatore e chiude la lista", () => {
    expect(run(smartListEnter, "- [ ] |").out).toBe("|");
    expect(run(smartListEnter, "1. |").out).toBe("|");
  });

  // Senza la riga vuota il testo scritto dopo sarebbe una riga pigra della
  // voce (`- tre\nquattro`), e resterebbe dentro di lei in ogni lettore.
  it("voce vuota in fondo a un elenco: ne esce con un paragrafo vero, staccato da una riga vuota", () => {
    expect(run(smartListEnter, "- tre\n- |").out).toBe("- tre\n\n|");
    expect(run(smartListEnter, "1. tre\n2. |").out).toBe("1. tre\n\n|");
    expect(run(smartListEnter, "- [ ] tre\n- [ ] |").out).toBe("- [ ] tre\n\n|");
    // Già staccata da una riga vuota (un elenco largo): non ne serve un'altra.
    expect(run(smartListEnter, "- tre\n\n- |").out).toBe("- tre\n\n|");
    // Dentro una citazione si esce dall'elenco, non dalla citazione.
    expect(run(smartListEnter, "> - tre\n> - |").out).toBe("> - tre\n>\n> |");
  });

  it("riga vuota in fondo a un riquadro: ne esce con un paragrafo vero", () => {
    expect(run(smartListEnter, "> [!note] Viaggio\n> Portare il passaporto\n> |").out)
      .toBe("> [!note] Viaggio\n> Portare il passaporto\n\n|");
    expect(run(smartListEnter, "> > dentro\n> > |").out).toBe("> > dentro\n>\n> |");
  });

  it("voce annidata vuota: sale di un livello, col marcatore della voce che la conteneva", () => {
    expect(run(smartListEnter, "- a\n  - b\n  - |").out).toBe("- a\n  - b\n- |");
    expect(run(smartListEnter, "- [ ] a\n  - [ ] |").out).toBe("- [ ] a\n- [ ] |");
    expect(run(smartListEnter, "1. a\n   1. b\n   2. |\n2. c").out).toBe("1. a\n   1. b\n2. |\n3. c");
    expect(run(smartListEnter, "- a\n  - b\n    - |").out).toBe("- a\n  - b\n  - |");
  });

  it("fuori lista, dentro il marcatore o con selezione lascia il default", () => {
    expect(run(smartListEnter, "ciao|").handled).toBe(false);
    expect(run(smartListEnter, "-| a").handled).toBe(false);
    expect(run(smartListEnter, "- a‹b›").handled).toBe(false);
  });

  it("gli offset reggono accenti ed emoji nel contenuto", () => {
    expect(run(smartListEnter, "- però 🎯|").out).toBe("- però 🎯\n- |");
  });

  it("dentro fence non tratta la riga come lista (anche Mermaid)", () => {
    expect(run(smartListEnter, "```mermaid\n- a|b\n```").handled).toBe(false);
    expect(run(smartListEnter, "```\n1. a|b\n```").handled).toBe(false);
  });

  it("multi-cursore su numerata: nessun numero duplicato", () => {
    const doc = "1. a\n2. b\n3. c";
    const at = (needle: string) => doc.indexOf(needle) + needle.length;
    const state = EditorState.create({
      doc,
      selection: EditorSelection.create([EditorSelection.cursor(at("1. a")), EditorSelection.cursor(at("2. b"))]),
      extensions: [markdown({ base: markdownLanguage }), EditorState.allowMultipleSelections.of(true)],
    });
    let out = doc;
    smartListEnter({
      state,
      dispatch: (tr) => {
        out = tr.state.doc.toString();
      },
    });
    expect(out).toBe("1. a\n2. \n3. b\n4. \n5. c");
  });

  it("due cursori nella stessa voce rinumerano tutti gli inserimenti", () => {
    let state = EditorState.create({
      doc: "1. abc\n2. fine",
      selection: EditorSelection.create([EditorSelection.cursor(4), EditorSelection.cursor(6)]),
      extensions: [markdown({ base: markdownLanguage }), EditorState.allowMultipleSelections.of(true)],
    });
    smartListEnter({ state, dispatch: (tr) => { state = tr.state; } });
    expect(state.sliceDoc()).toBe("1. a\n2. bc\n3. \n4. fine");
    expect(state.selection.ranges.map((range) => range.head)).toEqual([8, 14]);
  });

  it("Enter conserva CRLF e posiziona il cursore dopo il nuovo marcatore", () => {
    let state = EditorState.create({
      doc: "- uno\r\nfine",
      selection: { anchor: 5 },
      extensions: [markdown({ base: markdownLanguage }), EditorState.lineSeparator.of("\r\n")],
    });
    smartListEnter({ state, dispatch: (tr) => { state = tr.state; } });
    expect(state.sliceDoc()).toBe("- uno\r\n- \r\nfine");
    expect(state.selection.main.head).toBe(state.doc.line(2).to);
  });

  it("una voce vuota rimossa non riceve una rinumerazione sovrapposta", () => {
    let state = EditorState.create({
      doc: "1. a\n2. \n3. b",
      selection: EditorSelection.create([EditorSelection.cursor(4), EditorSelection.cursor(8)]),
      extensions: [markdown({ base: markdownLanguage }), EditorState.allowMultipleSelections.of(true)],
    });
    smartListEnter({ state, dispatch: (tr) => { state = tr.state; } });
    // La voce svuotata esce dall'elenco con la sua riga vuota sopra.
    expect(state.sliceDoc()).toBe("1. a\n2. \n\n\n3. b");
  });

  it("in sola lettura lascia il default", () => {
    expect(runReadOnly(smartListEnter, "- a|")).toEqual({ handled: false, out: "- a|" });
  });
});

describe("indent/dedent delle voci", () => {
  it("Tab indenta la voce", () => {
    expect(run(indentListItem, "- a|").out).toBe("  - a|");
    expect(run(indentListItem, "> - a|").out).toBe(">   - a|");
  });

  it("Shift-Tab de-indenta", () => {
    expect(run(dedentListItem, "  - a|").out).toBe("- a|");
  });

  it("agiscono su tutte le righe di lista selezionate", () => {
    // il bordo della selezione non ingloba l'indent appena nato: la selezione
    // resta sul contenuto (stessa mappatura dell'`indentMore` di CM)
    expect(run(indentListItem, "‹- a\n- b›").out).toBe("  ‹- a\n  - b›");
  });

  it("fuori dalle liste lasciano il default", () => {
    expect(run(indentListItem, "testo|").handled).toBe(false);
    expect(run(indentListItem, "> testo|").handled).toBe(false);
    expect(run(dedentListItem, "testo|").handled).toBe(false);
  });

  it("Shift-Tab su voce già a filo resta gestito senza cambiare nulla", () => {
    const r = run(dedentListItem, "- a|");
    expect(r.handled).toBe(true);
    expect(r.out).toBe("- a|");
  });
});

describe("toggleCheckbox", () => {
  it("spunta e s-spunta", () => {
    expect(run(toggleCheckbox, "- [ ] fare|").out).toBe("- [x] fare|");
    expect(run(toggleCheckbox, "- [x] fatto|").out).toBe("- [ ] fatto|");
  });

  it("una voce senza checkbox la guadagna (anche numerata)", () => {
    expect(run(toggleCheckbox, "- nuda|").out).toBe("- [ ] nuda|");
    expect(run(toggleCheckbox, "1. nuda|").out).toBe("1. [ ] nuda|");
  });

  it("più righe in una volta", () => {
    expect(run(toggleCheckbox, "‹- [ ] a\n- [x] b›").out).toBe("‹- [x] a\n- [ ] b›");
  });

  it("fuori dalle liste lascia il default", () => {
    expect(run(toggleCheckbox, "testo|").handled).toBe(false);
  });
});

describe("trasforma in lista (Mod-Shift-8/7)", () => {
  it("righe semplici → puntato", () => {
    // il marcatore nasce fuori dal bordo della selezione, che resta sul testo
    expect(run(toggleBulletList, "‹a\nb›").out).toBe("- ‹a\n- b›");
  });

  it("già puntato → marcatori via (toggle)", () => {
    expect(run(toggleBulletList, "‹- a\n- b›").out).toBe("‹a\nb›");
  });

  it("righe semplici → numerato progressivo", () => {
    expect(run(toggleOrderedList, "‹a\nb\nc›").out).toBe("1. ‹a\n2. b\n3. c›");
  });

  it("numerato → via; puntato → numerato conservando la checkbox", () => {
    expect(run(toggleOrderedList, "‹1. a\n2. b›").out).toBe("‹a\nb›");
    expect(run(toggleOrderedList, "‹- a\n- [x] b›").out).toBe("‹1. a\n2. [x] b›");
  });

  it("le righe vuote in mezzo si saltano", () => {
    expect(run(toggleBulletList, "‹a\n\nb›").out).toBe("- ‹a\n\n- b›");
  });

  it("senza selezione agisce sulla riga del cursore", () => {
    expect(run(toggleBulletList, "riga|").out).toBe("- riga|");
  });

  it("la riga vuota del cursore diventa voce, col cursore dopo il segno (IMP-6104)", () => {
    expect(run(toggleBulletList, "|").out).toBe("- |");
    expect(run(toggleOrderedList, "a\n|").out).toBe("a\n1. |");
    expect(run(toggleBulletList, "  |").out).toBe("  - |");
    // Il cursore a inizio di una riga piena resta sul testo, dopo il segno.
    expect(run(toggleBulletList, "|riga").out).toBe("- |riga");
  });

  it("solo righe vuote selezionate → default", () => {
    expect(run(toggleBulletList, "‹\n\n›").handled).toBe(false);
  });
});

// I test della lettura di una voce di lista sono in `rules/sintassi.test.ts`,
// col codice: da qui è uscita, e tenerne una copia avrebbe rimesso in piedi la
// coppia di letture che la §4.4 ha tolto.

describe("autoPairDecision", () => {
  const decide = (spec: string, typed: string) => {
    const state = mk(spec);
    const { from, to } = state.selection.main;
    return autoPairDecision(state, from, to, typed);
  };

  it("non apre un wikilink dentro il codice inline", () => {
    expect(decide("`🎯[|`", "[")).toBeNull();
  });

  it("non apre un wikilink dentro una fence", () => {
    expect(decide("```\n[|\n```", "[")).toBeNull();
  });
  it("[[ chiude con ]]", () => {
    expect(decide("[|", "[")).toEqual({ action: "insert", text: "[]]", cursor: 1 });
  });

  it("nessun auto-pair Markdown dentro il codice inline", () => {
    expect(decide("`x[|`", "[")).toBeNull();
    expect(decide("`x|]`", "]")).toBeNull();
    expect(decide("`x=|`", "=")).toBeNull();
    expect(decide("`x$|`", "$")).toBeNull();
  });

  it("nessun auto-pair Markdown dentro una fence", () => {
    expect(decide("```\n[|\n```", "[")).toBeNull();
    expect(decide("```\n[|]\n```", "]")).toBeNull();
    expect(decide("```\nx=|\n```", "=")).toBeNull();
    expect(decide("```\nx$|\n```", "$")).toBeNull();
  });
  it("nessun auto-pair Markdown dentro un blocco indentato", () => {
    expect(decide("    x[|", "[")).toBeNull();
    expect(decide("    x[|]", "]")).toBeNull();
    expect(decide("    x=|", "=")).toBeNull();
    expect(decide("    x$|", "$")).toBeNull();
  });

  it("il carattere subito dopo il codice torna al comportamento normale", () => {
    expect(decide("`codice`|", "[")).toBeNull();
    expect(decide("```\ncodice\n```\n$|", "$")).toEqual({ action: "insert", text: "$$$", cursor: 1 });
    expect(decide("`codice`|]", "]")).toEqual({ action: "skip" });
    expect(decide("```\ncodice\n```\n[|]", "]")).toEqual({ action: "skip" });
  });
  it("ma non se la chiusura c'è già", () => {
    expect(decide("[|]]", "[")).toBeNull();
  });

  it("conta la ] che closeBrackets ha già messo: [[ fa [[|]], non [[|]]]", () => {
    // La prima `[` la chiude il motore (`[|]`); la seconda deve aggiungere
    // una sola `]`.
    expect(decide("[|]", "[")).toEqual({ action: "insert", text: "[]", cursor: 1 });
    expect(decide("> [|]", "[")).toEqual({ action: "insert", text: "[]", cursor: 1 });
  });

  it("una [ qualunque resta normale", () => {
    expect(decide("ciao |", "[")).toBeNull();
  });

  it("] davanti a ] scavalca, altrove no", () => {
    expect(decide("[[nota|]]", "]")).toEqual({ action: "skip" });
    expect(decide("[[nota]|]", "]")).toEqual({ action: "skip" });
    expect(decide("nota|", "]")).toBeNull();
  });

  it("== evita Setext, si chiude a metà riga, scavalca, e non allunga corse esistenti", () => {
    expect(decide("=|", "=")).toBeNull();
    expect(decide("  =|", "=")).toBeNull();
    expect(decide("x=|", "=")).toEqual({ action: "insert", text: "===", cursor: 1 });
    expect(decide("==evid|==", "=")).toEqual({ action: "skip" });
    expect(decide("x|", "=")).toBeNull();
    expect(decide("==|", "=")).toBeNull();
  });

  it("un $ da solo resta una valuta; $$ a inizio riga apre il blocco; si scavalca la chiusura", () => {
    expect(decide("costa |", "$")).toBeNull();
    expect(decide("5|", "$")).toBeNull();
    expect(decide("$|", "$")).toEqual({ action: "insert", text: "$$$", cursor: 1 });
    expect(decide("$x|$", "$")).toEqual({ action: "skip" });
    expect(decide("costa 5$ e poi |$", "$")).toBeNull();
  });

  it("la chiusura `$$` di un blocco scritto su una riga scavalca tutte e due le `$`", () => {
    expect(decide("$$x^2|$$", "$")).toEqual({ action: "skip" });
    expect(decide("$$x^2$|$", "$")).toEqual({ action: "skip" });
    // Una `\$` scritta è un segno, non la chiusura.
    expect(decide("$$5\\$|$", "$")).toBeNull();
    // `$$` da solo non ha ancora una formula da chiudere.
    expect(decide("$$|$", "$")).toBeNull();
  });

  it("la `]` battuta subito dopo una casella è quella della casella (`- [ ]]`)", () => {
    expect(decide("- [ ]|", "]")).toEqual({ action: "absorb" });
    expect(decide("1. [x]|", "]")).toEqual({ action: "absorb" });
    expect(decide("> - [ ]|", "]")).toEqual({ action: "absorb" });
    // Fuori da una voce la `]` è una lettera.
    expect(decide("testo [ ]|", "]")).toBeNull();
    // Dopo la casella, nel testo della voce, sì.
    expect(decide("- [ ] a]|", "]")).toBeNull();
  });

  it("niente auto-pair con selezione attiva o input multi-carattere", () => {
    expect(decide("‹sel›", "[")).toBeNull();
    const state = mk("|");
    expect(autoPairDecision(state, 0, 0, "[[")).toBeNull();
  });

  it("gli offset in code unit reggono le emoji", () => {
    expect(decide("🎯[|", "[")).toEqual({ action: "insert", text: "[]]", cursor: 1 });
  });
});

describe("operazioni tabella", () => {
  const table = "| A | B |\n| :--- | ---: |\n| left\\|pipe | 10 |\n| z | 2 |";

  function edit(
    doc: string,
    command: StateCommand,
    at: string,
    other?: string,
  ): { handled: boolean; doc: string; undo: string | null; transactions: number } {
    const locations = [at, ...(other ? [other] : [])].map((text) => {
      const from = doc.indexOf(text);
      if (from < 0) throw new Error(`missing selection: ${text}`);
      return EditorSelection.cursor(from);
    });
    let state = parsed(EditorState.create({
      doc,
      selection: EditorSelection.create(locations),
      extensions: [
        markdown({ base: markdownLanguage }),
        EditorState.allowMultipleSelections.of(true),
        history(),
      ],
    }));
    let transactions = 0;
    const dispatch = (tr: Transaction) => {
      state = tr.state;
      transactions++;
    };
    const handled = command({ state, dispatch });
    const result = state.doc.toString();
    const undone = undo({ state, dispatch });
    return { handled, doc: result, undo: undone ? state.doc.toString() : null, transactions };
  }

  it("inserisce righe dopo il delimitatore, senza cambiare header/allineamenti o testo vicino", () => {
    const source = `intro\n\n${table}\n\nfine`;
    const result = edit(source, insertTableRow("before"), "left");
    expect(result.handled).toBe(true);
    expect(result.doc).toBe(
      `intro\n\n| A | B |\n| :--- | ---: |\n| | |\n| left\\|pipe | 10 |\n| z | 2 |\n\nfine`,
    );
    expect(result.undo).toBe(source);
    expect(result.transactions).toBe(2); // one edit, one undo
  });

  it("sposta e ordina solo le righe del corpo; il separatore non si muove", () => {
    const moved = edit(table, moveTableRow(-1), "z");
    expect(moved.doc).toBe("| A | B |\n| :--- | ---: |\n| z | 2 |\n| left\\|pipe | 10 |");
    expect(moved.undo).toBe(table);
    const sorted = edit(table, sortTableRows(), "B");
    expect(sorted.doc).toBe(moved.doc);
    expect(edit(table, moveTableRow(-1), "left").handled).toBe(false);
    expect(edit(table, deleteTableRow, ":---").handled).toBe(false);
    expect(edit(table, deleteTableRow, "A").handled).toBe(false);
  });

  it("ordina le righe come la griglia: la lingua della nota, i numeri per valore, le vuote in fondo", () => {
    const head = (lang: string) => `---\nlang: ${lang}\n---\n\n| A | B |\n| --- | --- |\n`;
    const body = "| a | 1.234 |\n| b | |\n| c | -2 |\n| d | -10 |\n| e | **5** |";
    expect(edit(head("it") + body, sortTableRows(), "1.234").doc).toBe(
      `${head("it")}| d | -10 |\n| c | -2 |\n| e | **5** |\n| a | 1.234 |\n| b | |`,
    );
    expect(edit(head("en") + body, sortTableRows(), "1.234").doc).toBe(
      `${head("en")}| d | -10 |\n| c | -2 |\n| a | 1.234 |\n| e | **5** |\n| b | |`,
    );
  });

  it("sposta/inserisce/elimina colonne senza dividere escaped pipe né cambiare l'allineamento", () => {
    expect(edit(table, moveTableColumn(-1), "B").doc).toBe(
      "| B | A |\n| ---: | :--- |\n| 10 | left\\|pipe |\n| 2 | z |",
    );
    expect(edit(table, sortTableColumns(-1), "A").doc).toBe(
      "| B | A |\n| ---: | :--- |\n| 10 | left\\|pipe |\n| 2 | z |",
    );
    expect(edit(table, insertTableColumn("before"), "B").doc).toBe(
      "| A | | B |\n| :--- | --- | ---: |\n| left\\|pipe | | 10 |\n| z | | 2 |",
    );
    const removed = edit(table, deleteTableColumn, "left");
    expect(removed.doc).toBe("| B |\n| ---: |\n| 10 |\n| 2 |");
    expect(removed.undo).toBe(table);
  });

  it("aggregates distinct selections in one undoable table operation", () => {
    const result = edit(table, deleteTableRow, "left", "z");
    expect(result.doc).toBe("| A | B |\n| :--- | ---: |");
    expect(result.undo).toBe(table);
    expect(result.transactions).toBe(2);
  });

  it("refuses fenced code, HTML and prose without touching their text", () => {
    for (const source of [
      `\`\`\`md\n${table}\n\`\`\``,
      `<div>\n${table}\n</div>`,
      "ordinary | prose",
    ]) {
      const result = edit(source, deleteTableColumn, source.includes("| A |") ? "A" : "ordinary");
      expect(result.handled).toBe(false);
      expect(result.doc).toBe(source);
      expect(result.transactions).toBe(0);
    }
  });
});

describe("la testata del frontmatter sotto Alt-↑/↓ e Mod-d", () => {
  /// Il tasto come lo dà il profilo Markdown: il primo accordo di
  /// `obsidianKeymap` con quel nome che risponde `true` ferma la catena, come in
  /// CodeMirror. Restituisce lo stato dopo il tasto.
  function pressOn(spec: string, key: string): EditorState {
    const state = mk(spec);
    let next = state;
    const view = { state, dispatch: (tr: Transaction) => { next = tr.state; } } as unknown as EditorView;
    for (const binding of obsidianKeymap) {
      if (binding.key === key && binding.run?.(view)) break;
    }
    return next;
  }

  it("Alt-↑ sulla prima riga del corpo non la porta dentro la testata", () => {
    expect(show(pressOn("---\nicon: 🌿\n---\n|Uno\n\nDue", "Alt-ArrowUp"))).toBe("---\nicon: 🌿\n---\n|Uno\n\nDue");
  });

  it("Alt-↓ sulla riga di chiusura non la porta nel corpo", () => {
    expect(show(pressOn("---\nicon: 🌿\n|---\nUno", "Alt-ArrowDown"))).toBe("---\nicon: 🌿\n|---\nUno");
  });

  it("Alt-↓ sulla riga di apertura non la sposta sotto la prima proprietà", () => {
    expect(show(pressOn("|---\nicon: 🌿\n---\nUno", "Alt-ArrowDown"))).toBe("|---\nicon: 🌿\n---\nUno");
  });

  it("Alt-↓ sull'ultima riga della testata non la fa uscire nel corpo", () => {
    expect(show(pressOn("---\ntags:\n  - x\n  |- y\n---\nTesto", "Alt-ArrowDown"))).toBe("---\ntags:\n  - x\n  |- y\n---\nTesto");
  });

  it("dentro la testata una riga che non è una chiave si sposta fra le sue righe", () => {
    expect(show(pressOn("---\ntags:\n  - x\n  |- y\n---\nTesto", "Alt-ArrowUp"))).toBe("---\ntags:\n  |- y\n  - x\n---\nTesto");
  });

  it("su una riga di proprietà il tasto resta com'era: ai bordi non fa niente", () => {
    expect(show(pressOn("---\nicon: |🌿\n---\nUno", "Alt-ArrowUp"))).toBe("---\nicon: |🌿\n---\nUno");
  });

  it("senza una chiusura il `---` non è una testata: le righe si spostano come prima", () => {
    expect(show(pressOn("---\nUno|\nDue", "Alt-ArrowUp"))).toBe("Uno|\n---\nDue");
    expect(show(pressOn("Uno\nDue|", "Alt-ArrowUp"))).toBe("Due|\nUno");
  });

  it("Mod-d sulla testata non copia le sue righe `---`", () => {
    expect(pressOn("|---\nicon: 🌿\n---\nUno", "Mod-d").doc.toString()).toBe("---\nicon: 🌿\n---\nUno");
    expect(pressOn("---\nicon: 🌿\n|---\nUno", "Mod-d").doc.toString()).toBe("---\nicon: 🌿\n---\nUno");
    expect(pressOn("---\nicon: 🌿\n‹---\nUno›\n\nDue", "Mod-d").doc.toString()).toBe("---\nicon: 🌿\n---\nUno\n\nDue");
  });

  it("Mod-d su una proprietà o sul corpo copia la riga come sempre", () => {
    expect(pressOn("---\nicon: |🌿\n---\nUno", "Mod-d").doc.toString()).toBe("---\nicon: 🌿\nicon: 🌿\n---\nUno");
    expect(pressOn("---\nicon: 🌿\n---\n|Uno\n\nDue", "Mod-d").doc.toString()).toBe("---\nicon: 🌿\n---\nUno\nUno\n\nDue");
  });
});

describe("una tabella dentro una citazione", () => {
  const quoted = "> | A | B |\n> | --- | --- |\n> | uno | due |";
  const after = (command: StateCommand, needle: string): string => {
    let state = parsed(EditorState.create({
      doc: quoted,
      selection: EditorSelection.cursor(quoted.indexOf(needle)),
      extensions: [markdown({ base: markdownLanguage })],
    }));
    expect(command({ state, dispatch: (tr: Transaction) => { state = tr.state; } })).toBe(true);
    return state.doc.toString();
  };

  it("la riga nuova ha i segni della citazione, e la tabella resta una", () => {
    expect(after(insertTableRow("after"), "uno")).toBe(`${quoted}\n> | | |`);
    expect(after(insertTableRow("before"), "uno")).toBe("> | A | B |\n> | --- | --- |\n> | | |\n> | uno | due |");
  });
});

describe("il commento nasconde tutta la scelta", () => {
  const shownIn = (spec: string): string => renderMarkdown(run(toggleComment, spec).out.replace(/[|‹›]/g, "")).html.replace(/<[^>]*>/g, "");

  it("su più paragrafi, voci e titoli, ognuno coi suoi segni", () => {
    expect(run(toggleComment, "‹segreto uno\n\nsegreto due›").out).toBe("‹%%segreto uno%%\n\n%%segreto due%%›");
    for (const spec of ["‹segreto\nsegreto\n\nsegreto›", "‹# segreto\n\n- segreto\n- segreto›", "> ‹segreto\n> segreto\n\nsegreto›"]) {
      expect(shownIn(spec), spec).not.toContain("segreto");
    }
    expect(run(toggleComment, "‹%%uno%%\n\n%%due%%›").out).toBe("‹uno\n\ndue›");
  });

  it("con una barra in fondo, un commento dentro o a cavallo, un `%%` solo", () => {
    for (const spec of [
      "la ‹segreto C:\\foto\\› qui", "‹segreto %%segreto%% segreto›", "‹%%segreto%% segreto %%segreto%%›",
      "%%segreto seg‹reto%% segreto›", "‹segreto %%seg›reto%%", "‹segreto 100%% segreto›", "‹segreto 100%›", "‹segreto %%%segreto›",
    ]) expect(shownIn(spec), spec).not.toMatch(/segreto|reto|%/);
  });

  it("dentro un commento, il cursore lo toglie e una scelta torna a vista da sola", () => {
    expect(run(toggleComment, "%%due par|ole%% x").out).toBe("due par|ole x");
    expect(run(toggleComment, "%%uno ‹due› tre%%").out).toBe("%%uno %%‹due›%% tre%%");
    expect(run(toggleComment, "%%uno ‹due›%%").out).toBe("%%uno %%‹due›");
    expect(run(toggleComment, "%%‹uno› due%%").out).toBe("‹uno›%% due%%");
    expect(run(toggleComment, "%%‹uno›%%").out).toBe("‹uno›");
    expect(run(toggleComment, "‹%%uno%%›").out).toBe("‹uno›");
    expect(run(toggleComment, "pa|rola").out).toBe("%%‹parola›%%");
    expect(run(toggleComment, "%%|%%").out).toBe("|");
  });
});
