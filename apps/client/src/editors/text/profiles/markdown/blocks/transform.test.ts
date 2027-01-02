import { describe, expect, it } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { parsed, withParserSteps, withStarvedParser } from "../test-support";
import { EditorSelection, EditorState } from "@codemirror/state";
import { markdownGrammar } from "../grammar";
import { blockModel } from "./model";
import { modelNear, modelOf, targetOf, transformTo, unwrap, type TransformTarget } from "./transform";

// «Trasforma in» (H6): ogni coppia (da, a) tiene il contenuto, su blocchi di
// una e di più righe.

function stateOf(doc: string, cursor = 0): EditorState {
  return parsed(EditorState.create({ doc, selection: { anchor: cursor }, extensions: [markdown({ base: markdownGrammar }), blockModel] }));
}

function run(state: EditorState, target: TransformTarget): EditorState {
  let next = state;
  transformTo(target)({ state, dispatch: (tr) => { next = tr.state; } });
  return parsed(next);
}

const SOURCES: Record<string, string> = {
  paragraph: "Una riga\ne la seconda",
  heading: "## Un titolo",
  bullet: "- una voce\n  che continua",
  ordered: "3. terza voce",
  task: "- [ ] da fare",
  quote: "> citata\n> due righe",
  callout: "> [!tip] Il titolo\n> il corpo",
  code: "```js\nconst a = 1;\nconst b = 2;\n```",
  details: "<details>\n<summary>Apri</summary>\n\nIl contenuto\n\n</details>",
};

const TARGETS: TransformTarget[] = [
  "paragraph", "heading1", "heading2", "heading3", "bullet", "ordered", "task", "quote", "callout", "code", "details",
];

/// Le parole del contenuto, in ordine: un titolo unisce le righe, e i figli
/// di un ripiegabile disfatto restano blocchi sotto.
const contentOf = (state: EditorState) => {
  const { blocks } = state.field(blockModel);
  const words: string[] = [];
  blocks.forEach((block, index) => {
    if (block.depth !== 0) return;
    const parts = unwrap(state, blocks, index)!;
    for (const line of [...parts.own, ...parts.children]) words.push(...line.split(/\s+/).filter((word) => word !== ""));
  });
  return words;
};

describe("ogni coppia", () => {
  for (const [kind, source] of Object.entries(SOURCES)) {
    for (const target of TARGETS) {
      it(`${kind} → ${target}`, () => {
        const before = stateOf(source);
        const words = contentOf(before);
        const after = run(before, target);
        const { blocks } = after.field(blockModel);
        expect(targetOf(blocks[0]!)).toBe(target);
        // Un blocco solo, tranne i figli del ripiegabile che un titolo o un
        // paragrafo non possono tenere.
        const keepsChildren = !(kind === "details" && (target === "paragraph" || target.startsWith("heading")));
        if (keepsChildren) expect(blocks.filter((block) => block.depth === 0)).toHaveLength(1);
        expect(contentOf(after)).toEqual(words);
      });
    }
  }
});

describe("il resto", () => {
  it("un file con CRLF si trasforma come uno con LF", () => {
    const after = run(stateOf("Uno\r\ndue\r\n\r\nTre"), "bullet");
    expect(after.doc.toString()).toBe("- Uno\n  due\n\nTre");
  });

  it("un compito con uno stato scelto (`[/]`) perde la casella come gli altri", () => {
    for (const box of ["[ ]", "[x]", "[/]", "[>]"]) {
      expect(run(stateOf(`- ${box} in corso`), "paragraph").doc.toString()).toBe("in corso");
      expect(run(stateOf(`- ${box} in corso`), "bullet").doc.toString()).toBe("- in corso");
    }
  });

  it("la voce con le sottovoci le porta con sé, col rientro nuovo", () => {
    const after = run(stateOf("- padre\n  - figlio\n- altro"), "ordered");
    expect(after.doc.toString()).toBe("1. padre\n   - figlio\n- altro");
  });

  it("una voce numerata nuova continua il numero del fratello sopra", () => {
    const doc = "1. uno\n2. due\n- tre";
    const after = run(stateOf(doc, doc.indexOf("tre")), "ordered");
    expect(after.doc.toString()).toBe("1. uno\n2. due\n3. tre");
  });

  it("il cursore resta sullo stesso carattere del contenuto", () => {
    const doc = "Testo qui";
    const after = run(stateOf(doc, 6), "heading2");
    expect(after.doc.toString()).toBe("## Testo qui");
    expect(after.sliceDoc(after.selection.main.head)).toBe("qui");
  });

  /// Il testo dopo il gesto, col cursore segnato da `|` prima e dopo.
  const moved = (marked: string, target: TransformTarget) => {
    const at = marked.indexOf("|");
    const after = run(stateOf(marked.slice(0, at) + marked.slice(at + 1), at), target);
    const { head } = after.selection.main;
    return `${after.doc.sliceString(0, head)}|${after.doc.sliceString(head)}`;
  };

  it.each([
    ["te|sto", "code", "```\nte|sto\n```"],
    ["te|sto", "callout", "> [!note]\n> te|sto"],
    ["te|sto", "details", "<details>\n<summary>te|sto</summary>\n\n</details>"],
    ["d|", "details", "<details>\n<summary>d|</summary>\n\n</details>"],
    ["- |", "task", "- [ ] |"],
    ["```js\nuno\nd|ue\ntre\n```", "paragraph", "uno\nd|ue\ntre"],
    ["> uno\n> d|ue\n> tre", "bullet", "- uno\n  d|ue\n  tre"],
    ["<details>\n<summary>Ti|tolo</summary>\n\nCorpo\n\n</details>", "paragraph", "Ti|tolo\n\nCorpo"],
    ["> [!tip] Ti|tolo\n> corpo", "quote", "> Ti|tolo\n> corpo"],
  ] as [string, TransformTarget, string][])("il cursore resta nel contenuto anche fra righe aggiunte o tolte: %j → %s", (from, target, to) => {
    expect(moved(from, target)).toBe(to);
  });

  it("il titolo di un ripiegabile sulla riga di `<details>` non va perso", () => {
    expect(run(stateOf("<details><summary>Titolo</summary>\n\nCorpo\n\n</details>"), "paragraph").doc.toString()).toBe("Titolo\n\nCorpo");
  });

  it("un testo con un `<` non rompe il ripiegabile: resta nel contenuto", () => {
    const after = run(stateOf("se a < b"), "details");
    expect(after.doc.toString()).toBe("<details>\n<summary></summary>\n\nse a < b\n\n</details>");
    expect(after.field(blockModel).blocks[0]!.kind).toBe("details");
  });

  it("un titolo prende il primo paragrafo, e il resto sta sotto", () => {
    expect(run(stateOf("> uno\n>\n> - due\n> - tre"), "heading2").doc.toString()).toBe("## uno\n\n- due\n- tre");
    expect(run(stateOf("> uno\n>\n> due\n\n^abc123"), "heading2").doc.toString()).toBe("## uno ^abc123\n\ndue");
    expect(run(stateOf("uno\\\ndue\\\\\ntre"), "heading1").doc.toString()).toBe("# uno due\\\\ tre");
  });

  it("in un codice rimasto aperto una recinzione più corta è contenuto", () => {
    expect(run(stateOf("````md\n```\na\n```"), "code").doc.toString()).toBe("````md\n```\na\n```");
    expect(run(stateOf("````md\na\n```"), "quote").doc.toString()).toBe("> a\n> ```");
  });

  it("due cursori nello stesso blocco lo trasformano una volta", () => {
    const state = parsed(EditorState.create({
      doc: "Una frase lunga",
      selection: EditorSelection.create([EditorSelection.cursor(1), EditorSelection.cursor(8)]),
      extensions: [EditorState.allowMultipleSelections.of(true), markdown({ base: markdownGrammar }), blockModel],
    }));
    expect(run(state, "bullet").doc.toString()).toBe("- Una frase lunga");
  });

  it("una tabella non si trasforma, e il comando lo dice", () => {
    const state = stateOf("| a |\n| - |\n| 1 |");
    expect(transformTo("heading1")({ state, dispatch: () => {} })).toBe(false);
  });

  it("un passo di annulla", () => {
    const state = stateOf("Testo");
    let tr: Parameters<Parameters<ReturnType<typeof transformTo>>[0]["dispatch"]>[0] | null = null;
    transformTo("quote")({ state, dispatch: (t) => { tr = t; } });
    expect(tr!.isUserEvent("input")).toBe(true);
    expect(tr!.changes.length).toBe(5);
  });
});

describe("il modello di un gesto su una nota lunga appena aperta", () => {
  it("il campo è ancora a metà: il gesto legge tutti i blocchi, anche quelli oltre il punto dove il parser si è fermato", () => {
    const doc = Array.from({ length: 400 }, (_, n) => `Paragrafo numero ${n}.`).join("\n\n") + "\n";
    const state = withStarvedParser(() => EditorState.create({ doc, extensions: [markdown({ base: markdownGrammar }), blockModel] }));
    expect(state.field(blockModel).parsed, "il campo nasce dall'albero a metà").toBeLessThan(doc.length);
    expect(modelOf(state)).toHaveLength(400);
    expect(modelOf(state)[399]!.from).toBe(doc.lastIndexOf("Paragrafo"));
  });

  it("Invio e Backspace in cima alla nota usano il campo a metà, senza finire l'albero", () => {
    const doc = Array.from({ length: 400 }, (_, n) => `Paragrafo numero ${n}.`).join("\n\n") + "\n";
    const state = withParserSteps(40, () => EditorState.create({ doc, extensions: [markdown({ base: markdownGrammar }), blockModel] }));
    const model = state.field(blockModel);
    expect(model.parsed).toBeGreaterThan(doc.indexOf("Paragrafo numero 2."));
    expect(model.parsed).toBeLessThan(doc.length);
    // Lo stesso elenco del campo: `modelOf` qui finirebbe l'albero e ne farebbe uno nuovo.
    expect(modelOf(state)).not.toBe(model.blocks);
    expect(modelNear(state, 5)).toBe(model.blocks);
    // Oltre il punto dove il parser si è fermato vale il modello intero.
    expect(modelNear(state, doc.length - 3)).toHaveLength(400);
  });

  it("la riga del cursore letta non basta: senza la riga vuota che chiude il blocco, il modello intero", () => {
    const doc = Array.from({ length: 400 }, (_, n) => `Paragrafo numero ${n}.`).join("\n\n") + "\n";
    const state = withStarvedParser(() => EditorState.create({ doc, extensions: [markdown({ base: markdownGrammar }), blockModel] }));
    const model = state.field(blockModel);
    // Il parser si è fermato prima della riga vuota sotto il primo paragrafo:
    // un `===` lì sotto ne farebbe un titolo.
    expect(model.parsed).toBeLessThanOrEqual(doc.indexOf("\n\n") + 1);
    const blocks = modelNear(state, 5);
    expect(blocks).not.toBe(model.blocks);
    // L'albero finito fino alla riga vuota: il primo paragrafo intero, non la nota.
    expect(blocks[0]!.to).toBe("Paragrafo numero 0.".length);
    expect(blocks.length).toBeLessThan(400);
  });
});

describe("il modello di Invio e Backspace su una nota lunga appena aperta", () => {
  it("finisce l'albero solo fino alla riga dopo il cursore, non fino in fondo alla nota", () => {
    const doc = Array.from({ length: 4000 }, (_, n) => `Paragrafo numero ${n}.`).join("\n\n") + "\n";
    const state = withStarvedParser(() => EditorState.create({ doc, extensions: [markdown({ base: markdownGrammar }), blockModel] }));
    const head = doc.indexOf("Paragrafo numero 3.");
    const blocks = modelNear(state, head);
    const at = blocks.findIndex((block) => block.from === head);
    expect(at, "il blocco del cursore c'è, coi due prima").toBe(3);
    expect(blocks[at]!.to).toBe(head + "Paragrafo numero 3.".length);
    expect(blocks.length, "non ha letto tutta la nota").toBeLessThan(4000);
    expect(modelOf(state), "il modello intero resta quello di prima").toHaveLength(4000);
  });
});
