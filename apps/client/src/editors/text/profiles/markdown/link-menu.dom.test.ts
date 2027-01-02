// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { EditorView } from "@codemirror/view";
import "../../../../i18n/strings";
import { mountMarkdownSurface, type MarkdownSurface } from "./surface";
import type { SurfaceMenuItem } from "../../../core/editor-menu";

// Il menu del tasto destro su un link, nell'ordine del prototipo (menu
// «Link alla nota»): Apri, Apri a lato, Sbircia; poi Copia il link e Togli
// il link. Anteprima e «Modifica il link…» sono in più, tenute.
// La testata e la voce che apre dicono che cosa c'è dall'altra parte (un PDF,
// un'immagine, un foglio…); un destinatario che manca si dice tale e non si
// apre.

type Menu = ReturnType<NonNullable<MarkdownSurface["contextMenu"]>>;
const entries = (menu: Menu): SurfaceMenuItem[] => (menu?.context ?? []).filter((entry): entry is SurfaceMenuItem => typeof entry !== "string");
const ids = (menu: Menu) => (menu?.context ?? []).map((entry) => (typeof entry === "string" ? entry : entry.id));
const item = (menu: Menu, id: string) => entries(menu).find((entry) => entry.id === id);

/// `targets`: il documento a cui l'indice risolve ogni pagina (`null` manca).
function surface(targets: Record<string, string | null> = {}, asked: (path: string) => void = () => {}): { ed: MarkdownSurface; menuAt(doc: string): Menu; parent: HTMLElement } {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const ed = mountMarkdownSurface({ paneId: "riquadro", documentId: "notes/current.md", parent }, {
    onChange: () => {},
    onSelectionChange: () => {},
    onOpenWikilink: () => {},
    onOpenWikilinkBeside: () => {},
    onOpenPath: () => {},
    onOpenPathBeside: () => {},
    onPeekLink: () => {},
    onSearchTag: () => {},
    completions: { searchNotes: async () => [], listTags: async () => [] },
    pageIcons: {
      icon: () => null,
      missing: (page) => targets[page] === null,
      target: (page, from) => {
        expect(from).toBe("notes/current.md");
        return page in targets ? targets[page] : undefined;
      },
      targetPath: (path, from) => {
        expect(from).toBe("notes/current.md");
        asked(path);
        return path in targets ? targets[path] : undefined;
      },
      watch: () => () => {},
    },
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
    const { ed, menuAt, parent } = surface({ "Altra nota": "Altra nota.md" });
    // In Sorgente «Modifica il link…» non c'è: la finestra del link è della Scrittura.
    const menu = menuAt("[[Altra nota]]\n");
    const open = ids(menu);
    expect(open.slice(0, 3)).toEqual(["markdown.link.open", "markdown.link.beside", "markdown.link.peek"]);
    expect(open.filter((id) => id.startsWith("markdown.")).slice(3)).toEqual(["markdown.link.copy", "markdown.link.remove"]);
    expect(menu?.target.label).toBe("Link alla nota");
    expect(item(menu, "markdown.link.open")?.label).toBe("Apri");
    ed.destroy();
    parent.remove();
  });

  it("a un titolo di questa nota: Apri porta il cursore lì, senza cercare un file", () => {
    const { ed, menuAt, parent } = surface();
    const menu = menuAt("[giù](#due-parole)\n\n# Uno\n\n## Due parole\n\nfine\n");
    expect(ids(menu)).not.toContain("markdown.link.peek");
    item(menu, "markdown.link.open")!.run!();
    const { state } = EditorView.findFromDOM(parent)!;
    expect(state.doc.lineAt(state.selection.main.head).text).toBe("## Due parole");
    ed.destroy();
    parent.remove();
  });

  it("a un indirizzo che non si può seguire non offre di aprirlo", () => {
    const { ed, menuAt, parent } = surface();
    expect(ids(menuAt("[sito](//esempio.it/a)\n")).filter((id) => id.startsWith("markdown.link."))).toEqual(["markdown.link.copy", "markdown.link.remove"]);
    ed.destroy();
    parent.remove();
  });

  it("a un percorso che manca: lo dice, non lo apre e offre di cercarlo", () => {
    const { ed, menuAt, parent } = surface({ "allegati/Bando gara.pdf#page=2": null, "capitoli/Uno.md#Titolo": null });
    const pdf = menuAt("[Bando](allegati/Bando%20gara.pdf#page=2)\n");
    expect(pdf?.target.label).toBe("PDF che manca");
    expect(ids(pdf).slice(0, 2)).toEqual(["markdown.link.not_found", "markdown.link.search"]);
    expect(item(pdf, "markdown.link.search")?.find).toEqual({ where: "vault", query: "Bando gara" });
    const nota = menuAt("[Uno](capitoli/Uno.md#Titolo)\n");
    for (const id of ["markdown.link.open", "markdown.link.beside", "markdown.link.peek", "markdown.link.create"]) {
      expect(ids(pdf)).not.toContain(id);
      expect(ids(nota)).not.toContain(id);
    }
    ed.destroy();
    parent.remove();
  });

  it("il puntatore su un link a un percorso lo fa cercare, prima del menu", () => {
    const asked: string[] = [];
    const { ed, menuAt, parent } = surface({}, (path) => asked.push(path));
    menuAt("[Uno](capitoli/Uno%20bis.md#Titolo)\n\nfine\n");
    asked.length = 0;
    ed.setMode("live_preview");
    EditorView.findFromDOM(parent)!.dispatch({ selection: { anchor: 38 } });
    const link = parent.querySelector(".cm-fub-link[data-fub-href]")!;
    link.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(asked).toEqual(["capitoli/Uno bis.md#Titolo"]);
    ed.destroy();
    parent.remove();
  });

  it("un indirizzo di posta si apre, ma non «nel browser»", () => {
    const { ed, menuAt, parent } = surface();
    expect(item(menuAt("[Ada](mailto:ada@example.org)\n"), "markdown.link.web")?.label).toBe("Apri");
    expect(item(menuAt("[Sito](https://example.org)\n"), "markdown.link.web")?.label).toBe("Apri nel browser");
    ed.destroy();
    parent.remove();
  });

  it("a un file per percorso: Apri, Apri a lato, poi Sbircia", () => {
    const { ed, menuAt, parent } = surface();
    expect(ids(menuAt("[Rapporto](rapporto.md)\n")).slice(0, 3)).toEqual(["markdown.link.open", "markdown.link.beside", "markdown.link.peek"]);
    ed.destroy();
    parent.remove();
  });

  // Una riga per specie: il nome scritto, il documento risolto, la testata e la voce che apre.
  const kinds: [string, string, string | null, string, string, string][] = [
    ["PDF", "[[Bando.pdf]]", "allegati/Bando.pdf", "Link al PDF", "Apri il PDF", "book"],
    ["immagine", "[[Foto mare.png]]", "img/Foto mare.png", "Link all'immagine", "Apri l'immagine", "image"],
    ["foglio", "[[Conti.xlsx]]", "Conti.xlsx", "Link al foglio", "Apri il foglio", "format-sheet"],
    ["documento", "[[Lettera.docx]]", "Lettera.docx", "Link al documento", "Apri il documento", "format-word"],
    ["disegno", "[[Schema.svg]]", "Schema.svg", "Link al disegno", "Apri il disegno", "format-drawing"],
    ["lavagna, col nome nudo che l'indice risolve", "[[Mappa]]", "Mappa.canvas", "Link alla lavagna", "Apri la lavagna", "dashboard"],
    ["file qualunque", "[[archivio.zip]]", "archivio.zip", "Link al file", "Apri il file", "archive"],
  ];
  for (const [what, doc, resolved, head, open, icon] of kinds) {
    it(`a un ${what}: la testata e «Apri» dicono che cosa è`, () => {
      const page = doc.slice(2, -2);
      const { ed, menuAt, parent } = surface({ [page]: resolved });
      const menu = menuAt(`${doc}\n`);
      expect(menu?.target).toMatchObject({ kind: "wikilink", label: head, icon });
      expect(item(menu, "markdown.link.open")?.label).toBe(open);
      expect(ids(menu).slice(0, 3)).toEqual(["markdown.link.open", "markdown.link.beside", "markdown.link.peek"]);
      ed.destroy();
      parent.remove();
    });
  }

  it("prima che l'indice risponda, la specie viene dal nome scritto", () => {
    const { ed, menuAt, parent } = surface();
    const menu = menuAt("[[Bando.pdf]]\n");
    expect(menu?.target.label).toBe("Link al PDF");
    expect(item(menu, "markdown.link.open")?.label).toBe("Apri il PDF");
    ed.destroy();
    parent.remove();
  });

  it("a un PDF per percorso: la stessa testata del wikilink", () => {
    const { ed, menuAt, parent } = surface();
    const menu = menuAt("[Bando](allegati/Bando%20gara.pdf)\n");
    expect(menu?.target).toMatchObject({ kind: "link", label: "Link al PDF", icon: "book" });
    expect(item(menu, "markdown.link.open")?.label).toBe("Apri il PDF");
    ed.destroy();
    parent.remove();
  });

  it("a un PDF incorporato: «PDF incorporato»", () => {
    const { ed, menuAt, parent } = surface({ "Bando.pdf": "Bando.pdf" });
    expect(menuAt("![[Bando.pdf]]\n")?.target.label).toBe("PDF incorporato");
    ed.destroy();
    parent.remove();
  });

  it("a una nota che manca: lo dice, offre di crearla e di cercarla, non Sbircia", () => {
    const { ed, menuAt, parent } = surface({ "Idea nuova": null });
    const menu = menuAt("[[Idea nuova]]\n");
    expect(menu?.target).toMatchObject({ label: "Nota che non c'è ancora", icon: "notes" });
    expect(ids(menu).filter((id) => id.startsWith("markdown."))).toEqual(["markdown.link.create", "markdown.link.search", "markdown.link.copy", "markdown.link.remove"]);
    expect(item(menu, "markdown.link.create")?.label).toBe("Crea la nota");
    expect(item(menu, "markdown.link.search")?.find).toEqual({ where: "vault", query: "Idea nuova" });
    ed.destroy();
    parent.remove();
  });

  it("un punto nel nome di una nota che manca non ne taglia la ricerca", () => {
    const { ed, menuAt, parent } = surface({ "Rapporto 1.5": null, "Rapporto 1.5.md": null });
    for (const name of ["Rapporto 1.5", "Rapporto 1.5.md"]) {
      expect(item(menuAt(`[[${name}]]\n`), "markdown.link.search")?.find).toEqual({ where: "vault", query: "Rapporto 1.5" });
    }
    ed.destroy();
    parent.remove();
  });

  it.each([
    ["[[Nota#Titolo]]", "Nota#Titolo"],
    ["[[Nota#^b1]]", "Nota#^b1"],
    ["[[Nota#Titolo|Nota]]", "Nota"],
    ["[[Nota]]", "Nota"],
    ["[[#Titolo]]", "Titolo"],
  ])("«Togli il link» lascia ciò che si leggeva: %s", (link, left) => {
    const { ed, menuAt, parent } = surface({});
    item(menuAt(`${link}\n`), "markdown.link.remove")!.run!();
    expect(EditorView.findFromDOM(parent)!.state.doc.toString()).toBe(`${left}\n`);
    ed.destroy();
    parent.remove();
  });

  it("a un PDF che manca: lo dice, non lo apre (creerebbe una nota) e offre di cercarlo", () => {
    const { ed, menuAt, parent } = surface({ "Scena.pdf": null });
    const menu = menuAt("[[Scena.pdf]]\n");
    expect(menu?.target).toMatchObject({ label: "PDF che manca", icon: "book" });
    const all = ids(menu);
    expect(all).not.toContain("markdown.link.open");
    expect(all).not.toContain("markdown.link.create");
    expect(all).not.toContain("markdown.link.peek");
    expect(all).not.toContain("markdown.link.beside");
    expect(item(menu, "markdown.link.not_found")).toMatchObject({ enabled: false, label: "Non è nel vault" });
    expect(item(menu, "markdown.link.search")?.find).toEqual({ where: "vault", query: "Scena" });
    expect(all).toContain("markdown.link.copy");
    ed.destroy();
    parent.remove();
  });
});
