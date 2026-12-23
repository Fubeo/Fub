// @vitest-environment happy-dom
// Una cancellazione toglie soltanto ciò che si vede nel momento del tasto: un
// segno, un indirizzo o un commento nascosto resta nel file. Un elemento di cui
// se ne va tutto il testo se ne va coi suoi segni.
import { describe, expect, it } from "vitest";
import { EditorSelection, Prec, StateEffect } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import {
  deleteCharBackward, deleteCharForward, deleteGroupBackward, deleteGroupForward, deleteToLineEnd, deleteToLineStart,
} from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { markdownGrammar } from "./grammar";
import { createTextEngine } from "../../engine";
import { liveReveal, type RevealPolicy } from "../../live-reveal";
import { livePreview } from "./livepreview";
import { toggleBold } from "./commands";
import { parsedView } from "./test-support";

/// Una nota coi cursori dove stanno i `|`; `⟦` e `⟧` sono i capi di una scelta.
function mount(spec: string, policy?: RevealPolicy) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const engine = createTextEngine(parent, {
    onChange() {},
    onSelectionChange() {},
    extensions: () => [
      markdown({ base: markdownGrammar }),
      ...(policy ? [Prec.highest(liveReveal.of(policy))] : []),
      livePreview({ openWikilink() {}, searchTag() {} }),
    ],
  });
  const heads: { from: number; to: number }[] = [];
  let doc = "";
  for (const letter of spec) {
    if (letter === "|") heads.push({ from: doc.length, to: doc.length });
    else if (letter === "⟦") heads.push({ from: doc.length, to: doc.length });
    else if (letter === "⟧") heads[heads.length - 1]!.to = doc.length;
    else doc += letter;
  }
  engine.setDoc(doc);
  const view = parsedView(parent);
  const select = (ranges: typeof heads) => view.dispatch({ selection: EditorSelection.create(ranges.map(({ from, to }) => EditorSelection.range(from, to))) });
  if (heads.length) select(heads);
  return {
    view, select,
    key(name: keyof typeof KEYS) {
      const { key, ctrlKey, command } = KEYS[name];
      if (!key || !runScopeHandlers(view, new KeyboardEvent("keydown", { key, ctrlKey }), "editor")) command(view);
      parsedView(view);
    },
    text: () => {
      let out = view.state.doc.toString();
      for (const { head } of [...view.state.selection.ranges].reverse()) out = `${out.slice(0, head)}|${out.slice(head)}`;
      return out;
    },
    done: () => { engine.destroy(); parent.remove(); },
  };
}

const KEYS = {
  back: { key: "Backspace", ctrlKey: false, command: deleteCharBackward },
  canc: { key: "Delete", ctrlKey: false, command: deleteCharForward },
  wordBack: { key: "Backspace", ctrlKey: true, command: deleteGroupBackward },
  wordCanc: { key: "Delete", ctrlKey: true, command: deleteGroupForward },
  lineBack: { key: "", ctrlKey: false, command: deleteToLineStart },
  lineCanc: { key: "", ctrlKey: false, command: deleteToLineEnd },
} as const;

function after(spec: string, key: keyof typeof KEYS, policy?: RevealPolicy): string {
  const m = mount(spec, policy);
  try {
    m.key(key);
    return m.text();
  } finally { m.done(); }
}

describe("la parola cancellata si ferma ai segni che non si vedono", () => {
  it.each([undefined, "mai"] as const)("indietro, con la politica %s", (policy) => {
    expect(after("vedi [il sito](http://a.it/x) |ora", "wordBack", policy)).toBe("vedi [il sito](http://a.it/x)|ora");
    expect(after("un **grassetto** |ora", "wordBack", policy)).toBe("un **grassetto**|ora");
    expect(after("un ==ev== |ora", "wordBack", policy)).toBe("un ==ev==|ora");
    expect(after("un <u>s</u> |ora", "wordBack", policy)).toBe("un <u>s</u>|ora");
    expect(after("un `cod` |ora", "wordBack", policy)).toBe("un `cod`|ora");
    expect(after("un [[Nota|qui]] |ora".replace("Nota|qui", "Nota#qui"), "wordBack", policy)).toBe("un [[Nota#qui]]|ora");
    expect(after("un[^1] |ora\n\n[^1]: nota", "wordBack", policy)).toBe("un[^1]|ora\n\n[^1]: nota");
  });

  it("avanti", () => {
    expect(after("ora| [il sito](http://a.it/x) z", "wordCanc")).toBe("ora|[il sito](http://a.it/x) z");
    expect(after("ora| **poi** z", "wordCanc")).toBe("ora|**poi** z");
  });

  it("un commento mai visto resta", () => {
    expect(after("a %%segreto%% |ora", "wordBack")).toBe("a %%segreto%%|ora");
    expect(after("ora| %%segreto%% z", "wordCanc")).toBe("ora|%%segreto%% z");
    expect(after("a %%segreto%% ora|", "lineBack")).toBe("%%segreto%%|");
  });

  it("con più cursori", () => {
    expect(after("un **a** |ora\nun [b](http://a.it) |ora", "wordBack")).toBe("un **a**|ora\nun [b](http://a.it)|ora");
  });

  it("l'id di un blocco nascosto resta", () => {
    expect(after("testo| ^blocco", "wordCanc", "mai")).toBe("testo| ^blocco");
    expect(after("testo| ^blocco", "canc", "mai")).toBe("testo| ^blocco");
  });

  it("una sostituzione lontana dal cursore cambia anche ciò che non si vede", () => {
    const m = mount("|vedi [il sito](http://a.it/x) e %%segreto%%.");
    try {
      const change = (from: number, to: number, insert: string) => m.view.dispatch({ changes: { from, to, insert }, userEvent: "input.type.compose" });
      change(32, 43, "");
      change(15, 19, "https");
      expect(m.text()).toBe("|vedi [il sito](https://a.it/x) e .");
    } finally { m.done(); }
  });

  it("un apice scelto intero con altro testo non lascia il suo segno", () => {
    expect(after("alfa ⟦beta ^be^ ga⟧x", "back", "mai").replace("|", "")).toBe("alfa x");
    expect(after("alfa⟦ ^be^ ga⟧x", "back").replace("|", "")).toBe("alfax");
  });

  it("i segni a vista accanto al cursore si tagliano come testo", () => {
    expect(after("un **ciao**|", "back")).toBe("un **ciao*|");
    expect(after("vedi [il sito](http://a.it/x)| ora", "back")).toBe("vedi [il sito](http://a.it/x| ora");
  });
});

describe("la definizione di una nota", () => {
  it("a inizio testo i segni si vedono, e Backspace toglie lo spazio", () => {
    expect(after("a[^1]\n\n[^1]: |nota", "back")).toBe("a[^1]\n\n[^1]:|nota");
  });
  it("con `mai` Backspace non rompe l'etichetta; vuota, se ne va intera", () => {
    expect(after("a[^1]\n\n[^1]: |nota", "back", "mai")).toBe("a[^1]\n\n[^1]: |nota");
    expect(after("a[^1]\n\n[^1]: |nota", "wordBack", "mai")).toBe("a[^1]\n\n[^1]: |nota");
    expect(after("a[^1]\n\n[^1]: |", "back", "mai")).toBe("a[^1]\n\n|");
  });
});

/// I tratti che la vista non mostra: sostituiti da niente.
function unseen(view: EditorView): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  for (const source of view.state.facet(EditorView.decorations)) {
    const set = typeof source === "function" ? source(view) : source;
    set.between(0, view.state.doc.length, (from, to, value) => {
      if (from < to && value.point && !value.spec.widget) out.push({ from, to });
    });
  }
  return out;
}

/// Gli elementi della prova a tappeto, col testo che se ne legge.
const ELEMENTS: readonly { source: string; text: string }[] = [
  { source: "**due tre**", text: "due tre" }, { source: "*due*", text: "due" }, { source: "***due***", text: "due" },
  { source: "~~due~~", text: "due" }, { source: "==due==", text: "due" }, { source: "`due`", text: "due" },
  { source: "<u>due</u>", text: "due" }, { source: "<kbd>due</kbd>", text: "due" }, { source: "x^2^", text: "2" }, { source: "H~2~", text: "2" },
  { source: "[due](http://a.it/x)", text: "due" }, { source: "[**due**](http://a.it/x)", text: "due" },
  { source: "[[Pagina]]", text: "Pagina" }, { source: "[[Pagina#altro]]", text: "Pagina#altro" },
  { source: "%%segreto%%", text: "" }, { source: "{==due==}{>>detto<<}", text: "due" }, { source: "[^1]", text: "1" }, { source: "\\*", text: "*" },
];

describe("a tappeto: ciò che sparisce dal file era a vista prima del tasto", () => {
  it.each(ELEMENTS)("$source", ({ source, text }) => {
    const wrong: string[] = [];
    for (const [before, next] of [["uno ", " sei"], ["uno", "sei"], ["", ""], ["- uno ", ", sei"], ["# uno ", " sei"]] as const) {
      const row = `${before}${source}${next}`;
      const doc = `${row}\n\n[^1]: nota`;
      const from = before.length;
      const to = from + source.length;
      const textFrom = text ? from + source.indexOf(text) : -1;
      const prefix = /^(?:- |# |> )?/.exec(row)![0].length;
      for (const policy of [undefined, "mai"] as const) {
        // Il titolo che torna testo cancellando a inizio riga è di `block-prefix.ts`.
        if (policy === "mai" && before.startsWith("#")) continue;
        const m = mount(doc, policy);
        let changes = m.view.state.changes([]);
        // Le modifiche vere, dopo i filtri: dal testo di prima a quello di dopo.
        m.view.dispatch({ effects: StateEffect.appendConfig.of(EditorView.updateListener.of((update) => { changes = changes.compose(update.changes); })) });
        try {
          for (const name of Object.keys(KEYS) as (keyof typeof KEYS)[]) for (let head = prefix; head <= row.length; head++) {
            m.view.dispatch({ changes: { from: 0, to: m.view.state.doc.length, insert: doc }, selection: { anchor: head } });
            parsedView(m.view);
            const hidden = unseen(m.view);
            changes = m.view.state.changes([]);
            m.key(name);
            const gone = new Set<number>();
            changes.iterChangedRanges((start, end) => { for (let at = start; at < end; at++) gone.add(at); });
            const whole = text !== "" && [...text].every((_, at) => gone.has(textFrom + at));
            const lost = hidden.some((range) => {
              for (let at = range.from; at < range.to; at++) if (gone.has(at) && !(whole && from <= at && at < to)) return true;
              return false;
            });
            // Con `mai` l'elemento che i suoi segni non reggono più passa ai tag.
            const tagged = policy === "mai" && /<(?:strong|em|s|mark|sup|sub)>/.test(m.text());
            if (lost && !tagged) wrong.push(`${policy ?? "elemento"} ${name} ${row.slice(0, head)}|${row.slice(head)} → ${m.text().split("\n")[0]}`);
          }
        } finally { m.done(); }
      }
    }
    expect([...new Set(wrong)]).toEqual([]);
  }, 120_000);
});

describe("ciò che sta in fondo alla nota", () => {
  it("un'immagine sull'ultima riga resta una sola", () => {
    for (const tail of ["\n", ""]) {
      const m = mount(`x\n\n![alt](foto.png)|${tail}`);
      const images = () => m.view.contentDOM.querySelectorAll(".cm-fub-image, .cm-markdown-block img").length;
      try {
        expect(images()).toBe(1);
        m.key("canc");
        m.select([{ from: 0, to: 0 }]);
        expect(images()).toBe(1);
        m.select([{ from: 6, to: 6 }]);
        expect(images()).toBe(1);
      } finally { m.done(); }
    }
  });

  it("la barra del codice resta una sola", () => {
    const m = mount("x\n\n```js|\n");
    try {
      m.key("canc");
      m.select([{ from: 0, to: 0 }]);
      m.select([{ from: 5, to: 5 }]);
      m.select([{ from: 0, to: 0 }]);
      expect(m.view.contentDOM.querySelectorAll(".cm-fub-code-header, .cm-fub-code-tools").length).toBeLessThanOrEqual(1);
    } finally { m.done(); }
  });
});

describe("Ctrl+B due volte", () => {
  const twice = (spec: string, policy?: RevealPolicy) => {
    const m = mount(spec, policy);
    try {
      toggleBold(m.view);
      parsedView(m.view);
      toggleBold(m.view);
      return m.text();
    } finally { m.done(); }
  };
  it.each([undefined, "riga", "mai"] as const)("dentro un grassetto non lascia una fila di asterischi (%s)", (policy) => {
    expect(twice("uno **c⟦i⟧ao** due", policy).replaceAll("|", "")).not.toContain("****");
  });
  it.each([undefined, "riga", "mai"] as const)("con più cursori la nota torna com'era (%s)", (policy) => {
    for (const spec of ["uno |**ciao**| due", "uno |ciao| due", "|**uno**\n**due**|"]) expect(twice(spec, policy)).toBe(spec);
  });
  it.each([undefined, "riga", "mai"] as const)("con un solo tab sulla riga la coppia vuota se ne va (%s)", (policy) => {
    for (const spec of ["\t|", "a\n\n\t|", "a\n\t|", "    |"]) expect(twice(spec, policy)).toBe(spec);
  });
});
