// @vitest-environment happy-dom
//
// Lo YAML chiuso e il primo H1 che dice il nome della nota non si vedono: li
// mostra la testata. Un'azione data col cursore lì davanti (una nota appena
// aperta, un pulsante della barra, il lanciatore) agisce sul testo che si vede.
import { undo } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";
import { MARKDOWN_ACTIONS } from "../actions";
import { prose } from "../commands";
import { belowTitle } from "./header-guard";
import { mountMarkdownSurface, type MarkdownSurface } from "../surface";

const mounted: MarkdownSurface[] = [];
afterEach(() => {
  for (const surface of mounted.splice(0)) surface.destroy();
  document.body.replaceChildren();
});

function open(text: string): EditorView {
  const parent = document.createElement("div");
  document.body.append(parent);
  const surface = mountMarkdownSurface({ paneId: `riquadro-${mounted.length}`, documentId: "Beta.md", parent }, {
    onChange: () => {},
    onSelectionChange: () => {},
    onOpenWikilink: () => {},
    onOpenPath: () => {},
    onSearchTag: () => {},
    completions: { searchNotes: async () => [], listTags: async () => [] },
  });
  mounted.push(surface);
  surface.buffer.setDoc(text);
  return EditorView.findFromDOM(parent.querySelector<HTMLElement>(".cm-editor")!)!;
}

const FRONT = "---\nstato: a\n---\n";
const run = (view: EditorView, id: string): boolean => MARKDOWN_ACTIONS.get(id)!.run(view);
const text = (view: EditorView): string => view.state.doc.toString();

describe("un'azione col cursore prima di ciò che la testata copre", () => {
  for (const front of [FRONT, ""]) {
    const where = front ? "con le proprietà" : "senza proprietà";
    it(`${where}: scrive sotto il titolo, nel testo che si vede`, () => {
      for (const [id, after] of [
        ["markdown.bold", "# Beta\n\n****Testo.\n"],
        ["markdown.heading.2", "# Beta\n\n## Testo.\n"],
        ["markdown.list.bullet", "# Beta\n\n- Testo.\n"],
        ["markdown.rule", "# Beta\n\nTesto.\n\n---\n"],
      ] as const) {
        const view = open(`${front}# Beta\n\nTesto.\n`);
        run(view, id);
        expect([id, text(view)]).toEqual([id, front + after]);
      }
    });
  }

  it("una nota con le proprietà e senza titolo: il testo che si vede comincia sotto lo YAML", () => {
    for (const [id, after] of [
      ["markdown.bold", "****Testo.\n"],
      ["markdown.heading.2", "## Testo.\n"],
      ["markdown.list.bullet", "- Testo.\n"],
      ["markdown.rule", "Testo.\n\n---\n"],
    ] as const) {
      const view = open(`${FRONT}Testo.\n`);
      run(view, id);
      expect([id, text(view)]).toEqual([id, FRONT + after]);
    }
    const bare = open("---\nstato: a\n---");
    run(bare, "markdown.list.bullet");
    expect(text(bare)).toBe("---\nstato: a\n---\n- ");
  });

  it("l'accordo della tastiera fa come il pulsante", () => {
    const view = open(`${FRONT}# Beta\n\nTesto.\n`);
    prose(({ state, dispatch }) => {
      dispatch(state.update({ changes: { from: state.selection.main.head, insert: "****" } }));
      return true;
    })(view);
    expect(text(view)).toBe(`${FRONT}# Beta\n\n****Testo.\n`);
  });

  it("una nota col solo titolo riceve il testo su una riga sua", () => {
    for (const end of ["", "\n", "\n\n"]) {
      const view = open(`# Beta${end}`);
      run(view, "markdown.list.bullet");
      expect(text(view).replace(/^# Beta\n+/, "§")).toBe("§- ");
    }
  });

  it("nello YAML aperto e in un commento sopra il titolo il cursore resta dov'è", () => {
    const yaml = open(`${FRONT}# Beta\n\nTesto.\n`);
    yaml.dispatch({ selection: { anchor: 9 } });
    expect(belowTitle(yaml.state)).toBeNull();
    const comment = open("<!-- nota -->\n# Beta\n\nTesto.\n");
    comment.dispatch({ selection: { anchor: 5 } });
    expect(belowTitle(comment.state)).toBeNull();
  });

  it("si annulla in un colpo", () => {
    for (const before of [`${FRONT}# Beta\n\nTesto.\n`, "# Beta"]) {
      const view = open(before);
      run(view, "markdown.list.bullet");
      expect(text(view)).not.toBe(before);
      undo(view);
      expect(text(view)).toBe(before);
    }
  });

  it("un cursore già nel testo resta dov'è, e un titolo che si vede si cambia", () => {
    const view = open("# Beta\n\nUno.\n\nDue.\n");
    view.dispatch({ selection: { anchor: 14 } });
    run(view, "markdown.heading.2");
    expect(text(view)).toBe("# Beta\n\nUno.\n\n## Due.\n");
    const other = open("# Altro\n\nUno.\n");
    run(other, "markdown.heading.2");
    expect(text(other)).toBe("## Altro\n\nUno.\n");
  });
});
