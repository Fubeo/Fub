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
    const back = key(view, "Tab", true);
    expect(back.defaultPrevented).toBe(false);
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
    expect(key(view, "Tab", true).defaultPrevented).toBe(false);
    expect(view.state.doc.toString()).toBe("- voce\n- altra");
    key(view, "Escape");
    expect(hint(view)).toBeNull();
  });
});
