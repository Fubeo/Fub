// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { EditorView } from "@codemirror/view";
import { t } from "../../../../i18n/strings";
import { mountMarkdownSurface, type MarkdownSurface } from "./surface";

// Le voci del tasto destro allineate al prototipo «Fub, la cornice nuova»
// (`docs/misure/gesti-editor/formule-lanciatore-menu-pagina.md`, righe C3,
// C7, C13). Le altre voci degli stessi menu le prova `surface.test.ts`.

type Menu = ReturnType<NonNullable<MarkdownSurface["contextMenu"]>>;

const mounted: { ed: MarkdownSurface; parent: HTMLElement }[] = [];
afterEach(() => {
  for (const { ed, parent } of mounted.splice(0)) {
    ed.destroy();
    parent.remove();
  }
});

function editor(): { menuAt: (doc: string, anchor: number, head?: number) => Menu } {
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
