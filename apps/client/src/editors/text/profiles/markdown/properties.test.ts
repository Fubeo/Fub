// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { EditorSelection, EditorState, type Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { propertiesDisplay, propertiesDisplayOf, type PropertiesDisplay } from "../../properties-display";
import readability from "../../../../__fixtures__/frontmatter-readability.json";
import { addProperty, clearProperties, hasAnchors, headerShowsProperties, moveProperty, propertiesExtension, propertyBlock, propertyValue, setProperty } from "./properties";

// `|` è il cursore, come in `actions.test.ts`.
function mk(spec: string, display: PropertiesDisplay = "source", readOnly = false): EditorState {
  const bar = spec.indexOf("|");
  return EditorState.create({
    doc: spec.replace("|", ""),
    selection: EditorSelection.single(bar === -1 ? 0 : bar),
    extensions: [propertiesDisplay.of(display), EditorState.readOnly.of(readOnly)],
  });
}

function show(state: EditorState): string {
  const doc = state.doc.toString();
  const head = state.selection.main.head;
  return `${doc.slice(0, head)}|${doc.slice(head)}`;
}

function run(command: typeof addProperty, spec: string): string | null {
  let state = mk(spec);
  const ok = command({ state, dispatch: (tr: Transaction) => { state = tr.state; } });
  return ok ? show(state) : null;
}

describe("le voci del frontmatter", () => {
  it("legge chiavi, liste, testi su più righe e virgolette", () => {
    const block = propertyBlock(mk([
      "---",
      "title: \"Una nota\"",
      "tags:",
      "  - uno",
      "  - 'due'",
      "aliases: [a, \"b\"]",
      "# commento",
      "note: |",
      "  prima riga",
      "  seconda",
      "\"chiave: strana\": sì",
      "vuota:",
      "---",
      "Testo",
    ].join("\n")));
    expect(block?.entries.map((entry) => [entry.key, entry.value])).toEqual([
      ["title", "Una nota"],
      ["tags", "uno, due"],
      ["aliases", "a, b"],
      ["note", "prima riga seconda"],
      ["chiave: strana", "sì"],
      ["vuota", ""],
    ]);
  });

  it("una lista a margine zero appartiene ancora alla sua chiave", () => {
    const block = propertyBlock(mk("---\ntags:\n- uno\n- due\n---\n"));
    expect(block?.entries).toHaveLength(1);
    expect(block?.entries[0]?.value).toBe("uno, due");
  });

  // La stessa fixture la legge `frontmatter_readability.rs` col modello: la
  // testata e il modello dicono «non si legge» negli stessi casi.
  it.each(readability.cases)("si legge come nel modello: $name", ({ source, readable }) => {
    const block = propertyBlock(mk(source));
    expect(block).not.toBeNull();
    expect(block!.unreadable).toBe(!readable);
  });

  it("una riga vuota dentro un testo a blocco non chiude la voce", () => {
    const block = propertyBlock(mk("---\nnote: |\n  uno\n\n  due\nstato: x\n---\n"));
    expect(block?.entries.map((entry) => [entry.key, entry.value])).toEqual([["note", "uno due"], ["stato", "x"]]);
    expect(block?.unreadable).toBe(false);
  });

  it("con due voci uguali vale l'ultima, come nel modello", () => {
    const state = mk("---\nstato: a\nstato: b\n---\n");
    expect(propertyValue(state, "stato")).toBe("b");
    const change = setProperty(state, "stato", "c")!;
    expect(state.update({ changes: change }).state.doc.toString()).toBe("---\nstato: a\nstato: c\n---\n");
  });

  it("un commento in coda non è parte del valore, e la voce non è semplice", () => {
    const block = propertyBlock(mk("---\ncover: foto.jpg # dalla gita\nicona: '⭐'\nog: &img a.png\nfoto: *img\nsolo: b\n---\n"));
    expect(block?.entries.map((entry) => [entry.key, entry.value, entry.simple])).toEqual([
      ["cover", "foto.jpg", false],
      ["icona", "⭐", true],
      ["og", "a.png", false],
      ["foto", "*img", false],
      ["solo", "b", true],
    ]);
  });

  it("una mappa, o un elenco con dentro mappe o elenchi, non è semplice: riscritta diventerebbe testo", () => {
    const simple = (value: string) => {
      const block = propertyBlock(mk(`---\nk:${value}\n---\n`))!;
      expect(block.unreadable, value).toBe(false);
      return block.entries[0]!.simple;
    };
    for (const value of [
      " {a: 1, b: 2}", " {}", " [{a: 1}, b]", " [[a, b], c]", " [[Nota]]", " [a: 1, b]", " [\"a\": 1]", " [\"a\":1]", " [&x a, b]", " [!!str 1]",
      "\n  - name: Mario", "\n  - a\n  - name: Mario", "\n  - \"a\": 1", "\n  - nome:", "\n  - - a", "\n  - - a\n  - b", "\n  -\n    - a",
    ]) expect(simple(value), value).toBe(false);
    for (const value of [
      " []", " [a, b]", " [\"a: b\", 'c: {d}', e]", " [a:b, https://x.it/a]", " [\"[[Nota]]\", \"[[Altra, nota]]\"]",
      "\n  - a\n  - b", "\n- a\n- b", "\n  - \"a: b\"\n  - 'c: d'", "\n  - https://x.it/a", "\n  - a [b] {c}", "\n  - -x", "\n  - \"[[Nota]]\"",
    ]) expect(simple(value), value).toBe(true);
  });

  it("un valore con un a capo si scrive fra virgolette, con le sequenze di YAML", () => {
    const change = setProperty(mk("---\n---\n"), "titolo", "uno\ndue\tfine")!;
    expect(change.insert).toBe("titolo: \"uno\\ndue\\tfine\"\n");
  });

  it("un testo che YAML leggerebbe come un altro tipo si scrive fra virgolette (revisione #421)", () => {
    const write = (value: string) => setProperty(mk("---\n---\n"), "a", value)!.insert;
    for (const value of ["1e3", "1E-3", ".5", "-.5", "0x1F", "0o17", "0b101", "017", "1_000", ".inf", "-.INF", ".NaN", "~", "null", "Null", "NULL",
      "true", "TRUE", "False", "yes", "YES", "No", "y", "N", "on", "OFF", "2026-03-20", "2026-03-20T10:30:45+01:00", "2026-03-20 10:30", "12:30:00"]) {
      expect(write(value), value).toBe(`a: \"${value}\"\n`);
    }
    for (const value of ["Torino", "1a", "v1.2", "x.inf", "nullo", "sì"]) expect(write(value), value).toBe(`a: ${value}\n`);
  });

  it("una data scritta come data resta nuda, perché YAML la legga data", () => {
    const write = (date: string) => setProperty(mk("---\n---\n"), "d", { date })!.insert;
    expect(write("2026-03-20")).toBe("d: 2026-03-20\n");
    expect(write("2026-03-20T10:30:45+01:00")).toBe("d: 2026-03-20T10:30:45+01:00\n");
    expect(write("non una data")).toBe("d: non una data\n");
    expect(write("")).toBe("d:\n");
  });

  describe("un elenco: le voci non toccate restano scritte com'erano", () => {
    /// Il valore dopo che le voci lette sono passate da `change`.
    const write = (value: string, change: (items: string[]) => string[], key = "tags") => {
      const state = mk(`---\n${key}: ${value}\nz: 1\n---\nx\n`.replace(": \n", ":\n"));
      const entry = propertyBlock(state)!.entries[0]!;
      const edit = setProperty(state, key, change([...entry.items ?? [entry.value]]))!;
      const text = state.update({ changes: edit }).state.doc.toString();
      return text.slice(`---\n${key}:`.length, text.indexOf("\nz: 1")).trimStart().replace(/^-/, "\n  -");
    };
    const add = (items: string[]) => [...items, "nuovo"];

    it("aggiungere una voce non cambia il tipo delle altre, in riga e una per riga", () => {
      for (const [before, after] of [
        ["[1, true, null]", "[1, true, null, nuovo]"],
        ["[a, 'b, c', \"x: y\"]", "[a, 'b, c', \"x: y\", nuovo]"],
        ["[a, 2026-01-01, ~, 007, 1.50, on]", "[a, 2026-01-01, ~, 007, 1.50, on, nuovo]"],
        ["['1', 2]", "['1', 2, nuovo]"],
        ["\n  - 1\n  - '2'\n  - a, b", "\n  - 1\n  - '2'\n  - a, b\n  - nuovo"],
        // Un valore solo che diventa un elenco.
        ["true", "[true, nuovo]"],
        ["a, b", "[\"a, b\", nuovo]"],
      ]) expect(write(before!, add), before).toBe(after);
    });

    it("una voce vuota non si vede, ma resta al suo posto", () => {
      expect(write("\n  - a\n  -\n  - b", add)).toBe("\n  - a\n  -\n  - b\n  - nuovo");
      expect(write("[\"\", a]", add)).toBe("[\"\", a, nuovo]");
      expect(write("\n  - a\n  -\n  - b", (items) => items.filter((item) => item !== "a"))).toBe("\n  -\n  - b");
    });

    it("un valore solo e vuoto non è una voce", () => {
      for (const empty of ["\"\"", "''", ""]) expect(write(empty, () => ["nuovo"]), empty).toBe("[nuovo]");
    });

    it("tolta per posto, di due voci che si leggono uguali va via quella", () => {
      const state = mk("---\ntags: ['1', 1, a]\n---\nx\n");
      for (const [without, after] of [[0, "[1, a]"], [1, "['1', a]"], [2, "['1', 1]"], [9, "['1', 1, a]"]] as const) {
        expect(setProperty(state, "tags", { without })!.insert).toBe(`tags: ${after}`);
      }
    });

    it("togliere o spostare una voce lascia le altre com'erano; la virgola in fondo non è una voce", () => {
      expect(write("[1, true, null]", (items) => items.filter((item) => item !== "true"))).toBe("[1, null]");
      expect(write("[1, true]", (items) => items.reverse())).toBe("[true, 1]");
      expect(write("[1, 1, a]", (items) => items.slice(1))).toBe("[1, a]");
      expect(write("[1, a, ]", add)).toBe("[1, a, nuovo]");
      expect(write("[]", add)).toBe("[nuovo]");
      expect(write("[1]", () => ["1", "2"])).toBe("[1, \"2\"]");
    });
  });

  it("le ancore e gli alias del frontmatter si riconoscono", () => {
    const has = (doc: string) => hasAnchors(mk(doc), propertyBlock(mk(doc))!);
    expect(has("---\nbase: &b x\naltro: *b\n---\n")).toBe(true);
    expect(has("---\nl:\n  - &a uno\n---\n")).toBe(true);
    expect(has("---\nl: [*a, b]\n---\n")).toBe(true);
    expect(has("---\nt: a & b\nu: 2 * 3\nv: \"&x\"\n---\n")).toBe(false);
  });

  it("senza frontmatter non c'è niente", () => {
    expect(propertyBlock(mk("# Titolo\n\n---\n"))).toBeNull();
  });

  it("l'impostazione accetta solo i tre modi, e il default è quello dell'host, le righe", () => {
    expect(propertiesDisplayOf("visible")).toBe("visible");
    expect(propertiesDisplayOf("hidden")).toBe("hidden");
    expect(propertiesDisplayOf("source")).toBe("source");
    expect(propertiesDisplayOf("tabella")).toBe("visible");
    expect(propertiesDisplayOf(undefined)).toBe("visible");
  });
});

describe("aggiungere una proprietà", () => {
  it("apre una riga prima della chiusura", () => {
    expect(run(addProperty, "---\ntitle: x\n---\nTesto|")).toBe("---\ntitle: x\n|\n---\nTesto");
    expect(run(clearProperties, "---\ntitle: x\ntags: [a]\n---\nTesto|")).toBe("|Testo");
    expect(run(clearProperties, "Testo|")).toBeNull();
  });

  it("riusa una riga vuota già pronta", () => {
    expect(run(addProperty, "---\ntitle: x\n\n---\nTesto|")).toBe("---\ntitle: x\n|\n---\nTesto");
  });

  it("senza frontmatter lo crea in cima", () => {
    expect(run(addProperty, "Testo|")).toBe("---\n|\n---\nTesto");
  });

  it("in sola lettura non scrive", () => {
    const state = mk("Testo|", "source", true);
    expect(addProperty({ state, dispatch: () => { throw new Error("scritto"); } })).toBe(false);
  });
});

describe("riordinare le proprietà", () => {
  const doc = "---\na: 1\ntags:\n  - x\n  - y\nb: 2\n---\nTesto";

  it("sposta la voce intera, con le righe rientrate", () => {
    expect(run(moveProperty(1), doc.replace("a: 1", "a|: 1"))).toBe("---\ntags:\n  - x\n  - y\na|: 1\nb: 2\n---\nTesto");
    expect(run(moveProperty(-1), doc.replace("b: 2", "b: |2"))).toBe("---\na: 1\nb: |2\ntags:\n  - x\n  - y\n---\nTesto");
    expect(run(moveProperty(-1), doc.replace("tags:", "ta|gs:"))).toBe("---\nta|gs:\n  - x\n  - y\na: 1\nb: 2\n---\nTesto");
  });

  it("ai bordi trattiene il tasto, così la chiave non esce dal frontmatter", () => {
    expect(run(moveProperty(-1), doc.replace("a: 1", "|a: 1"))).toBe(doc.replace("a: 1", "|a: 1"));
    expect(run(moveProperty(1), doc.replace("b: 2", "b: 2|"))).toBe(doc.replace("b: 2", "b: 2|"));
  });

  it("fuori da una riga di chiave lascia fare ad Alt-↑/↓ delle righe", () => {
    expect(run(moveProperty(-1), doc.replace("  - y", "  - |y"))).toBeNull();
    expect(run(moveProperty(-1), doc.replace("Testo", "Te|sto"))).toBeNull();
  });
});

describe("il frontmatter in Live", () => {
  const doc = "---\ntitle: Nota\ntags: [a, b]\n---\nTesto";

  function mount(display: PropertiesDisplay, head: number, text = doc): EditorView {
    const parent = document.createElement("div");
    document.body.append(parent);
    return new EditorView({
      parent,
      state: EditorState.create({
        doc: text,
        selection: EditorSelection.single(head),
        extensions: [propertiesDisplay.of(display), propertiesExtension()],
      }),
    });
  }

  it("visibile è una tabella di proprietà, e lo YAML non si vede", () => {
    const view = mount("visible", doc.length);
    const widget = view.dom.querySelector(".cm-fub-properties-visible");
    expect(widget?.getAttribute("role")).toBe("group");
    expect([...widget!.querySelectorAll("dt")].map((node) => node.textContent)).toEqual(["title", "tags"]);
    expect([...widget!.querySelectorAll("dd")].map((node) => node.textContent)).toEqual(["Nota", "a, b"]);
    expect(view.contentDOM.textContent).not.toContain("title: Nota");
    view.destroy();
  });

  it("nascoste sono una riga sola col conto", () => {
    const view = mount("hidden", doc.length);
    expect(view.dom.querySelector(".cm-fub-properties-hidden")?.textContent).toContain("2");
    view.destroy();
  });

  it("YAML, o col cursore dentro, resta il testo", () => {
    const source = mount("source", doc.length);
    expect(source.dom.querySelector(".cm-fub-properties")).toBeNull();
    source.destroy();
    const inside = mount("visible", 6);
    expect(inside.dom.querySelector(".cm-fub-properties")).toBeNull();
    expect(inside.contentDOM.textContent).toContain("title: Nota");
    inside.destroy();
  });

  it("un click su una riga apre lo YAML su quella proprietà", () => {
    const view = mount("visible", doc.length);
    const row = view.dom.querySelectorAll<HTMLElement>(".cm-fub-properties-row")[1]!;
    row.querySelector("dd")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
    expect(view.state.doc.lineAt(view.state.selection.main.head).text).toBe("tags: [a, b]");
    expect(view.dom.querySelector(".cm-fub-properties")).toBeNull();
    view.destroy();
  });

  it("la chiusura non si attacca alla voce: l'a capo prima di `---` resta", () => {
    const view = mount("visible", doc.length);
    const closing = doc.indexOf("---", 4);
    // Canc in fondo alla voce, o un incolla che finisce sulla chiusura da metà riga.
    view.dispatch({ changes: { from: closing - 1, to: closing }, userEvent: "delete.forward" });
    view.dispatch({ changes: { from: closing - 3, to: closing, insert: "c]" }, userEvent: "input.paste" });
    expect(view.state.doc.toString()).toBe(doc);
    // Da un inizio di riga fino alla chiusura sì: la riga se ne va intera.
    const line = doc.indexOf("tags:");
    view.dispatch({ changes: { from: line, to: closing, insert: "tags: [c]\n" }, userEvent: "input.paste" });
    expect(view.state.doc.toString()).toBe("---\ntitle: Nota\ntags: [c]\n---\nTesto");
    view.destroy();
  });

  it("«Togli tutte» toglie anche il frontmatter coperto", () => {
    const view = mount("visible", doc.length);
    expect(view.dom.querySelector(".cm-fub-properties")).not.toBeNull();
    expect(clearProperties(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("Testo");
    view.destroy();
  });

  it("un blocco `---` che non si legge resta testo, non «Nessuna proprietà»", () => {
    for (const [text, seen] of [["---\nsolo testo\n---\nCorpo", "solo testo"], ["---\nsenza due punti\nstato: aperto\n---\nCorpo", "senza due punti"]] as const) {
      for (const display of ["visible", "hidden"] as const) {
        const view = mount(display, text.length, text);
        expect(view.dom.querySelector(".cm-fub-properties")).toBeNull();
        expect(view.contentDOM.textContent).toContain(seen);
        view.destroy();
      }
    }
    const empty = mount("visible", 9, "---\n\n---\nCorpo");
    expect(empty.dom.querySelector(".cm-fub-properties-empty")).not.toBeNull();
    empty.destroy();
  });

  it("ciò che si scrive prima del widget scende sotto il frontmatter", () => {
    const view = mount("visible", 0);
    expect(view.dom.querySelector(".cm-fub-properties")).not.toBeNull();
    view.dispatch({ changes: { from: 0, insert: "Ciao" }, selection: { anchor: 4 }, userEvent: "input.type" });
    expect(view.state.doc.toString()).toBe("---\ntitle: Nota\ntags: [a, b]\n---\nCiaoTesto");
    expect(view.state.selection.main.head).toBe(doc.indexOf("Testo") + 4);
    view.dispatch({ changes: { from: 0, to: 1 }, userEvent: "delete.forward" });
    expect(view.state.doc.toString().startsWith("---\n")).toBe(true);
    view.destroy();
  });
});

describe("più cursori col primo davanti al frontmatter", () => {
  it("ogni cursore scrive il suo testo, e la testata resta la prima riga", () => {
    const doc = "---\ntitle: Nota\n---\nTesto";
    const state = EditorState.create({
      doc,
      selection: EditorSelection.create([EditorSelection.cursor(0), EditorSelection.cursor(doc.length)], 1),
      extensions: [EditorState.allowMultipleSelections.of(true), propertiesDisplay.of("visible"), propertiesExtension()],
    });
    const next = state.update(state.replaceSelection("X"), { userEvent: "input.type" }).state;
    expect(next.doc.toString()).toBe("---\ntitle: Nota\n---\nXTestoX");
    const head = next.doc.toString().indexOf("XTesto") + 1;
    expect(next.selection.ranges.map((range) => range.head)).toEqual([head, next.doc.length]);
  });
});

describe("svuotare le proprietà", () => {
  const doc = "---\ntitle: x\n---\nTesto lungo\n";

  function stateOf(
    text: string,
    mode: PropertiesDisplay,
    header: boolean,
    cursor: number,
    readOnly = false,
  ): EditorState {
    return EditorState.create({
      doc: text,
      selection: EditorSelection.single(cursor),
      extensions: [
        propertiesDisplay.of(mode),
        headerShowsProperties.of(header),
        propertiesExtension(),
        EditorState.readOnly.of(readOnly),
      ],
    });
  }

  it("toglie il frontmatter in ogni modo, con o senza testata e dovunque stia il cursore", () => {
    for (const mode of ["visible", "hidden", "source"] as const) {
      for (const header of [false, true]) {
        for (const cursor of [0, 8, 24]) {
          let state = stateOf(doc, mode, header, cursor);
          const ok = clearProperties({ state, dispatch: (tr) => { state = tr.state; } });
          const label = `${mode} header=${header} cursor=${cursor}`;
          expect(ok, label).toBe(true);
          expect(state.doc.toString(), label).toBe("Testo lungo\n");
        }
      }
    }
  });

  it("toglie un frontmatter senza a capo dopo la chiusura e lascia il documento vuoto", () => {
    let state = stateOf("---\ntitle: x\n---", "visible", false, 0);
    const ok = clearProperties({ state, dispatch: (tr) => { state = tr.state; } });
    expect(ok).toBe(true);
    expect(state.doc.toString()).toBe("");
  });

  it("senza l'annotazione del comando la protezione ferma ancora la cancellazione dell'intero blocco", () => {
    const state = stateOf(doc, "visible", false, 24);
    const next = state.update({ changes: { from: 0, to: 17 }, userEvent: "delete" }).state;
    expect(next.doc.toString()).toBe(doc);
  });

  it("in sola lettura restituisce false e lascia il documento intatto", () => {
    let state = stateOf(doc, "visible", false, 24, true);
    const ok = clearProperties({ state, dispatch: (tr) => { state = tr.state; } });
    expect(ok).toBe(false);
    expect(state.doc.toString()).toBe(doc);
  });
});

describe("togliere l'ultima proprietà", () => {
  const without = (doc: string): string => {
    const state = EditorState.create({ doc });
    const change = setProperty(state, "a", null);
    return change ? state.update({ changes: change }).state.doc.toString() : doc;
  };

  it("toglie anche le due righe ---", () => {
    expect(without("---\na: 1\n---\n# Testo\n")).toBe("# Testo\n");
    expect(without("---\na:\n  - x\n  - y\n\n---")).toBe("");
    expect(without("\ufeff---\na: 1\n---\nTesto")).toBe("\ufeffTesto");
  });

  it("le lascia se il blocco ha altro, o se il testo diventerebbe un frontmatter", () => {
    expect(without("---\na: 1\nb: 2\n---\nTesto")).toBe("---\nb: 2\n---\nTesto");
    expect(without("---\n# nota\na: 1\n---\nTesto")).toBe("---\n# nota\n---\nTesto");
    expect(without("---\na: 1\n---\n---\nb: 2\n---\n")).toBe("---\n---\n---\nb: 2\n---\n");
  });
});
