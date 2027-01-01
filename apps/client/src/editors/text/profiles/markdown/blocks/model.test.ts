import { describe, expect, it } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { type ChangeSpec, EditorState, type Transaction } from "@codemirror/state";
import { markdownGrammar } from "../grammar";
import { parsed, withParserSteps, withStoppedClock } from "../test-support";
import { blockAt, blockModel, buildBlocks, updateBlocks, type Block } from "./model";
import corpus from "../../../../../__fixtures__/corpus-syntax.json";

// Il modello dei blocchi (H2): la regola sul corpus e la parità fra il modello
// che segue le modifiche e quello rifatto da capo.

function stateOf(doc: string): EditorState {
  return parsed(EditorState.create({ doc, extensions: [markdown({ base: markdownGrammar }), blockModel] }));
}

/// La transazione con il suo stato già fatto (`Transaction.state` è pigro).
function settled(transaction: Transaction): Transaction {
  void transaction.state;
  return transaction;
}

const shape = (blocks: readonly Block[]) => blocks.map((b) => `${b.kind}${b.level || ""}@${b.depth}:${b.from}-${b.to}^${b.parent}`);

/// La regola: ogni byte sta al più in un blocco di primo livello, e fra due
/// blocchi di primo livello ci sono soltanto righe vuote.
function checkRule(doc: string, blocks: readonly Block[]): void {
  const top = blocks.filter((b) => b.depth === 0);
  for (let i = 0; i < top.length; i++) {
    const block = top[i]!;
    expect(block.from).toBeLessThanOrEqual(block.to);
    if (i > 0) {
      const gap = doc.slice(top[i - 1]!.to, block.from);
      expect(top[i - 1]!.to).toBeLessThan(block.from);
      expect(gap.trim(), `fra due blocchi: ${JSON.stringify(gap)}`).toBe("");
    }
  }
  blocks.forEach((block, i) => {
    if (block.parent === -1) return expect(block.depth).toBe(0);
    const parent = blocks[block.parent]!;
    expect(block.parent).toBeLessThan(i);
    expect(parent.depth).toBe(block.depth - 1);
    expect(parent.from).toBeLessThanOrEqual(block.from);
    expect(parent.to).toBeGreaterThanOrEqual(block.to);
  });
}

describe("la regola", () => {
  it("vale su ogni testo del corpus", () => {
    for (const { source } of corpus as { source: string }[]) {
      const state = stateOf(source);
      checkRule(state.doc.toString(), state.field(blockModel).blocks);
    }
  });

  it("una citazione che comincia con un riquadro resta una citazione", () => {
    const blocks = stateOf("> > [!note] Titolo\n> > testo\n>\n> fuori").field(blockModel).blocks;
    expect(blocks[0]!.kind).toBe("quote");
  });

  it("una voce con la casella è un compito in qualunque stato", () => {
    const blocks = stateOf("- [/] in corso\n- [x] fatto\n- [ab] no\n- [1](a.md)").field(blockModel).blocks;
    expect(blocks.map((block) => block.kind)).toEqual(["task", "task", "bullet", "bullet"]);
  });

  it("legge specie, livelli, voci con sottovoci, callout e `<details>`", () => {
    const doc = [
      "---", "titolo: x", "---", "",
      "# Uno", "",
      "Testo", "su due righe", "",
      "- a", "  - a1", "- [ ] b", "",
      "1. primo", "",
      "> [!note] Nota", "> corpo", "",
      "> citazione", "",
      "```js", "x", "```", "",
      "<details>", "<summary>Apri</summary>", "", "Dentro", "", "</details>", "",
      "---",
    ].join("\n");
    const blocks = stateOf(doc).field(blockModel).blocks;
    expect(blocks.map((b) => `${b.kind}${b.level || ""}@${b.depth}`)).toEqual([
      "frontmatter@0", "heading1@0", "paragraph@0", "bullet@0", "bullet@1", "task@0", "ordered@0",
      "callout@0", "quote@0", "code@0", "details@0", "paragraph@1", "rule@0",
    ]);
    expect(doc.slice(blocks[2]!.from, blocks[2]!.to)).toBe("Testo\nsu due righe");
    expect(blocks[4]!.parent).toBe(3);
    // Il sommario sta nella riga HTML d'apertura: il figlio è il paragrafo.
    expect(blocks[11]!.parent).toBe(10);
    expect(doc.slice(blocks[11]!.from, blocks[11]!.to)).toBe("Dentro");
    checkRule(doc, blocks);
  });

  it("un `<details>` senza chiusura resta un blocco HTML", () => {
    const blocks = stateOf("<details>\n\nDentro\n").field(blockModel).blocks;
    expect(blocks.map((b) => b.kind)).toEqual(["html", "paragraph"]);
  });

  it("un `^id` su una riga sua è del blocco sopra, non un paragrafo", () => {
    const doc = "| a |\n| - |\n| 1 |\n\n^tab\n\nDopo";
    const blocks = stateOf(doc).field(blockModel).blocks;
    expect(blocks.map((b) => b.kind)).toEqual(["table", "paragraph"]);
    expect(doc.slice(blocks[0]!.from, blocks[0]!.to)).toBe("| a |\n| - |\n| 1 |\n\n^tab");
    // In cima alla nota resta un paragrafo: non c'è un blocco sopra.
    expect(stateOf("^solo").field(blockModel).blocks.map((b) => b.kind)).toEqual(["paragraph"]);
  });

  it("le righe vuote fra due blocchi non sono di nessuno", () => {
    const state = stateOf("Uno\n\n\nDue");
    expect(blockAt(state, 1)).toBe(0);
    expect(blockAt(state, 4)).toBe(-1);
    expect(blockAt(state, 7)).toBe(1);
  });
});

describe("le modifiche", () => {
  const base = [
    "# Titolo", "", "Primo paragrafo.", "", "- a", "  - a1", "- b", "", "> citazione", "",
    "```", "codice", "```", "", "| x | y |", "| - | - |", "| 1 | 2 |", "", "Ultimo.",
  ].join("\n");

  // Modifiche scelte per toccare i confini: scrivere, unire, aprire un recinto
  // che inghiotte il resto, togliere un prefisso, una voce nuova.
  const edits: { name: string; at: (doc: string) => { from: number; to?: number; insert: string } }[] = [
    { name: "una lettera nel paragrafo", at: (d) => ({ from: d.indexOf("Primo") + 2, insert: "x" }) },
    { name: "un a capo che spezza il paragrafo", at: (d) => ({ from: d.indexOf("paragrafo"), insert: "\n\n" }) },
    { name: "una riga che si attacca sotto", at: (d) => ({ from: d.indexOf("paragrafo.") + 10, insert: "\naltro" }) },
    { name: "una voce nuova", at: (d) => ({ from: d.indexOf("- b") + 3, insert: "\n- c" }) },
    { name: "una sottovoce rientrata", at: (d) => ({ from: d.indexOf("- b") + 3, insert: "\n  - b1" }) },
    { name: "un recinto aperto che inghiotte il resto", at: (d) => ({ from: d.indexOf("> citazione"), insert: "```\n" }) },
    { name: "il recinto chiuso tolto", at: (d) => ({ from: d.lastIndexOf("```"), to: d.lastIndexOf("```") + 3, insert: "" }) },
    { name: "il prefisso del titolo tolto", at: () => ({ from: 0, to: 2, insert: "" }) },
    { name: "la riga vuota fra due blocchi tolta", at: (d) => ({ from: d.indexOf("\n\n> cit"), to: d.indexOf("\n\n> cit") + 1, insert: "" }) },
    { name: "un `<details>` aperto", at: (d) => ({ from: d.indexOf("Ultimo"), insert: "<details>\n\n" }) },
    { name: "in fondo", at: (d) => ({ from: d.length, insert: "\n\n- fine" }) },
    { name: "tutto via", at: (d) => ({ from: 0, to: d.length, insert: "" }) },
  ];

  for (const edit of edits) {
    it(`segue «${edit.name}» come il modello rifatto`, () => {
      const state = stateOf(base);
      const next = state.update({ changes: edit.at(base) }).state;
      // Un passo vuoto prende l'albero finito, se l'analisi era rimasta a metà.
      const settled = parsed(next);
      expect(shape(settled.field(blockModel).blocks)).toEqual(shape(buildBlocks(settled).blocks));
      checkRule(settled.doc.toString(), settled.field(blockModel).blocks);
    });
  }

  it("una battuta dopo l'altra, in punti a caso, resta uguale al modello rifatto", () => {
    let state = stateOf(base);
    let seed = 7;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const pieces = ["a", " ", "\n", "\n\n", "- ", "# ", "> ", "```", "1. ", "  - ", "|", "<details>\n", "\n\n^id1\n\n", "^x"];
    for (let step = 0; step < 300; step++) {
      const length = state.doc.length;
      const from = Math.floor(random() * (length + 1));
      const remove = random() < 0.3 ? Math.min(length - from, Math.floor(random() * 4)) : 0;
      const insert = remove > 0 && random() < 0.5 ? "" : pieces[Math.floor(random() * pieces.length)]!;
      state = parsed(state.update({ changes: { from, to: from + remove, insert } }).state);
      expect(shape(state.field(blockModel).blocks), `passo ${step}`).toEqual(shape(buildBlocks(state).blocks));
    }
  });

  // Quasi tutte le note vere cominciano con un frontmatter: le modifiche sotto
  // si seguono come nelle altre, quelle dentro, o che lo creano o lo rompono,
  // rifanno tutto. La parità col modello rifatto vale in tutti e due i casi.
  const front = "---\ntags: [a, b]\ntitolo: Prova\n---\n";
  it("con un frontmatter, una battuta sotto non rifà i blocchi di prima", () => {
    const doc = `${front}\n${base}`;
    const state = stateOf(doc);
    const before = state.field(blockModel).blocks;
    expect(before[0]!.kind).toBe("frontmatter");
    const next = parsed(state.update({ changes: { from: doc.indexOf("Ultimo") + 3, insert: "x" } }).state);
    const after = next.field(blockModel).blocks;
    // Seguito, non rifatto: i blocchi prima della modifica sono gli stessi oggetti.
    expect(after[0]).toBe(before[0]);
    expect(after[1]).toBe(before[1]);
    expect(shape(after)).toEqual(shape(buildBlocks(next).blocks));
  });

  for (const glued of [false, true]) {
    it(`con un frontmatter${glued ? " attaccato al testo" : ""}, battute a caso restano uguali al modello rifatto`, () => {
      let state = stateOf(`${front}${glued ? "" : "\n"}${base}`);
      let model = state.field(blockModel);
      let seed = glued ? 11 : 5;
      const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
      const pieces = ["a", " ", "\n", "\n\n", "- ", "# ", "> ", "```", "---\n", "---", "a: b\n", "...\n", "^x", "\n\n^id1\n\n"];
      for (let step = 0; step < 300; step++) {
        const length = state.doc.length;
        // Una volta su quattro nel frontmatter o sul suo bordo, le altre sotto.
        const near = random() < 0.25;
        const from = near ? Math.floor(random() * Math.min(length + 1, front.length + 2)) : Math.floor(random() * (length + 1));
        const remove = random() < 0.3 ? Math.min(length - from, Math.floor(random() * 4)) : 0;
        const insert = remove > 0 && random() < 0.5 ? "" : pieces[Math.floor(random() * pieces.length)]!;
        const tr = state.update({ changes: { from, to: from + remove, insert } });
        ensureSyntaxTree(tr.state, tr.state.doc.length, 5000);
        model = updateBlocks(model, tr);
        state = tr.state;
        expect(shape(model.blocks), `passo ${step}`).toEqual(shape(buildBlocks(state).blocks));
      }
    });
  }

  // Su una macchina carica il parser si ferma a metà nei suoi 20 ms: il
  // modello nato da quell'albero non ha i gruppi dopo il punto dove si era
  // fermato, e quando l'albero arriva in fondo non può tenere quelli di prima.
  //
  // Nessun passo dipende dall'orologio vero (#451): la nascita e la prima
  // modifica fanno un numero fisso di passi del parser, e ogni numero ferma
  // l'albero in un punto diverso, sempre lo stesso; il completamento ha un
  // minuto ed è controllato; la seconda modifica ha l'orologio fermo, così i
  // 20 ms che CodeMirror le concede non scadono e l'albero arriva in fondo.
  it("un modello letto da un albero a metà si rifà quando l'albero arriva in fondo", () => {
    const long = Array.from({ length: 80 }, (_, i) => base.replace("Titolo", `Titolo ${i}`)).join("\n\n");
    const halves = new Set<string>();
    for (const steps of [1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377]) {
      const start = withParserSteps(steps, () =>
        EditorState.create({ doc: long, extensions: [markdown({ base: markdownGrammar }), blockModel] }),
      );
      expect(syntaxTree(start).length, `${steps} passi`).toBeLessThan(start.doc.length);
      let model = buildBlocks(start);
      // Lo stato di una transazione nasce quando lo si legge la prima volta:
      // lo si legge dentro l'orologio finto, o il parser lavorerebbe con
      // quello vero e, sotto carico, si fermerebbe dove capita.
      const first = withParserSteps(steps, () => settled(start.update({ changes: { from: 3, insert: "a" } })));
      expect(syntaxTree(first.state).length, `${steps} passi`).toBeLessThan(first.state.doc.length);
      halves.add(`${syntaxTree(start).length}/${syntaxTree(first.state).length}`);
      model = updateBlocks(model, first);
      expect(ensureSyntaxTree(first.state, first.state.doc.length, 60_000), `${steps} passi`).not.toBeNull();
      const second = withStoppedClock(() => settled(first.state.update({ changes: { from: 4, insert: "b" } })));
      expect(syntaxTree(second.state).length, `${steps} passi`).toBe(second.state.doc.length);
      model = updateBlocks(model, second);
      expect(shape(model.blocks), `${steps} passi`).toEqual(shape(buildBlocks(second.state).blocks));
    }
    // I passi diversi fermano davvero l'albero in punti diversi.
    expect(halves.size).toBeGreaterThan(5);
  });

  // Il modello cerca il punto da rifare e i gruppi che tornano uguali per
  // posizione, senza scorrere l'elenco: transazioni con più modifiche lontane,
  // su una nota lunga, seguite senza mai rifare da capo.
  it("più modifiche per transazione, su una nota lunga, restano uguali al modello rifatto", () => {
    const long = Array.from({ length: 12 }, (_, i) => base.replace("Titolo", `Titolo ${i}`)).join("\n\n");
    const pieces = ["a", " ", "\n", "\n\n", "- ", "# ", "> ", "```", "1. ", "  - ", "|", "\n\n^id1\n\n", "^x", "---\n"];
    for (let seed = 1; seed <= 12; seed++) {
      let state = stateOf(long);
      let model = buildBlocks(state);
      let next = seed;
      const random = () => (next = (next * 1103515245 + 12345) % 2147483648) / 2147483648;
      for (let step = 0; step < 120; step++) {
        const length = state.doc.length;
        const points = Array.from({ length: 1 + Math.floor(random() * 3) }, () => Math.floor(random() * (length + 1)))
          .sort((a, b) => a - b);
        const changes: ChangeSpec[] = [];
        let floor = 0;
        for (const point of points) {
          if (point < floor) continue;
          const remove = random() < 0.3 ? Math.min(length - point, Math.floor(random() * 4)) : 0;
          changes.push({ from: point, to: point + remove, insert: pieces[Math.floor(random() * pieces.length)]! });
          floor = point + remove + 1;
        }
        const tr = state.update({ changes });
        // Voluto: il modello seguito e quello rifatto leggono lo stesso albero
        // di `tr.state`, anche se a metà, e devono coincidere comunque.
        // `ensureSyntaxTree` non lo cambia: porta avanti l'analisi condivisa,
        // così il passo dopo nasce, di solito, con l'albero intero.
        ensureSyntaxTree(tr.state, tr.state.doc.length, 5000);
        model = updateBlocks(model, tr);
        state = tr.state;
        expect(shape(model.blocks), `seme ${seed} passo ${step}`).toEqual(shape(buildBlocks(state).blocks));
      }
    }
  });
});
