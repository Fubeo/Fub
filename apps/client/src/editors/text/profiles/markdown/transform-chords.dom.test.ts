// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mountMarkdownSurface } from "./surface";

// Le scorciatoie che lo stile del blocco, «Trasforma in» e i menu mostrano
// accanto ai blocchi di testo (`docs/misure/gesti-editor/scrittura.md`, riga
// 119): in Scrittura la serie Ctrl Alt del prototipo (riga 3412), che
// `transformKeymap` esegue davvero; in Sorgente l'accordo del testo.

describe("gli accordi dei blocchi di testo", () => {
  it("in Scrittura dicono la serie Ctrl Alt del prototipo, in Sorgente l'accordo del testo", () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const ed = mountMarkdownSurface({ paneId: "riquadro", documentId: "Nota.md", parent }, {
      onChange: () => {},
      onSelectionChange: () => {},
      onOpenWikilink: () => {},
      onOpenPath: () => {},
      onSearchTag: () => {},
      completions: { searchNotes: async () => [], listTags: async () => [] },
    });
    ed.setMode("live_preview");
    const chord = (id: string) => ed.editorActions.chord(id);
    expect(chord("markdown.paragraph")).toBe("Mod-Alt-0");
    expect(chord("markdown.heading.1")).toBe("Mod-Alt-1");
    expect(chord("markdown.heading.2")).toBe("Mod-Alt-2");
    expect(chord("markdown.heading.3")).toBe("Mod-Alt-3");
    expect(chord("markdown.list.task")).toBe("Mod-Alt-4");
    expect(chord("markdown.list.bullet")).toBe("Mod-Alt-5");
    expect(chord("markdown.list.ordered")).toBe("Mod-Alt-6");
    expect(chord("markdown.details")).toBe("Mod-Alt-7");
    expect(chord("markdown.codeblock")).toBe("Mod-Alt-8");
    // La citazione non ha un tasto nella serie: nessun accordo inventato.
    expect(chord("markdown.quote")).toBeNull();
    ed.setMode("source");
    expect(chord("markdown.list.bullet")).toBe("Mod-Shift-8");
    expect(chord("markdown.heading.2")).toBeNull();
    ed.destroy();
    parent.remove();
  });
});
