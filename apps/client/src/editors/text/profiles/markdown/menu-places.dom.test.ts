// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { t } from "../../../../i18n/strings";
import { blockAt } from "./block-groups";
import { toggleBulletList } from "./commands";
import { mountMarkdownSurface, type EditorSlashHost, type MarkdownSurface, type MarkdownSurfaceOptions } from "./surface";
import { parsed } from "./test-support";

// Il tasto destro dove il posto sotto il cursore è meno ovvio: una selezione
// che tocca il codice o una tabella, le righe delle proprietà, un titolo senza
// sezione, un'immagine che manca, un paragrafo di più righe.

type Menu = ReturnType<NonNullable<MarkdownSurface["contextMenu"]>>;

const mounted: { ed: MarkdownSurface; parent: HTMLElement }[] = [];
// Le misure di happy-dom sono tutte zero: il formato si calcola lo stesso.
beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const { ed, parent } of mounted.splice(0)) {
    ed.destroy();
    parent.remove();
  }
});

const slash = {
  currentDoc: () => "notes/current.md",
  onEffect: vi.fn(),
  notify: vi.fn(),
  flushPendingSave: vi.fn(async () => []),
  publishContext: vi.fn(async () => {}),
  menu: {
    enabled: () => true,
    panel: () => ({ dom: document.createElement("div"), listId: "lista", update() {}, key: () => false, placed() {}, close() {} }),
    chosen: vi.fn(),
    palette: vi.fn(),
  },
} satisfies EditorSlashHost;

/// Un editor col documento dato; `‹` e `›` segnano il cursore o la selezione.
function open(marked: string, options: Partial<MarkdownSurfaceOptions> = {}) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const ed = mountMarkdownSurface({ paneId: "riquadro", documentId: "notes/current.md", parent }, {
    onChange: () => {},
    onSelectionChange: () => {},
    onOpenWikilink: () => {},
    onOpenPath: () => {},
    onSearchTag: () => {},
    completions: { searchNotes: async () => [], listTags: async () => [] },
    ...options,
  });
  mounted.push({ ed, parent });
  ed.setMode("source");
  const doc = marked.replace(/[‹›]/g, "");
  ed.buffer.setDoc(doc);
  const view = EditorView.findFromDOM(parent)!;
  ensureSyntaxTree(view.state, view.state.doc.length, 5000);
  const anchor = marked.indexOf("‹");
  const end = marked.indexOf("›");
  view.dispatch({ selection: { anchor, head: end < 0 ? anchor : end - 1 } });
  return { ed, view, parent, menu: ed.contextMenu!(null) };
}

const items = (menu: Menu) => (menu?.context ?? []).flatMap((entry) => typeof entry === "string" ? [] : [entry]);
const ids = (menu: Menu): string[] => items(menu).map((entry) => entry.id);
const offers = (menu: Menu): string[] =>
  Object.entries(menu?.clipboard?.offers ?? {}).filter(([, can]) => can).map(([op]) => op);

describe("la selezione e il codice", () => {
  it("il codice scelto si taglia e si copia dalla barra, e «Incolla» non c'è due volte", () => {
    const { menu } = open("```js\n‹uno› due\n```\n");
    expect(menu?.target.kind).toBe("code");
    expect(offers(menu)).toEqual(expect.arrayContaining(["cut", "copy", "paste"]));
    expect(ids(menu)).not.toContain("markdown.paste");
    expect(ids(menu)).toContain("markdown.code.language");
  });

  it("senza una selezione resta «Incolla» fra le voci", () => {
    const { menu } = open("```js\nuno‹ due\n```\n");
    expect(menu?.clipboard).toBeUndefined();
    expect(ids(menu)).toContain("markdown.paste");
  });

  it("una selezione che finisce nel codice o nella tabella è una selezione", () => {
    for (const doc of ["prima ‹riga\n\n```js\nuno› due\n```\n", "prima ‹riga\n\n| a | b |\n| - | - |\n| 1› | 2 |\n"]) {
      const { menu } = open(doc);
      expect(menu?.target.kind, doc).toBe("selection");
      expect(offers(menu), doc).toEqual(expect.arrayContaining(["cut", "copy", "paste"]));
    }
  });
});

describe("la tabella in Sorgente", () => {
  it("ha il suo menu anche senza i bordi e in una citazione, e le voci si possono fare", () => {
    for (const doc of ["a | b\n--- | ---\n1‹ | 2\n", "> | a | b |\n> | - | - |\n> | 1‹ | 2 |\n"]) {
      const { ed, menu } = open(doc);
      expect(menu?.target.kind, doc).toBe("table");
      expect(ed.editorActions.state("markdown.table.row.after").enabled, doc).toBe(true);
    }
  });

  it("in fondo all'ultima riga le voci restano accese e scrivono", () => {
    const { ed } = open("| a | b |\n| - | - |\n| 1 | 2 |‹\n\nfine\n");
    expect(ed.editorActions.state("markdown.table.row.after").enabled).toBe(true);
    ed.editorActions.run("markdown.table.row.after");
    expect(ed.buffer.getDoc()).toBe("| a | b |\n| - | - |\n| 1 | 2 |\n| | |\n\nfine\n");
  });

  it("un testo fra due sbarre non è una tabella, né nel menu né nella barra", () => {
    const { menu, view } = open("| solo testo‹ |\n");
    expect(menu?.target.kind).toBe("text");
    expect(blockAt(view.state, 3)).toBeNull();
  });
});

describe("le righe delle proprietà", () => {
  it("hanno il menu delle proprietà con gli appunti, senza voci che riscrivono lo YAML", () => {
    for (const doc of ["---\ntitolo: ab‹c\n---\ntesto\n", "---\ntags:\n  - u‹no\n---\ntesto\n", "---\n‹titolo: abc›\n---\ntesto\n"]) {
      const { menu } = open(doc);
      expect(menu?.target.kind, doc).toBe("properties");
      expect(offers(menu), doc).toContain("paste");
      expect(ids(menu), doc).toEqual(["markdown.property.add", "markdown.property.copy", "markdown.property.clear"]);
    }
    expect(open("---\ntitolo: abc\n---\nte‹sto\n").menu?.target.kind).toBe("text");
  });

  it("un link scritto lì ha ancora il suo menu", () => {
    expect(open('---\nsu: "[[Ca‹sa]]"\n---\n').menu?.target.kind).toBe("wikilink");
  });

  it("titoli, elenchi, citazioni e recinti lì sono spenti, dalla barra e dalla tastiera", () => {
    const doc = "---\ntitolo: abc\n---\ntesto\n";
    for (const marked of ["---\ntitolo: ab‹c\n---\ntesto\n", "‹---\ntitolo: abc\n---\ntesto›\n"]) {
      const { ed, view } = open(marked);
      for (const id of ["markdown.heading.1", "markdown.list.bullet", "markdown.list.task", "markdown.quote", "markdown.codeblock", "markdown.table"]) {
        expect(ed.editorActions.state(id).enabled, id).toBe(false);
        expect(ed.editorActions.run(id), id).toBe(false);
      }
      expect(toggleBulletList(view)).toBe(false);
      expect(ed.buffer.getDoc()).toBe(doc);
    }
    // In cima alla nota l'azione scende nel testo, come sempre.
    const top = open("‹---\ntitolo: abc\n---\ntesto\n");
    expect(top.menu?.target.kind).toBe("text");
    expect(top.ed.editorActions.run("markdown.heading.1")).toBe(true);
    expect(top.ed.buffer.getDoc()).toBe("---\ntitolo: abc\n---\n# testo\n");
    const body = open("---\ntitolo: abc\n---\nte‹sto\n").ed;
    expect(body.editorActions.run("markdown.heading.1")).toBe(true);
    expect(body.buffer.getDoc()).toBe("---\ntitolo: abc\n---\n# testo\n");
  });
});

describe("il titolo senza sezione", () => {
  it("«Piega la sezione» c'è solo dove c'è qualcosa da piegare", () => {
    expect(ids(open("# Vuo‹to\n# Altro\n").menu)).not.toContain("markdown.heading.fold");
    expect(ids(open("# Pie‹no\n\ntesto\n").menu)).toContain("markdown.heading.fold");
  });
});

describe("«Inserisci un blocco…»", () => {
  const insert = (marked: string): string => {
    const { ed, menu } = open(marked, { slash });
    items(menu).find((entry) => entry.id === "markdown.insert_block")!.run!();
    return ed.buffer.getDoc();
  };
  it("apre il «/» sotto il blocco, come il «+» della maniglia", () => {
    expect(insert("pri‹ma\nseconda\n\ndopo\n")).toBe("prima\nseconda\n\n/\n\ndopo\n");
    expect(insert("- u‹no\n- due\n")).toBe("- uno\n- /\n- due\n");
    expect(insert("uno\n‹\ndue\n")).toBe("uno\n/\ndue\n");
  });
});

describe("l'immagine che non si può aprire", () => {
  /// Il menu sulla figura resa, in Scrittura, e ciò che le sue voci aprono.
  const pictureMenu = (image: string, there: string | null) => {
    const opened: string[] = [];
    const { ed, parent } = open(`‹Prima\n\n${image}\n`, {
      onOpenWikilink: (page) => void opened.push(page),
      onOpenPath: (path) => void opened.push(path),
      onShowFile: (target) => void opened.push(target.value),
      pageIcons: { icon: () => null, watch: () => ({ dispose() {} }), target: () => there, targetPath: () => there } as unknown as MarkdownSurfaceOptions["pageIcons"],
    });
    ed.setMode("live_preview");
    const figure = parent.querySelector<HTMLElement>(".cm-fub-image[data-fub-image]")!;
    expect(figure).not.toBeNull();
    vi.spyOn(document, "elementFromPoint").mockReturnValue(figure);
    return { menu: ed.contextMenu!({ x: 1, y: 1 }), opened };
  };

  it.each(["![[foto.png]]", "![Foto](foto.png)"])("%s che manca lo dice, e non offre di aprirla", (image) => {
    const { menu } = pictureMenu(image, null);
    expect(items(menu)[0]).toMatchObject({ id: "markdown.link.not_found", enabled: false });
    for (const id of ["markdown.image.open", "markdown.image.outside", "markdown.image.reveal"]) expect(ids(menu)).not.toContain(id);
    expect(ids(menu)).toContain("markdown.image.replace");
  });

  it("il file si cerca già quando il puntatore passa sulla figura", () => {
    const asked: string[] = [];
    const { ed, parent } = open("‹Prima\n\n![Foto](foto.png)\n", {
      pageIcons: { icon: () => null, watch: () => ({ dispose() {} }), targetPath: (path: string) => void asked.push(path) } as unknown as MarkdownSurfaceOptions["pageIcons"],
    });
    ed.setMode("live_preview");
    asked.length = 0;
    parent.querySelector(".cm-fub-image[data-fub-image]")!.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(asked).toEqual(["foto.png"]);
  });

  it("del web si apre nel browser, non come un file del vault", () => {
    const { menu } = pictureMenu("![Foto](https://esempio.it/foto.png)", null);
    expect(items(menu)[0]).toMatchObject({ id: "markdown.link.web", label: t("editor_menu.link.browser") });
    expect(ids(menu)).not.toContain("markdown.image.reveal");
  });

  it("che c'è tiene le sue voci", () => {
    const { menu, opened } = pictureMenu("![[foto.png]]", "foto.png");
    expect(menu?.target.kind).toBe("image");
    items(menu).find((entry) => entry.id === "markdown.image.open")!.run!();
    expect(opened).toEqual(["foto.png"]);
  });
});

it("il gruppo della barra riconosce la tabella senza bordi, dalla sua prima riga", () => {
  const doc = "x\n\na | b\n--- | ---\n1 | 2\n";
  const state = parsed(EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] }));
  expect(blockAt(state, doc.indexOf("1"))).toEqual({ kind: "table", start: 3 });
});
