// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { EditorState, Prec } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { cursorCharLeft, cursorCharRight, undo } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { syntaxTreeAvailable } from "@codemirror/language";
import { markdownGrammar } from "./grammar";
import { createTextEngine } from "../../engine";
import { livePreview, pageIconsChanged } from "./livepreview";
import { liveReveal, type RevealPolicy } from "../../live-reveal";
import { closeContextMenu } from "../../../../ui/menu";
import { loadLazyParts } from "../../../../ui/lazy-part";
import { parsedView } from "./test-support";

// I pezzi che arrivano con un `import()` (`ui/lazy-part.ts`) qui ci sono già,
// come dopo il riscaldamento: i gesti si guardano col loro codice.
beforeAll(loadLazyParts);

// I diagrammi del test non passano da Mermaid: basta un'immagine qualsiasi.
vi.mock("mermaid", () => ({
  default: {
    initialize() {},
    render: async () => ({ svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>' }),
  },
}));

const source = "Titolo\n\n- [ ] Fare";

function editor(readOnly = false, text = source) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const engine = createTextEngine(parent, {
    onChange() {},
    onSelectionChange() {},
    extensions: () => [
      markdown({ base: markdownGrammar }),
      livePreview({ openWikilink() {}, searchTag() {} }),
      EditorState.readOnly.of(readOnly),
    ],
  });
  engine.setDoc(text);
  return {
    engine,
    checkbox: () => parent.querySelector<HTMLInputElement>('input[type="checkbox"]')!,
    destroy() { engine.destroy(); parent.remove(); },
  };
}

function click(box: HTMLInputElement) {
  box.click();
}

describe("checkbox Live Preview", () => {
  it("in sola lettura non cambia né il testo né lo stato visibile", () => {
    const mounted = editor(true);
    try {
      click(mounted.checkbox());
      expect(mounted.engine.getDoc()).toBe(source);
      expect(mounted.checkbox().checked).toBe(false);
    } finally {
      mounted.destroy();
    }
  });

  it("una casella con un'emoji per segno si spunta", () => {
    const mounted = editor(false, "Titolo\n\n- [🔥] Fare");
    try {
      click(mounted.checkbox());
      expect(mounted.engine.getDoc()).toBe("Titolo\n\n- [x] Fare");
    } finally {
      mounted.destroy();
    }
  });

  it("il click aggiorna il documento una volta e partecipa a undo e redo", () => {
    const mounted = editor();
    try {
      click(mounted.checkbox());
      expect(mounted.engine.getDoc()).toBe("Titolo\n\n- [x] Fare");
      expect(mounted.checkbox().checked).toBe(true);
      mounted.engine.undo();
      expect(mounted.engine.getDoc()).toBe(source);
      expect(mounted.checkbox().checked).toBe(false);
      mounted.engine.redo();
      expect(mounted.engine.getDoc()).toBe("Titolo\n\n- [x] Fare");
      expect(mounted.checkbox().checked).toBe(true);
    } finally {
      mounted.destroy();
    }
  });
});

describe("Live ibrida: testo nativo, widget solo non testuali", () => {
  function editorWith(source: string, policy: RevealPolicy = "elemento") {
    const parent = document.createElement("div");
    document.body.append(parent);
    const engine = createTextEngine(parent, {
      onChange() {},
      onSelectionChange() {},
      extensions: () => [
        markdown({ base: markdownGrammar }),
        livePreview({ openWikilink() {}, searchTag() {} }),
        Prec.highest(liveReveal.of(policy)),
      ],
    });
    engine.setDoc(source);
    parsedView(parent);
    return { parent, engine, cleanup: () => { engine.destroy(); parent.remove(); } };
  }
  it("con «mai» un paragrafo di sole immagini resta testo, con l'immagine figura in riga (D8, K10)", () => {
    const { parent, engine, cleanup } = editorWith("Testo sopra\n\n![Schema](schema.png)\n\nTesto sotto ![a](b.png)\n", "mai");
    try {
      expect(parent.querySelectorAll(".cm-markdown-block").length).toBe(0);
      expect(parent.querySelector(".cm-fub-image figure figcaption")?.textContent).toBe("Schema");
      engine.revealByteOffset("Testo sopra\n\n![".length);
      expect(parent.querySelectorAll(".cm-fub-image").length).toBe(2);
    } finally {
      cleanup();
    }
  });

  it("con «riga» un paragrafo di sole immagini è reso fuori dal cursore, sorgente col cursore dentro", () => {
    const { parent, engine, cleanup } = editorWith("Testo sopra\n\n![Schema](schema.png)\n\nTesto sotto ![a](b.png)\n", "riga");
    try {
      // Il cursore sta in cima (setDoc): l'immagine sola diventa un blocco,
      // quella in mezzo alla prosa resta testo.
      expect(parent.querySelectorAll(".cm-markdown-block").length).toBe(1);
      engine.revealByteOffset("Testo sopra\n\n![".length);
      expect(parent.querySelectorAll(".cm-content > .cm-markdown-block").length).toBe(0);
      expect(parent.querySelector(".cm-content")!.textContent).toContain("![Schema](schema.png)");
      // L'immagine resta sotto la sua sorgente.
      expect(parent.querySelectorAll(".cm-fub-below > .cm-markdown-block").length).toBe(1);
    } finally {
      cleanup();
    }
  });

  it("il trascinamento da un blocco reso lascia il documento al rilascio e alla chiusura", () => {
    const added = vi.spyOn(document, "addEventListener");
    const removed = vi.spyOn(document, "removeEventListener");
    const listeners = (spy: typeof added, type: string) =>
      spy.mock.calls.filter(([name]) => name === type).map(([, listener]) => listener);
    const press = (parent: HTMLElement) => parent.querySelector<HTMLElement>(".cm-markdown-block")!
      .dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
    const { parent, engine, cleanup } = editorWith("Testo sopra\n\n![Schema](schema.png)\n\nTesto sotto\n", "riga");
    try {
      press(parent);
      expect(listeners(added, "mousemove")).toHaveLength(1);
      document.dispatchEvent(new MouseEvent("mouseup"));
      expect(listeners(removed, "mousemove")).toEqual(listeners(added, "mousemove"));
      expect(listeners(removed, "mouseup")).toEqual(listeners(added, "mouseup"));

      // Un trascinamento ancora aperto quando l'editor si chiude (il clic ha
      // portato il cursore nel blocco: lo si riporta in cima perché torni reso).
      engine.revealByteOffset(0);
      press(parent);
      expect(listeners(added, "mousemove")).toHaveLength(2);
      engine.destroy();
      expect(listeners(removed, "mousemove")).toEqual(listeners(added, "mousemove"));
      expect(listeners(removed, "mouseup")).toEqual(listeners(added, "mouseup"));
    } finally {
      added.mockRestore();
      removed.mockRestore();
      cleanup();
    }
  });

  it("il cursore che entra, gira ed esce da un blocco reso lo segue ogni volta", () => {
    const { parent, engine, cleanup } = editorWith("Testo sopra\n\n![Schema](schema.png)\n\nTesto sotto\n", "riga");
    const blocks = () => parent.querySelectorAll(".cm-content > .cm-markdown-block").length;
    try {
      expect(blocks()).toBe(1);
      // Una selezione che non tocca il blocco non cambia niente.
      engine.revealByteOffset("Testo".length);
      expect(blocks()).toBe(1);
      engine.revealByteOffset("Testo sopra\n\n![".length);
      expect(blocks()).toBe(0);
      engine.revealByteOffset("Testo sopra\n\n![Schema](schema.png)\n\nTesto".length);
      expect(blocks()).toBe(1);
      engine.revealByteOffset("Testo sopra\n\n![Sc".length);
      expect(blocks()).toBe(0);
    } finally {
      cleanup();
    }
  });

  it("titoli, elenchi e codice restano testo: nessun widget di blocco", () => {
    const { parent, cleanup } = editorWith("Titolo uno\n\n- uno\n- due\n\n```bash\necho uno\n```\n");
    try {
      expect(parent.querySelectorAll(".cm-markdown-block").length).toBe(0);
      expect(parent.querySelectorAll(".cm-line").length).toBeGreaterThan(3);
    } finally {
      cleanup();
    }
  });
});

describe("wikilink in Live", () => {
  it("porta il bersaglio nel contratto della Lettura, letto con la grammatica del profilo", () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const engine = createTextEngine(parent, {
      onChange() {},
      onSelectionChange() {},
      extensions: () => [
        markdown({ base: markdownGrammar }),
        livePreview({ openWikilink() {}, searchTag() {} }),
      ],
    });
    try {
      engine.setDoc("Primo\n\nVai a [[Nota#Sez^b1|la nota]] e [[Altra]]");
      const links = [...parent.querySelectorAll<HTMLElement>(".cm-fub-wikilink")];
      expect(links.map((link) => [
        link.dataset.wikilinkPage,
        link.dataset.wikilinkHeading,
        link.dataset.wikilinkBlock,
      ])).toEqual([["Nota", "Sez", "b1"], ["Altra", undefined, undefined]]);
    } finally {
      engine.destroy();
      parent.remove();
    }
  });

  it("una figura del set accanto al wikilink è una maschera, un `fub:` sconosciuto niente (Scrittoio 2)", () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const icons = new Map([["Libri", "fub:book"], ["Futuro", "fub:astronave"]]);
    const engine = createTextEngine(parent, {
      onChange() {},
      onSelectionChange() {},
      extensions: () => [
        markdown({ base: markdownGrammar }),
        livePreview({ openWikilink() {}, searchTag() {}, pageIcon: (page) => icons.get(page) ?? null }),
      ],
    });
    try {
      engine.setDoc("Primo\n\nVai a [[Libri]] e [[Futuro]]");
      const links = [...parent.querySelectorAll<HTMLElement>(".cm-fub-wikilink")];
      expect(links.map((link) => [link.dataset.pageFigure, link.dataset.pageIcon])).toEqual([
        ["book", undefined],
        [undefined, undefined],
      ]);
      // La figura non è testo: né nel documento né nel link.
      expect(links[0]!.textContent).toBe("Libri");
      expect(engine.getDoc()).toBe("Primo\n\nVai a [[Libri]] e [[Futuro]]");
    } finally {
      engine.destroy();
      parent.remove();
    }
  });

  it("porta l'icona della pagina nominata, e la cambia quando le icone cambiano (K9)", () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const icons = new Map([["Nota", "🌱"]]);
    const engine = createTextEngine(parent, {
      onChange() {},
      onSelectionChange() {},
      extensions: () => [
        markdown({ base: markdownGrammar }),
        livePreview({ openWikilink() {}, searchTag() {}, pageIcon: (page) => icons.get(page) ?? null }),
      ],
    });
    const marks = () => [...parent.querySelectorAll<HTMLElement>(".cm-fub-wikilink")].map((link) => link.dataset.pageIcon);
    try {
      engine.setDoc("Primo\n\nVai a [[Nota|la nota]], [[Altra]] e [[#Sez]]");
      expect(marks()).toEqual(["🌱", undefined, undefined]);
      icons.set("Altra", "📦");
      engine.runViewCommand((view) => {
        view.dispatch({ effects: pageIconsChanged.of(null) });
        return true;
      });
      expect(marks()).toEqual(["🌱", "📦", undefined]);
      // L'icona non è testo: il documento resta quello scritto.
      expect(engine.getDoc()).toBe("Primo\n\nVai a [[Nota|la nota]], [[Altra]] e [[#Sez]]");
    } finally {
      engine.destroy();
      parent.remove();
    }
  });

  it("mostra come pastiglia il link a una persona, e la rifà quando la cartella cambia (K5)", () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    let folder = "Persone";
    const engine = createTextEngine(parent, {
      onChange() {},
      onSelectionChange() {},
      extensions: () => [
        markdown({ base: markdownGrammar }),
        livePreview({ openWikilink() {}, searchTag() {}, isPerson: (page) => page.startsWith(`${folder}/`) }),
      ],
    });
    const people = () => [...parent.querySelectorAll<HTMLElement>(".cm-fub-wikilink")].map((link) => link.classList.contains("cm-fub-person"));
    try {
      engine.setDoc("Primo\n\nCon [[Persone/Anna|Anna]] e [[Gente/Lia|Lia]]");
      expect(people()).toEqual([true, false]);
      folder = "Gente";
      engine.runViewCommand((view) => {
        view.dispatch({ effects: pageIconsChanged.of(null) });
        return true;
      });
      expect(people()).toEqual([false, true]);
    } finally {
      engine.destroy();
      parent.remove();
    }
  });

  it("segna a tratti il link a una nota che non c'è, non quello che si scrive (UX-016)", () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const absent = new Set(["Inesistente"]);
    const asked: string[] = [];
    const engine = createTextEngine(parent, {
      onChange() {},
      onSelectionChange() {},
      extensions: () => [
        markdown({ base: markdownGrammar }),
        livePreview({ openWikilink() {}, searchTag() {}, missing: (page) => (asked.push(page), absent.has(page)) }),
      ],
    });
    const marks = () => [...parent.querySelectorAll<HTMLElement>(".cm-fub-wikilink")]
      .map((link) => [link.textContent, link.dataset.wikilinkMissing]);
    try {
      const doc = "Primo\n\nVai a [[Nota B]] e [[Inesistente]]\n\n[[Nuo";
      engine.setDoc(doc);
      expect(marks()).toEqual([
        ["Nota B", undefined],
        ["Inesistente", ""],
      ]);
      absent.delete("Inesistente");
      engine.runViewCommand((view) => {
        view.dispatch({ effects: pageIconsChanged.of(null) });
        return true;
      });
      expect(marks().map(([, missing]) => missing)).toEqual([undefined, undefined]);
      // Col cursore dentro il link la sorgente è in vista: si sta scrivendo, e
      // ogni lettera sarebbe una domanda all'indice.
      asked.length = 0;
      engine.runViewCommand((view) => {
        view.dispatch({ changes: { from: doc.length, insert: "va]]" }, selection: { anchor: doc.length + 2 } });
        return true;
      });
      expect(asked).not.toContain("Nuova");
      expect(engine.getDoc()).toBe(`${doc}va]]`);
    } finally {
      engine.destroy();
      parent.remove();
    }
  });

  it("dà al testo colorato le classi del tag e nasconde i tag (K1)", () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const engine = createTextEngine(parent, {
      onChange() {},
      onSelectionChange() {},
      extensions: () => [markdown({ base: markdownGrammar }), livePreview({ openWikilink() {}, searchTag() {} })],
    });
    try {
      engine.setDoc('Primo\n\nUn <span class="fub-color-red">rosso</span> e <mark class="fub-bg-blue fub-color-gray">blu</mark> e <span class="altro">x</span>');
      parsedView(parent);
      const red = parent.querySelector<HTMLElement>("span.fub-color-red");
      expect(red?.textContent).toBe("rosso");
      const blue = parent.querySelector<HTMLElement>("mark.fub-bg-blue");
      expect(blue?.classList.contains("fub-color-gray")).toBe(true);
      expect(blue?.textContent).toBe("blu");
      expect(parent.querySelector(".altro")).toBeNull();
      expect(parent.querySelector(".cm-content")?.textContent).not.toContain("fub-color-red");
    } finally {
      engine.destroy();
      parent.remove();
    }
  });
});

describe("tabelle in Live", () => {
  const table = "Testo\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n";
  function editorWith(doc: string) {
    const parent = document.createElement("div");
    document.body.append(parent);
    const engine = createTextEngine(parent, {
      onChange() {},
      onSelectionChange() {},
      extensions: () => [
        markdown({ base: markdownGrammar }),
        livePreview({ openWikilink() {}, searchTag() {} }),
      ],
    });
    engine.setDoc(doc);
    const cell = (row: number, col: number) =>
      parent.querySelector<HTMLElement>(`.tb-grid [data-row="${row}"][data-col="${col}"]`)!;
    return { parent, engine, cell, cleanup: () => { engine.destroy(); parent.remove(); } };
  }

  it("un link in una cella segue la regola del clic: Mod segue editor.link-click, Alt sbircia", () => {
    for (const rule of ["apri", "sbircia"] as const) {
      const parent = document.createElement("div");
      document.body.append(parent);
      const openWikilink = vi.fn();
      const openPath = vi.fn();
      const peekLink = vi.fn();
      const engine = createTextEngine(parent, {
        onChange() {},
        onSelectionChange() {},
        extensions: () => [
          markdown({ base: markdownGrammar }),
          livePreview({ openWikilink, openPath, peekLink, linkClick: () => rule, searchTag() {} }),
        ],
      });
      try {
        engine.setDoc("Testo\n\n| a | b |\n| --- | --- |\n| [[Nota]] | [testo](Carte/B.md) |\n");
        const at = (selector: string) => parent.querySelector<HTMLElement>(`.tb-grid ${selector}`)!;
        const down = (target: HTMLElement, init: MouseEventInit) =>
          target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, ...init }));
        down(at("[data-wikilink-page]"), { altKey: true });
        expect(peekLink).toHaveBeenLastCalledWith({ kind: "wiki", page: "Nota", heading: null, block: null });
        down(at("[data-wikilink-page]"), { ctrlKey: true });
        if (rule === "apri") expect(openWikilink).toHaveBeenLastCalledWith("Nota", null, null);
        else expect(peekLink).toHaveBeenCalledTimes(2);
        down(at("a.internal-path"), { altKey: true });
        expect(peekLink).toHaveBeenLastCalledWith({ kind: "path", path: "Carte/B.md" });
      } finally {
        engine.destroy();
        parent.remove();
      }
    }
  });

  it("sono griglie anche col cursore dentro, e non tornano sorgente", () => {
    const { parent, engine, cell, cleanup } = editorWith(table);
    try {
      expect(parent.querySelectorAll(".tb-frame").length).toBe(1);
      expect(cell(1, 1).textContent).toBe("2");
      engine.revealByteOffset("Testo\n\n| a | b |\n| --- | --- |\n| ".length);
      expect(parent.querySelectorAll(".tb-frame").length).toBe(1);
      expect(parent.querySelectorAll(".cm-markdown-block").length).toBe(0);
    } finally {
      cleanup();
    }
  });

  it("una battuta o una freccia nel testo non cerca le griglie nel DOM", async () => {
    const { parent, engine, cleanup } = editorWith(`${table}\nAltro testo`);
    try {
      const content = parent.querySelector<HTMLElement>(".cm-content")!;
      const view = EditorView.findFromDOM(parent)!;
      view.focus();
      expect(view.hasFocus).toBe(true);
      const search = vi.spyOn(content, "querySelectorAll");
      const end = engine.getDoc().length;
      view.dispatch({ selection: { anchor: end } });
      view.dispatch({ changes: { from: end, insert: "x" }, selection: { anchor: end + 1 } });
      expect(search.mock.calls.filter(([selector]) => String(selector).includes("tb-frame"))).toEqual([]);
      // E una selezione portata dentro la tabella vi entra ancora.
      view.dispatch({ selection: { anchor: "Testo\n\n| a | b |\n| --- | --- |\n| ".length } });
      await Promise.resolve();
      expect(parent.querySelector(".tb-grid")!.contains(document.activeElement)).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("scrivere in una cella cambia soltanto quella cella, e annulla la riporta", () => {
    const { parent, engine, cell, cleanup } = editorWith(table);
    try {
      const grid = parent.querySelector<HTMLElement>(".tb-grid")!;
      cell(1, 0).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
      grid.dispatchEvent(new KeyboardEvent("keydown", { key: "u", bubbles: true, cancelable: true }));
      const input = cell(1, 0).querySelector("input")!;
      input.value = "uno";
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      expect(engine.getDoc()).toBe("Testo\n\n| a | b |\n| --- | --- |\n| uno | 2 |\n");
      expect(cell(1, 0).textContent).toBe("uno");
      engine.undo();
      expect(engine.getDoc()).toBe(table);
      expect(cell(1, 0).textContent).toBe("1");
    } finally {
      cleanup();
    }
  });

  it("una riga aggiunta dalla griglia riscrive la tabella incolonnata", () => {
    const { parent, engine, cleanup } = editorWith("|a|b|\n|---|---|\n|1|2|\n\nFine");
    try {
      const add = parent.querySelector<HTMLButtonElement>('.tb-add[data-add="row"]')!;
      add.click();
      expect(engine.getDoc()).toBe("| a   | b   |\n| --- | --- |\n| 1   | 2   |\n|     |     |\n\nFine");
      expect(parent.querySelectorAll(".tb-grid tbody tr").length).toBe(3);
    } finally {
      cleanup();
    }
  });

  // In una nota tutta CRLF la griglia scrive come in LF, con gli a capo
  // della nota (#394): prima non trovava più la sua sorgente, e una riga
  // aggiunta entrava con un "\n" nudo.
  it("in una nota CRLF scrive celle e righe come in LF, e il file resta CRLF", () => {
    for (const nl of ["\n", "\r\n"]) {
      const cr = (text: string) => text.replace(/\n/g, nl);
      const typed = editorWith(cr(table));
      try {
        const grid = typed.parent.querySelector<HTMLElement>(".tb-grid")!;
        typed.cell(1, 0).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
        grid.dispatchEvent(new KeyboardEvent("keydown", { key: "u", bubbles: true, cancelable: true }));
        const input = typed.cell(1, 0).querySelector("input")!;
        input.value = "uno";
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
        expect(typed.engine.getDoc()).toBe(cr("Testo\n\n| a | b |\n| --- | --- |\n| uno | 2 |\n"));
      } finally {
        typed.cleanup();
      }
      const added = editorWith(cr("|a|b|\n|---|---|\n|1|2|\n\nFine"));
      try {
        added.parent.querySelector<HTMLButtonElement>('.tb-add[data-add="row"]')!.click();
        expect(added.engine.getDoc()).toBe(cr("| a   | b   |\n| --- | --- |\n| 1   | 2   |\n|     |     |\n\nFine"));
        expect(added.parent.querySelectorAll(".tb-grid tbody tr").length).toBe(3);
      } finally {
        added.cleanup();
      }
    }
  });

  it("in una nota CRLF uscire da una tabella in cima o in fondo aggiunge una riga vera", () => {
    for (const nl of ["\n", "\r\n"]) {
      const cr = (text: string) => text.replace(/\n/g, nl);
      const { parent, engine, cleanup } = editorWith(cr("| a | b |\n| --- | --- |\n| 1 | 2 |"));
      try {
        const key = (name: string) => parent.querySelector<HTMLElement>(".tb-grid")!
          .dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
        const view = EditorView.findFromDOM(parent.querySelector(".cm-editor")!)!;
        parent.querySelector<HTMLElement>('.tb-grid [data-row="0"][data-col="0"]')!
          .dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
        key("ArrowUp");
        expect(engine.getDoc()).toBe(cr("\n| a | b |\n| --- | --- |\n| 1 | 2 |"));
        expect(view.state.selection.main.head).toBe(0);
        parent.querySelector<HTMLElement>('.tb-grid [data-row="1"][data-col="0"]')!
          .dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
        key("ArrowDown");
        expect(engine.getDoc()).toBe(cr("\n| a | b |\n| --- | --- |\n| 1 | 2 |\n"));
        expect(view.state.selection.main.head).toBe(view.state.doc.length);
      } finally {
        cleanup();
      }
    }
  });
});

describe("un blocco reso spostato da una modifica sopra", () => {
  it("tiene il suo DOM e rimette le coordinate al posto nuovo", () => {
    // Ripiegabile: un riquadro di sole righe di testo non è un blocco reso.
    const note = "Testo\n\n> [!note]+ Titolo\n> corpo\n\nFine";
    const parent = document.createElement("div");
    document.body.append(parent);
    const engine = createTextEngine(parent, {
      onChange() {},
      onSelectionChange() {},
      extensions: () => [markdown({ base: markdownGrammar }), livePreview({ openWikilink() {}, searchTag() {} })],
    });
    try {
      engine.setDoc(note);
      const before = parent.querySelector<HTMLElement>(".cm-markdown-block")!;
      const from = note.indexOf(">");
      expect(before.dataset.sourceFrom).toBe(String(from));
      expect(before.querySelector<HTMLElement>("[data-md-from]")!.dataset.mdFrom).toBe(String(from));
      const view = EditorView.findFromDOM(parent.querySelector(".cm-editor")!)!;
      view.dispatch({ changes: { from: 0, insert: "Più " }, selection: { anchor: 4 } });
      const after = parent.querySelector<HTMLElement>(".cm-markdown-block")!;
      expect(after).toBe(before);
      expect(after.dataset.sourceFrom).toBe(String(from + 4));
      expect(after.querySelector<HTMLElement>("[data-md-from]")!.dataset.mdFrom).toBe(String(from + 4));
    } finally {
      engine.destroy();
      parent.remove();
    }
  });
});

describe("un diagramma in Live", () => {
  const note = "Testo\n\n```mermaid\nflowchart LR\nA-->B\n```\n\nFine";

  function mountNote(readOnly: boolean) {
    const parent = document.createElement("div");
    document.body.append(parent);
    const engine = createTextEngine(parent, {
      onChange() {},
      onSelectionChange() {},
      extensions: () => [
        markdown({ base: markdownGrammar }),
        livePreview({ openWikilink() {}, searchTag() {} }),
        EditorState.readOnly.of(readOnly),
      ],
    });
    engine.setDoc(note);
    return { parent, engine, cleanup: () => { closeContextMenu(); engine.destroy(); parent.remove(); } };
  }

  /// Il tasto destro sul diagramma: il menu E26.
  function openMenu(parent: HTMLElement): HTMLElement {
    parent.querySelector<HTMLElement>(".mermaid-diagram")!
      .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 40, clientY: 40 }));
    return document.querySelector<HTMLElement>(".diagram-menu")!;
  }
  const scope = (menu: HTMLElement, value: "this" | "all") =>
    menu.querySelector<HTMLButtonElement>(`.diagram-menu-segment[data-value="${value}"]`)!;
  const style = (menu: HTMLElement, id: string) =>
    menu.querySelector<HTMLButtonElement>(`[role="radio"][data-diagram-style="${id}"]`)!;

  it("«Questo» scrive la direttiva in cima al recinto, e «Tutti» la toglie", () => {
    const { parent, engine, cleanup } = mountNote(false);
    try {
      expect(parent.querySelector(".mermaid-diagram")).not.toBeNull();
      let menu = openMenu(parent);
      expect(scope(menu, "this").getAttribute("aria-pressed")).toBe("false");
      scope(menu, "this").click();
      style(menu, "armonia").click();
      expect(engine.getDoc()).toBe("Testo\n\n```mermaid\n%% stile: armonia\nflowchart LR\nA-->B\n```\n\nFine");
      expect(document.querySelector(".diagram-menu")).toBeNull();
      // Il widget rinasce dal nuovo sorgente: adesso lo stile è suo, e il
      // menu parte da «Questo».
      menu = openMenu(parent);
      expect(scope(menu, "this").getAttribute("aria-pressed")).toBe("true");
      style(menu, "aurora").click();
      expect(engine.getDoc()).toBe("Testo\n\n```mermaid\n%% stile: aurora\nflowchart LR\nA-->B\n```\n\nFine");
      menu = openMenu(parent);
      scope(menu, "all").click();
      style(menu, "aurora").click();
      expect(engine.getDoc()).toBe(note);
    } finally {
      cleanup();
    }
  });

  it("in un riquadro le righe nuove hanno il loro prefisso", () => {
    const { parent, engine, cleanup } = mountNote(false);
    try {
      // Anche un riquadro dentro un altro, e un elenco dentro il riquadro.
      for (const [head, rest] of [["> ", "> "], ["> > ", "> > "], ["> - ", ">   "]] as const) {
        const written = (...body: string[]) =>
          `Testo\n\n> [!note] Flusso\n>\n${head}\`\`\`mermaid\n${body.map((line) => `${rest}${line}\n`).join("")}${rest}\`\`\`\n\nFine`;
        engine.setDoc(written("flowchart LR", "A-->B"));
        let menu = openMenu(parent);
        scope(menu, "this").click();
        style(menu, "armonia").click();
        expect(engine.getDoc()).toBe(written("%% stile: armonia", "flowchart LR", "A-->B"));
        menu = openMenu(parent);
        scope(menu, "all").click();
        style(menu, "armonia").click();
        expect(engine.getDoc()).toBe(written("flowchart LR", "A-->B"));
      }
    } finally {
      cleanup();
    }
  });

  it("in una nota CRLF la direttiva entra come riga vera, come in LF (#394)", () => {
    const { parent, engine, cleanup } = mountNote(false);
    try {
      engine.setDoc(note.replace(/\n/g, "\r\n"));
      let menu = openMenu(parent);
      scope(menu, "this").click();
      style(menu, "armonia").click();
      expect(engine.getDoc()).toBe("Testo\r\n\r\n```mermaid\r\n%% stile: armonia\r\nflowchart LR\r\nA-->B\r\n```\r\n\r\nFine");
      menu = openMenu(parent);
      scope(menu, "all").click();
      style(menu, "armonia").click();
      expect(engine.getDoc()).toBe(note.replace(/\n/g, "\r\n"));
    } finally {
      cleanup();
    }
  });

  it("l'orientamento riscrive soltanto la direzione", () => {
    const { parent, engine, cleanup } = mountNote(false);
    try {
      const menu = openMenu(parent);
      menu.querySelector<HTMLButtonElement>('.diagram-menu-segment[data-value="TD"]')!.click();
      expect(engine.getDoc()).toBe(note.replace("flowchart LR", "flowchart TD"));
    } finally {
      cleanup();
    }
  });

  it("in sola lettura il sorgente non si scrive", () => {
    const { parent, engine, cleanup } = mountNote(true);
    try {
      const menu = openMenu(parent);
      expect(scope(menu, "this").disabled).toBe(true);
      expect(menu.querySelector<HTMLButtonElement>('.diagram-menu-segment[data-value="TD"]')!.disabled).toBe(true);
      expect(engine.getDoc()).toBe(note);
    } finally {
      cleanup();
    }
  });
});

describe("un'immagine in mezzo al testo, in Live", () => {
  const note = "Il logo ![Marchio|120](Risorse/logo.png) in riga\n\nAltro";

  function mountNote(policy: RevealPolicy = "riga") {
    const parent = document.createElement("div");
    document.body.append(parent);
    const mounted: { html: string; container: HTMLElement; disposed: boolean }[] = [];
    const engine = createTextEngine(parent, {
      onChange() {},
      onSelectionChange() {},
      extensions: () => [
        markdown({ base: markdownGrammar }),
        Prec.highest(liveReveal.of(policy)),
        livePreview({
          openWikilink() {},
          searchTag() {},
          // La resa vera sanifica e idrata; qui basta sapere chi è montato e
          // quando si smonta.
          mountRendered(container, html) {
            const record = { html, container, disposed: false };
            mounted.push(record);
            container.innerHTML = '<img alt="Marchio" data-vault-id="Risorse/logo.png">';
            return () => { record.disposed = true; };
          },
        }),
      ],
    });
    engine.setDoc(note);
    const view = EditorView.findFromDOM(parent.querySelector<HTMLElement>(".cm-editor")!)!;
    view.dispatch({ selection: { anchor: note.length } });
    return { parent, engine, view, mounted, cleanup: () => { engine.destroy(); parent.remove(); } };
  }

  it("fuori dal cursore la resa monta l'HTML di Lettura; col cursore sopra torna sorgente, con la resa accanto", () => {
    const { parent, view, mounted, cleanup } = mountNote();
    try {
      const widget = parent.querySelector<HTMLElement>(".cm-line .cm-fub-image");
      expect(widget).not.toBeNull();
      expect(mounted).toHaveLength(1);
      expect(mounted[0]!.html).toBe('<img src="Risorse/logo.png" alt="Marchio" width="120">');
      expect(mounted[0]!.container).toBe(widget);
      expect(parent.querySelector(".cm-line")!.textContent).toBe("Il logo  in riga");

      view.dispatch({ selection: { anchor: 3 } });
      expect(parent.querySelectorAll(".cm-fub-image")).toHaveLength(1);
      expect(parent.querySelector(".cm-line")!.textContent).toBe("Il logo ![Marchio|120](Risorse/logo.png) in riga");
    } finally {
      cleanup();
    }
  });

  it("con «mai» l'immagine resta resa anche col cursore accanto; selezionarla non la rimonta", () => {
    const { parent, view, mounted, cleanup } = mountNote("mai");
    try {
      view.dispatch({ selection: { anchor: 3 } });
      expect(parent.querySelector(".cm-fub-image")).not.toBeNull();
      expect(mounted[0]!.disposed).toBe(false);
      const from = note.indexOf("![");
      view.dispatch({ selection: { anchor: from } });
      expect(parent.querySelector(".cm-fub-image")).not.toBeNull();
      view.dispatch({ selection: { anchor: from, head: note.indexOf(") in") + 1 } });
      expect(parent.querySelector(".cm-fub-image.cm-fub-image-selected")).not.toBeNull();
      expect(mounted).toHaveLength(1);
      expect(mounted[0]!.disposed).toBe(false);
    } finally {
      cleanup();
    }
  });

  it("scrivere altrove non rimonta l'immagine, cambiarla sì", () => {
    const { view, mounted, cleanup } = mountNote();
    try {
      view.dispatch({ changes: { from: note.length, insert: " e poi" }, selection: { anchor: note.length + 6 } });
      expect(mounted).toHaveLength(1);
      expect(mounted[0]!.disposed).toBe(false);

      const at = note.indexOf("120");
      view.dispatch({ changes: { from: at, to: at + 3, insert: "240" } });
      expect(mounted).toHaveLength(2);
      expect(mounted[0]!.disposed).toBe(true);
      expect(mounted[1]!.html).toContain('width="240"');
    } finally {
      cleanup();
    }
  });

  it("Mod-clic sull'immagine è della resa: l'editor non sposta il cursore", () => {
    const { parent, view, cleanup } = mountNote();
    try {
      const image = parent.querySelector<HTMLImageElement>(".cm-fub-image img")!;
      image.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, ctrlKey: true }));
      expect(view.state.selection.main.head).toBe(note.length);
      expect(parent.querySelector(".cm-fub-image")).not.toBeNull();
    } finally {
      cleanup();
    }
  });
});

describe("con «mai», accanto ai segni nascosti", () => {
  function mount(doc: string, cursor: number) {
    const parent = document.createElement("div");
    document.body.append(parent);
    const engine = createTextEngine(parent, {
      onChange() {},
      onSelectionChange() {},
      extensions: () => [
        markdown({ base: markdownGrammar }),
        Prec.highest(liveReveal.of("mai")),
        livePreview({ openWikilink() {}, searchTag() {} }),
      ],
    });
    engine.setDoc(doc);
    const view = EditorView.findFromDOM(parent.querySelector<HTMLElement>(".cm-editor")!)!;
    view.dispatch({ selection: { anchor: cursor } });
    const press = (key: string) => runScopeHandlers(view, new KeyboardEvent("keydown", { key }), "editor");
    return { view, press, cleanup: () => { engine.destroy(); parent.remove(); } };
  }

  // Un segno per riga della tabella: la fine dell'elemento è un punto solo a
  // schermo e due nel file.
  const signs = [
    ["grassetto", "a **treno** b", "**"],
    ["corsivo", "a *treno* b", "*"],
    ["barrato", "a ~~treno~~ b", "~~"],
    ["apice", "a ^treno^ b", "^"],
    ["pedice", "a ~treno~ b", "~"],
    ["codice", "a `treno` b", "`"],
  ] as const;
  for (const [name, doc, sign] of signs) {
    it(`${name}: le due fermate al bordo, Backspace e Canc saltano il segno`, () => {
      const inside = doc.indexOf("treno") + 5;
      const outside = inside + sign.length;
      const { view, press, cleanup } = mount(doc, inside);
      try {
        // Da dentro, la prima → porta fuori, di là dal segno.
        cursorCharRight(view);
        expect(view.state.selection.main.head).toBe(outside);
        // Da fuori, ← rientra.
        cursorCharLeft(view);
        expect(view.state.selection.main.head).toBe(inside);
        // Backspace da fuori salta il segno e cancella la lettera.
        view.dispatch({ selection: { anchor: outside } });
        expect(press("Backspace")).toBe(true);
        expect(view.state.doc.toString()).toBe(doc.replace("treno", "tren"));
        expect(view.state.selection.main.head).toBe(inside - 1);
        // Canc prima del segno d'apertura lo salta e cancella la prima lettera.
        const opening = doc.indexOf(sign);
        view.dispatch({ selection: { anchor: opening } });
        expect(press("Delete")).toBe(true);
        expect(view.state.doc.toString()).toBe(doc.replace("treno", "ren"));
      } finally {
        cleanup();
      }
    });
  }

  it("l'ultima lettera di un elemento porta via i suoi segni, anche annidati", () => {
    const { view, press, cleanup } = mount("a **x** b", 5);
    try {
      expect(press("Backspace")).toBe(true);
      expect(view.state.doc.toString()).toBe("a  b");
      expect(view.state.selection.main.head).toBe(2);
      undo(view);
      expect(view.state.doc.toString()).toBe("a **x** b");
    } finally {
      cleanup();
    }
    const nested = mount("a ***x*** b", 6);
    try {
      expect(nested.press("Backspace")).toBe(true);
      expect(nested.view.state.doc.toString()).toBe("a  b");
    } finally {
      nested.cleanup();
    }
  });

  it("lontano dai segni Backspace resta quello di sempre", () => {
    const { view, press, cleanup } = mount("a **treno** b", 7);
    try {
      press("Backspace");
      expect(view.state.doc.toString()).toBe("a **trno** b");
      // Una scelta che prende lo spazio e i segni nascosti toglie lo spazio:
      // i segni da soli resterebbero a vista, e il grassetto resta.
      view.dispatch({ selection: { anchor: 1, head: 4 } });
      press("Backspace");
      expect(view.state.doc.toString()).toBe("a**trno** b");
    } finally {
      cleanup();
    }
  });
});

describe("la rivelazione e la composizione", () => {
  it("durante una composizione niente si rivela, e a compositionend sì", async () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const engine = createTextEngine(parent, {
      onChange() {},
      onSelectionChange() {},
      extensions: () => [
        markdown({ base: markdownGrammar }),
        Prec.highest(liveReveal.of("elemento")),
        livePreview({ openWikilink() {}, searchTag() {} }),
      ],
    });
    try {
      engine.setDoc("a **treno** b");
      const view = EditorView.findFromDOM(parent.querySelector<HTMLElement>(".cm-editor")!)!;
      view.dispatch({ selection: { anchor: 0 } });
      const text = () => parent.querySelector(".cm-line")!.textContent;
      expect(text()).toBe("a treno b");
      view.contentDOM.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
      expect(view.compositionStarted).toBe(true);
      view.dispatch({ selection: { anchor: 6 } });
      expect(text()).toBe("a treno b");
      view.contentDOM.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
      await vi.waitFor(() => expect(text()).toBe("a **treno** b"));
    } finally {
      engine.destroy();
      parent.remove();
    }
  });
});

// Aprire una nota grande non legge tutto il file prima della prima schermata:
// la Live rende l'inizio, e il resto arriva a pezzi quando la pagina è libera.
describe("Live: apertura di una nota grande", () => {
  const TABLE = "| a | b |\n| --- | --- |\n| 1 | 2 |";
  const note = () => {
    const paragraphs = Array.from({ length: 2_000 }, (_, i) => `Paragrafo ${i + 1}: una riga di prosa senza segni, lunga quanto basta.`);
    return `Inizio.\n\n${TABLE}\n\n${paragraphs.join("\n\n")}\n\n${TABLE}\n`;
  };

  /// Dove cominciano i blocchi che la Live sostituisce con un widget.
  function widgets(view: EditorView): number[] {
    const found: number[] = [];
    for (const source of view.state.facet(EditorView.decorations)) {
      const set = typeof source === "function" ? source(view) : source;
      set.between(0, view.state.doc.length, (from, to, value) => {
        if (value.spec.block && value.spec.widget && to > from) found.push(from);
      });
    }
    return found.sort((a, b) => a - b);
  }

  function open(doc: string) {
    const parent = document.createElement("div");
    document.body.append(parent);
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        extensions: [markdown({ base: markdownGrammar }), livePreview({ openWikilink() {}, searchTag() {} })],
      }),
    });
    return { view, cleanup: () => { view.destroy(); parent.remove(); } };
  }

  it("rende subito la tabella in cima, quella in fondo dopo, senza bloccare la pagina", async () => {
    const doc = note();
    const top = doc.indexOf(TABLE);
    const bottom = doc.lastIndexOf(TABLE);
    const { view, cleanup } = open(doc);
    try {
      expect(widgets(view)).toEqual([top]);
      // L'apertura non ha portato il parser in fondo al documento.
      expect(syntaxTreeAvailable(view.state, doc.length)).toBe(false);
      await vi.waitFor(() => expect(widgets(view)).toEqual([top, bottom]));
      expect(syntaxTreeAvailable(view.state, doc.length)).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("una battuta mentre il resto arriva non perde niente", async () => {
    const doc = note();
    const { view, cleanup } = open(doc);
    try {
      view.dispatch({ changes: { from: 0, insert: "Nuovo " } });
      const text = view.state.doc.toString();
      await vi.waitFor(() => expect(widgets(view)).toEqual([text.indexOf(TABLE), text.lastIndexOf(TABLE)]));
    } finally {
      cleanup();
    }
  });

  it("chiusa prima della fine, la vista non lavora più", async () => {
    const { view, cleanup } = open(note());
    const dispatch = vi.spyOn(view, "dispatch");
    cleanup();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(dispatch).not.toHaveBeenCalled();
  });
});
