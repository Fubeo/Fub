// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { undo } from "@codemirror/commands";
import { EditorSelection, Prec } from "@codemirror/state";
import { type EditorView } from "@codemirror/view";
import { textKeymap } from "../../commands";
import { createTextEngine } from "../../engine";
import { liveReveal } from "../../live-reveal";
import { MARKDOWN_ACTIONS } from "./actions";
import { blockIdMarks } from "./block-id";
import { blockChords } from "./blocks/keys";
import { markdownEditingExtensions, obsidianKeymap } from "./commands";
import { markdownGrammar } from "./grammar";
import { livePreview } from "./livepreview";
import { runSlashAction } from "./slash";
import { parsedView } from "./test-support";

// Ogni comando accanto a un indirizzo che non si vede: dalla barra, dal menu
// «/», dalla tastiera. Nessuno lo raddoppia, lo perde, lo guasta o lo dà a un
// altro blocco.

const done: (() => void)[] = [];
afterEach(() => { for (const close of done.splice(0)) close(); });

function mount(doc: string, from: number, to = from): EditorView {
  const parent = document.createElement("div");
  document.body.append(parent);
  const engine = createTextEngine(parent, {
    onChange() {}, onSelectionChange() {},
    extensions: () => [markdown({ base: markdownGrammar }), Prec.highest(liveReveal.of("mai")), livePreview({ openWikilink() {}, searchTag() {} }), blockIdMarks, markdownEditingExtensions()],
  });
  done.push(() => { engine.destroy(); parent.remove(); });
  engine.setDoc(doc);
  const view = parsedView(parent);
  view.dispatch({ selection: EditorSelection.single(from, to) });
  return view;
}

/// Ogni indirizzo c'è una volta sola, in fondo al suo testo o sotto di lui.
function wrong(view: EditorView, words: Readonly<Record<string, string>>): string[] {
  const text = view.state.doc.toString();
  const out: string[] = [];
  for (const [sign, word] of Object.entries(words)) {
    // Il comando ha sostituito il blocco intero: l'indirizzo va via con lui.
    if (!text.includes(word) && !text.includes(sign)) continue;
    const at = text.split("\n").filter((line) => line.includes(sign));
    if (at.length !== 1 || !(new RegExp(`(?:^|[ \\t>])\\${sign}[ \\t]*$`).test(at[0]!))) { out.push(`${sign}: ${JSON.stringify(text)}`); continue; }
    const before = text.slice(0, text.indexOf(sign));
    const others = Object.values(words).filter((each) => each !== word);
    if (text.includes(word) && (!before.includes(word) || others.some((other) => before.lastIndexOf(other) > before.lastIndexOf(word)))) out.push(`${sign} non è di «${word}»: ${JSON.stringify(text)}`);
  }
  return out;
}

const PLACES: readonly [string, string, number, number, Readonly<Record<string, string>>][] = [
  ["cursore in fondo al testo", "casa ^ia\n\nmare", 4, 4, { "^ia": "casa" }],
  ["cursore dopo l'indirizzo", "casa ^ia\n\nmare", 8, 8, { "^ia": "casa" }],
  ["una parola scelta", "casa ^ia\n\nmare", 0, 4, { "^ia": "casa" }],
  ["due blocchi scelti", "casa ^ia\n\nmare ^ib\n\nsole", 0, 18, { "^ia": "casa", "^ib": "mare" }],
  ["una tabella e un paragrafo", "casa\n\n| a |\n| --- |\n| mare |\n\n^ib\n\nsole ^ic", 6, 41, { "^ib": "mare", "^ic": "sole" }],
  ["cursore dopo l'indirizzo di un recinto", "```\nmare\n```\n\n^ib\n\nsole", 17, 17, { "^ib": "mare" }],
  ["due voci scelte", "- casa ^ia\n- mare ^ib\n\nsole", 2, 21, { "^ia": "casa", "^ib": "mare" }],
];

describe.each(PLACES)("%s", (_name, doc, from, to, words) => {
  it("dalla barra", () => {
    const failures = [...MARKDOWN_ACTIONS].flatMap(([id, action]) => {
      const view = mount(doc, from, to);
      action.run(view);
      return wrong(view, words).map((each) => `${id} ${each}`);
    });
    expect(failures.join("\n")).toBe("");
  });

  it("dalla tastiera", () => {
    const failures = [...blockChords, ...obsidianKeymap].filter((binding) => binding.run && binding.key && !/Backspace|Delete|Shift-k/i.test(binding.key)
      && binding !== textKeymap[0]).flatMap((binding) => {
      const view = mount(doc, from, to);
      binding.run!(view);
      return wrong(view, words).map((each) => `${binding.key} ${each}`);
    });
    expect(failures.join("\n")).toBe("");
  });
});

it("dal menu «/», in fondo a un blocco", () => {
  const failures = [...MARKDOWN_ACTIONS.keys()].flatMap((id) => [false, true].flatMap((below) => {
    const view = mount("casa / ^ia\n\nmare", 6);
    runSlashAction(view, id, 5, 6, {}, below);
    return wrong(view, { "^ia": "casa" }).map((each) => `${id} ${each}`);
  }));
  expect(failures.join("\n")).toBe("");
});

describe("una scelta con più blocchi: ognuno ha i suoi segni", () => {
  const twice = (id: string, doc: string, from: number, to: number) => {
    const view = mount(doc, from, to);
    MARKDOWN_ACTIONS.get(id)!.run(view);
    const once = view.state.doc.toString();
    MARKDOWN_ACTIONS.get(id)!.run(view);
    return [once, view.state.doc.toString()];
  };
  const doc = "casa ^ia\n\n```\ncod\n```\n\n| a |\n| --- |\n| b |\n\n^ib\n\nmare\nblu ^ic";
  const each = (open: string, close: string, lines = false) =>
    `${open}casa${close} ^ia\n\n\`\`\`\ncod\n\`\`\`\n\n| ${open}a${close} |\n| --- |\n| ${open}b${close} |\n\n^ib\n\n${open}mare${lines ? `${close}\n${open}` : "\n"}blu${close} ^ic`;

  it.each([
    ["markdown.code", each("`", "`")],
    ["markdown.math", each("$", "$", true)],
    ["markdown.wikilink", each("[[", "]]", true)],
    ["markdown.embed", each("![[", "]]", true)],
  ])("%s, e due volte torna com'era", (id, wanted) => {
    expect(twice(id, doc, 0, doc.length)).toEqual([wanted, doc]);
  });

  it("un incorporamento solo nella riga perde i suoi segni, ma non ne prende altri", () => {
    const mixed = "![[Conti]]\n\nmare";
    expect(twice("markdown.code", mixed, 0, mixed.length)).toEqual(["![[Conti]]\n\n`mare`", mixed]);
    expect(twice("markdown.embed", "![[Conti]]\n\n![[mare]]", 0, 21)[0]).toBe("Conti\n\nmare");
  });

  it("il colore, e «Predefinito» lo toglie da tutti", () => {
    const view = mount(doc, 0, doc.length);
    MARKDOWN_ACTIONS.get("markdown.color.red")!.run(view);
    expect(view.state.doc.toString()).toBe(each('<span class="fub-color-red">', "</span>"));
    MARKDOWN_ACTIONS.get("markdown.color.blue")!.run(view);
    expect(view.state.doc.toString()).toBe(each('<span class="fub-color-blue">', "</span>"));
    MARKDOWN_ACTIONS.get("markdown.color.default")!.run(view);
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("chi ha già i segni li tiene, se un altro li prende", () => {
    expect(twice("markdown.code", "`casa` ^ia\n\nmare ^ib", 0, 20)).toEqual(["`casa` ^ia\n\n`mare` ^ib", "casa ^ia\n\nmare ^ib"]);
  });

  it("il link aspetta la destinazione in ognuno", () => {
    const view = mount("casa ^ia\n\nmare ^ib", 0, 18);
    MARKDOWN_ACTIONS.get("markdown.link")!.run(view);
    expect(view.state.doc.toString()).toBe("[casa]() ^ia\n\n[mare]() ^ib");
    expect(view.state.selection.ranges.map((range) => range.head)).toEqual([7, 21]);
  });

  it("solo codice: niente da fare", () => {
    expect(twice("markdown.code", "```\ncod\n```", 0, 11)[0]).toBe("```\ncod\n```");
  });

  it("titoli, elenchi e colonne lasciano l'indirizzo su una riga sua", () => {
    const text = "uno\n\n^ia\n\ndue ^ib";
    expect(twice("markdown.heading.1", text, 0, text.length)).toEqual(["# uno\n\n^ia\n\n# due ^ib", text]);
    expect(twice("markdown.list.bullet", text, 0, text.length)[0]).toBe("- uno\n\n^ia\n\n- due ^ib");
    expect(twice("markdown.columns", text, 0, text.length)[0]).toBe("> [!columns]\n> > [!column]\n> > uno\n> > \n> > ^ia\n>\n> > [!column]\n> > due ^ib");
  });

  it("dopo l'indirizzo di un recinto si scrive il paragrafo dopo, e un Annulla lo toglie", () => {
    const text = "```\nmare\n```\n\n^ib\n\nsole";
    const view = mount(text, 17);
    MARKDOWN_ACTIONS.get("markdown.bold")!.run(view);
    view.dispatch(view.state.replaceSelection("x"));
    expect(view.state.doc.toString()).toMatch(/^```\nmare\n```\n\n\^ib\n\n(?:\*\*x\*\*|<strong>x<\/strong>)\n\nsole$/);
    while (undo(view));
    expect(view.state.doc.toString()).toBe(text);
  });
});
