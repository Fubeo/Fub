import { describe, expect, it } from "vitest";
import { history, redo, undo } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { parsed } from "../test-support";
import { EditorSelection, EditorState, type StateCommand } from "@codemirror/state";
import { liveReveal, type RevealPolicy } from "../../../live-reveal";
import { markdownGrammar } from "../grammar";
import { blockModel } from "./model";
import { moveBlockBy, moveRun, moveSiblings, nestRun, outdentRun, reindent } from "./move";
import { blockAnchor } from "./anchor";
import { mergeUpChange } from "./keys";
import { deleteRun, duplicateRun } from "./selection";

// Spostare, duplicare ed eliminare blocchi (H5, H7, H8), a byte esatti.

function stateOf(doc: string, cursor = 0): EditorState {
  return parsed(EditorState.create({
    doc,
    selection: { anchor: cursor },
    extensions: [markdown({ base: markdownGrammar }), blockModel, history()],
  }));
}

const blocksOf = (state: EditorState) => state.field(blockModel).blocks;
const indexAt = (state: EditorState, text: string) => blocksOf(state).findIndex((block) => state.sliceDoc(block.from, block.to).startsWith(text));

function moveBy(doc: string, at: string, dir: -1 | 1): string {
  const state = stateOf(doc, doc.indexOf(at));
  let next = state;
  moveBlockBy(dir)({ state, dispatch: (tr) => { next = tr.state; } });
  return next.doc.toString();
}

describe("spostare", () => {
  it("scambia due paragrafi e tiene le righe vuote", () => {
    expect(moveBy("Uno\n\nDue\n\nTre", "Due", -1)).toBe("Due\n\nUno\n\nTre");
    expect(moveBy("Uno\n\nDue\n\nTre", "Due", 1)).toBe("Uno\n\nTre\n\nDue");
  });

  it("il primo non sale e l'ultimo non scende", () => {
    expect(moveBy("Uno\n\nDue", "Uno", -1)).toBe("Uno\n\nDue");
    expect(moveBy("Uno\n\nDue", "Due", 1)).toBe("Uno\n\nDue");
  });

  it("il frontmatter resta il primo: niente gli passa davanti e lui non scende", () => {
    const doc = "---\nicon: 🌿\n---\nUno\n\nDue";
    // Il primo testo non sale sopra il frontmatter, né con la tastiera né con la tratta.
    expect(moveBy(doc, "Uno", -1)).toBe(doc);
    const state = stateOf(doc);
    const blocks = blocksOf(state);
    expect(blocks[0]!.kind).toBe("frontmatter");
    expect(moveSiblings(state, blocks, indexAt(state, "Due"), indexAt(state, "Due"), 0)).toBeNull();
    // Il frontmatter non scende, nemmeno col cursore dentro di lui.
    expect(moveBy(doc, "icon", 1)).toBe(doc);
    expect(moveSiblings(state, blocks, 0, 0, indexAt(state, "Uno"))).toBeNull();
  });

  it("un file senza a capo finale resta senza", () => {
    expect(moveBy("# Titolo\n\nTesto", "Testo", -1)).toBe("Testo\n\n# Titolo");
  });

  it("un file con l'a capo finale lo tiene in fondo", () => {
    expect(moveBy("Uno\n\nDue\n", "Uno", 1)).toBe("Due\n\nUno\n");
  });

  it("un blocco lasciato aperto in fondo alla nota si chiude quando qualcosa gli va dietro", () => {
    expect(moveBy("Uno\n\n```js\nx", "x", -1)).toBe("```js\nx\n```\n\nUno");
    expect(moveBy("Uno\n\n```js\nx", "Uno", 1)).toBe("```js\nx\n```\n\nUno");
    expect(moveBy("Uno\n\n~~~~\n```", "~~~~", -1)).toBe("~~~~\n```\n~~~~\n\nUno");
    expect(moveBy("Uno\n\n```", "```", -1)).toBe("```\n```\n\nUno");
    expect(moveBy("Uno\n\n<!-- c\nx", "<!--", -1)).toBe("<!-- c\nx\n-->\n\nUno");
    expect(moveBy("Uno\n\n<pre>\nx", "<pre>", -1)).toBe("<pre>\nx\n</pre>\n\nUno");
  });

  it("un blocco chiuso, o chiuso dalla sua voce, resta com'è", () => {
    expect(moveBy("Uno\n\n```js\nx\n```", "x", -1)).toBe("```js\nx\n```\n\nUno");
    expect(moveBy("- a\n- b\n  ```\n  x", "- b", -1)).toBe("- b\n  ```\n  x\n- a");
    expect(moveBy("Uno\n\nDue\n\n```js\nx", "Due", -1)).toBe("Due\n\nUno\n\n```js\nx");
  });

  it("la copia di un codice lasciato aperto non finisce dentro di lui", () => {
    const state = stateOf("Uno\n\n```js\nx");
    const next = state.update(duplicateRun(state, blocksOf(state), { first: 1, last: 1 })).state;
    expect(next.doc.toString()).toBe("Uno\n\n```js\nx\n```\n\n```js\nx");
    expect(next.sliceDoc(next.selection.main.from, next.selection.main.to)).toBe("```js\nx");
  });

  it("un file CRLF si sposta come uno LF", () => {
    expect(moveBy("Uno\r\n\r\nDue", "Due", -1)).toBe("Due\n\nUno");
  });

  it("una voce si porta dietro le sue sottovoci, fra le sorelle", () => {
    const doc = "- a\n  - a1\n  - a2\n- b\n- c";
    expect(moveBy(doc, "- b", -1)).toBe("- b\n- a\n  - a1\n  - a2\n- c");
    expect(moveBy(doc, "- a", 1)).toBe("- b\n- a\n  - a1\n  - a2\n- c");
  });

  it("una sottovoce resta dentro la sua voce", () => {
    const doc = "- a\n  - a1\n  - a2\n- b";
    expect(moveBy(doc, "a2", -1)).toBe("- a\n  - a2\n  - a1\n- b");
    // La prima sottovoce non esce dal genitore.
    expect(moveBy(doc, "a1", -1)).toBe(doc);
  });

  it("un paragrafo accanto a una voce vuole una riga vuota", () => {
    const state = stateOf("- a\n- b\n\nTesto");
    const spec = moveSiblings(state, blocksOf(state), indexAt(state, "Testo"), indexAt(state, "Testo"), indexAt(state, "- b"))!;
    expect(state.update(spec).state.doc.toString()).toBe("- a\n\nTesto\n\n- b");
  });

  it("le voci numerate si rinumerano dopo lo spostamento", async () => {
    const { renumberLists } = await import("../renumber");
    const { smartLists } = await import("../../../smart-lists");
    const state = parsed(EditorState.create({
      doc: "1. uno\n2. due\n3. tre",
      selection: { anchor: 14 },
      extensions: [markdown({ base: markdownGrammar }), blockModel, renumberLists, smartLists.of(true)],
    }));
    let next = state;
    moveBlockBy(-1)({ state, dispatch: (tr) => { next = tr.state; } });
    expect(next.doc.toString()).toBe("1. uno\n2. tre\n3. due");
  });

  it("il cursore segue il blocco, e un annulla torna indietro in un passo", () => {
    const doc = "Uno\n\nDue";
    const state = stateOf(doc, doc.indexOf("ue"));
    let next = state;
    moveBlockBy(-1)({ state, dispatch: (tr) => { next = tr.state; } });
    expect(next.sliceDoc(next.selection.main.head, next.selection.main.head + 2)).toBe("ue");
    let back = next;
    undo({ state: next, dispatch: (tr) => { back = tr.state; } });
    expect(back.doc.toString()).toBe(doc);
  });

  it("davanti a sé o subito dopo di sé non si sposta niente", () => {
    const state = stateOf("Uno\n\nDue\n\nTre");
    const due = indexAt(state, "Due");
    expect(moveSiblings(state, blocksOf(state), due, due, due)).toBeNull();
    expect(moveSiblings(state, blocksOf(state), due, due, indexAt(state, "Tre"))).toBeNull();
    // In fondo, invece, sì.
    expect(state.update(moveSiblings(state, blocksOf(state), due, due, -1)!).state.doc.toString()).toBe("Uno\n\nTre\n\nDue");
  });

  it("un `^id` su una riga sua si sposta col suo blocco", () => {
    expect(moveBy("```\nx\n```\n\n^cod\n\nDopo", "Dopo", -1)).toBe("Dopo\n\n```\nx\n```\n\n^cod");
  });
});

describe("la riga vuota che chiude un elenco resta al suo posto (#86, #91)", () => {
  const LIST = "## Da fare\n\n- [ ] Uno\n- [ ] Due\n- [ ] Tre\n\n- Punto\n- Altro";
  const moveTo = (doc: string, at: string, before: string | null): string => {
    const state = stateOf(doc);
    const index = indexAt(state, at);
    const spec = moveSiblings(state, blocksOf(state), index, index, before === null ? -1 : indexAt(state, before));
    return spec ? state.update(spec).state.doc.toString() : doc;
  };

  it("l'ultimo compito portato sopra il primo resta nell'elenco dei compiti", () => {
    expect(moveTo(LIST, "- [ ] Tre", "- [ ] Uno")).toBe("## Da fare\n\n- [ ] Tre\n- [ ] Uno\n- [ ] Due\n\n- Punto\n- Altro");
  });

  it("il primo compito portato in fondo ai compiti non si attacca all'elenco puntato", () => {
    expect(moveTo(LIST, "- [ ] Uno", "- Punto")).toBe("## Da fare\n\n- [ ] Due\n- [ ] Tre\n- [ ] Uno\n\n- Punto\n- Altro");
  });

  it("una voce puntata portata sopra il punto entra nel suo elenco, non in quello dei compiti", () => {
    expect(moveTo(LIST, "- Altro", "- Punto")).toBe("## Da fare\n\n- [ ] Uno\n- [ ] Due\n- [ ] Tre\n\n- Altro\n- Punto");
  });

  it("un compito portato fra due voci puntate entra in quell'elenco e i compiti restano chiusi", () => {
    expect(moveTo(LIST, "- [ ] Tre", "- Altro")).toBe("## Da fare\n\n- [ ] Uno\n- [ ] Due\n\n- Punto\n- [ ] Tre\n- Altro");
  });

  it("un elenco attaccato al suo titolo resta attaccato: la voce che sale in cima non apre una riga vuota sotto il titolo", () => {
    expect(moveTo("# Titolo\n- Uno\n- Due", "- Due", "- Uno")).toBe("# Titolo\n- Due\n- Uno");
    expect(moveTo("## Lista\n- a\n- b\n\nTesto", "Testo", "- a")).toBe("## Lista\nTesto\n\n- a\n- b");
  });

  it("l'elenco in fondo alla nota: l'ultima voce sale e la prima scende senza righe in più", () => {
    const doc = "Testo\n\n- a\n- b\n- c\n";
    expect(moveTo(doc, "- c", "- a")).toBe("Testo\n\n- c\n- a\n- b\n");
    expect(moveTo(doc, "- a", null)).toBe("Testo\n\n- b\n- c\n- a\n");
  });

  it("un paragrafo portato dentro l'elenco lo spezza con le righe vuote, e il buco si chiude stretto", () => {
    expect(moveTo("- a\n- b\n\nTesto", "Testo", "- b")).toBe("- a\n\nTesto\n\n- b");
  });

  it("il paragrafo che esce dall'elenco stretto lo richiude stretto, come prima (IMP-614)", () => {
    expect(moveTo("Prima\n\n- a\n\nTesto\n\n- b", "Testo", "Prima")).toBe("Testo\n\nPrima\n\n- a\n- b");
    expect(moveTo("- x\n- a\n\nTesto\n\n- b\n- y\n", "Testo", null)).toBe("- x\n- a\n- b\n- y\n\nTesto\n");
    // Andata e ritorno: il file torna quello di prima, byte per byte.
    const doc = "- a\n- b\n\nTesto";
    const there = moveTo(doc, "Testo", "- b");
    expect(moveTo(there, "Testo", null)).toBe(doc);
  });

  it("un elenco largo resta largo, e voci di tipo diverso restano staccate", () => {
    expect(moveTo("- x\n\n- a\n\nTesto\n\n- b", "Testo", "- x")).toBe("Testo\n\n- x\n\n- a\n\n- b");
    expect(moveTo("- a\n\nTesto\n\n- b\n\n- y", "Testo", "- a")).toBe("Testo\n\n- a\n\n- b\n\n- y");
    expect(moveTo("- a\n\nTesto\n\n1. b", "Testo", "- a")).toBe("Testo\n\n- a\n\n1. b");
    // Una voce che se ne va da un elenco largo non lo stringe.
    expect(moveTo("- a\n\n- b\n\n- c\n\nFine", "- b", null)).toBe("- a\n\n- c\n\nFine\n\n- b");
  });
});

describe("il frontmatter resta il primo", () => {
  const step = (state: EditorState, cmd: StateCommand): EditorState => {
    let next = state;
    cmd({ state, dispatch: (tr) => { next = tr.state; } });
    return next;
  };

  it("senza frontmatter il primo blocco si sposta come sempre", () => {
    expect(moveBy("Uno\n\nDue", "Due", -1)).toBe("Due\n\nUno");
    // Un `---` senza chiusura non è un frontmatter: è una riga orizzontale, e non blocca niente.
    expect(moveBy("---\n\nUno\n\nDue", "Uno", -1)).toBe("Uno\n\n---\n\nDue");
  });

  it("un frontmatter vuoto (`---` e `---`) è il primo blocco come gli altri", () => {
    const doc = "---\n---\nUno\n\nDue";
    const state = stateOf(doc);
    expect(blocksOf(state)[0]!.kind).toBe("frontmatter");
    expect(moveBy(doc, "Uno", -1)).toBe(doc);
    expect(moveBy(doc, "---", 1)).toBe(doc);
    // Un blocco che sale fin lì finisce subito dopo di lui.
    expect(moveBy(doc, "Due", -1)).toBe("---\n---\n\nDue\n\nUno");
  });

  it("un blocco portato sopra il frontmatter finisce subito dopo di lui", () => {
    const doc = "---\nicon: 🌿\n---\nUno\n\nDue";
    const state = stateOf(doc);
    const blocks = blocksOf(state);
    const due = indexAt(state, "Due");
    const uno = indexAt(state, "Uno");
    expect(moveSiblings(state, blocks, due, due, 0)).toBeNull();
    expect(moveSiblings(state, blocks, uno, due, 0)).toBeNull();
    const spec = moveSiblings(state, blocks, due, due, uno)!;
    expect(state.update(spec).state.doc.toString()).toBe("---\nicon: 🌿\n---\n\nDue\n\nUno");
  });

  it("il frontmatter non si sposta, né in su né in giù, né da solo né in una tratta", () => {
    const state = stateOf("---\nicon: 🌿\n---\nUno\n\nDue");
    const blocks = blocksOf(state);
    expect(moveRun(state, blocks, { first: 0, last: 0 }, 1)).toBeNull();
    expect(moveRun(state, blocks, { first: 0, last: 0 }, -1)).toBeNull();
    expect(moveRun(state, blocks, { first: 0, last: 1 }, 1)).toBeNull();
    expect(moveRun(state, blocks, { first: 0, last: 1 }, -1)).toBeNull();
    expect(moveRun(state, blocks, { first: 1, last: 1 }, -1)).toBeNull();
  });

  it("annulla e ripeti: il frontmatter resta primo a ogni passo", () => {
    const doc = "---\nicon: 🌿\n---\nUno\n\nDue";
    const start = stateOf(doc, doc.indexOf("Due"));
    const moved = step(start, moveBlockBy(-1));
    expect(moved.doc.toString()).toBe("---\nicon: 🌿\n---\n\nDue\n\nUno");
    expect(blocksOf(moved)[0]!.kind).toBe("frontmatter");
    // Un altro passo verso l'alto non trova più posto: non cambia niente.
    expect(step(moved, moveBlockBy(-1))).toBe(moved);
    const back = step(moved, undo);
    expect(back.doc.toString()).toBe(doc);
    expect(blocksOf(back)[0]!.kind).toBe("frontmatter");
    const again = step(back, redo);
    expect(again.doc.toString()).toBe(moved.doc.toString());
    expect(blocksOf(again)[0]!.kind).toBe("frontmatter");
  });
});

describe("eliminare e duplicare", () => {
  it("elimina un blocco con le sue righe vuote", () => {
    const state = stateOf("Uno\n\nDue\n\nTre");
    const i = indexAt(state, "Due");
    expect(state.update(deleteRun(state, blocksOf(state), { first: i, last: i })).state.doc.toString()).toBe("Uno\n\nTre");
    const last = indexAt(state, "Tre");
    expect(state.update(deleteRun(state, blocksOf(state), { first: last, last })).state.doc.toString()).toBe("Uno\n\nDue");
  });

  it("elimina una sottovoce unica senza lasciare righe", () => {
    const state = stateOf("- a\n  - a1\n- b");
    const i = indexAt(state, "  - a1");
    expect(state.update(deleteRun(state, blocksOf(state), { first: i, last: i })).state.doc.toString()).toBe("- a\n- b");
  });

  it("duplica una voce col passo stretto e un paragrafo con la riga vuota", () => {
    const list = stateOf("- a\n- b");
    const a = indexAt(list, "- a");
    expect(list.update(duplicateRun(list, blocksOf(list), { first: a, last: a })).state.doc.toString()).toBe("- a\n- a\n- b");
    const text = stateOf("Uno");
    expect(text.update(duplicateRun(text, blocksOf(text), { first: 0, last: 0 })).state.doc.toString()).toBe("Uno\n\nUno");
  });
});

describe("Backspace all'inizio di un testo", () => {
  it("lo unisce al testo sopra togliendo la riga vuota", () => {
    const doc = "Uno\n\nDue";
    const state = stateOf(doc, doc.indexOf("Due"));
    const range = mergeUpChange(state, blocksOf(state))!;
    expect(state.update({ changes: range }).state.doc.toString()).toBe("UnoDue");
  });

  it("anche col cursore dopo i segni nascosti di un formato", () => {
    const doc = "==ca==\n\n==sa==";
    const state = (policy: RevealPolicy) => parsed(EditorState.create({
      doc, selection: { anchor: doc.indexOf("sa") }, extensions: [markdown({ base: markdownGrammar }), blockModel, liveReveal.of(policy)],
    }));
    const hidden = state("mai");
    expect(hidden.update({ changes: mergeUpChange(hidden, blocksOf(hidden))! }).state.doc.toString()).toBe("==ca====sa==");
    // A vista Backspace cancella il segno, che è lì davanti.
    expect(mergeUpChange(state("riga"), blocksOf(state("riga")))).toBeNull();
  });

  it.each([
    ["uno ^abc\n\n|due", "unodue ^abc"],
    ["uno ^abc\n\n|due\ntre", "unodue\ntre ^abc"],
    ["- uno ^abc\n\n|due", "- unodue ^abc"],
    ["## T ^abc\n\n|due\ntre", "## Tdue ^abc\ntre"],
    ["uno\n\n^abc\n\n|due", "unodue\n\n^abc"],
    // Due indirizzi: uno andrebbe perso.
    ["uno ^abc\n\n|due ^def", null],
    ["uno ^abc\n\n|due\n\n^def", null],
  ])("l'indirizzo del blocco sopra resta in fondo: %j", (marked, wanted) => {
    const state = stateOf(marked.replace("|", ""), marked.indexOf("|"));
    const changes = mergeUpChange(state, blocksOf(state));
    expect(changes && state.update({ changes }).state.doc.toString()).toBe(wanted);
  });

  it("sotto un blocco di codice resta il Backspace di sempre", () => {
    const doc = "```\nx\n```\n\nDue";
    const state = stateOf(doc, doc.indexOf("Due"));
    expect(mergeUpChange(state, blocksOf(state))).toBeNull();
  });

  it("a metà riga o col cursore dentro non fa niente", () => {
    const doc = "Uno\n\nDue";
    expect(mergeUpChange(stateOf(doc, doc.indexOf("ue")), blocksOf(stateOf(doc)))).toBeNull();
  });
});

describe("il link al blocco", () => {
  const random = () => 0.5;

  it("un paragrafo prende un id in coda", () => {
    const state = stateOf("Un testo\n\nAltro");
    const anchor = blockAnchor(state, blocksOf(state), 0, random);
    expect(anchor.fragment).toMatch(/^\^[0-9a-z]{6}$/);
    expect(state.update({ changes: anchor.changes! }).state.doc.toString()).toBe(`Un testo ${anchor.fragment}\n\nAltro`);
  });

  it("un id che c'è già si riusa", () => {
    const state = stateOf("Un testo ^mio-id");
    expect(blockAnchor(state, blocksOf(state), 0, random)).toEqual({ fragment: "^mio-id", changes: null });
  });

  it("un titolo si indirizza col suo testo", () => {
    const state = stateOf("## Cose da fare");
    expect(blockAnchor(state, blocksOf(state), 0, random)).toEqual({ fragment: "Cose da fare", changes: null });
  });

  it("un blocco di codice prende l'id su una riga sua, e lo ritrova", () => {
    const state = stateOf("```\nx\n```\n\nDopo");
    const anchor = blockAnchor(state, blocksOf(state), 0, random);
    const next = state.update({ changes: anchor.changes! }).state;
    expect(next.doc.toString()).toBe(`\`\`\`\nx\n\`\`\`\n\n${anchor.fragment}\n\nDopo`);
    const settled = parsed(next);
    expect(blocksOf(settled).map((block) => block.kind)).toEqual(["code", "paragraph"]);
    expect(blockAnchor(settled, blocksOf(settled), 0, random)).toEqual({ fragment: anchor.fragment, changes: null });
  });

  it("se la riga dopo è già un altro blocco, l'id resta staccato da lui", () => {
    for (const [doc, last] of [["```\nx\n```\nDopo", "```\nx\n```"], ["| a |\n| - |\n| 1 |\n# Dopo", "| a |\n| - |\n| 1 |"]] as const) {
      const state = stateOf(doc);
      const anchor = blockAnchor(state, blocksOf(state), 0, random);
      const next = parsed(state.update({ changes: anchor.changes! }).state);
      expect(next.doc.toString()).toBe(`${last}\n\n${anchor.fragment}\n\n${doc.slice(last.length + 1)}`);
      expect(blockAnchor(next, blocksOf(next), 0, random)).toEqual({ fragment: anchor.fragment, changes: null });
    }
  });

  it("una voce con sottovoci prende l'id sulla sua riga", () => {
    const state = stateOf("- padre\n  - figlio");
    const anchor = blockAnchor(state, blocksOf(state), 0, random);
    expect(state.update({ changes: anchor.changes! }).state.doc.toString()).toBe(`- padre ${anchor.fragment}\n  - figlio`);
  });
});

describe("la selezione segue lo spostamento", () => {
  it("una tratta di due blocchi si sposta intera", () => {
    const state = stateOf("Uno\n\nDue\n\nTre");
    const due = indexAt(state, "Due");
    const tre = indexAt(state, "Tre");
    const selected = state.update({ selection: EditorSelection.single(blocksOf(state)[due]!.from, blocksOf(state)[tre]!.to) }).state;
    const spec = moveSiblings(selected, blocksOf(selected), due, tre, 0)!;
    const next = selected.update(spec).state;
    expect(next.doc.toString()).toBe("Due\n\nTre\n\nUno");
    expect(next.sliceDoc(next.selection.main.from, next.selection.main.to)).toBe("Due\n\nTre");
  });
});

describe("annidare e portare fuori col gesto di lato", () => {
  const apply = (state: EditorState, spec: ReturnType<typeof nestRun>) => {
    expect(spec).not.toBeNull();
    return state.update(spec!).state;
  };

  it("una voce annidata sotto la voce sopra prende il rientro dei figli, in un passo", () => {
    const state = stateOf("- uno\n- due\n- tre", 0);
    const due = indexAt(state, "- due");
    const next = apply(state, nestRun(state, blocksOf(state), { first: due, last: due }, indexAt(state, "- uno")));
    expect(next.doc.toString()).toBe("- uno\n  - due\n- tre");
    let back = next;
    undo({ state: next, dispatch: (tr) => { back = tr.state; } });
    expect(back.doc.toString()).toBe("- uno\n- due\n- tre");
  });

  it("sotto una voce che ha già figli va in fondo, col loro rientro, e porta i suoi", () => {
    const state = stateOf("1. uno\n   - a\n2. due\n   - b\n3. tre");
    const due = indexAt(state, "2. due");
    const next = apply(state, nestRun(state, blocksOf(state), { first: due, last: due }, indexAt(state, "1. uno")));
    expect(next.doc.toString()).toBe("1. uno\n   - a\n   2. due\n      - b\n3. tre");
  });

  it("verso una voce più in basso, la voce va in fondo ai suoi figli", () => {
    const state = stateOf("- uno\n- due\n- tre");
    const uno = indexAt(state, "- uno");
    const next = apply(state, nestRun(state, blocksOf(state), { first: uno, last: uno }, indexAt(state, "- tre")));
    expect(next.doc.toString()).toBe("- due\n- tre\n  - uno");
  });

  it("una voce annidata portata fuori va subito dopo la sua voce, col suo rientro", () => {
    const state = stateOf("- uno\n  - a\n  - b\n- due");
    const a = indexAt(state, "  - a");
    const next = apply(state, outdentRun(state, blocksOf(state), { first: a, last: a }));
    expect(next.doc.toString()).toBe("- uno\n  - b\n- a\n- due");
    const b = indexAt(state, "  - b");
    expect(state.update(outdentRun(state, blocksOf(state), { first: b, last: b })!).state.doc.toString()).toBe("- uno\n  - a\n- b\n- due");
  });

  it("la sola voce annidata portata fuori non lascia una riga vuota: l'elenco resta stretto", () => {
    const state = stateOf("- uno\n  - a\n- due");
    const a = indexAt(state, "  - a");
    expect(apply(state, outdentRun(state, blocksOf(state), { first: a, last: a })).doc.toString()).toBe("- uno\n- a\n- due");
    // In fondo alla nota, e con tutte le sorelle insieme.
    const last = stateOf("- uno\n  - a\n  - b");
    const run = { first: indexAt(last, "  - a"), last: indexAt(last, "  - b") };
    expect(apply(last, outdentRun(last, blocksOf(last), run)).doc.toString()).toBe("- uno\n- a\n- b");
    // Un elenco largo resta largo: la riga vuota che c'era resta una.
    const loose = stateOf("- uno\n\n  - a\n\n- due");
    const b = indexAt(loose, "  - a");
    expect(apply(loose, outdentRun(loose, blocksOf(loose), { first: b, last: b })).doc.toString()).toBe("- uno\n\n- a\n\n- due");
  });

  it("non annida ciò che non è una voce, né sotto ciò che non è una voce", () => {
    const state = stateOf("Testo\n\n- uno\n\nAltro");
    const blocks = blocksOf(state);
    expect(nestRun(state, blocks, { first: indexAt(state, "Altro"), last: indexAt(state, "Altro") }, indexAt(state, "- uno"))).toBeNull();
    expect(nestRun(state, blocks, { first: indexAt(state, "- uno"), last: indexAt(state, "- uno") }, indexAt(state, "Testo"))).toBeNull();
    expect(outdentRun(state, blocks, { first: indexAt(state, "- uno"), last: indexAt(state, "- uno") })).toBeNull();
  });

  it("il rientro nuovo lascia vuote le righe vuote", () => {
    expect(reindent("- a\n\n  testo", "", "  ")).toBe("  - a\n\n    testo");
    expect(reindent("  - a\n    b", "  ", "")).toBe("- a\n  b");
  });

  it("il rientro nuovo conta le colonne: un segno rientrato con una tabulazione resta annidato", () => {
    // Spazi fuori, tabulazione dentro, e il contrario.
    expect(reindent("  - a\n\t- figlia", "  ", "")).toBe("- a\n  - figlia");
    expect(reindent("\t- a\n      - figlia", "\t", "")).toBe("- a\n  - figlia");
    expect(reindent("- a\n\t- figlia", "", "   ")).toBe("   - a\n       - figlia");
    // Dove la tabulazione vale lo stesso resta una tabulazione.
    expect(reindent("- a\n\t- figlia", "", "\t")).toBe("\t- a\n\t\t- figlia");
    // Una continuazione pigra prende il rientro nuovo.
    expect(reindent("    - a\npigra", "    ", "  ")).toBe("  - a\n  pigra");
  });

  it("sotto una voce con la figlia sulla stessa riga la voce portata resta annidata", () => {
    const nest = (doc: string, under: (state: EditorState) => number) => {
      const state = stateOf(doc);
      const c = indexAt(state, "- c");
      return apply(state, nestRun(state, blocksOf(state), { first: c, last: c }, under(state))).doc.toString();
    };
    expect(nest("- - a\n- c", () => 0)).toBe("- - a\n  - c");
    expect(nest("-\ta\n- c", () => 0)).toBe("-\ta\n    - c");
    // Sotto la figlia: il rientro conta tutti e due i segni.
    const state = stateOf("- - a\n  - c");
    const c = indexAt(state, "  - c") >= 0 ? indexAt(state, "  - c") : indexAt(state, "- c");
    expect(apply(state, nestRun(state, blocksOf(state), { first: c, last: c }, 1)).doc.toString()).toBe("- - a\n    - c");
  });
});
