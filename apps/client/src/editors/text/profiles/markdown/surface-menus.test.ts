// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import { t } from "../../../../i18n/strings";
import { declareClipboard } from "../../../../platform/clipboard";
import { closeContextMenu, showContextMenu } from "../../../../ui/menu";
import { mountMarkdownSurface, type MarkdownSurface } from "./surface";

// Le voci del tasto destro allineate al prototipo «Fub, la cornice nuova»
// (`docs/misure/gesti-editor/formule-lanciatore-menu-pagina.md`, righe C3,
// C7, C13). Le altre voci degli stessi menu le prova `surface.test.ts`.

type Menu = ReturnType<NonNullable<MarkdownSurface["contextMenu"]>>;

const mounted: { ed: MarkdownSurface; parent: HTMLElement }[] = [];
afterEach(() => {
  closeContextMenu();
  for (const { ed, parent } of mounted.splice(0)) {
    ed.destroy();
    parent.remove();
  }
});

function editor(): {
  ed: MarkdownSurface;
  menuAt: (doc: string, anchor: number, head?: number) => Menu;
  /// Il menu aperto davvero, dalla tastiera, col cursore in `anchor`.
  open: (doc: string, anchor: number) => void;
} {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const ed = mountMarkdownSurface({ paneId: "riquadro", documentId: "notes/current.md", parent }, {
    onChange: () => {},
    onSelectionChange: () => {},
    onOpenWikilink: () => {},
    onOpenWikilinkBeside: () => {},
    onOpenPath: () => {},
    onPeekLink: () => {},
    onSearchTag: () => {},
    completions: { searchNotes: async () => [], listTags: async () => [] },
  });
  mounted.push({ ed, parent });
  ed.setMode("source");
  const view = EditorView.findFromDOM(parent)!;
  return {
    ed,
    open: (doc, anchor) => {
      ed.buffer.setDoc(doc);
      view.dispatch({ selection: { anchor } });
      view.focus();
      showContextMenu({ x: 0, y: 0 }, (ed.contextMenu!(null)?.context ?? []).flatMap((entry) =>
        typeof entry === "string" ? [] : [{ label: entry.label, ...(entry.run ? { run: entry.run } : {}) }]));
    },
    menuAt: (doc, anchor, head = anchor) => {
      ed.buffer.setDoc(doc);
      view.dispatch({ selection: { anchor, head } });
      return ed.contextMenu!(null);
    },
  };
}

const labels = (menu: Menu): string[] => (menu?.context ?? []).map((entry) => typeof entry === "string" ? entry : entry.label);
const ids = (menu: Menu): string[] => (menu?.context ?? []).flatMap((entry) => typeof entry === "string" ? [] : [entry.id]);

describe("il tasto destro come nel prototipo", () => {
  it("sulla selezione «Commenta» viene per prima, con Ctrl Alt M (C3, riga 4279)", () => {
    const menu = editor().menuAt("due parole qui\n", 0, 10);
    expect(labels(menu)[0]).toBe(t("editor_menu.comment.add"));
    expect(menu?.context?.[0]).toMatchObject({ action: "markdown.comment.add", icon: "fmt-comment", chord: "Mod-Alt-m" });
  });

  it("sul compito: fatta, Scadenza…, Tipo di elenco ›, poi Incolla (C13, righe 4290–4291)", () => {
    const menu = editor().menuAt("- [ ] fare\n", 8);
    expect(labels(menu)).toEqual([
      t("editor_menu.task.done"), t("editor_menu.task.due"), t("editor_menu.list.kind"), "—", t("editor_menu.paste"),
    ]);
    // La scadenza apre il calendario del compito, come la barra.
    expect((menu?.context ?? []).find((entry) => typeof entry !== "string" && entry.label === t("editor_menu.task.due")))
      .toMatchObject({ action: "markdown.due", icon: "fmt-date" });
  });

  it("sul link: Apri, Apri a lato, poi Sbircia; al link a un file Apri e poi Sbircia (C7, riga 4282)", () => {
    const { menuAt } = editor();
    expect(ids(menuAt("[[Nota uno]]\n", 3)).slice(0, 3)).toEqual(["markdown.link.open", "markdown.link.beside", "markdown.link.peek"]);
    expect(ids(menuAt("[Nota](Nota%20uno.md)\n", 3)).slice(0, 2)).toEqual(["markdown.link.open", "markdown.link.peek"]);
  });
});

// Le voci del menu portano i posti letti quando si è aperto.
describe("il menu aperto mentre la nota cambia", () => {
  const entry = (label: string): HTMLButtonElement | undefined =>
    [...document.querySelectorAll<HTMLButtonElement>("#context-menu button")].find((button) => button.textContent?.includes(label));

  it.each([
    ["un link", "[[Nota uno]]\n", 3, "editor_menu.link.remove"],
    ["un blocco di codice", "```js\nuno\n```\n", 7, "editor_menu.code.unwrap"],
  ] as const)("su %s si chiude, e non scrive sul testo arrivato da un altro riquadro", (_what, doc, at, label) => {
    const { ed, open } = editor();
    open(doc, at);
    const button = entry(t(label));
    expect(button).toBeDefined();
    const arrived = `Testo scritto altrove.\n\n${doc}`;
    ed.buffer.syncDoc({ text: arrived, operation: null });
    button!.click();
    expect(ed.buffer.getDoc()).toBe(arrived);
    expect(entry(t(label))).toBeUndefined();
  });

  it("si chiude quando il testo si ricarica dal file", () => {
    const { ed, open } = editor();
    open("[[Nota uno]]\n", 3);
    const button = entry(t("editor_menu.link.remove"))!;
    ed.buffer.setDoc("Un altro testo, più lungo\n");
    button.click();
    expect(ed.buffer.getDoc()).toBe("Un altro testo, più lungo\n");
  });

  it("resta aperto se arriva lo stesso testo, e la sua voce scrive", () => {
    const { ed, open } = editor();
    open("[[Nota uno]]\n", 3);
    ed.buffer.syncDoc({ text: "[[Nota uno]]\n", operation: null });
    entry(t("editor_menu.link.remove"))!.click();
    expect(ed.buffer.getDoc()).toBe("Nota uno\n");
  });
});

describe("gli appunti che rispondono tardi", () => {
  it("«Incolla» e «Taglia» non cambiano una nota che nel frattempo è in Lettura o di sola lettura", async () => {
    for (const leave of [(ed: MarkdownSurface) => ed.setMode("reading"), (ed: MarkdownSurface) => ed.setReadOnly(true)]) {
      let answer = (): void => {};
      const waiting = new Promise<void>((resolve) => { answer = resolve; });
      const entry = { types: ["text/plain"], getType: async () => new Blob(["nuovo"], { type: "text/plain" }) };
      const undeclare = declareClipboard(() => waiting, { read: () => waiting.then(() => [entry]), write: () => waiting, supports: () => true });
      try {
        const here = editor();
        here.menuAt("due parole", 0, 3)!.clipboard!.run("cut");
        const there = editor();
        there.menuAt("due parole", 0, 0)!.clipboard!.run("paste");
        const still = editor();
        still.menuAt("due parole", 0, 0)!.clipboard!.run("paste");
        leave(here.ed);
        leave(there.ed);
        answer();
        // Quella che si può ancora scrivere riceve il testo: la risposta è arrivata.
        await vi.waitFor(() => expect(still.ed.buffer.getDoc()).toBe("nuovodue parole"));
        expect(there.ed.buffer.getDoc()).toBe("due parole");
        expect(here.ed.buffer.getDoc()).toBe("due parole");
      } finally {
        undeclare();
      }
    }
  });

  it("«Taglia» toglie il testo che ha copiato, anche se nel frattempo se ne è scelto un altro", async () => {
    let answer = (): void => {};
    const waiting = new Promise<void>((resolve) => { answer = resolve; });
    const undeclare = declareClipboard(() => waiting, { read: async () => [], write: () => waiting, supports: () => true });
    try {
      const { ed, menuAt } = editor();
      menuAt("due parole", 0, 3)!.clipboard!.run("cut");
      EditorView.findFromDOM(document.body)!.dispatch({ selection: { anchor: 4, head: 10 } });
      answer();
      await vi.waitFor(() => expect(ed.buffer.getDoc()).not.toBe("due parole"));
      expect(ed.buffer.getDoc()).toBe(" parole");
    } finally {
      undeclare();
    }
  });

  it("«Taglia» non toglie niente se il testo è cambiato mentre gli appunti rispondevano", async () => {
    let answer = (): void => {};
    const waiting = new Promise<void>((resolve) => { answer = resolve; });
    const undeclare = declareClipboard(() => waiting, { read: async () => [], write: () => waiting, supports: () => true });
    try {
      const { ed, menuAt } = editor();
      menuAt("due parole", 0, 3)!.clipboard!.run("cut");
      // Il testo cresce altrove: la scelta è ancora lì, sulle stesse lettere.
      EditorView.findFromDOM(document.body)!.dispatch({ changes: { from: 10, insert: ", e altro" } });
      answer();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(ed.buffer.getDoc()).toBe("due parole, e altro");
    } finally {
      undeclare();
    }
  });
});
