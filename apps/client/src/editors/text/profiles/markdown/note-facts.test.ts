// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { type ChangeSpec, EditorState } from "@codemirror/state";
import { type DecorationSet, EditorView } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import type { NoteFacts, NoteFactsSource } from "../../../../state/note-facts";
import { openLifetime } from "../../../../ui/lifetime";
import { markdownGrammar } from "./grammar";
import {
  noteCommentCount,
  noteCommentsCounted,
  noteFactsChanged,
  noteFactsExtensions,
  noteFactsLabels,
  noteFactsPlace,
  noteFactsVisited,
  renderNoteFacts,
  type NoteFactsActions,
} from "./note-facts";
import { mountMarkdownSurface, type MarkdownSurface } from "./surface";
import { parsed } from "./test-support";

const setLanguage = (language: string) => vi.stubGlobal("navigator", { language });

/// L'ora del banco, e due minuti prima.
const NOW = Date.parse("2026-08-19T09:30:00+02:00");
const BEFORE = Date.parse("2026-08-19T09:28:00+02:00");
const FACTS: NoteFacts = { modified: BEFORE, links: 3, tags: ["tema", "banco"] };

const actions = (): NoteFactsActions & { links: number; panels: string[]; tags: string[] } => {
  const seen = { panels: [] as string[], tags: [] as string[] };
  return {
    get links() { return seen.panels.filter((panel) => panel === "backlinks").length; },
    get panels() { return seen.panels; },
    get tags() { return seen.tags; },
    openInspector: (panel) => { seen.panels.push(panel); },
    searchTag: (tag) => { seen.tags.push(tag); },
  };
};

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("le parole della riga", () => {
  it("i tre dati: modificata, collegamenti, etichette", () => {
    setLanguage("it");
    expect(noteFactsLabels(FACTS, NOW)).toEqual({ modified: "Modificata 2 min fa", links: "3 collegamenti", comments: null, tags: ["tema", "banco"] });
  });

  it("i commenti aperti, come il prototipo: solo se ce n'è almeno uno", () => {
    setLanguage("it");
    expect(noteFactsLabels(FACTS, NOW, 2)?.comments).toBe("2 commenti");
    expect(noteFactsLabels(FACTS, NOW, 1)?.comments).toBe("1 commento");
    expect(noteFactsLabels(FACTS, NOW, 0)?.comments).toBeNull();
    // I commenti bastano per la riga, anche prima dei dati dell'indice.
    expect(noteFactsLabels(null, NOW, 1)).toEqual({ modified: null, links: null, comments: "1 commento", tags: [] });
    setLanguage("en");
    expect(noteFactsLabels(FACTS, NOW, 2)?.comments).toBe("2 comments");
  });

  it("al singolare, e in inglese", () => {
    setLanguage("it");
    expect(noteFactsLabels({ modified: null, links: 1, tags: [] }, NOW)?.links).toBe("1 collegamento");
    setLanguage("en");
    expect(noteFactsLabels(FACTS, NOW)).toEqual({ modified: "Modified 2 min. ago", links: "3 links", comments: null, tags: ["tema", "banco"] });
    expect(noteFactsLabels({ modified: null, links: 1, tags: [] }, NOW)?.links).toBe("1 link");
  });

  it("una parte vuota non si scrive; tutte vuote, niente riga", () => {
    setLanguage("it");
    expect(noteFactsLabels({ modified: BEFORE, links: 0, tags: [] }, NOW)).toEqual({ modified: "Modificata 2 min fa", links: null, comments: null, tags: [] });
    expect(noteFactsLabels({ modified: null, links: 0, tags: [] }, NOW)).toBeNull();
    expect(noteFactsLabels(null, NOW)).toBeNull();
  });
});

describe("la riga disegnata", () => {
  it("è un gruppo col nome, fuori dal testo, con una parte per dato", () => {
    setLanguage("it");
    const life = openLifetime();
    const row = renderNoteFacts(noteFactsLabels(FACTS, NOW)!, actions(), life);
    expect(row.className).toBe("note-facts");
    expect(row.getAttribute("contenteditable")).toBe("false");
    expect(row.getAttribute("role")).toBe("group");
    expect(row.getAttribute("aria-label")).toBe("Dati della nota");
    const parts = [...row.children] as HTMLElement[];
    expect(parts.map((part) => part.className)).toEqual(["note-fact", "note-fact", "note-fact note-fact-tags"]);
    expect(parts[0]!.querySelector("svg")?.dataset.icon).toBe("clock");
    expect(parts[0]!.textContent).toBe("Modificata 2 min fa");
    expect(parts[1]!.querySelector("svg")?.dataset.icon).toBe("backlink");
    expect(parts[1]!.textContent).toBe("3 collegamenti");
    expect([...row.querySelectorAll(".note-tag")].map((tag) => tag.textContent)).toEqual(["#tema", "#banco"]);
    life.close();
  });

  it("«3 collegamenti» apre la scheda, un'etichetta la cerca; col clic e con Invio o Spazio", () => {
    const seen = actions();
    const life = openLifetime();
    const row = renderNoteFacts(noteFactsLabels(FACTS, NOW)!, seen, life);
    const links = row.querySelectorAll<HTMLElement>(".note-fact")[1]!;
    const tag = row.querySelector<HTMLElement>(".note-tag")!;
    expect(links.getAttribute("role")).toBe("button");
    expect(links.tabIndex).toBe(0);
    let clicks = 0;
    links.addEventListener("click", () => { clicks += 1; });
    links.click();
    links.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(clicks).toBe(2);
    tag.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    tag.click();
    expect(seen.links).toBe(2);
    expect(seen.tags).toEqual(["tema", "tema"]);
    life.close();
    links.click();
    expect(seen.links).toBe(2);
  });

  it("«Modificata» apre la cronologia e «2 commenti» i commenti, come il prototipo (`data-insp`)", () => {
    setLanguage("it");
    const seen = actions();
    const life = openLifetime();
    const row = renderNoteFacts(noteFactsLabels(FACTS, NOW, 2)!, seen, life);
    const parts = [...row.querySelectorAll<HTMLElement>(":scope > .note-fact")];
    expect(parts.map((part) => part.textContent)).toEqual(["Modificata 2 min fa", "3 collegamenti", "2 commenti", "#tema#banco"]);
    const [modified, , comments] = parts;
    expect(modified!.getAttribute("role")).toBe("button");
    expect(modified!.title).toBe("Mostra la cronologia della nota");
    expect(comments!.getAttribute("role")).toBe("button");
    expect(comments!.classList.contains("note-fact-comments")).toBe(true);
    modified!.click();
    comments!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    parts[1]!.click();
    expect(seen.panels).toEqual(["history", "markdown.comments", "backlinks"]);
    life.close();
  });

  it("il numero dei commenti arriva nello stato con il suo effetto, e la riga lo mostra", () => {
    setLanguage("it");
    const view = liveView("# Titolo\n\nTesto.\n", FACTS);
    expect(view.contentDOM.querySelector(".note-fact-comments")).toBeNull();
    view.dispatch({ effects: noteCommentsCounted.of(3) });
    expect(noteCommentCount(view.state)).toBe(3);
    expect(view.contentDOM.querySelector(".note-fact-comments")?.textContent).toBe("3 commenti");
    // I dati dell'indice nuovi non portano via il numero.
    view.dispatch({ effects: noteFactsChanged.of({ ...FACTS, links: 4 }) });
    expect(view.contentDOM.querySelector(".note-fact-comments")?.textContent).toBe("3 commenti");
    view.dispatch({ effects: noteCommentsCounted.of(0) });
    expect(view.contentDOM.querySelector(".note-fact-comments")).toBeNull();
    view.destroy();
  });
});

function liveView(doc: string, facts: NoteFacts | null): EditorView {
  const parent = document.createElement("div");
  document.body.append(parent);
  const extensions = noteFactsExtensions({ current: () => facts, actions: actions() });
  return new EditorView({
    parent,
    state: EditorState.create({ doc, extensions: [markdown({ base: markdownGrammar }), extensions.field, extensions.live] }),
  });
}

describe("in Live", () => {
  it("dopo la riga del primo titolo, e il testo della nota non cambia", () => {
    const doc = "# Benvenuto\n\nUn paragrafo.\n\n# Secondo\n";
    const view = liveView(doc, FACTS);
    expect(noteFactsPlace(view.state)).toEqual({ at: "# Benvenuto".length, side: 1 });
    const row = view.dom.querySelector(".cm-content .note-facts");
    expect(row).not.toBeNull();
    expect(row!.previousElementSibling?.textContent).toBe("# Benvenuto");
    expect(view.state.doc.toString()).toBe(doc);
    view.destroy();
  });

  it("senza titolo in cima al testo, dopo il frontmatter se c'è", () => {
    expect(noteFactsPlace(EditorState.create({ doc: "Solo testo.\n", extensions: markdown({ base: markdownGrammar }) }))).toEqual({ at: 0, side: -1 });
    const state = EditorState.create({ doc: "---\ntags: [a]\n---\nTesto\n", extensions: markdown({ base: markdownGrammar }) });
    expect(noteFactsPlace(state)).toEqual({ at: "---\ntags: [a]\n---".length, side: 1 });
  });

  it("senza dati non c'è; arrivano i dati e compare, se ne vanno e sparisce", () => {
    const view = liveView("# Titolo\n", null);
    expect(view.dom.querySelector(".note-facts")).toBeNull();
    view.dispatch({ effects: noteFactsChanged.of(FACTS) });
    expect(view.dom.querySelector(".note-facts")).not.toBeNull();
    view.dispatch({ effects: noteFactsChanged.of({ modified: null, links: 0, tags: [] }) });
    expect(view.dom.querySelector(".note-facts")).toBeNull();
    view.destroy();
  });

  it("cento etichette stanno in una riga sola che va a capo", () => {
    const tags = Array.from({ length: 100 }, (_, index) => `t${index}`);
    const view = liveView("# Titolo\n", { modified: null, links: 0, tags });
    expect(view.dom.querySelectorAll(".note-facts").length).toBe(1);
    expect(view.dom.querySelectorAll(".note-tag").length).toBe(100);
    view.destroy();
  });
});

describe("il posto della riga a ogni battuta", () => {
  function factsState(doc: string): EditorState {
    const extensions = noteFactsExtensions({ current: () => FACTS, actions: actions() });
    return parsed(EditorState.create({ doc, extensions: [markdown({ base: markdownGrammar }), extensions.field, extensions.live] }));
  }

  /// Dove la Live ha messo la riga: il widget fra le decorazioni dello stato.
  function placed(state: EditorState): { at: number; side: number } | null {
    for (const source of state.facet(EditorView.decorations)) {
      if (typeof source === "function") continue;
      const iter = (source as DecorationSet).iter();
      if (iter.value) return { at: iter.from, side: iter.value.spec.side as number };
    }
    return null;
  }

  /// Una modifica col parser che arriva in fondo nel suo tempo; su una
  /// macchina carica può non arrivarci: si finisce l'albero, e quella
  /// modifica non si conta.
  function apply(state: EditorState, changes: ChangeSpec): { state: EditorState; counted: boolean } {
    const next = state.update({ changes, userEvent: "input.type" }).state;
    if (syntaxTree(next).length === next.doc.length) return { state: next, counted: true };
    return { state: parsed(next), counted: false };
  }

  it("una battuta nel testo non scorre la nota, con o senza titolo", () => {
    const body = Array.from({ length: 300 }, (_, i) => `## Parte ${i}\n\nTesto ${i}.\n`).join("\n");
    for (const doc of [`# Titolo\n\n${body}`, body]) {
      let state = factsState(doc);
      let counted = 0;
      let at = doc.indexOf("Testo 150.") + 2;
      for (const insert of ["a", "b", "\n", "c"]) {
        const step = apply(state, { from: at, insert });
        state = step.state;
        at += insert.length;
        if (!step.counted) continue;
        counted++;
        expect(noteFactsVisited(state), JSON.stringify(insert)).toBeLessThanOrEqual(6);
      }
      expect(counted).toBeGreaterThan(0);
      expect(placed(state)).toEqual(noteFactsPlace(state));
    }
  });

  it("tolto il titolo in cima, la riga non resta sotto un titolo che non c'è più", () => {
    for (const insert of ["   ", "\n\n"]) {
      const { state } = apply(factsState("# A\n\nciao"), { from: 0, to: 3, insert });
      expect(placed(state), JSON.stringify(insert)).toEqual({ at: 0, side: -1 });
    }
  });

  it("dopo modifiche a caso è dove la mette una lettura da capo", () => {
    const base = "Prima.\n\n# Titolo\n\nTesto.\n\n## Due\n\nAltro.\n\n# Ancora\n\nFine.\n";
    const pieces = ["a", "\n", "\n\n", "# ", "## ", "```\n", "---\n", "===\n", "> ", "- ", "#", "---\ntags: [a]\n---\n"];
    for (let seed = 1; seed <= 12; seed++) {
      let value = seed;
      const next = () => (value = (value * 1103515245 + 12345) % 2147483648) / 2147483648;
      let state = factsState(base);
      for (let step = 0; step < 60; step++) {
        const length = state.doc.length;
        const from = Math.floor(next() * (length + 1));
        const remove = next() < 0.3 ? Math.min(length - from, Math.floor(next() * 5)) : 0;
        state = apply(state, { from, to: from + remove, insert: pieces[Math.floor(next() * pieces.length)]! }).state;
        expect(placed(state), `seme ${seed}, passo ${step}`).toEqual(noteFactsPlace(state));
      }
    }
  });
});

interface Mounted {
  ed: MarkdownSurface;
  parent: HTMLElement;
  follow: ReturnType<typeof vi.fn>;
  draw: (facts: NoteFacts) => void;
  openInspector: ReturnType<typeof vi.fn>;
  searchTag: ReturnType<typeof vi.fn>;
}

function surface(doc = "# Benvenuto\n\nTesto.\n"): Mounted {
  const parent = document.createElement("div");
  document.body.append(parent);
  let draw: (facts: NoteFacts) => void = () => {};
  const follow = vi.fn((_doc: () => string, next: (facts: NoteFacts) => void) => {
    draw = next;
    return () => {};
  });
  const openInspector = vi.fn();
  const searchTag = vi.fn();
  const source: NoteFactsSource = { follow, openInspector };
  const ed = mountMarkdownSurface({ paneId: "riquadro", documentId: "Benvenuto.md", parent }, {
    onChange: () => {},
    onSelectionChange: () => {},
    onOpenWikilink: () => {},
    onOpenPath: () => {},
    onSearchTag: searchTag,
    completions: { searchNotes: async () => [], listTags: async () => [] },
    noteFacts: source,
  });
  ed.buffer.setDoc(doc);
  return { ed, parent, follow, draw: (facts) => draw(facts), openInspector, searchTag };
}

describe("nella superficie", () => {
  it("una lettura sola all'apertura, nessuna a ogni battuta", () => {
    const { ed, parent, follow } = surface();
    const view = EditorView.findFromDOM(parent)!;
    for (const char of "nuove parole") view.dispatch({ changes: { from: view.state.doc.length, insert: char }, userEvent: "input.type" });
    expect(follow).toHaveBeenCalledTimes(1);
    expect(follow.mock.calls[0]![0]()).toBe("Benvenuto.md");
    ed.destroy();
  });

  it("in Scrittura e in Lettura in fondo alla testata, in Sorgente no", () => {
    setLanguage("it");
    const { ed, parent, draw, openInspector, searchTag } = surface();
    draw(FACTS);
    expect(parent.querySelector(".cm-content .note-facts")).not.toBeNull();
    ed.setMode("source");
    expect(parent.querySelector(".note-facts")).toBeNull();
    ed.setMode("reading");
    const reading = parent.querySelector<HTMLElement>(".markdown-rendered")!;
    const row = reading.querySelector<HTMLElement>(".note-facts")!;
    // La testata della Lettura è quella di Scrittura: la riga la chiude.
    expect(row.parentElement?.classList.contains("cm-fub-page")).toBe(true);
    expect(row.previousElementSibling?.classList.contains("cm-fub-page-title")).toBe(true);
    row.querySelectorAll<HTMLElement>(".note-fact")[1]!.click();
    row.querySelector<HTMLElement>(".note-tag")!.click();
    expect(openInspector).toHaveBeenCalledTimes(1);
    expect(openInspector).toHaveBeenCalledWith("backlinks");
    expect(searchTag).toHaveBeenCalledWith("tema");
    // La copia della resa (la presentazione) non porta la riga.
    const host = document.createElement("div");
    const unmount = ed.mountPresentation(host);
    expect(host.querySelector("h1")).not.toBeNull();
    expect(host.querySelector(".note-facts")).toBeNull();
    expect(host.querySelector(".cm-fub-page")).toBeNull();
    unmount();
    ed.setMode("live_preview");
    expect(reading.querySelector(".note-facts")).toBeNull();
    expect(parent.querySelector(".cm-content .note-facts")).not.toBeNull();
    ed.destroy();
  });

  it("rifatta la riga, il fuoco resta sulla sua parte, in Scrittura e in Lettura", () => {
    setLanguage("it");
    const { ed, parent, draw } = surface();
    draw(FACTS);
    for (const [turn, mode] of (["live_preview", "reading"] as const).entries()) {
      ed.setMode(mode);
      const row = () => parent.querySelector<HTMLElement>(mode === "reading" ? ".markdown-rendered .note-facts" : ".cm-content .note-facts")!;
      const before = row();
      before.querySelector<HTMLElement>(".note-fact")!.focus();
      expect(document.activeElement).toBe(before.querySelector(".note-fact"));
      draw({ ...FACTS, links: 10 + turn });
      expect(row()).not.toBe(before);
      expect(row().textContent).toContain(`${10 + turn} collegamenti`);
      expect(document.activeElement).toBe(row().querySelector(".note-fact"));
    }
    ed.destroy();
  });

  it("in Scrittura sotto il titolo della testata, e non anche nel testo", () => {
    const { ed, parent, draw } = surface();
    draw(FACTS);
    expect(parent.querySelector(".cm-fub-page")).not.toBeNull();
    const rows = parent.querySelectorAll(".note-facts");
    expect(rows.length).toBe(1);
    // In fondo alla testata, dopo il titolo e le proprietà.
    expect(rows[0]!.parentElement?.classList.contains("cm-fub-page")).toBe(true);
    expect(rows[0]!.nextElementSibling).toBeNull();
    expect(rows[0]!.parentElement?.querySelector(".cm-fub-page-title")).not.toBeNull();
    // Dati nuovi: la riga cambia e la testata resta quella.
    const header = parent.querySelector(".cm-fub-page");
    draw({ modified: null, links: 1, tags: [] });
    expect(parent.querySelector(".cm-fub-page")).toBe(header);
    expect(parent.querySelector(".note-facts")?.textContent).toContain("1");
    ed.destroy();
  });

  it("due riquadri sulla stessa nota seguono ognuno per sé", () => {
    const left = surface();
    const right = surface();
    left.draw(FACTS);
    expect(left.parent.querySelector(".note-facts")).not.toBeNull();
    expect(right.parent.querySelector(".note-facts")).toBeNull();
    right.draw(FACTS);
    expect(right.parent.querySelector(".note-facts")).not.toBeNull();
    left.ed.destroy();
    right.ed.destroy();
  });
});
