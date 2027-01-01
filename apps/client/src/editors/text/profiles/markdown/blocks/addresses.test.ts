import { describe, expect, it } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { EditorSelection, EditorState } from "@codemirror/state";
import { parsed } from "../test-support";
import { markdownGrammar } from "../grammar";
import { type Block, blockModel } from "./model";
import { addBelow } from "./add";
import { blockAnchor } from "./anchor";
import { dropAsColumn } from "./columns";
import { transformTo, type TransformTarget } from "./transform";

// L'indirizzo `^id` di un blocco sotto i gesti che lo leggono o riscrivono il
// blocco, e le righe vuote che tengono staccato ciò che un gesto aggiunge.

const stateOf = (doc: string, selection: EditorSelection | number = 0): EditorState => parsed(EditorState.create({
  doc,
  selection: typeof selection === "number" ? EditorSelection.single(selection) : selection,
  extensions: [markdown({ base: markdownGrammar }), blockModel, EditorState.allowMultipleSelections.of(true)],
}));
const blocksOf = (state: EditorState): readonly Block[] => state.field(blockModel).blocks;
const indexAt = (state: EditorState, text: string) => blocksOf(state).findIndex((block) => state.sliceDoc(block.from, block.to).trimStart().startsWith(text));

describe("«Copia il link al blocco»", () => {
  const link = (doc: string, text: string) => {
    const state = stateOf(doc);
    const { fragment, changes } = blockAnchor(state, blocksOf(state), indexAt(state, text), () => 0.5);
    return { fragment, doc: changes ? state.update({ changes }).state.doc.toString() : null };
  };

  it("riusa ogni id che il nucleo legge: coi trattini bassi, gli accenti, una cifra davanti", () => {
    for (const id of ["sez_1", "città", "9a", "_x", "日本"]) {
      expect(link(`Testo ^${id}\n\nAltro`, "Testo")).toEqual({ fragment: `^${id}`, doc: null });
      expect(link(`\`\`\`\nx\n\`\`\`\n\n^${id}\n\nAltro`, "```")).toEqual({ fragment: `^${id}`, doc: null });
    }
  });

  it("di un blocco lasciato aperto in fondo alla nota lo chiude prima: dentro, l'id non sarebbe un indirizzo", () => {
    for (const [open, closer] of [["```js\nx", "```"], ["~~~~\nx", "~~~~"], ["<!-- nota\nx", "-->"], ["<pre>\nx", "</pre>"], ["```\nx\n\n^finto", "```"]] as const) {
      const first = open.split("\n")[0]!;
      const doc = `Prima\n\n${open}\n${closer}\n\n^i00000`;
      expect(link(`Prima\n\n${open}`, first)).toEqual({ fragment: "^i00000", doc });
      expect(link(doc, first)).toEqual({ fragment: "^i00000", doc: null });
    }
  });

  it("nell'indirizzo di un titolo i segni che un link non sa scrivere non ci sono", () => {
    expect(link("# Con [[Nota]] dentro", "#")).toEqual({ fragment: "Con Nota dentro", doc: null });
    expect(link("# Prima | dopo", "#")).toEqual({ fragment: "Prima dopo", doc: null });
    expect(link("# Con [1] nota", "#")).toEqual({ fragment: "Con 1 nota", doc: null });
  });

  it("di una voce staccata dalle sottovoci scrive l'id nel testo, non sulla riga vuota", () => {
    expect(link("- padre\n\n  - figlio", "- padre")).toEqual({ fragment: "^i00000", doc: "- padre ^i00000\n\n  - figlio" });
    expect(link("- padre ^p\n\n  - figlio", "- padre")).toEqual({ fragment: "^p", doc: null });
  });

  it("di una voce che finisce con del codice, una tabella o una formula scrive l'id nel testo", () => {
    for (const tail of ["```\n  x\n  ```", "| a |\n  | --- |\n  | 1 |", "$$\n  x\n  $$", "<div>\n  x\n  </div>"]) {
      const item = (id: string) => `- Voce${id}\n\n  ${tail}\n\n  - figlia`;
      expect(link(item(""), "- Voce")).toEqual({ fragment: "^i00000", doc: item(" ^i00000") });
      expect(link(item(" ^v"), "- Voce")).toEqual({ fragment: "^v", doc: null });
    }
    expect(link("- [ ] Fare\n\n  ```\n  x\n  ```", "- [ ]")).toEqual({ fragment: "^i00000", doc: "- [ ] Fare ^i00000\n\n  ```\n  x\n  ```" });
    expect(link("- Voce\n\n  ```\n  x\n  ```\n\n  coda", "- Voce").doc).toBe("- Voce\n\n  ```\n  x\n  ```\n\n  coda ^i00000");
  });

  it("di una voce fatta solo di codice scrive l'id dentro la voce", () => {
    const code = "- ```\n  x\n  ```";
    expect(link(`${code}\n- altra`, "- ```")).toEqual({ fragment: "^i00000", doc: `${code}\n\n  ^i00000\n- altra` });
    expect(link(`${code}\n\n  ^c\n- altra`, "- ```")).toEqual({ fragment: "^c", doc: null });
  });

  it("di un titolo sottolineato scrive l'id sul testo, non sulla sottolineatura", () => {
    for (const rule of ["===", "---", "===  "]) {
      expect(link(`Titolo\n${rule}\n\nAltro`, "Titolo")).toEqual({ fragment: "^i00000", doc: `Titolo ^i00000\n${rule}\n\nAltro` });
      expect(link(`Titolo ^t\n${rule}\n\nAltro`, "Titolo")).toEqual({ fragment: "^t", doc: null });
    }
    expect(link("Due\nrighe\n===", "Due")).toEqual({ fragment: "^i00000", doc: "Due\nrighe ^i00000\n===" });
    expect(link("- Voce\n  ===\n  - figlia", "- Voce")).toEqual({ fragment: "^i00000", doc: "- Voce ^i00000\n  ===\n  - figlia" });
  });
});

describe("il link a un titolo", () => {
  const link = (doc: string, at = 0) => {
    const state = stateOf(doc);
    const index = blocksOf(state).findIndex((block) => block.from === at);
    const { fragment, changes } = blockAnchor(state, blocksOf(state), index, () => 0.5);
    return { fragment, doc: changes ? state.update({ changes }).state.doc.toString() : null };
  };

  it("usa il testo com'è, coi segni che chi risolve già ignora", () => {
    for (const text of ["Semplice", "C# e F#", "Con **enfasi** e `codice`", "Ciao, Mondo!", "Costo 5$"]) {
      expect(link(`# ${text}\n\nAltro`)).toEqual({ fragment: text, doc: null });
    }
  });

  it("toglie i segni di un link dentro il titolo, che chiuderebbero il wikilink", () => {
    expect(link("# Con [[Nota]] dentro")).toEqual({ fragment: "Con Nota dentro", doc: null });
    expect(link("# Con [[Nota|un nome]]")).toEqual({ fragment: "Con un nome", doc: null });
    expect(link("# Vedi [qui](https://esempio.it/a)")).toEqual({ fragment: "Vedi qui", doc: null });
  });

  it("dà un id a un titolo che il testo non ritrova", () => {
    expect(link("# Note\n\nUno\n\n# Note\n\nDue", 13)).toEqual({ fragment: "^i00000", doc: "# Note\n\nUno\n\n# Note ^i00000\n\nDue" });
    expect(link("# Note\n\nUno\n\n# Note\n\nDue")).toEqual({ fragment: "Note", doc: null });
    expect(link("# Fine <b>x</b>")).toEqual({ fragment: "^i00000", doc: "# Fine <b>x</b> ^i00000" });
    // Dopo un `^` il link leggerebbe un id, e senza il titolo è un altro.
    expect(link("# Vale 2^10 volte")).toEqual({ fragment: "^i00000", doc: "# Vale 2^10 volte ^i00000" });
    // L'id prende il posto dei `#` di chiusura: prima di loro non sarebbe un id.
    expect(link("# Fine <b>x</b> ##")).toEqual({ fragment: "^i00000", doc: "# Fine <b>x</b> ^i00000" });
    expect(link("# Fine <b>x</b> ^i00000")).toEqual({ fragment: "^i00000", doc: null });
  });
});

describe("«Trasforma in» con l'indirizzo", () => {
  const to = (doc: string, target: TransformTarget, selection: EditorSelection | number = 0) => {
    const state = stateOf(doc, selection);
    let out: string | null = null;
    transformTo(target)({ state, dispatch: (tr) => { out = tr.state.doc.toString(); } });
    return out;
  };

  it("sotto un codice, un titolo sottolineato, un ripiegabile resta sotto il blocco nuovo", () => {
    expect(to("```js\nx\n```\n\n^id\n\nDopo", "paragraph")).toBe("x\n\n^id\n\nDopo");
    expect(to("```js\nx\n```\n^id\n\nDopo", "paragraph")).toBe("x\n\n^id\n\nDopo");
    expect(to("Titolo\n===\n\n^id", "paragraph")).toBe("Titolo\n\n^id");
    expect(to("<details>\n<summary>S</summary>\n\nCorpo\n\n</details>\n\n^id", "paragraph")).toBe("S\n\nCorpo\n\n^id");
    expect(to("> cita\n\n^id", "bullet")).toBe("- cita\n\n^id");
    // Quello scritto nel codice, o in una riga del paragrafo, va col testo.
    expect(to("```\nx\n\n^id\n```", "paragraph")).toBe("x\n\n^id");
    expect(to("Uno\n^id", "quote")).toBe("> Uno\n> ^id");
  });

  it("va in coda al testo di un titolo, e ne esce verso un codice o un ripiegabile", () => {
    expect(to("Testo\n\n^id", "heading2")).toBe("## Testo ^id");
    expect(to("Testo ^id", "code")).toBe("```\nTesto\n```\n\n^id");
    expect(to("## Testo ^id", "details")).toBe("<details>\n<summary>Testo</summary>\n\n</details>\n\n^id");
    expect(to("Testo ^id", "bullet")).toBe("- Testo ^id");
  });

  it("due cursori su una voce e una sua sottovoce la trasformano una volta", () => {
    const doc = "- madre\n  - figlia\n- altra";
    const both = EditorSelection.create([EditorSelection.cursor(3), EditorSelection.cursor(14), EditorSelection.cursor(doc.length)]);
    expect(to(doc, "task", both)).toBe("- [ ] madre\n  - figlia\n- [ ] altra");
  });

  it("verso la stessa specie non cambia niente: la spunta, il linguaggio e il riquadro restano", () => {
    for (const [doc, target] of [["- [x] fatta", "task"], ["```js\nx\n```", "code"], ["> [!tip] T\n> x", "callout"]] as const) expect(to(doc, target)).toBeNull();
    const both = EditorSelection.create([EditorSelection.cursor(0), EditorSelection.cursor(14)]);
    expect(to("- [x] fatta\n- da fare", "task", both)).toBe("- [x] fatta\n- [ ] da fare");
  });
});

describe("il blocco lasciato accanto a delle colonne", () => {
  const drop = (doc: string, side: "left" | "right") => {
    const state = stateOf(doc);
    const run = indexAt(state, "Uno");
    return state.update(dropAsColumn(state, blocksOf(state), { first: run, last: run }, indexAt(state, "> [!columns]"), side)!).state.doc.toString();
  };
  const COLUMNS = "> [!columns]\n> > [!column]\n> > a";

  it("entra prima del loro indirizzo", () => {
    expect(drop(`Uno\n\n${COLUMNS}\n\n^id\n\nDopo`, "right")).toBe(`${COLUMNS}\n>\n> > [!column]\n> > Uno\n\n^id\n\nDopo`);
    expect(drop(`Uno\n\n${COLUMNS}\n\n^id`, "left")).toBe("> [!columns]\n> > [!column]\n> > Uno\n>\n> > [!column]\n> > a\n\n^id");
  });

  it("a sinistra di un `[!columns]` ancora vuoto non lascia un `>` appeso", () => {
    expect(drop("Uno\n\n> [!columns]\n\nDopo", "left")).toBe("> [!columns]\n> > [!column]\n> > Uno\n\nDopo");
  });
});

describe("«+» sotto un blocco", () => {
  it("il paragrafo nuovo non si attacca al testo subito sotto", () => {
    const state = stateOf("# T\nPar");
    const { changes, cursor } = addBelow(state, blocksOf(state), 0);
    const next = state.update({ changes }).state;
    expect(next.doc.toString()).toBe("# T\n\n\n\nPar");
    expect(next.update({ changes: { from: cursor, insert: "Nuovo" } }).state.doc.toString()).toBe("# T\n\nNuovo\n\nPar");
  });
});
