// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { deleteCharBackward, deleteGroupBackward, undo } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { EditorSelection, Prec } from "@codemirror/state";
import { type EditorView, runScopeHandlers } from "@codemirror/view";
import { createTextEngine } from "../../engine";
import { liveReveal, type RevealPolicy } from "../../live-reveal";
import { toggleBold, toggleHighlight, toggleItalic } from "./commands";
import { markdownGrammar } from "./grammar";
import { livePreview } from "./livepreview";
import { parsedView } from "./test-support";

// Formati uno sull'altro, lo stesso gesto rifatto, e ciò che una cancellazione
// lascia dei segni che non si vedono. `|` è un cursore, `⟦…⟧` una scelta.

const done: (() => void)[] = [];
afterEach(() => { for (const close of done.splice(0)) close(); });

function mount(spec: string, policy: RevealPolicy = "elemento"): EditorView {
  const parent = document.createElement("div");
  document.body.append(parent);
  const engine = createTextEngine(parent, {
    onChange() {}, onSelectionChange() {},
    extensions: () => [markdown({ base: markdownGrammar }), Prec.highest(liveReveal.of(policy)), livePreview({ openWikilink() {}, searchTag() {} })],
  });
  done.push(() => { engine.destroy(); parent.remove(); });
  const picks: { from: number; to: number }[] = [];
  let doc = "";
  for (const letter of spec) {
    if (letter === "|" || letter === "⟦") picks.push({ from: doc.length, to: doc.length });
    else if (letter === "⟧") picks[picks.length - 1]!.to = doc.length;
    else doc += letter;
  }
  engine.setDoc(doc);
  const view = parsedView(parent);
  view.dispatch({ selection: EditorSelection.create(picks.map((pick) => EditorSelection.range(pick.from, pick.to))) });
  return view;
}
function show(view: EditorView): string {
  let out = view.state.doc.toString();
  for (const range of [...view.state.selection.ranges].reverse()) {
    out = range.empty ? `${out.slice(0, range.from)}|${out.slice(range.from)}`
      : `${out.slice(0, range.from)}⟦${out.slice(range.from, range.to)}⟧${out.slice(range.to)}`;
  }
  return out;
}
type Toggle = (view: EditorView) => boolean;
function presses(spec: string, toggles: readonly Toggle[], policy?: RevealPolicy): string[] {
  const view = mount(spec, policy);
  return toggles.map((toggle) => { toggle(view); parsedView(view); return show(view); });
}
function erase(spec: string, ctrlKey = false): string {
  const view = mount(spec, "mai");
  if (!runScopeHandlers(view, new KeyboardEvent("keydown", { key: "Backspace", ctrlKey }), "editor")) (ctrlKey ? deleteGroupBackward : deleteCharBackward)(view);
  return show(view);
}
function write(spec: string): string {
  const view = mount(spec, "mai");
  view.dispatch(view.state.update({ ...view.state.replaceSelection("Z"), userEvent: "input.type" }));
  return show(view);
}

const POLICIES = ["elemento", "mai"] as const;

describe("un formato sull'altro resta Markdown", () => {
  it("corsivo e grassetto si sommano in tre asterischi", () => {
    for (const policy of POLICIES) {
      expect(presses("a **du|e** z", [toggleItalic], policy)).toEqual(["a ***du|e*** z"]);
      expect(presses("a **⟦due⟧** z", [toggleItalic], policy)).toEqual(["a ***⟦due⟧*** z"]);
      expect(presses("a *du|e* z", [toggleBold], policy)).toEqual(["a ***du|e*** z"]);
    }
  });

  it("due cursori nella stessa parola la formattano una volta", () => {
    expect(presses("a ci|a|o z", [toggleBold])).toEqual(["a **ci|a|o** z"]);
    expect(presses("a ci|a|o z", [toggleHighlight])).toEqual(["a ==ci|a|o== z"]);
    expect(presses("ci|ao al|to", [toggleBold])).toEqual(["**ci|ao** **al|to**"]);
  });

  it("tolto in mezzo, lascia due pezzi in Markdown e non dei tag", () => {
    expect(presses("**uno ⟦due⟧ tre**", [toggleBold])).toEqual(["**uno** ⟦due⟧ **tre**"]);
  });
});

describe("lo stesso gesto rifatto", () => {
  const CASES: readonly (readonly [string, Toggle])[] = [
    ["a **du|e** z", toggleItalic], ["a **⟦due⟧** z", toggleItalic], ["==due tr|e==", toggleBold], ["***du|e***", toggleItalic],
    ["***du|e***", toggleBold], ["**uno ⟦due⟧ tre**", toggleBold], ["**uno d|ue tre**", toggleBold], ["a **ci|a|o** z", toggleBold],
    ["a __du|e__ z", toggleBold], ["a <b>du|e</b> z", toggleBold], ["a ci|a|o z", toggleHighlight],
  ];
  it.each(CASES)("%s torna com'era, carattere per carattere", (spec, toggle) => {
    for (const policy of POLICIES) expect(presses(spec, [toggle, toggle], policy)[1], policy).toBe(spec);
  });

  it("la terza volta fa come la prima, e ogni volta è un passo dell'annulla", () => {
    const out = presses("a **du|e** z", [toggleItalic, toggleItalic, toggleItalic]);
    expect(out[2]).toBe(out[0]);
    const view = mount("a **du|e** z");
    toggleItalic(view);
    toggleItalic(view);
    undo(view);
    expect(show(view)).toBe("a ***du|e*** z");
  });

  it("dopo una battuta o uno spostamento è un gesto nuovo, sul testo di adesso", () => {
    const view = mount("a __du|e__ z");
    toggleBold(view);
    view.dispatch({ changes: { from: 4, insert: "x" }, selection: { anchor: 5 }, userEvent: "input.type" });
    toggleBold(view);
    expect(view.state.doc.toString()).toBe("a **duxe** z");
  });
});

describe("coi segni nascosti, ciò che resta di un taglio", () => {
  it.each(["**", "*", "==", "~~", "`"])("%s: i due pezzi rimasti accanto diventano uno", (sign) => {
    for (const between of [" b ", " z\nb ", " z\n\nb ", " z\nmezzo\nb "]) {
      const spec = `a ${sign}al⟦fa${sign}${between}${sign}be⟧ta${sign} w`;
      expect(erase(spec), JSON.stringify(between)).toBe(`a ${sign}al|ta${sign} w`);
      expect(write(spec), JSON.stringify(between)).toBe(`a ${sign}alZ|ta${sign} w`);
    }
  });

  it("due collegamenti diversi restano due", () => {
    expect(erase("a [al⟦fa](http://a.it) b [be⟧ta](http://b.it) w")).toBe("a [al](http://a.it)[|ta](http://b.it) w");
  });

  it.each(["[x|](http://a.it)", "[⟦uno⟧](http://a.it)", "[[N|]]", "[[⟦Nota⟧]]", "<kbd>x|</kbd>", "<kbd>⟦uno⟧</kbd>", "`x|`", "**x|**"])("%s: senza testo se ne vanno anche i segni", (spec) => {
    expect(erase(`a ${spec} z`)).toBe("a | z");
    expect(erase(`a ${spec} z`, true)).toBe("a | z");
  });

  it("scrivere sul testo di un collegamento tiene il collegamento", () => {
    expect(write("a [⟦uno⟧](http://a.it) z")).toBe("a [Z|](http://a.it) z");
  });

  it("quelli a vista si tagliano come testo", () => {
    const view = mount("a **al⟦fa** b **be⟧ta** w");
    deleteCharBackward(view);
    expect(show(view)).toBe("a **al|ta** w");
  });
});
