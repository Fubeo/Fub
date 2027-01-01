// @vitest-environment happy-dom
//
// Una decorazione che prende il posto del testo e attraversa un fine riga fa
// lanciare CodeMirror mentre la nota si apre: in Scrittura restava vuota. Qui
// le note che lo facevano, l'a capo battuto dentro una pastiglia o un segno
// nascosto, e la prova su ogni genere che sostituisce.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import { createTextEngine } from "../../engine";
import { liveReveal, type RevealPolicy } from "../../live-reveal";
import { COMMENTS_SYNTAX } from "./comments/syntax";
import { markdownGrammar } from "./grammar";
import { computeDecorations, livePreview } from "./livepreview";
import { LIVE_SHAPE, type LiveDeco, type LiveDecoKind, wholeLines } from "./livepreview-model";
import { inDecoration } from "./livepreview-widgets";

const POLICIES: readonly RevealPolicy[] = ["mai", "elemento", "riga"];
const forms = [{ name: COMMENTS_SYNTAX, trigger: null }];

// Un'estensione che lancia dopo l'apertura CodeMirror la spegne e lo scrive in
// console: il testo resta, ma nudo.
let failures: unknown[] = [];
beforeEach(() => {
  failures = [];
  vi.spyOn(console, "error").mockImplementation((...args) => { failures.push(args); });
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
  expect(failures).toEqual([]);
});

function open(source: string, policy: RevealPolicy) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const changed: string[] = [];
  const engine = createTextEngine(parent, {
    onChange: (text) => { changed.push(String(text)); },
    onSelectionChange() {},
    extensions: () => [
      markdown({ base: markdownGrammar }),
      liveReveal.of(policy),
      livePreview({ openWikilink() {}, searchTag() {} }),
    ],
  });
  engine.setDoc(source);
  const view = EditorView.findFromDOM(parent)!;
  return { engine, view, changed, text: () => view.contentDOM.textContent ?? "" };
}

const OPENINGS: readonly [string, string, string][] = [
  ["un promemoria col giorno e l'ora su due righe", "Prima riga\n\n- [ ] spesa ⏰ 2026-12-25\n09:00 poi", "09:00 poi"],
  ["un promemoria con la sveglia a fine riga", "Prima riga\n\n- [ ] spesa ⏰\n2026-12-25 09:00 poi", "2026-12-25 09:00 poi"],
  ["un tag colorato che va a capo", "Prima riga\n\nParola <span\nclass=\"fub-color-red\">rossa</span> dopo", "rossa"],
  ["la chiusura di un tag che va a capo", "Prima riga\n\nParola <u>sotto</u\n> dopo", "sotto"],
];

const TYPED: readonly [string, string, string, string][] = [
  ["nella pastiglia di un promemoria", "Prima riga\n\n- [ ] spesa ⏰ 2026-12-25 09:00 poi", "2026-12-25", "poi"],
  ["in un tag nascosto", "Prima riga\n\nParola <span class=\"fub-color-red\">rossa</span> dopo", "<span", "rossa"],
];

describe("una nota si apre sempre col suo testo", () => {
  for (const policy of POLICIES) {
    for (const [name, source, shown] of OPENINGS) {
      it(`${name} (${policy})`, () => {
        const { engine, text } = open(source, policy);
        expect(text()).toContain("Prima riga");
        expect(text()).toContain(shown);
        expect(engine.getDoc()).toBe(source);
      });
    }

    for (const [name, source, inside, shown] of TYPED) {
      it(`l'a capo battuto ${name} (${policy})`, () => {
        const { engine, view, changed, text } = open(source, policy);
        const at = source.indexOf(inside) + inside.length;
        view.dispatch({ changes: { from: at, to: at + 1, insert: "\n" }, selection: { anchor: at + 1 }, userEvent: "input" });
        expect(engine.getDoc()).toBe(`${source.slice(0, at)}\n${source.slice(at + 1)}`);
        expect(changed.length).toBeGreaterThan(0);
        // Lo schermo mostra il testo di adesso, anche col cursore altrove.
        view.dispatch({ selection: { anchor: 0 } });
        expect(text()).toContain(shown);
      });
    }
  }
});

describe("nessun genere che sostituisce attraversa un fine riga", () => {
  const kinds = Object.keys(LIVE_SHAPE) as LiveDecoKind[];

  it("la forma dichiarata è quella che la vista disegna", () => {
    const data: Partial<Record<LiveDecoKind, string>> = { "cell-value": "Conti.xlsx#Budget!C7", "task-reminder": "2026-12-25 09:00", checkbox: " " };
    for (const kind of kinds.filter((each) => LIVE_SHAPE[each] !== "line")) {
      const drawn = inDecoration({ from: 0, to: 4, kind, data: data[kind] ?? "1" }, { openWikilink() {}, searchTag() {} });
      expect([kind, LIVE_SHAPE[kind]]).toEqual([kind, drawn.spec.widget || !(drawn.spec.class || drawn.spec.attributes) ? "replace" : "mark"]);
    }
  });

  it("a cavallo di due righe ognuno torna sorgente a vista, su una resta com'è", () => {
    const state = EditorState.create({ doc: "alfa\nbeta" });
    for (const kind of kinds.filter((each) => LIVE_SHAPE[each] === "replace")) {
      const decos: LiveDeco[] = [{ from: 0, to: 4, kind, data: "1" }, { from: 2, to: 7, kind, data: "1" }];
      wholeLines(state.doc, decos);
      expect(decos[0]).toEqual({ from: 0, to: 4, kind, data: "1" });
      expect([kind, LIVE_SHAPE[decos[1]!.kind]]).toEqual([kind, "mark"]);
    }
  });

  it("una riga coi generi più comuni, tagliata da un a capo in ogni punto", () => {
    const line = "- [ ] a ⏰ 2026-12-25 09:00 <span class=\"fub-color-red\">b</span> $x+1$ [t](http://a.it) [[N|m]] {==c==}{>>d<<} &amp; ![[f.png]] <u>g</u>";
    for (let at = 0; at <= line.length; at++) {
      const doc = `x\n\n${line.slice(0, at)}\n${line.slice(at)}`;
      for (const policy of POLICIES) {
        const state = EditorState.create({ doc, extensions: [markdown({ base: markdownGrammar }), liveReveal.of(policy)] });
        for (const deco of computeDecorations(state, new Set([1]), 0, doc.length, forms)) {
          if (LIVE_SHAPE[deco.kind] === "replace") expect([deco.kind, doc.slice(deco.from, deco.to)]).toEqual([deco.kind, doc.slice(deco.from, deco.to).replaceAll("\n", "")]);
        }
      }
    }
  });
});
