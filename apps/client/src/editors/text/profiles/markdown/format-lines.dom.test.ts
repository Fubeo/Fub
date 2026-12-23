// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { deleteCharBackward, deleteCharForward, insertNewlineAndIndent } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { EditorSelection, Prec } from "@codemirror/state";
import { type EditorView, runScopeHandlers } from "@codemirror/view";
import { createTextEngine } from "../../engine";
import { liveReveal } from "../../live-reveal";
import { markdownGrammar } from "./grammar";
import { livePreview } from "./livepreview";
import { parsedView } from "./test-support";

// Un formato che un gesto divide su più righe, o che riunisce, coi segni
// nascosti. `|` è il cursore, `⟦…⟧` una scelta: anche più di una.

const done: (() => void)[] = [];
afterEach(() => { for (const close of done.splice(0)) close(); });

function mount(spec: string): EditorView {
  const parent = document.createElement("div");
  document.body.append(parent);
  const engine = createTextEngine(parent, {
    onChange() {}, onSelectionChange() {},
    extensions: () => [markdown({ base: markdownGrammar }), Prec.highest(liveReveal.of("mai")), livePreview({ openWikilink() {}, searchTag() {} })],
  });
  done.push(() => { engine.destroy(); parent.remove(); });
  let doc = "";
  let from = 0;
  const ranges = [];
  for (const char of spec) {
    if (char === "|") ranges.push(EditorSelection.cursor(doc.length));
    else if (char === "⟦") from = doc.length;
    else if (char === "⟧") ranges.push(EditorSelection.range(from, doc.length));
    else doc += char;
  }
  engine.setDoc(doc);
  const view = parsedView(parent);
  view.dispatch({ selection: EditorSelection.create(ranges) });
  return view;
}
const text = (view: EditorView) => view.state.doc.toString();
function press(view: EditorView, key: "Backspace" | "Delete"): void {
  if (!runScopeHandlers(view, new KeyboardEvent("keydown", { key }), "editor")) (key === "Delete" ? deleteCharForward : deleteCharBackward)(view);
  parsedView(view);
}
function paste(spec: string, insert: string): string {
  const view = mount(spec);
  view.dispatch(view.state.update({ ...view.state.replaceSelection(insert), userEvent: "input.paste" }));
  return text(view);
}

describe("ciò che si incolla in mezzo a un formato", () => {
  it.each([
    ["```\ncod\n\nice\n```"], ["~~~\ncod\n~~~"], ["$$\nx = a\ny\n$$"], ["---"], ["    codice"], ["<div>\nuno\n</div>"],
  ])("lascia com'è ciò che non è testo: %j", (block) => {
    expect(paste("**a|b**", `1\n\n${block}\n\n2`)).toBe(`**a1**\n\n${block}\n\n**2b**`);
    expect(paste("==a|b==", `1\n\n${block}\n\n2`)).toBe(`==a1==\n\n${block}\n\n==2b==`);
  });

  it("in un apice il segno della riga nuova non è un indirizzo", () => {
    for (const sign of ["^", "~"]) {
      expect(paste(`${sign}j|kl${sign} p`, "Q\n\nW")).toBe(`${sign}jQ${sign}\n\n${sign}Wkl${sign} p`);
      expect(paste(`${sign}|jkl${sign}`, "Q\n\nW")).toBe(`${sign}Q${sign}\n\n${sign}Wjkl${sign}`);
      expect(paste(`${sign}jkl|${sign}`, "Q\n\nW")).toBe(`${sign}jklQ${sign}\n\n${sign}W${sign}`);
    }
  });

  it("di una tabella prende le celle, di un richiamo il titolo e il testo", () => {
    expect(paste("==a|b==", "1\n\n| x | y |\n| --- | --- |\n| z | w |\n\n2")).toBe("==a1==\n\n| ==x== | ==y== |\n| --- | --- |\n| ==z== | ==w== |\n\n==2b==");
    expect(paste("==a|b==", "1\n\n> [!note] Titolo\n> testo\n\n2")).toBe("==a1==\n\n> [!note] ==Titolo==\n> ==testo==\n\n==2b==");
  });
});

describe("due righe con lo stesso formato ai bordi", () => {
  it.each(["==", "**", "*", "~~", "^", "~"])("%s: Invio e poi Backspace, o Canc da sopra, le riuniscono", (sign) => {
    const back = mount(`${sign}ca|sa${sign}`);
    insertNewlineAndIndent(back);
    parsedView(back);
    press(back, "Backspace");
    expect(text(back)).toBe(`${sign}casa${sign}`);
    const front = mount(`${sign}ca|${sign}\n${sign}sa${sign}`);
    press(front, "Delete");
    expect(text(front)).toBe(`${sign}casa${sign}`);
  });

  it.each([
    ["==ca==\n==|sa==", "==casa=="], ["==ca==\n|==sa==", "==casa=="],
    ["# ==ca==\n==|sa==", "# ==casa=="], ["> ==ca==\n> ==|sa==", "> ==casa=="],
    ["<u>ca</u>\n<u>|sa</u>", "<u>casa</u>"], ["**==ca==**\n**==|sa==**", "**==casa==**"],
    ["==ca==\n**|sa**", "==ca==**sa**"],
  ])("%j con Backspace", (spec, joined) => {
    const view = mount(spec);
    // In una citazione il primo tasto toglie il segno della riga.
    for (let n = 0; n < 3 && text(view).includes("\n"); n++) press(view, "Backspace");
    expect(text(view)).toBe(joined.replace("|", ""));
  });
  it.each([["==ca|==\n==sa==", "==casa=="], ["==ca==|\n==sa==", "==casa=="], ["> ==ca|==\n> ==sa==", "> ==casa=="], ["# ==ca|==\n==sa==", "# ==casa=="]])("%j con Canc", (spec, joined) => {
    const view = mount(spec);
    for (let n = 0; n < 3 && text(view).includes("\n"); n++) press(view, "Delete");
    expect(text(view)).toBe(joined);
  });
});

describe("una scelta che taglia dei tag", () => {
  it.each([
    ['<span class="fub-color-red">ca⟦sa</span> ==ma⟧re==', '<span class="fub-color-red">ca</span>==re=='],
    ["<u>ca⟦sa</u> ==ma⟧re==", "<u>ca</u>==re=="],
    // Questi non sono un formato di Fub: si vedono, e si tagliano come testo.
    ['<span style="color:red">ca⟦sa</span> ==ma⟧re==', '<span style="color:red">ca==re=='],
    ["<b>ca⟦sa</b> ==ma⟧re==", "<b>ca==re=="],
  ])("%j: un tag nascosto non resta spaiato", (spec, out) => {
    const view = mount(spec);
    press(view, "Backspace");
    expect(text(view)).toBe(out);
  });
});
