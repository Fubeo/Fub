// @vitest-environment happy-dom
//
// Dove nasce un blocco scelto dal «/»: in una voce o in una citazione vuota,
// dopo del testo, e accanto a righe che se lo prenderebbero.
import { afterEach, describe, expect, it } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { undo } from "@codemirror/commands";
import { createTextEngine } from "../../engine";
import { markdownGrammar } from "./grammar";
import { runSlashAction } from "./slash";

let close = (): void => {};
afterEach(() => close());

/// Sceglie `id` dove nel testo c'è `/x`; `«»` è il cursore dopo.
function chosen(text: string, id: string): { after: string; undone: string } {
  const parent = document.createElement("div");
  document.body.append(parent);
  const engine = createTextEngine(parent, {
    onChange() {},
    onSelectionChange() {},
    extensions: () => [markdown({ base: markdownGrammar })],
  });
  close = () => {
    engine.destroy();
    parent.remove();
  };
  engine.setDoc(text);
  const view = EditorView.findFromDOM(parent)!;
  const from = text.indexOf("/x");
  view.dispatch({ selection: EditorSelection.cursor(from + 2) });
  runSlashAction(view, id, from, from + 2);
  const { head } = view.state.selection.main;
  const doc = view.state.doc.toString();
  const after = `${doc.slice(0, head)}«»${doc.slice(head)}`;
  undo(view);
  return { after, undone: view.state.doc.toString() };
}

describe("un blocco dal «/» in una riga che ha soltanto i suoi segni", () => {
  it.each([
    ["- /x", "- ```«»\n  \n  ```"],
    ["1. /x", "1. ```«»\n   \n   ```"],
    ["> /x", "> ```«»\n> \n> ```"],
  ])("il codice nasce dentro: %s", (text, after) => {
    expect(chosen(text, "markdown.codeblock")).toEqual({ after, undone: text });
  });

  it("dopo una casella il codice va sotto, e la casella resta", () => {
    expect(chosen("- [ ] /x", "markdown.codeblock").after).toBe("- [ ]\n```«»\n\n```");
  });

  it("il ripiegabile e la formula prendono il posto della voce vuota", () => {
    expect(chosen("- a\n- /x", "markdown.details").after).toBe("- a\n<details>\n<summary>«»</summary>\n\n\n\n</details>");
    expect(chosen("- /x", "markdown.mathblock").after).not.toContain("-");
  });

  it.each([
    ["- voce\n- /x\n\nCoda.", "- voce\n\n$$\n\n$$\n\nCoda."],
    ["testo\n/x\nsotto", "testo\n\n$$\n\n$$\n\nsotto"],
    ["testo /x", "testo\n\n$$\n\n$$"],
  ])("la formula nasce staccata dal testo accanto: %s", (text, after) => {
    const made = chosen(text, "markdown.mathblock");
    expect({ ...made, after: made.after.replace("«»", "") }).toEqual({ after, undone: text });
  });

  it("il ripiegabile in una citazione porta il segno su ogni riga", () => {
    const { after } = chosen("> /x", "markdown.details");
    expect(after.split("\n").every((line) => line.startsWith(">"))).toBe(true);
    expect(after).toContain("> <summary>«»</summary>");
  });

  it("la voce che c'è già resta com'è", () => {
    expect(chosen("- /x", "markdown.list.bullet").after).toBe("- «»");
    expect(chosen("- [ ] /x", "markdown.list.task").after).toBe("- [ ] «»");
  });

  it("«Testo» toglie il segno della voce", () => {
    expect(chosen("- /x", "markdown.paragraph").after).toBe("«»");
  });
});

describe("un blocco dal «/» accanto ad altro testo", () => {
  it("«Testo» dopo del testo apre la riga sotto", () => {
    expect(chosen("ciao /x", "markdown.paragraph")).toEqual({ after: "ciao\n«»", undone: "ciao /x" });
  });

  it("una citazione non si unisce a quella sopra né al testo sotto", () => {
    expect(chosen("> prima\n/x\nsotto", "markdown.quote").after).toBe("> prima\n\n> «»\n\nsotto");
  });

  it("il cursore resta dove si scriveva, dopo i segni e il rientro della riga", () => {
    expect(chosen("1. a\n2. /x\n3. c", "markdown.quote").after).toBe("1. a\n> 2. «»\n\n3. c");
    expect(chosen("- a\n  /x\n- b", "markdown.quote").after).toBe("- a\n>   «»\n\n- b");
  });

  it("il riquadro propone il suo tipo anche staccato dalla citazione sopra", () => {
    expect(chosen("> cita\n/x", "markdown.callout").after).toBe("> cita\n\n> [!note«»]\n> ");
  });

  it("il testo sotto non entra nel ripiegabile", () => {
    expect(chosen("/x\nsotto", "markdown.details").after).toMatch(/<\/details>\n\nsotto$/);
  });

  it("su una riga libera non aggiunge righe vuote", () => {
    expect(chosen("prima\n\n/x\n\nsotto", "markdown.quote").after).toBe("prima\n\n> «»\n\nsotto");
  });
});

describe("un blocco dal «/» in una tabella", () => {
  const table = "| a | b |\n| - | - |\n| c | d |";
  it.each([
    ["nell'ultima riga", "| a | b |\n| - | - |\n| c | d/x |", ""],
    ["in una riga di mezzo", "| a | b/x |\n| - | - |\n| c | d |", ""],
    ["con altro testo sotto", "| a | b/x |\n| - | - |\n| c | d |\n\nDopo", "\n\nDopo"],
  ])("«Testo» e un titolo nascono sotto la tabella, staccati: %s", (_, text, rest) => {
    expect(chosen(text, "markdown.paragraph")).toEqual({ after: `${table}\n\n«»${rest}`, undone: text });
    expect(chosen(text, "markdown.heading.1")).toEqual({ after: `${table}\n\n# «»${rest}`, undone: text });
  });

  it("il codice nasce sotto la tabella intera, pronto per il linguaggio", () => {
    expect(chosen("| a/x | b |\n| - | - |\n| c | d |", "markdown.codeblock").after).toBe(`${table}\n\n\`\`\`«»\n\n\`\`\``);
  });
});
