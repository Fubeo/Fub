// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { history } from "@codemirror/commands";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdownGrammar } from "./grammar";
import { livePreview } from "./livepreview";
import { blocksMode } from "./blocks/index";
import { blockSelection } from "./blocks/selection";
import { parsedView } from "./test-support";
import { isBaseEmbedSource } from "./base-embed-live";

// UX-513: un clic sulla cornice della Base incorporata (la testata, il
// bordo) non la scambia col riferimento grezzo «Clienti.base#Tabella». Coi
// Blocchi la sceglie, e scelta resta Base; senza, non fa niente. Il
// riferimento si scrive col doppio clic o col cursore che entra da tastiera.

const EMBED = "![[Clienti.base#Tabella]]";
const DOC = `# Clienti\n\nSopra.\n\n${EMBED}\n\nSotto.`;
const AT = DOC.indexOf(EMBED);
const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

function mount(options: { blocks?: boolean } = {}): EditorView {
  const extensions: Extension[] = [
    history(),
    markdown({ base: markdownGrammar }),
    livePreview({ openWikilink() {}, searchTag() {} }),
  ];
  if (options.blocks !== false) extensions.push(blocksMode({ page: () => "Clienti" }));
  const view = new EditorView({ parent: document.body, state: EditorState.create({ doc: DOC, selection: { anchor: 0 }, extensions }) });
  parsedView(view);
  views.push(view);
  return view;
}

/// Il blocco reso della Base, o `null` se si vede il riferimento.
const frame = (view: EditorView): HTMLElement | null =>
  Array.from(view.dom.querySelectorAll<HTMLElement>(".cm-markdown-block")).find((block) => block.textContent?.includes("Clienti.base")) ?? null;
/// La riga sorgente del riferimento, se si vede.
const sourceLine = (view: EditorView): HTMLElement | null =>
  Array.from(view.dom.querySelectorAll<HTMLElement>(".cm-line")).find((line) => line.textContent?.includes("Clienti.base")) ?? null;

function mousedown(view: EditorView, detail = 1): boolean {
  const target = frame(view)!;
  const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, detail, clientX: 20, clientY: 20 });
  target.dispatchEvent(event);
  // Il rilascio: finché il tasto è premuto la sorgente non si apre.
  view.contentDOM.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0, detail }));
  return event.defaultPrevented;
}

describe("la Base incorporata in Scrittura", () => {
  it("riconosce soltanto un paragrafo che è l'embed di un .base", () => {
    expect(isBaseEmbedSource(EMBED)).toBe(true);
    expect(isBaseEmbedSource("![[Liste/Clienti.BASE]]")).toBe(true);
    expect(isBaseEmbedSource("![[Clienti]]")).toBe(false);
    expect(isBaseEmbedSource("![[Clienti.base#^riga]]")).toBe(false);
    expect(isBaseEmbedSource(`Vedi ${EMBED}`)).toBe(false);
    expect(isBaseEmbedSource("![[.base]]")).toBe(false);
  });

  it("coi Blocchi il clic sulla cornice la sceglie, e resta Base", () => {
    const view = mount();
    expect(frame(view)).not.toBeNull();
    expect(mousedown(view)).toBe(true);
    expect(view.state.field(blockSelection)?.anchor).toBe(AT);
    expect(sourceLine(view)).toBeNull();
    expect(frame(view)).not.toBeNull();
  });

  it("senza Blocchi il clic sulla cornice lascia il cursore dov'era", () => {
    const view = mount({ blocks: false });
    expect(mousedown(view)).toBe(true);
    expect(view.state.selection.main.head).toBe(0);
    expect(sourceLine(view)).toBeNull();
    expect(frame(view)).not.toBeNull();
  });

  it("il doppio clic, gesto esplicito, apre il riferimento", () => {
    const view = mount();
    mousedown(view, 1);
    expect(mousedown(view, 2)).toBe(true);
    expect(view.state.field(blockSelection)).toBeNull();
    expect(view.state.selection.main.head).toBe(AT + EMBED.length);
    expect(sourceLine(view)).not.toBeNull();
  });

  it("il cursore che entra nella riga da tastiera mostra il riferimento", () => {
    const view = mount();
    view.dispatch({ selection: { anchor: AT }, userEvent: "select" });
    expect(sourceLine(view)).not.toBeNull();
  });
});
