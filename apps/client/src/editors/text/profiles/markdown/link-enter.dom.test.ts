// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { completionStatus, currentCompletions } from "@codemirror/autocomplete";
import { markdown } from "@codemirror/lang-markdown";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createTextEngine } from "../../engine";
import { markdownCompletions, newNoteCompletion } from "./completions";
import { markdownGrammar } from "./grammar";

const notices = vi.hoisted(() => [] as { message: string; tone: string | undefined }[]);
vi.mock("../../../../ui/notify", async (actual) => ({
  ...(await actual<typeof import("../../../../ui/notify")>()),
  notify: (message: string, tone?: string) => void notices.push({ message, tone }),
}));

// Invio dentro un link appena scritto non lo spezza (gesti-editor scrittura
// #92, #95; prototipo 3174, `openLinkAc`): sceglie una nota, crea il link a
// una nota nuova, o chiude il link; mai un a capo fra `[[` e `]]`.

function editor(notes: string[] = [], readOnly = false) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const engine = createTextEngine(parent, {
    onChange() {},
    onSelectionChange() {},
    extensions: () => [
      markdown({ base: markdownGrammar }),
      markdownCompletions({
        searchNotes: async (query: string) => notes.filter((note) => note.toLowerCase().startsWith(query.toLowerCase())),
        listTags: async () => [],
      }),
      ...(readOnly ? [EditorState.readOnly.of(true)] : []),
    ],
  });
  const view = EditorView.findFromDOM(parent)!;
  return { engine, view };
}

function type(view: EditorView, doc: string, at = doc.length): void {
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: doc }, selection: EditorSelection.cursor(at), userEvent: "input.type" });
}

function enter(view: EditorView): boolean {
  return !view.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
}

/// Il menu a vista; `settled` aspetta che CodeMirror accetti i tasti
/// (`interactionDelay`, 75 ms dall'apertura).
async function menu(view: EditorView, settled = true): Promise<string[]> {
  await vi.waitFor(() => expect(completionStatus(view.state)).toBe("active"));
  if (settled) await new Promise((done) => setTimeout(done, 100));
  return currentCompletions(view.state).map((option) => option.displayLabel ?? option.label);
}

describe("Invio dentro un link appena scritto", () => {
  it("«[[Zeta» e Invio prima delle proposte chiude il link, senza a capo", () => {
    const { engine, view } = editor();
    try {
      type(view, "vedi [[Zeta");
      expect(completionStatus(view.state)).toBe("pending");
      expect(enter(view)).toBe(true);
      expect(engine.getDoc()).toBe("vedi [[Zeta]]");
      expect(view.state.selection.main.head).toBe("vedi [[Zeta]]".length);
    } finally {
      engine.destroy();
    }
  });

  it("con `]]` già scritto dopo il cursore, Invio ci salta sopra", () => {
    const { engine, view } = editor();
    try {
      type(view, "vedi [[Zeta]] e poi", "vedi [[Zeta".length);
      expect(enter(view)).toBe(true);
      expect(engine.getDoc()).toBe("vedi [[Zeta]] e poi");
      expect(view.state.selection.main.head).toBe("vedi [[Zeta]]".length);
    } finally {
      engine.destroy();
    }
  });

  it("«[[» soltanto e Invio non va a capo: chiede le proposte", async () => {
    const { engine, view } = editor(["Alfa.md"]);
    try {
      type(view, "[[]]", 2);
      expect(enter(view)).toBe(true);
      expect(engine.getDoc()).toBe("[[]]");
      expect(await menu(view)).toEqual(["Alfa"]);
    } finally {
      engine.destroy();
    }
  });

  it("senza note che combaciano il menu offre «Crea», e Invio scrive il link chiuso", async () => {
    const { engine, view } = editor(["Alfa.md"]);
    try {
      type(view, "vedi [[Zeta]]", "vedi [[Zeta".length);
      expect(await menu(view)).toEqual(["Crea «Zeta»"]);
      expect(enter(view)).toBe(true);
      expect(engine.getDoc()).toBe("vedi [[Zeta]]");
      expect(view.state.selection.main.head).toBe("vedi [[Zeta]]".length);
    } finally {
      engine.destroy();
    }
  });

  it("Invio appena compare il menu, prima che accetti i tasti, chiude il link sul nome scritto", async () => {
    const { engine, view } = editor(["Zetaplus.md"]);
    try {
      type(view, "[[Zeta");
      expect(await menu(view, false)).toEqual(["Zetaplus", "Crea «Zeta»"]);
      expect(enter(view)).toBe(true);
      expect(engine.getDoc()).toBe("[[Zeta]]");
      expect(completionStatus(view.state)).toBeNull();
    } finally {
      engine.destroy();
    }
  });

  it("«Crea» sul nome di un link con l'alias cambia il nome e tiene l'alias", async () => {
    const { engine, view } = editor(["Alfa.md"]);
    try {
      type(view, String.raw`vedi [[Zeta\|al]] e poi`, "vedi [[Zeta".length);
      expect(await menu(view)).toEqual(["Crea «Zeta»"]);
      expect(enter(view)).toBe(true);
      expect(engine.getDoc()).toBe(String.raw`vedi [[Zeta\|al]] e poi`);
      expect(view.state.selection.main.head).toBe(String.raw`vedi [[Zeta\|al]]`.length);
    } finally {
      engine.destroy();
    }
  });

  it("con la nota che c'è, Invio sceglie lei e «Crea» non c'è", async () => {
    const { engine, view } = editor(["Zeta.md", "Zetaplus.md"]);
    try {
      type(view, "[[Zeta");
      expect(await menu(view)).toEqual(["Zeta", "Zetaplus"]);
      expect(enter(view)).toBe(true);
      expect(engine.getDoc()).toBe("[[Zeta]]");
    } finally {
      engine.destroy();
    }
  });

  it("fuori da un link, dopo un link chiuso o in sola lettura Invio non è suo", () => {
    for (const doc of ["testo", "vedi [[Alfa]] e"]) {
      const { engine, view } = editor();
      try {
        engine.setDoc(doc);
        view.dispatch({ selection: EditorSelection.cursor(doc.length) });
        enter(view);
        expect(engine.getDoc()).toBe(`${doc}\n`);
      } finally {
        engine.destroy();
      }
    }
    const { engine, view } = editor([], true);
    try {
      engine.setDoc("[[Zeta");
      view.dispatch({ selection: EditorSelection.cursor(6) });
      expect(enter(view)).toBe(false);
      expect(engine.getDoc()).toBe("[[Zeta");
    } finally {
      engine.destroy();
    }
  });

  it("in una formula `[[` sono parentesi: Invio non scrive `]]`", () => {
    const { engine, view } = editor();
    try {
      for (const [before, after] of [["vale $[[a", ",b]$ qui"], ["$$\n[[a", ",b]\n$$"]] as const) {
        engine.setDoc(before + after);
        view.dispatch({ selection: EditorSelection.cursor(before.length) });
        enter(view);
        expect(engine.getDoc()).not.toContain("]]");
      }
    } finally {
      engine.destroy();
    }
  });

  it("dentro un blocco di codice Invio va a capo", () => {
    const { engine, view } = editor();
    try {
      const doc = "```\n[[Zeta\n```";
      engine.setDoc(doc);
      view.dispatch({ selection: EditorSelection.cursor("```\n[[Zeta".length) });
      enter(view);
      expect(engine.getDoc().split("\n")).toHaveLength(4);
    } finally {
      engine.destroy();
    }
  });
});

describe("«Crea» fra le proposte", () => {
  it("solo con un nome che nessuna nota porta, per nome o percorso, e che può essere un path", () => {
    expect(newNoteCompletion([], "Zeta").map((option) => option.label)).toEqual(["Zeta"]);
    expect(newNoteCompletion(["Aree/zeta.md"], "Zeta")).toEqual([]);
    expect(newNoteCompletion(["Aree/Zeta.md"], "Aree/Zeta")).toEqual([]);
    expect(newNoteCompletion([], "Aree/Zeta").map((option) => option.label)).toEqual(["Aree/Zeta"]);
    expect(newNoteCompletion([], "")).toEqual([]);
    expect(newNoteCompletion([], "../Zeta")).toEqual([]);
    expect(newNoteCompletion([], "Aree/")).toEqual([]);
  });

  it("la scelta scrive il link chiuso e crea la nota; una creazione che fallisce lascia il link e lo dice", async () => {
    for (const outcome of ["ok", "guasto"] as const) {
      notices.length = 0;
      const created: string[] = [];
      const create = async (path: string) => {
        created.push(path);
        if (outcome === "guasto") throw new Error("occupato");
        return `${path}.md`;
      };
      const parent = document.createElement("div");
      document.body.append(parent);
      const engine = createTextEngine(parent, {
        onChange() {},
        onSelectionChange() {},
        extensions: () => [
          markdown({ base: markdownGrammar }),
          markdownCompletions({ searchNotes: async () => [], listTags: async () => [], createNote: create }),
        ],
      });
      const view = EditorView.findFromDOM(parent)!;
      try {
        type(view, "vedi [[Zeta");
        expect(await menu(view)).toEqual(["Crea «Zeta»"]);
        expect(enter(view)).toBe(true);
        expect(engine.getDoc()).toBe("vedi [[Zeta]]");
        expect(created).toEqual(["Zeta"]);
        await new Promise((done) => setTimeout(done, 0));
        expect(engine.getDoc()).toBe("vedi [[Zeta]]");
        expect(notices).toEqual(outcome === "ok" ? [] : [{ message: expect.stringContaining("«Zeta»"), tone: "guasto" }]);
      } finally {
        engine.destroy();
      }
    }
  });
});
