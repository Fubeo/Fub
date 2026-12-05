// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { history } from "@codemirror/commands";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { SurfaceBlockGroup } from "../../../core/registry";
import type { SurfaceMenuEntry, SurfaceMenuItem } from "../../../core/editor-menu";
import { markdownGrammar } from "./grammar";
import { livePreview } from "./livepreview";
import { blocksMode } from "./blocks/index";
import { blockSelection } from "./blocks/selection";
import { markdownBlockGroup, type BlockGroupHost } from "./block-groups";
import { parsedView } from "./test-support";
import { loadLazyParts } from "../../../../ui/lazy-part";

// Il gruppo «Diagramma» della barra di formato (gesti-editor righe 154–156,
// prototipo `data-ctx="diagram"` riga 1565 e i gesti di riga 3914): Stile apre
// il menu dello stile sotto il pulsante, Sorgente apre e chiude il sorgente,
// Ingrandisci porta il disegno a tutta finestra. Nessuno dei tre scrive.

vi.mock("mermaid", () => ({
  default: {
    initialize() {},
    render: async () => ({ svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>' }),
  },
}));

beforeAll(loadLazyParts);

const DOC = "Testo\n\n```mermaid\nflowchart TD\nA-->B\n```\n\n```js\nx\n```\n";
const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

function mount(options: { readOnly?: boolean; anchor?: number } = {}): EditorView {
  const extensions: Extension[] = [
    history(),
    markdown({ base: markdownGrammar }),
    livePreview({ openWikilink() {}, searchTag() {} }),
    EditorState.readOnly.of(options.readOnly === true),
    blocksMode({ page: () => "Nota" }),
  ];
  const view = new EditorView({ parent: document.body, state: EditorState.create({ doc: DOC, selection: { anchor: options.anchor ?? 0 }, extensions }) });
  parsedView(view);
  views.push(view);
  return view;
}

const hostOf = (view: EditorView): BlockGroupHost => ({
  read: (read) => read(view.state),
  write: () => false,
  view: (gesture) => gesture(view),
  editable: () => !view.state.readOnly,
  copy() {},
  openLink() {},
});
const groupAt = (view: EditorView, pos: number | null = null): SurfaceBlockGroup | null => markdownBlockGroup(hostOf(view), pos);
const ids = (group: SurfaceBlockGroup | null): string[] =>
  (group?.items ?? []).map((entry: SurfaceMenuEntry) => (typeof entry === "string" ? entry : entry.id));
const item = (group: SurfaceBlockGroup | null, id: string): SurfaceMenuItem => {
  const found = group?.items.find((entry): entry is SurfaceMenuItem => typeof entry !== "string" && entry.id === id);
  if (!found) throw new Error(`nessuna voce ${id}`);
  return found;
};
function choose(view: EditorView): void {
  const drawing = view.dom.querySelector<HTMLElement>(".mermaid-diagram")!;
  drawing.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, detail: 1, clientX: 20, clientY: 20 }));
}

describe("il gruppo «Diagramma» nella barra di formato", () => {
  it("un diagramma disegnato ha Stile, Sorgente e Ingrandisci; un altro recinto resta «Codice»", () => {
    const view = mount();
    choose(view);
    const group = groupAt(view);
    expect(group?.id).toBe("diagram");
    expect(ids(group)).toEqual(["markdown.diagram.style", "markdown.diagram.source", "markdown.diagram.enlarge"]);
    expect(groupAt(view, DOC.indexOf("x\n"))?.id).toBe("code");
  });

  it("in sola lettura Sorgente non c'è", () => {
    const view = mount({ readOnly: true });
    expect(ids(groupAt(view, DOC.indexOf("flowchart")))).toEqual(["markdown.diagram.style", "markdown.diagram.enlarge"]);
  });

  it("Sorgente apre il sorgente col cursore nel corpo, e di nuovo lo chiude scegliendo il blocco", () => {
    const view = mount();
    choose(view);
    item(groupAt(view), "markdown.diagram.source").run!();
    expect(view.state.field(blockSelection)).toBeNull();
    expect(view.state.selection.main.head).toBe(DOC.indexOf("flowchart"));
    item(groupAt(view), "markdown.diagram.source").run!();
    expect(view.state.field(blockSelection)?.anchor).toBe(DOC.indexOf("```mermaid"));
    expect(view.state.doc.toString()).toBe(DOC);
  });

  it("Stile apre il menu dello stile nel punto sotto il pulsante", () => {
    const view = mount();
    choose(view);
    expect(document.querySelector("[role=menu]")).toBeNull();
    item(groupAt(view), "markdown.diagram.style").run!({ x: 40, y: 60 });
    const menu = document.querySelector<HTMLElement>("[role=menu]");
    expect(menu).not.toBeNull();
    expect(view.state.doc.toString()).toBe(DOC);
  });

  it("Ingrandisci porta il disegno a tutta finestra", async () => {
    const view = mount();
    // Il disegno si fa dopo: si aspetta che ci sia, prima di ingrandirlo.
    await vi.waitFor(() => expect(view.dom.querySelector<HTMLElement>(".mermaid-diagram")?.dataset.state).toBe("ready"));
    choose(view);
    expect(document.querySelector(".lightbox-diagram")).toBeNull();
    item(groupAt(view), "markdown.diagram.enlarge").run!();
    await vi.waitFor(() => expect(document.querySelector(".lightbox-diagram")).not.toBeNull());
    expect(view.state.doc.toString()).toBe(DOC);
  });
});
