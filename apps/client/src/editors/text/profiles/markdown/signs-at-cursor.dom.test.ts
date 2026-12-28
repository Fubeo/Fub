// @vitest-environment happy-dom
// I segni al cursore, la Scrittura di serie: a vista dove sta il cursore, e
// testo come il resto. Gli aiuti nati per i segni nascosti (`mai`) qui tacciono:
// ogni caso li prova nelle due politiche, perché `mai` resti com'era.
import { describe, expect, it } from "vitest";
import { EditorSelection, Prec } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { cursorCharRight, cursorLineEnd, deleteCharBackward } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { markdownGrammar } from "./grammar";
import { createTextEngine } from "../../engine";
import { liveReveal, type RevealPolicy } from "../../live-reveal";
import { livePreview } from "./livepreview";
import { toggleBold } from "./commands";
import { parsedView } from "./test-support";

/// Una nota col cursore dov'è `|`. Senza politica vale quella di serie.
function mount(spec: string, policy?: RevealPolicy) {
  const at = spec.indexOf("|");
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
  engine.setDoc(spec.replace("|", ""));
  const view = parsedView(parent);
  view.dispatch({ selection: { anchor: at } });
  const press = (key: string, otherwise?: (view: EditorView) => boolean) => {
    if (!runScopeHandlers(view, new KeyboardEvent("keydown", { key }), "editor")) otherwise?.(view);
  };
  /// Come la tastiera: prima le regole della Live, poi il testo.
  const type = (text: string) => {
    for (const letter of text) {
      const { from, to } = view.state.selection.main;
      const insert = () => view.state.update(view.state.replaceSelection(letter), { userEvent: "input.type" });
      if (!view.state.facet(EditorView.inputHandler).some((handler) => handler(view, from, to, letter, insert))) view.dispatch(insert());
    }
  };
  return {
    view, engine, press, type,
    text: () => {
      const { head } = view.state.selection.main;
      const doc = view.state.doc.toString();
      return `${doc.slice(0, head)}|${doc.slice(head)}`;
    },
    /// I segni a vista, e il testo che si legge.
    signs: () => [...view.contentDOM.querySelectorAll(".cm-fub-near")].map((sign) => sign.textContent),
    seen: () => [...view.contentDOM.querySelectorAll(".cm-line")].map((line) => line.textContent),
    done: () => { engine.destroy(); parent.remove(); },
  };
}

/// Il risultato di un gesto con la politica di serie e con `mai`.
function both(spec: string, gesture: (m: ReturnType<typeof mount>) => void): { shown: string; hidden: string } {
  const run = (policy?: RevealPolicy) => {
    const mounted = mount(spec, policy);
    try {
      gesture(mounted);
      return mounted.text();
    } finally { mounted.done(); }
  };
  return { shown: run(), hidden: run("mai") };
}

describe("i segni tornano a vista dove sta il cursore", () => {
  it("di serie: quelli dell'elemento toccato, e non degli altri della riga", () => {
    const m = mount("|a **ciao** e *poi*");
    try {
      expect(m.signs()).toEqual([]);
      expect(m.seen()).toEqual(["a ciao e poi"]);
      m.view.dispatch({ selection: { anchor: 2 } });
      expect(m.signs()).toEqual(["**", "**"]);
      m.view.dispatch({ selection: { anchor: 15 } });
      expect(m.signs()).toEqual(["*", "*"]);
      m.view.dispatch({ selection: { anchor: 11 } });
      expect(m.seen()).toEqual(["a ciao e poi"]);
    } finally { m.done(); }
  });

  it("una selezione rivela tutto ciò che tocca", () => {
    const m = mount("|a **ciao** e *poi*");
    try {
      m.view.dispatch({ selection: { anchor: 5, head: 15 } });
      expect(m.signs()).toEqual(["**", "**", "*", "*"]);
    } finally { m.done(); }
  });

  it("i recinti del codice col cursore nel blocco, coi comandi in fondo all'apertura", () => {
    const m = mount("Testo|\n\n```js\nlet a;\n```\n\nFine");
    try {
      expect(m.seen()).not.toContain("```");
      m.view.dispatch({ selection: { anchor: 15 } });
      expect(m.seen()[4]).toBe("```");
      const open = m.view.contentDOM.querySelectorAll(".cm-line")[2]!;
      expect(open.textContent).toMatch(/^```js/);
      expect(open.querySelector(".cm-fub-code-tools button")).not.toBeNull();
    } finally { m.done(); }
  });
});

describe("il puntatore non muove il testo", () => {
  const mouse = (target: EventTarget, type: string, detail = 1) =>
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === "mouseup" ? 0 : 1, detail }));

  it("finché il tasto è premuto i segni restano com'erano; al rilascio contano le selezioni nuove", () => {
    const m = mount("|a **ciao** b");
    try {
      mouse(m.view.contentDOM, "mousedown");
      m.view.dispatch({ selection: { anchor: 5 }, userEvent: "select.pointer" });
      expect(m.signs()).toEqual([]);
      mouse(m.view.contentDOM, "mouseup");
      m.view.dispatch({ selection: { anchor: 5 } });
      expect(m.signs()).toEqual(["**", "**"]);
    } finally { m.done(); }
  });
});

describe("i segni a vista sono testo: nessuno li rimette o li toglie", () => {
  it("un segno tagliato resta tagliato", () => {
    const { shown, hidden } = both("a **|ciao** b", (m) => m.view.dispatch({ changes: { from: 3, to: 4 }, userEvent: "delete.backward" }));
    expect(shown).toBe("a *|ciao** b");
    expect(hidden).not.toBe(shown);
  });

  it("lo spazio va dov'è il cursore: dentro il grassetto se il cursore è prima della chiusura", () => {
    expect(both("a **ciao|** b", (m) => m.type(" "))).toEqual({ shown: "a **ciao |** b", hidden: "a **ciao** | b" });
  });

  it("lo spazio non chiude un apice", () => {
    expect(both("mc^2|", (m) => m.type(" "))).toEqual({ shown: "mc^2 |", hidden: "mc^2^ |" });
  });

  it("Fine va in fondo alla riga, dopo i segni", () => {
    const end = both("|a **ciao**", (m) => { m.press("End", cursorLineEnd); });
    expect(end.shown).toBe("a **ciao**|");
    expect(both("|a [t](https://e.it)", (m) => { m.press("End", cursorLineEnd); }).shown).toBe("a [t](https://e.it)|");
  });

  it("Inizio va in testa alla riga, prima dei segni; con `mai` resta dentro il grassetto", () => {
    // Senza layout il bordo visibile lo si detta: la prima lettera a vista.
    const home = (m: ReturnType<typeof mount>, visible: number) => {
      m.view.moveToLineBoundary = () => EditorSelection.cursor(visible, 1);
      m.press("Home", (view) => { view.dispatch({ selection: view.moveToLineBoundary(view.state.selection.main, false) }); return true; });
    };
    expect(both("**uno** d|ue", (m) => home(m, 2))).toEqual({ shown: "|**uno** due", hidden: "**|uno** due" });
    expect(both("a **uno** d|ue", (m) => home(m, 0))).toEqual({ shown: "|a **uno** due", hidden: "|a **uno** due" });
  });

  it("Backspace a inizio testo toglie il pallino di una voce, e un carattere solo di un titolo", () => {
    const back = (m: ReturnType<typeof mount>) => m.press("Backspace", deleteCharBackward);
    expect(both("- |voce", back)).toEqual({ shown: "|voce", hidden: "|voce" });
    expect(both("## |Titolo", back)).toEqual({ shown: "##|Titolo", hidden: "|Titolo" });
    // Una citazione perde il suo segno intero, come in Sorgente.
    expect(both("> |citata", back).shown).toBe("|citata");
  });

  it("subito dopo `# ` Backspace toglie lo spazio, senza barre rovesciate", () => {
    const { shown, hidden } = both("|", (m) => { m.type("# "); m.press("Backspace", deleteCharBackward); });
    expect(shown).toBe("#|");
    expect(hidden).toBe("\\# |");
  });
});

describe("la coppia di Ctrl+B coi segni a vista", () => {
  it("si vede attenuata, col cursore in mezzo; Backspace toglie lei sola", () => {
    const m = mount("a | b");
    try {
      toggleBold(m.view);
      expect(m.text()).toBe("a **|** b");
      expect(m.signs().join("")).toBe("****");
      m.press("Backspace", deleteCharBackward);
      expect(m.text()).toBe("a | b");
    } finally { m.done(); }
  });

  it("su una riga vuota sono `**`, non tag, e la prima lettera sta fra i segni", () => {
    const m = mount("Sopra\n\n|");
    try {
      toggleBold(m.view);
      expect(m.text()).toBe("Sopra\n\n**|**");
      expect(m.signs().join("")).toBe("****");
      m.type("a");
      expect(m.text()).toBe("Sopra\n\n**a|**");
    } finally { m.done(); }
  });

  it("ripetuto senza scrivere, o lasciato, non resta niente nel file", () => {
    const m = mount("Sopra\n\n|");
    try {
      toggleBold(m.view);
      toggleBold(m.view);
      expect(m.text()).toBe("Sopra\n\n|");
      toggleBold(m.view);
      m.view.dispatch({ selection: { anchor: 0 } });
      expect(m.text()).toBe("|Sopra\n\n");
    } finally { m.done(); }
  });

  it("al bordo esce, e da fuori rientra: la nota non cambia", () => {
    const m = mount("a **ciao|** b");
    try {
      toggleBold(m.view);
      expect(m.text()).toBe("a **ciao**| b");
      toggleBold(m.view);
      expect(m.text()).toBe("a **ciao|** b");
      m.view.dispatch({ selection: { anchor: 2 } });
      toggleBold(m.view);
      expect(m.text()).toBe("a **|ciao** b");
    } finally { m.done(); }
  });
});

describe("i segni a vista non hanno il vestito del testo", () => {
  it("il `-` e la casella col cursore sopra sono segni larghi quanto quelli resi", () => {
    const m = mount("|- uno\n- [ ] due");
    try {
      expect(m.view.contentDOM.querySelector(".cm-fub-list-sign.cm-fub-near")?.textContent).toBe("-");
      expect(m.view.contentDOM.querySelector(".cm-fub-checkbox")).not.toBeNull();
      m.view.dispatch({ selection: { anchor: 9 } });
      expect(m.view.contentDOM.querySelector(".cm-fub-task-sign.cm-fub-near")?.textContent).toBe("[ ]");
      expect(m.view.contentDOM.querySelector(".cm-fub-list-sign")).toBeNull();
    } finally { m.done(); }
  });

  it("i `$$` di un blocco aperto sono segni, la formula no", () => {
    const m = mount("Sopra\n\n$$\nx^2|\n$$\n\nSotto");
    try {
      expect(m.signs()).toEqual(["$$", "$$"]);
    } finally { m.done(); }
  });
});

describe("la casella di un compito", () => {
  it("il clic la spunta e non le porta il cursore", () => {
    const m = mount("|Sopra\n\n- [ ] fare");
    try {
      const box = m.view.contentDOM.querySelector<HTMLInputElement>(".cm-fub-checkbox")!;
      const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, detail: 1 });
      box.dispatchEvent(press);
      expect(press.defaultPrevented).toBe(true);
      window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0 }));
      expect(box.isConnected).toBe(true);
      box.click();
      expect(m.text()).toBe("|Sopra\n\n- [x] fare");
    } finally { m.done(); }
  });
});

describe("lo spazio al bordo di un elemento scritto nel codice", () => {
  it("va dov'è il cursore: lì i segni sono testo", () => {
    const space = (spec: string) => both(spec, (m) => m.type(" ")).hidden;
    expect(space("a `==foo|==` b")).toBe("a `==foo |==` b");
    expect(space("a `==|foo==` b")).toBe("a `== |foo==` b");
    expect(space("```\n==foo|==\n```")).toBe("```\n==foo |==\n```");
    expect(space("a ==foo|== b"), "fuori dal codice esce").toBe("a ==foo== | b");
  });
});

describe("la chiusura in grigio si scrive solo scrivendo", () => {
  const right = (m: ReturnType<typeof mount>) => m.press("ArrowRight", cursorCharRight);

  it("→ su una riga con un segno aperto si muove e non cambia la nota", () => {
    for (const policy of [undefined, "mai"] as const) {
      const m = mount("5 *stelle|", policy);
      try {
        right(m);
        expect(m.view.state.doc.toString()).toBe("5 *stelle");
      } finally { m.done(); }
    }
  });

  it("→ subito dopo aver scritto, e Tab sempre, la scrivono", () => {
    expect(both("a |", (m) => { m.type("**ciao"); right(m); }).shown).toBe("a **ciao**|");
    expect(both("a **ciao|", (m) => m.press("Tab")).shown).toBe("a **ciao**|");
  });
});

describe("le frecce entrano nella sorgente di un blocco reso", () => {
  // Senza layout il movimento lo si detta: CodeMirror salta il blocco, che non
  // ha righe, e finisce sull'altra riga di testo.
  const arrow = (m: ReturnType<typeof mount>, key: "ArrowDown" | "ArrowUp") => {
    m.view.moveVertically = () => EditorSelection.cursor(key === "ArrowDown" ? m.view.state.doc.length : 0);
    m.press(key);
  };
  const FORMULA = "$$\nx^2\n$$";

  it("giù nella prima riga, su nell'ultima, oltre la riga vuota raccolta", () => {
    expect(both(`Sopra\n|\n${FORMULA}\n\nSotto`, (m) => arrow(m, "ArrowDown")))
      .toEqual({ shown: "Sopra\n\n|$$\nx^2\n$$\n\nSotto", hidden: `Sopra\n\n${FORMULA}\n\nSotto|` });
    expect(both(`Sopra\n\n${FORMULA}\n\nS|otto`, (m) => arrow(m, "ArrowUp")).shown)
      .toBe("Sopra\n\n$$\nx^2\n$|$\n\nSotto");
  });

  it("nel riquadro e nell'incorporato, e la sorgente si apre", () => {
    const m = mount("|\n\n> [!tip]+ Consiglio\n> Il corpo\n\nSotto");
    try {
      m.view.dispatch({ selection: { anchor: 1 } });
      arrow(m, "ArrowDown");
      expect(m.text()).toBe("\n\n|> [!tip]+ Consiglio\n> Il corpo\n\nSotto");
      expect(m.seen().join("\n")).toContain("[!tip]");
    } finally { m.done(); }
  });

  it("su una riga di testo la freccia è di CodeMirror", () => {
    expect(both("Sopra\n|\nSotto", (m) => arrow(m, "ArrowDown")).shown).toBe("Sopra\n\nSotto|");
  });
});
