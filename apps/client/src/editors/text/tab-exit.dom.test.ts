// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { indentWithTab } from "@codemirror/commands";
import { EditorState, Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { markdownGrammar } from "./profiles/markdown/grammar";
import { livePreview } from "./profiles/markdown/livepreview";
import { liveReveal } from "./live-reveal";
import { blocksMode } from "./profiles/markdown/blocks/index";
import { blockSelection } from "./profiles/markdown/blocks/selection";
import { handlesView } from "./profiles/markdown/blocks/handles";
import { blockModel } from "./profiles/markdown/blocks/model";
import { openSlashMenu, slashMenuExtension, type SlashMenuSource } from "./profiles/markdown/slash";
import { parsedView } from "./profiles/markdown/test-support";
import { tabExitOnEscape, tabMovesFocus } from "./tab-exit";

// UX-205: nel testo di una nota Tab rientra, ed Esc non liberava mai il Tab,
// perché Esc lo prende la selezione dei blocchi. Chi usa solo la tastiera
// restava chiuso nel testo. Esc poi Tab ne esce, e il lettore di schermo lo
// sente dire; l'impostazione `editor.tab-focus` fa uscire Tab sempre.

const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

/// La nota come la monta il motore: i Blocchi, il Tab che rientra e l'Esc
/// libero che concede l'uscita.
function mount(doc: string, anchor: number, extra: Extension = []): EditorView {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      selection: { anchor },
      extensions: [
        markdown({ base: markdownGrammar }),
        livePreview({ openWikilink() {}, searchTag() {} }),
        Prec.highest(liveReveal.of("mai")),
        blocksMode({ page: () => "Nota", notify: vi.fn() }),
        keymap.of([indentWithTab]),
        tabExitOnEscape,
        extra,
      ],
    }),
  });
  parsedView(view);
  views.push(view);
  view.focus();
  return view;
}

/// Un tasto vero sul contenuto: passa dall'ascoltatore di CodeMirror, che è
/// quello che guarda il modo «Tab sposta il fuoco».
const KEY_CODES: Record<string, number> = { Tab: 9, Escape: 27, a: 65 };
function key(view: EditorView, name: string, shiftKey = false): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: name, keyCode: KEY_CODES[name], shiftKey, bubbles: true, cancelable: true });
  view.contentDOM.dispatchEvent(event);
  return event;
}
const hint = (view: EditorView) => view.dom.querySelector(".cm-announced .cm-fub-tab-exit")?.textContent ?? null;

describe("uscire dal testo con la tastiera", () => {
  it("di serie Tab rientra e resta nel testo", () => {
    const view = mount("- voce\n- altra", 9);
    const tab = key(view, "Tab");
    expect(tab.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe("- voce\n  - altra");
  });

  it("Esc poi Tab esce: il Tab non scrive e il lettore di schermo lo ha sentito", () => {
    const view = mount("- voce\n- altra", 9);
    key(view, "Escape");
    expect(view.state.field(blockSelection), "Esc fa ancora il suo lavoro").not.toBeNull();
    expect(hint(view)).toBe("Premi Tab per uscire dal testo, Maiusc+Tab per tornare indietro.");
    const tab = key(view, "Tab");
    expect(tab.defaultPrevented, "lo spostamento lo fa il browser").toBe(false);
    expect(view.state.doc.toString()).toBe("- voce\n- altra");
  });

  it("Esc poi Maiusc+Tab esce all'indietro", () => {
    const view = mount("- voce\n  - altra", 11);
    key(view, "Escape");
    key(view, "Tab", true);
    // Indietro c'è la testata della pagina: il fuoco va alla sua ultima voce.
    expect(document.activeElement?.closest(".cm-fub-page")).not.toBeNull();
    expect(view.state.doc.toString()).toBe("- voce\n  - altra");
  });

  it("Maiusc+Tab senza nome, come lo passa WebKitGTK, esce all'indietro", () => {
    const view = mount("- voce\n  - altra", 11);
    key(view, "Escape");
    const tab = new KeyboardEvent("keydown", { key: "Unidentified", code: "Tab", keyCode: 9, shiftKey: true, bubbles: true, cancelable: true });
    view.contentDOM.dispatchEvent(tab);
    expect(document.activeElement?.closest(".cm-fub-page")).not.toBeNull();
    expect(view.state.doc.toString()).toBe("- voce\n  - altra");
  });

  it("un tasto dopo Esc ritira l'uscita, e Tab torna a rientrare", () => {
    const view = mount("- voce\n- altra", 9);
    key(view, "Escape");
    key(view, "Escape");
    key(view, "a");
    const tab = key(view, "Tab");
    expect(tab.defaultPrevented).toBe(true);
  });

  it("Esc che chiude il menu «/» non concede l'uscita: Tab dopo resta nel testo", () => {
    const source: SlashMenuSource = {
      enabled: () => true,
      // Come il pannello vero: Esc lo chiude, e il tasto è preso.
      panel: (events) => ({
        dom: document.createElement("div"),
        listId: "lista",
        update() {},
        key: (event: KeyboardEvent) => event.key === "Escape" && (events.dismiss(), true),
        placed() {},
        close() {},
      }),
      choose() {},
    };
    const view = mount("Testo", 2, slashMenuExtension(source));
    const handles = view.plugin(handlesView)!;
    const block = view.state.field(blockModel).blocks[0]!;
    handles.shown = { from: block.from, depth: block.depth };
    handles.addBlock();
    expect(openSlashMenu(view.state)).not.toBeNull();
    key(view, "Escape");
    expect(openSlashMenu(view.state)).toBeNull();
    expect(hint(view)).toBeNull();
    expect(key(view, "Tab").defaultPrevented).toBe(true);
  });

  it("con l'impostazione accesa Tab e Maiusc+Tab escono sempre, ed Esc non ha niente da dire", () => {
    const view = mount("- voce\n- altra", 9, tabMovesFocus.of(true));
    view.setTabFocusMode(true);
    expect(key(view, "Tab").defaultPrevented).toBe(false);
    key(view, "Tab", true);
    expect(document.activeElement?.closest(".cm-fub-page"), "Maiusc+Tab va alla testata").not.toBeNull();
    expect(view.state.doc.toString()).toBe("- voce\n- altra");
    view.focus();
    key(view, "Escape");
    expect(hint(view)).toBeNull();
  });
});

// La testata della pagina (icona, strumenti, titolo, proprietà) è un widget
// dentro il contenuto di CodeMirror: lasciato al browser, il Tab che esce dal
// testo andava al suo primo controllo, «Aggiungi un'icona» sopra il titolo, e
// Maiusc+Tab la saltava. L'ordine del Tab è quello che si vede: la testata,
// il testo, la regione dopo.
describe("l'ordine del Tab intorno al testo", () => {
  /// La nota fra un controllo prima e uno dopo, come nella finestra.
  function framed(doc: string, anchor: number, extra: Extension = []) {
    const before = document.createElement("button");
    before.textContent = "Prima";
    document.body.append(before);
    const view = mount(doc, anchor, extra);
    const after = document.createElement("button");
    after.textContent = "Dopo";
    document.body.append(after);
    const header = view.contentDOM.querySelector<HTMLElement>(":scope > .cm-fub-page")!;
    return { view, before, after, header };
  }
  const label = (element: Element | null) => element?.getAttribute("aria-label") || element?.textContent?.trim() || element?.className;

  it("Esc poi Tab va alla regione dopo l'editor, non alla testata sopra il testo", () => {
    const { view, after, header } = framed("Testo della nota", 3);
    expect(header.querySelector('[data-tool="icon"]'), "la testata ha «Aggiungi un'icona»").not.toBeNull();
    key(view, "Escape");
    const tab = key(view, "Tab");
    expect(tab.defaultPrevented, "lo spostamento è nostro").toBe(true);
    expect(label(document.activeElement)).toBe(label(after));
    expect(view.state.doc.toString()).toBe("Testo della nota");
  });

  // Esc ha selezionato il blocco del cursore: il giro nella testata non
  // tocca la selezione, e tornando si ritrova quella.
  it("Esc poi Maiusc+Tab torna all'ultima voce della testata, e da lì Tab rientra nel testo con la sua selezione", () => {
    const { view, header } = framed("Testo della nota", 3);
    key(view, "Escape");
    const selected = view.state.selection;
    key(view, "Tab", true);
    const stops = [...header.querySelectorAll<HTMLElement>("button, input, textarea, [tabindex]:not([tabindex='-1'])")];
    const last = stops[stops.length - 1]!;
    expect(document.activeElement).toBe(last);
    const back = new KeyboardEvent("keydown", { key: "Tab", keyCode: 9, bubbles: true, cancelable: true });
    last.dispatchEvent(back);
    expect(back.defaultPrevented).toBe(true);
    expect(view.hasFocus).toBe(true);
    expect(view.state.selection.eq(selected)).toBe(true);
  });

  it("con l'impostazione accesa vale lo stesso ordine", () => {
    const { view, after } = framed("Testo della nota", 3, tabMovesFocus.of(true));
    view.setTabFocusMode(true);
    key(view, "Tab");
    expect(label(document.activeElement)).toBe(label(after));
  });

  it("dopo l'ultimo controllo della finestra si riparte dal primo, mai dentro l'editor", () => {
    const { view, before, after } = framed("Testo della nota", 3);
    after.remove();
    key(view, "Escape");
    key(view, "Tab");
    expect(document.activeElement).toBe(before);
  });

  it("un Tab che il testo prende (il rientro) resta del testo", () => {
    const { view } = framed("- voce\n- altra", 9);
    expect(key(view, "Tab").defaultPrevented).toBe(true);
    expect(view.hasFocus).toBe(true);
    expect(view.state.doc.toString()).toBe("- voce\n  - altra");
  });
});
