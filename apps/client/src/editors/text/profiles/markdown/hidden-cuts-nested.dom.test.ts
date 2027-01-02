// @vitest-environment happy-dom
// Le cancellazioni accanto ai segni nascosti, dove gli elementi stanno uno
// dentro l'altro, vanno a capo, portano l'indirizzo del blocco o si scelgono in
// più punti: resta nel file ciò che non si vedeva.
import { describe, expect, it } from "vitest";
import { StateEffect } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { RevealPolicy } from "../../live-reveal";
import { toggleBold, toggleHighlight, toggleStrikethrough } from "./commands";
import { after, KEYS, mount, unseen } from "./hidden-cuts-support";
import { parsedView } from "./test-support";

/// Scrive `text` su ogni scelta, come una battuta.
function typed(spec: string, text: string, policy?: RevealPolicy): string {
  const m = mount(spec, policy);
  try {
    m.view.dispatch({ ...m.view.state.replaceSelection(text), userEvent: "input.type" });
    return m.text();
  } finally { m.done(); }
}

describe("un taglio che non tocca il cursore", () => {
  it("l'indirizzo del blocco resta un indirizzo", () => {
    expect(after("due ^id|", "back", "mai")).toBe("du| ^id");
    expect(after("# Titolo ^id|", "back", "mai")).toBe("# Titol| ^id");
    expect(after("- [ ] fare ^id|", "back", "mai")).toBe("- [ ] far| ^id");
    expect(after("a **uno** ^id|", "back", "mai")).toBe("a **un|** ^id");
    expect(after("a due ^id|", "wordBack", "mai")).toBe("a | ^id");
    // Da solo passerebbe al blocco di sopra: torna con la prossima lettera
    // (`block-id-keep.ts`).
    expect(after("due ^id|", "wordBack", "mai")).toBe("|");
    expect(after("riga ^id|\nsotto", "back", "mai")).toBe("rig| ^id\nsotto");
    expect(after("**due|** ^id", "canc", "mai")).toBe("**due|** ^id");
    expect(after("**due|** ^id", "wordCanc", "mai")).toBe("**due|** ^id");
  });

  it("un commento che spezza il taglio non scopre gli altri segni", () => {
    expect(after("{==d|ue==}{>>m<<} ^id", "lineCanc", "mai")).toBe("{==d|==}{>>m<<} ^id");
    expect(after("[x {==due t|re==}{>>m<<}](http://a.it) z", "lineBack", "mai")).toBe("[{==|re==}{>>m<<}](http://a.it) z");
    expect(after("<kbd>x {==due t|re==}{>>m<<}</kbd> z", "lineBack", "mai")).toBe("<kbd>{==|re==}{>>m<<}</kbd> z");
    expect(after("{==uno [due t|re](http://a.it)==}{>>m<<} z", "lineCanc", "mai")).toBe("{==uno [due t|](http://a.it)==}{>>m<<}");
  });
});

describe("un segno nascosto dentro un collegamento", () => {
  it("un commento mai visto resta", () => {
    expect(after("[uno| %%s%% x](http://a.it)", "wordCanc")).toBe("[uno|%%s%% x](http://a.it)");
    expect(after("[uno %%s%% |qua](http://a.it)", "wordBack")).toBe("[uno %%s%%|qua](http://a.it)");
  });
  it("un evidenziato tiene tutti e due i segni", () => {
    expect(after("[uno ==due tre== |qua](http://a.it)", "wordBack")).toBe("[uno ==due tre==|qua](http://a.it)");
    expect(after("a [==due ⟦tre==](http://a.it) b⟧c", "back", "mai")).toBe("a [==due ==](http://a.it)|c");
  });
});

describe("un elemento su due righe", () => {
  it("tiene i suoi segni, che a fine riga vanno col testo che resta", () => {
    expect(after("b|c {==xx\nyy==}{>>d<<} z", "lineCanc")).toBe("b|{==\nyy==}{>>d<<} z");
    for (const tag of ["u", "kbd"]) {
      expect(after(`a <${tag}>xx\nyy</${tag}> |z`, "wordBack")).toBe(`a <${tag}>xx\nyy</${tag}>|z`);
      expect(after(`a <${tag}>xx\nyy</${tag}> z|`, "lineBack")).toBe(`a <${tag}>xx\n</${tag}>|`);
      expect(after(`b|c <${tag}>xx\nyy</${tag}> z`, "lineCanc")).toBe(`b|<${tag}>\nyy</${tag}> z`);
    }
  });
  it.each([undefined, "mai"] as const)("i segni di un formato non restano contro l'a capo (%s)", (policy) => {
    expect(after("b|c **xx\nyy** z", "lineCanc", policy)).toBe("b|\n**yy** z");
    expect(after("b|c ***xx\nyy*** z", "lineCanc", policy)).toBe("b|\n***yy*** z");
    expect(after("> b|c **xx\n> yy** z", "lineCanc", policy)).toBe("> b|\n> **yy** z");
    expect(after("a **xx\nyy** z|", "lineBack", policy).replace("|", "")).toBe("a **xx**\n");
  });
  it("il segno che risale non entra in un tag della riga sopra", () => {
    expect(after("**<u>a</u>\nb|**", "back", "mai").replace("|", "")).toBe("**<u>a</u>**\n");
    expect(after("> **<kbd>a</kbd>\n> b|** z", "back", "mai").replace("|", "")).toBe("> **<kbd>a</kbd>**\n>  z");
  });
});

describe("più scelte insieme, coi segni sempre nascosti", () => {
  it("ognuna lascia i segni degli elementi che taglia", () => {
    expect(after("⟦uno⟧ **al⟦fa** b⟧e", "back", "mai")).toBe("| **al**|e");
    expect(after("⟦uno⟧ [al⟦fa](http://a.it) b⟧e", "back", "mai")).toBe("| [al](http://a.it)|e");
    expect(after("|uno **al⟦fa** b⟧e", "back", "mai")).toBe("|uno **al**|e");
  });
  it("anche quando ci si scrive sopra", () => {
    expect(typed("⟦uno⟧ **al⟦fa** b⟧e", "Z", "mai")).toBe("Z| **alZ|**e");
    expect(typed("|uno **al⟦fa** b⟧e", "Z", "mai")).toBe("Z|uno **alZ|**e");
  });
  it("su più righe danno ciò che danno le stesse cancellazioni una alla volta", () => {
    expect(after("> **ab\n> ⟦cd⟧\n> ⟦ef⟧**", "back", "mai").replaceAll("|", "")).toBe("> **ab**\n> \n> ");
    expect(after("> > **ab\n> > ⟦cd⟧\n> > ⟦ef⟧** z", "back", "mai").replaceAll("|", "")).toBe("> > **ab**\n> > \n> >  z");
    expect(after("> **⟦ab⟧\n> ⟦cd⟧\n> ef** z", "back", "mai").replaceAll("|", "")).toBe("> \n> \n> **ef** z");
  });
  it("un elemento a cui restano solo gli a capo perde anche i segni", () => {
    expect(after("> **⟦ab⟧\n> ⟦cd⟧** z", "back", "mai").replaceAll("|", "")).toBe("> \n>  z");
    expect(after("*⟦ab⟧\n⟦cd⟧\n⟦ef⟧*", "back", "mai").replaceAll("|", "")).toBe("\n\n");
    expect(typed("**⟦ab⟧\n⟦cd⟧**", "Z", "mai").replaceAll("|", "")).toBe("**Z\nZ**");
  });
});

describe("due elementi che il taglio mette accanto", () => {
  /// Come `after`, ma si ferma: un taglio che non finisce mai blocca Fub, e
  /// bloccherebbe anche la prova.
  function bounded(spec: string): string {
    const m = mount(spec, "mai");
    try {
      const { doc } = m.view.state;
      const slice = doc.sliceString.bind(doc);
      let left = 20_000;
      doc.sliceString = (...args) => {
        if (left-- <= 0) throw new Error("il taglio non finisce");
        return slice(...args);
      };
      m.key("back");
      return m.text();
    } finally { m.done(); }
  }
  it("due caratteri protetti restano due", () => {
    expect(bounded("⟦\\⟧*⟦ \\⟧*")).toBe("\\|*\\|*");
    expect(bounded("\\*⟦ \\⟧*")).toBe("\\*\\|*");
    expect(bounded("\\*⟦ ⟧\\*")).toBe("\\*|\\*");
  });
  it("due collegamenti a note e due rimandi non diventano uno verso un posto che non c'è", () => {
    expect(bounded("[[Uno⟦]] e [[⟧Due]]")).toBe("[[Uno]][[|Due]]");
    expect(bounded("![[Uno⟦]] e ![[⟧Due]]")).toBe("![[Uno]]![[|Due]]");
    const notes = "\n\n[^1]: x\n[^2]: y\n";
    expect(bounded(`a[^1⟦] e [^⟧2]${notes}`)).toBe(`a[^1][^|2]${notes}`);
    // Lo stesso collegamento col suo testo invece si ricuce.
    expect(bounded("[uno⟦](u) e [⟧due](u)")).toBe("[uno|due](u)");
  });
});

describe("un gesto di formato col cursore in mezzo a un segno", () => {
  it.each([undefined, "mai"] as const)("non spezza il segno e non dà errore (%s)", (policy) => {
    for (const [spec, toggle, one] of [
      ["a ~~due~|~ z", toggleStrikethrough, "a ~~due~~| z"],
      ["a **due*|* z", toggleHighlight, "a **due==|==** z"],
      ["a **due*|* z", toggleBold, "a **due**| z"],
      ["a *|*due** z", toggleBold, "a |**due** z"],
    ] as const) {
      const m = mount(spec, policy);
      try {
        toggle(m.view);
        expect(m.text()).toBe(one);
      } finally { m.done(); }
    }
  });
});

/// Un elemento della riga: il segno che apre, il testo coi segni degli altri,
/// il segno che chiude. L'indirizzo del blocco è un segno in coda al suo testo.
type Element = readonly [open: string, content: string, close: string];
const URL = "](http://a.it)";
const ROWS: readonly { row: string; elements: readonly Element[] }[] = [
  { row: `ab [uno ==due== tre${URL} cd`, elements: [["[", "uno ==due== tre", URL], ["==", "due", "=="]] },
  { row: `ab [uno %%s%% due${URL} cd`, elements: [["[", "uno %%s%% due", URL], ["%%s%%", "", ""]] },
  { row: `ab [uno {==due==}{>>m<<} x${URL} cd`, elements: [["[", "uno {==due==}{>>m<<} x", URL], ["{==", "due", "==}{>>m<<}"]] },
  { row: `ab {==uno [due${URL} x==}{>>m<<} cd`, elements: [["{==", `uno [due${URL} x`, "==}{>>m<<}"], ["[", "due", URL]] },
  { row: "ab <kbd>uno `due` x</kbd> ^id", elements: [["<kbd>", "uno `due` x", "</kbd>"], ["`", "due", "`"], ["", "ab <kbd>uno `due` x</kbd>", " ^id"]] },
  { row: "- [ ] fare **uno** ^id", elements: [["**", "uno", "**"], ["", "fare **uno**", " ^id"]] },
  { row: "ab {==due==}{>>m<<} ^id", elements: [["{==", "due", "==}{>>m<<}"], ["", "ab {==due==}{>>m<<}", " ^id"]] },
  { row: "ab <u>uno\ndue</u> cd", elements: [["<u>", "uno\ndue", "</u>"]] },
  { row: "ab **uno\ndue** cd", elements: [["**", "uno\ndue", "**"]] },
  { row: "ab {==uno\ndue==}{>>m<<} cd", elements: [["{==", "uno\ndue", "==}{>>m<<}"]] },
  { row: `ab [uno\ndue${URL} cd ^id`, elements: [["[", "uno\ndue", URL], ["", `ab [uno\ndue${URL} cd`, " ^id"]] },
];

const times = (text: string, sign: string) => (sign ? text.split(sign).length - 1 : 0);

describe("a tappeto: un segno nascosto resta finché resta il suo testo", () => {
  it.each(ROWS)("$row", ({ row, elements }) => {
    const doc = `${row}\n\nfine`;
    const prefix = /^(?:- \[ \] )?/.exec(row)![0].length;
    const wrong: string[] = [];
    for (const policy of [undefined, "mai"] as const) {
      const m = mount(doc, policy);
      let changes = m.view.state.changes([]);
      m.view.dispatch({ effects: StateEffect.appendConfig.of(EditorView.updateListener.of((update) => { changes = changes.compose(update.changes); })) });
      const check = (name: string, spec: string, act: () => void) => {
        const hidden = unseen(m.view, true);
        const covered = (from: number, to: number) => hidden.some((range) => range.from < to && from < range.to);
        changes = m.view.state.changes([]);
        act();
        const gone = new Set<number>();
        changes.iterChangedRanges((start, end) => { for (let at = start; at < end; at++) gone.add(at); });
        const now = m.view.state.doc.toString();
        // Con `mai` l'elemento che i suoi segni non reggono più passa ai tag.
        if (policy === "mai" && /<(?:strong|em|s|mark|sup|sub)>/.test(now)) return;
        for (const [open, content, close] of elements) {
          const start = row.indexOf(open + content + close) + open.length;
          const end = start + content.length;
          const left = [...content].some((letter, at) => /[a-z]/.test(letter) && !gone.has(start + at) && !covered(start + at, start + at + 1));
          if (content && !left) continue;
          for (const [sign, from, to] of [[open, start - open.length, start], [close, end, end + close.length]] as const) {
            if (sign && covered(from, to) && times(now, sign) < times(doc, sign)) wrong.push(`${policy ?? "elemento"} ${name} ${JSON.stringify(spec)} → ${JSON.stringify(m.text().slice(0, -6))} senza ${sign}`);
          }
        }
      };
      const reset = (ranges: { from: number; to: number }[]) => {
        m.view.dispatch({ changes: { from: 0, to: m.view.state.doc.length, insert: doc } });
        m.select(ranges);
        parsedView(m.view);
      };
      try {
        for (let head = prefix; head <= row.length; head++) {
          for (const name of Object.keys(KEYS) as (keyof typeof KEYS)[]) {
            reset([{ from: head, to: head }]);
            check(name, `${row.slice(0, head)}|${row.slice(head)}`, () => m.key(name));
          }
          // Una scelta di cinque lettere, sola e insieme a un'altra in fondo.
          if (head + 5 > row.length) continue;
          for (const others of [[], [{ from: doc.length - 2, to: doc.length }]]) {
            reset([{ from: head, to: head + 5 }, ...others]);
            check(others.length ? "più scelte" : "scelta", `${row.slice(0, head)}⟦${row.slice(head, head + 5)}⟧${row.slice(head + 5)}`, () => m.key("back"));
          }
        }
      } finally { m.done(); }
    }
    expect([...new Set(wrong)]).toEqual([]);
  }, 120_000);
});
