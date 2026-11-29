// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { EditorView } from "@codemirror/view";
import "../../../../i18n/strings";
import { mountMarkdownSurface, type MarkdownSurface } from "./surface";

// Il menu del tasto destro su un link, nell'ordine del prototipo (menu
// «Link alla nota»): Apri, Apri a lato, Sbircia; poi Copia il link e Togli
// il link. Anteprima e «Modifica il link…» sono in più, tenute.

type Menu = ReturnType<NonNullable<MarkdownSurface["contextMenu"]>>;
const ids = (menu: Menu) => (menu?.context ?? []).map((entry) => (typeof entry === "string" ? entry : entry.id));

function surface(): { ed: MarkdownSurface; menuAt(doc: string): Menu; parent: HTMLElement } {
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
  const view = EditorView.findFromDOM(parent)!;
  ed.setMode("source");
  return {
    ed,
    parent,
    menuAt(doc) {
      ed.buffer.setDoc(doc);
      view.dispatch({ selection: { anchor: 3 } });
      return ed.contextMenu!(null);
    },
  };
}

describe("il menu di un link", () => {
  it("a una nota: Apri, Apri a lato, Sbircia, poi Copia e Togli", () => {
    const { ed, menuAt, parent } = surface();
    // In Sorgente «Modifica il link…» non c'è: la finestra del link è della Scrittura.
    const open = ids(menuAt("[[Altra nota]]\n"));
    expect(open.slice(0, 3)).toEqual(["markdown.link.open", "markdown.link.beside", "markdown.link.peek"]);
    expect(open.filter((id) => id.startsWith("markdown.")).slice(3)).toEqual(["markdown.link.copy", "markdown.link.remove"]);
    ed.destroy();
    parent.remove();
  });

  it("a un file per percorso: Apri, poi Sbircia", () => {
    const { ed, menuAt, parent } = surface();
    expect(ids(menuAt("[Rapporto](rapporto.md)\n")).slice(0, 2)).toEqual(["markdown.link.open", "markdown.link.peek"]);
    ed.destroy();
    parent.remove();
  });
});
