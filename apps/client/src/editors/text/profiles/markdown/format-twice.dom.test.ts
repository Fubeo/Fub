// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { deleteCharBackward, deleteGroupBackward, undo } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { EditorSelection, Prec } from "@codemirror/state";
import { type EditorView, runScopeHandlers } from "@codemirror/view";
import { createTextEngine } from "../../engine";
import { liveReveal, type RevealPolicy } from "../../live-reveal";
import { toggleBold, toggleHighlight, toggleItalic, toggleStrikethrough } from "./commands";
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

  it("un formato a pezzi, fra i segni di altri, si toglie da tutti i pezzi", () => {
    expect(presses("⟦*a **b\nc** d*⟧", [toggleHighlight, toggleHighlight]).map((text) => text.replace(/[⟦⟧]/g, "")))
      .toEqual(["*==a== **==b==\n==c==** ==d==*", "*a **b\nc** d*"]);
    // Se a un pezzo manca, il gesto lo mette.
    expect(presses("⟦*==a== **b\nc** d*⟧", [toggleHighlight]).map((text) => text.replace(/[⟦⟧]/g, "")))
      .toEqual(["*==a== **==b==\n==c==** ==d==*"]);
  });

  it("dopo una battuta o uno spostamento è un gesto nuovo, sul testo di adesso", () => {
    const view = mount("a __du|e__ z");
    toggleBold(view);
    view.dispatch({ changes: { from: 4, insert: "x" }, selection: { anchor: 5 }, userEvent: "input.type" });
    toggleBold(view);
    expect(view.state.doc.toString()).toBe("a **duxe** z");
  });
});

describe("una scelta su più blocchi", () => {
  const CASES: readonly (readonly [string, Toggle, string])[] = [
    ["a ⟦b\n\ncd⟧ e", toggleBold, "a **⟦b**\n\n**cd⟧** e"],
    ["a ⟦b\n\ncd⟧ e", toggleHighlight, "a ==⟦b==\n\n==cd⟧== e"],
    // Dentro il paragrafo il grassetto va a capo, l'evidenziato no.
    ["a ⟦b\ncd⟧ e", toggleBold, "a **⟦b\ncd⟧** e"],
    ["a ⟦b\ncd⟧ e", toggleHighlight, "a ==⟦b==\n==cd⟧== e"],
    // Il segno del blocco e il suo indirizzo restano fuori.
    ["⟦- uno\n- [ ] due ^id\n\n> tre\n\n# quattro⟧", toggleBold, "- **⟦uno**\n- [ ] **due** ^id\n\n> **tre**\n\n# **quattro⟧**"],
    // Il codice non porta formato.
    ["⟦uno\n\n```\ndue\n```\n\ntre⟧", toggleBold, "**⟦uno**\n\n```\ndue\n```\n\n**tre⟧**"],
    // Chi ce l'ha già lo tiene; se ce l'hanno tutti lo perdono tutti.
    ["⟦**uno**\n\ndue⟧", toggleBold, "⟦**uno**\n\n**due⟧**"],
    ["⟦**uno**\n\n**due**⟧", toggleBold, "⟦uno\n\ndue⟧"],
  ];
  it.each(CASES)("%s", (spec, toggle, expected) => {
    for (const policy of POLICIES) expect(presses(spec, [toggle, toggle], policy), policy).toEqual([expected, spec]);
  });
});

describe("con una coppia vuota o più cursori", () => {
  it.each([
    ["una ==parola|== qui", toggleBold], ["*abc d* e|f|", toggleStrikethrough], ["a **uno|** z", toggleBold], ["|e|f g|", toggleBold],
    ["**⟦uno⟧ e ⟦due⟧** z", toggleBold], ["a ~~|~~ b", toggleBold],
  ] as const)("%s: due volte rende la nota di prima", (spec, toggle) => {
    for (const policy of POLICIES) expect(presses(spec, [toggle, toggle], policy)[1], policy).toBe(spec);
  });

  it("un cursore al bordo della parola che un altro formatta ci resta dentro", () => {
    expect(presses("*abc d* e|f|", [toggleStrikethrough], "mai")).toEqual(["*abc d* ~~e|f|~~"]);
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

  it("un segno che resta contro uno spazio passa al suo tag, anche fra due righe", () => {
    expect(erase("abc de⟦\nfgh *i⟧ jkl*")).toBe("abc de<em>| jkl</em>");
    expect(write("abc de⟦\nfgh *i⟧ jkl*")).toBe("abc deZ|<em> jkl</em>");
    expect(erase("a *b ⟦c* d⟧e *f ⟦g*⟧")).toBe("a <em>b </em>|e <em>f </em>|");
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
describe("coi segni nascosti, un formato che va a capo", () => {
  const paste = (spec: string, text: string): string => {
    const view = mount(spec, "mai");
    view.dispatch(view.state.update({ ...view.state.replaceSelection(text), userEvent: "input.paste" }));
    const out = show(view);
    undo(view);
    expect(show(view)).toBe(spec);
    return out;
  };
  const enter = (view: EditorView) => runScopeHandlers(view, new KeyboardEvent("keydown", { key: "Enter" }), "editor");

  it("incollati più paragrafi, ognuno ha i suoi segni", () => {
    expect(paste("**a|b**", "Q\n\nW")).toBe("**aQ**\n\n**W|b**");
    expect(paste("==a|b==", "Q\nW")).toBe("==aQ==\n==W|b==");
    expect(paste("<u>a|b</u>", "Q\n\n- W")).toBe("<u>aQ</u>\n\n- <u>W|b</u>");
    // Il grassetto va a capo da sé dentro il paragrafo.
    expect(paste("**a⟦x⟧b** *c|d*", "Q\nW")).toBe("**aQ\nW|b** *cQ\nW|d*");
    // Un titolo è una riga sola.
    expect(paste("# **a|b**", "Q\nW")).toBe("# **aQ**\n**W|b**");
    expect(paste("**a⟦x⟧b** *c|d*", "Q\n\nW")).toBe("**aQ**\n\n**W|b** *cQ*\n\n*W|d*");
  });

  it.each([
    ["==a|b==", "==a==\n==|b=="], ["<u>a|b</u>", "<u>a</u>\n<u>|b</u>"], ["- **a|b**", "- **a**\n- **|b**"], ["**a|b**", "**a\n|b**"], ["==|ab== c", "\n==|ab== c"],
  ])("Invio in %s", (spec, expected) => {
    const view = mount(spec, "mai");
    enter(view);
    expect(show(view)).toBe(expected);
  });

  it.each([["**ab|**", "**ab**\n**Z|**"], ["- **a *b|***", "- **a *b***\n- <strong><em>Z|</em></strong>"], ["- ==ab|==", "- ==ab==\n- ==Z|=="]])("dopo Invio in fondo a %s si scrive ancora con quel formato", (spec, expected) => {
    const view = mount(spec, "mai");
    enter(view);
    view.dispatch(view.state.update({ ...view.state.replaceSelection("Z"), userEvent: "input.type" }));
    expect(show(view)).toBe(expected);
  });

  it("un secondo Invio su una voce vuota esce dall'elenco", () => {
    const [marked, plain] = ["- ==ab|==", "- ab|"].map((spec) => {
      const view = mount(spec, "mai");
      enter(view);
      enter(view);
      return show(view).replaceAll("==", "");
    });
    expect(marked).toBe(plain);
  });
});

describe("un tasto morto, come lo scrive WebKit", () => {
  // La lettera provvisoria entra, se ne va, e poi arriva quella vera.
  const compose = (view: EditorView, text: string) => {
    const { from, to } = view.state.selection.main;
    view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, userEvent: "input.type.compose.start" });
    view.dispatch({ changes: { from, to: from + text.length }, selection: { anchor: from }, userEvent: "input.type.compose" });
    parsedView(view);
  };
  const type = (view: EditorView, text: string) => view.dispatch(view.state.update({ ...view.state.replaceSelection(text), userEvent: "input.type" }));

  it.each(["mai", "elemento"] as const)("in una coppia vuota la lettera ha il formato (%s)", (policy) => {
    for (const [spec, expected] of [["a |", "a **é|**"], ["a |b", "a **é|**b"]] as const) {
      const view = mount(spec, policy);
      toggleBold(view);
      compose(view, "´");
      type(view, "é");
      expect(show(view)).toBe(expected);
    }
  });

  it("sopra tutto il testo di un formato, il formato resta", () => {
    const view = mount("x ***⟦ab⟧*** y", "mai");
    compose(view, "´");
    type(view, "é");
    expect(show(view)).toBe("x ***é|*** y");
  });

  it("lasciata a metà, la coppia se ne va col cursore", () => {
    const view = mount("a |", "mai");
    toggleBold(view);
    compose(view, "´");
    view.dispatch({ selection: { anchor: 0 } });
    expect(show(view)).toBe("|a ");
  });
});
