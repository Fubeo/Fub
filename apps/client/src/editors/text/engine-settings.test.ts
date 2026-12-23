// @vitest-environment happy-dom
import { smartLists } from "./smart-lists";
import { pasteHtml } from "./paste-html";
import { propertiesDisplay } from "./properties-display";
import { liveReveal } from "./live-reveal";
import { tabMovesFocus } from "./tab-exit";
import { EDITOR_TAB_FOCUS_KEY } from "../core/tab-exit";
import { softCursor } from "./soft-cursor";
import { describe, expect, it, vi } from "vitest";
import { getCM } from "@replit/codemirror-vim";
import { EditorView } from "@codemirror/view";
import type { SettingEntry } from "../../host/contract";
import { settings } from "../../host/query";
import { forwardNotice } from "../../state/kernel";
import {
  createTextEngine,
  EDITOR_CLOSE_BRACKETS_KEY,
  EDITOR_LINE_NUMBERS_KEY,
  EDITOR_FOLD_GUTTER_KEY,
  EDITOR_SMART_LISTS_KEY,
  EDITOR_INDENT_GUIDES_KEY,
  EDITOR_CURSOR_BLINK_KEY,
  EDITOR_SOFT_CURSOR_KEY,
  EDITOR_PASTE_HTML_KEY,
  EDITOR_LIVE_REVEAL_KEY,
  EDITOR_PROPERTIES_KEY,
  EDITOR_RTL_KEY,
  EDITOR_SPELLCHECK_KEY,
  EDITOR_VIM_KEY,
} from "./engine";

vi.mock("../../host/query", () => ({ settings: vi.fn() }));
const setSetting = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("../../host/ipc", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../host/ipc")>();
  return { ...real, api: { ...real.api, setSetting } };
});

function entry(key: string, value: boolean): SettingEntry {
  return {
    spec: {
      key, label: key, description: "", group: "Editor", scope: "machine",
      kind: { kind: "toggle", default: key === EDITOR_SPELLCHECK_KEY },
      program_writable: false,
    },
    value,
    source: "machine",
  };
}

describe("text input settings", () => {
  it("applies setting changes on the same view and stops listening after destroy", async () => {
    const read = vi.mocked(settings);
    read.mockResolvedValueOnce([entry(EDITOR_SPELLCHECK_KEY, true), entry(EDITOR_VIM_KEY, false)]);
    const host = document.createElement("div");
    document.body.append(host);
    const engine = createTextEngine(host, { onChange: () => {}, onSelectionChange: () => {} });
    const view = EditorView.findFromDOM(host)!;
    engine.setDoc("שלום");
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    read.mockResolvedValue([entry(EDITOR_SPELLCHECK_KEY, false), entry(EDITOR_VIM_KEY, true)]);
    forwardNotice({
      event: { type: "setting_changed", key: EDITOR_VIM_KEY, scope: "machine" },
      origin: { actor: { kind: "user" }, batch: null },
    });
    await vi.waitFor(() => expect(getCM(view)).not.toBeNull());
    expect(view.contentDOM.getAttribute("spellcheck")).toBe("false");
    expect(engine.getDoc()).toBe("שלום");
    engine.destroy();
    const calls = read.mock.calls.length;
    forwardNotice({
      event: { type: "setting_changed", key: EDITOR_SPELLCHECK_KEY, scope: "machine" },
      origin: { actor: { kind: "user" }, batch: null },
    });
    expect(read).toHaveBeenCalledTimes(calls);
    host.remove();
  });

  it("a field keeps its fixed layout and never reads the writing preferences", async () => {
    const read = vi.mocked(settings);
    read.mockReset();
    read.mockResolvedValue([entry(EDITOR_SPELLCHECK_KEY, true), entry(EDITOR_VIM_KEY, true)]);
    const document_ = document.createElement("div");
    const field = document.createElement("div");
    document.body.append(document_, field);
    const text = createTextEngine(document_, { onChange: () => {}, onSelectionChange: () => {} });
    const cell = createTextEngine(field, { onChange: () => {}, onSelectionChange: () => {}, field: true });
    const view = EditorView.findFromDOM(field)!;
    await vi.waitFor(() => expect(getCM(EditorView.findFromDOM(document_)!)).not.toBeNull());
    forwardNotice({
      event: { type: "setting_changed", key: EDITOR_VIM_KEY, scope: "machine" },
      origin: { actor: { kind: "user" }, batch: null },
    });
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    expect(getCM(view)).toBeNull();
    expect(field.querySelector(".cm-lineNumbers")).toBeNull();
    expect(document_.querySelector(".cm-lineNumbers")).not.toBeNull();
    expect(view.contentDOM.getAttribute("spellcheck")).toBe("false");
    text.destroy();
    cell.destroy();
    document_.remove();
    field.remove();
  });

  it("il testo da destra a sinistra gira la stessa vista e torna indietro", async () => {
    const read = vi.mocked(settings);
    read.mockReset();
    read.mockResolvedValue([entry(EDITOR_RTL_KEY, true)]);
    const host = document.createElement("div");
    document.body.append(host);
    const engine = createTextEngine(host, { onChange: () => {}, onSelectionChange: () => {} });
    const view = EditorView.findFromDOM(host)!;
    await vi.waitFor(() => expect(view.contentDOM.getAttribute("dir")).toBe("rtl"));
    read.mockResolvedValue([entry(EDITOR_RTL_KEY, false)]);
    forwardNotice({
      event: { type: "setting_changed", key: EDITOR_RTL_KEY, scope: "machine" },
      origin: { actor: { kind: "user" }, batch: null },
    });
    // Spento, torna la direzione che il testo dice da sé.
    await vi.waitFor(() => expect(view.contentDOM.getAttribute("dir")).toBe("auto"));
    engine.destroy();
    host.remove();
  });

  it("il margine di piegatura e la chiusura delle parentesi si spengono dalla stessa vista", async () => {
    const read = vi.mocked(settings);
    read.mockReset();
    read.mockResolvedValue([]);
    const host = document.createElement("div");
    document.body.append(host);
    const engine = createTextEngine(host, { onChange: () => {}, onSelectionChange: () => {} });
    const view = EditorView.findFromDOM(host)!;
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    expect(host.querySelector(".cm-foldGutter")).not.toBeNull();
    const typeBracket = () => {
      view.dispatch({ selection: { anchor: 0 } });
      const handled = view.state.facet(EditorView.inputHandler).some((h) => h(view, 0, 0, "(", () => view.state.update({ changes: { from: 0, insert: "(" } })));
      return { handled, text: view.state.doc.toString() };
    };
    expect(typeBracket().handled).toBe(true);
    read.mockResolvedValue([entry(EDITOR_FOLD_GUTTER_KEY, false), entry(EDITOR_CLOSE_BRACKETS_KEY, false)]);
    forwardNotice({
      event: { type: "setting_changed", key: EDITOR_FOLD_GUTTER_KEY, scope: "machine" },
      origin: { actor: { kind: "user" }, batch: null },
    });
    await vi.waitFor(() => expect(host.querySelector(".cm-foldGutter")).toBeNull());
    expect(view.state.facet(EditorView.inputHandler).some((h) => h(view, 0, 0, "(", () => view.state.update({}))))
      .toBe(false);
    engine.destroy();
    host.remove();
  });

  it("gli elenchi intelligenti seguono l'impostazione", async () => {
    const read = vi.mocked(settings);
    read.mockReset();
    read.mockResolvedValue([]);
    const host = document.createElement("div");
    document.body.append(host);
    const engine = createTextEngine(host, { onChange: () => {}, onSelectionChange: () => {} });
    const view = EditorView.findFromDOM(host)!;
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    expect(view.state.facet(smartLists)).toBe(true);
    read.mockResolvedValue([entry(EDITOR_SMART_LISTS_KEY, false)]);
    forwardNotice({
      event: { type: "setting_changed", key: EDITOR_SMART_LISTS_KEY, scope: "machine" },
      origin: { actor: { kind: "user" }, batch: null },
    });
    await vi.waitFor(() => expect(view.state.facet(smartLists)).toBe(false));
    expect(view.state.facet(pasteHtml)).toBe(true);
    read.mockResolvedValue([entry(EDITOR_PASTE_HTML_KEY, false)]);
    forwardNotice({
      event: { type: "setting_changed", key: EDITOR_PASTE_HTML_KEY, scope: "machine" },
      origin: { actor: { kind: "user" }, batch: null },
    });
    await vi.waitFor(() => expect(view.state.facet(pasteHtml)).toBe(false));
    engine.destroy();
    host.remove();
  });

  it("editor.tab-focus: di serie Tab rientra; accesa, Tab esce dal testo sulla stessa vista (UX-205)", async () => {
    const read = vi.mocked(settings);
    read.mockReset();
    read.mockResolvedValue([]);
    const host = document.createElement("div");
    document.body.append(host);
    const engine = createTextEngine(host, { onChange: () => {}, onSelectionChange: () => {} });
    const view = EditorView.findFromDOM(host)!;
    engine.setDoc("- voce\n- altra");
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    view.focus();
    view.dispatch({ selection: { anchor: 9 } });
    const tab = () => {
      const event = new KeyboardEvent("keydown", { key: "Tab", keyCode: 9, bubbles: true, cancelable: true });
      view.contentDOM.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(view.state.facet(tabMovesFocus)).toBe(false);
    expect(tab()).toBe(true);
    read.mockResolvedValue([entry(EDITOR_TAB_FOCUS_KEY, true)]);
    forwardNotice({
      event: { type: "setting_changed", key: EDITOR_TAB_FOCUS_KEY, scope: "machine" },
      origin: { actor: { kind: "user" }, batch: null },
    });
    await vi.waitFor(() => expect(view.state.facet(tabMovesFocus)).toBe(true));
    const before = view.state.doc.toString();
    expect(tab()).toBe(false);
    expect(view.state.doc.toString()).toBe(before);
    read.mockResolvedValue([entry(EDITOR_TAB_FOCUS_KEY, false)]);
    forwardNotice({
      event: { type: "setting_changed", key: EDITOR_TAB_FOCUS_KEY, scope: "machine" },
      origin: { actor: { kind: "user" }, batch: null },
    });
    await vi.waitFor(() => expect(view.state.facet(tabMovesFocus)).toBe(false));
    expect(tab()).toBe(true);
    engine.destroy();
    host.remove();
  });

  it("le guide di rientro si accendono dall'impostazione e disegnano un fondo sulle righe rientrate", async () => {
    const read = vi.mocked(settings);
    read.mockReset();
    read.mockResolvedValue([]);
    const host = document.createElement("div");
    document.body.append(host);
    const engine = createTextEngine(host, { onChange: () => {}, onSelectionChange: () => {} });
    engine.setDoc("- uno\n    - due\n");
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    const guided = () => host.querySelectorAll<HTMLElement>(".cm-line[style*='repeating-linear-gradient']").length;
    expect(guided()).toBe(0);
    read.mockResolvedValue([entry(EDITOR_INDENT_GUIDES_KEY, true)]);
    forwardNotice({
      event: { type: "setting_changed", key: EDITOR_INDENT_GUIDES_KEY, scope: "machine" },
      origin: { actor: { kind: "user" }, batch: null },
    });
    await vi.waitFor(() => expect(guided()).toBe(1));
    engine.destroy();
    host.remove();
  });

  it("editor.cursor-blink: di serie il cursore sta fermo, la preferenza lo fa lampeggiare", async () => {
    const read = vi.mocked(settings);
    read.mockReset();
    read.mockResolvedValue([]);
    const host = document.createElement("div");
    document.body.append(host);
    const engine = createTextEngine(host, { onChange: () => {}, onSelectionChange: () => {} });
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    const rate = () => host.querySelector<HTMLElement>(".cm-cursorLayer")?.style.animationDuration;
    expect(rate()).toBe("0ms");
    read.mockResolvedValue([entry(EDITOR_CURSOR_BLINK_KEY, true)]);
    forwardNotice({
      event: { type: "setting_changed", key: EDITOR_CURSOR_BLINK_KEY, scope: "machine" },
      origin: { actor: { kind: "user" }, batch: null },
    });
    await vi.waitFor(() => expect(rate()).toBe("1200ms"));
    engine.destroy();
    host.remove();
  });

  it("editor.soft-cursor: di serie spento, la preferenza accende il cursore morbido dei Blocchi", async () => {
    const read = vi.mocked(settings);
    read.mockReset();
    read.mockResolvedValue([]);
    const host = document.createElement("div");
    document.body.append(host);
    const engine = createTextEngine(host, { onChange: () => {}, onSelectionChange: () => {} });
    const view = EditorView.findFromDOM(host)!;
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    expect(view.state.facet(softCursor)).toBe(false);
    read.mockResolvedValue([entry(EDITOR_SOFT_CURSOR_KEY, true)]);
    forwardNotice({
      event: { type: "setting_changed", key: EDITOR_SOFT_CURSOR_KEY, scope: "machine" },
      origin: { actor: { kind: "user" }, batch: null },
    });
    await vi.waitFor(() => expect(view.state.facet(softCursor)).toBe(true));
    engine.destroy();
    host.remove();
  });

  it("editor.properties sceglie come Live mostra il frontmatter, e un valore ignoto vale il default, le righe", async () => {
    const read = vi.mocked(settings);
    read.mockReset();
    read.mockResolvedValue([]);
    const host = document.createElement("div");
    document.body.append(host);
    const engine = createTextEngine(host, { onChange: () => {}, onSelectionChange: () => {} });
    const view = EditorView.findFromDOM(host)!;
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    expect(view.state.facet(propertiesDisplay)).toBe("visible");
    const change = (value: string) => {
      read.mockResolvedValue([{ ...entry(EDITOR_PROPERTIES_KEY, false), value }]);
      forwardNotice({
        event: { type: "setting_changed", key: EDITOR_PROPERTIES_KEY, scope: "machine" },
        origin: { actor: { kind: "user" }, batch: null },
      });
    };
    change("source");
    await vi.waitFor(() => expect(view.state.facet(propertiesDisplay)).toBe("source"));
    change("tabella");
    await vi.waitFor(() => expect(view.state.facet(propertiesDisplay)).toBe("visible"));
    engine.destroy();
    host.remove();
  });

  it("editor.live-reveal cambia la Live aperta senza perdere selezione e undo, e un valore ignoto è «elemento»", async () => {
    const read = vi.mocked(settings);
    read.mockReset();
    read.mockResolvedValue([]);
    const host = document.createElement("div");
    document.body.append(host);
    const engine = createTextEngine(host, { onChange: () => {}, onSelectionChange: () => {} });
    const view = EditorView.findFromDOM(host)!;
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    expect(view.state.facet(liveReveal)).toBe("elemento");
    view.dispatch({ changes: { from: 0, insert: "a **b** c" }, userEvent: "input" });
    view.dispatch({ selection: { anchor: 4 } });
    const change = (value: string) => {
      read.mockResolvedValue([{ ...entry(EDITOR_LIVE_REVEAL_KEY, false), value }]);
      forwardNotice({
        event: { type: "setting_changed", key: EDITOR_LIVE_REVEAL_KEY, scope: "machine" },
        origin: { actor: { kind: "user" }, batch: null },
      });
    };
    change("mai");
    await vi.waitFor(() => expect(view.state.facet(liveReveal)).toBe("mai"));
    expect(view.state.selection.main.head).toBe(4);
    expect(engine.historyDepth().undo).toBe(1);
    change("ovunque");
    await vi.waitFor(() => expect(view.state.facet(liveReveal)).toBe("elemento"));
    engine.destroy();
    host.remove();
  });

  it("il tasto destro sul margine mostra o nasconde numeri di riga e frecce, non sul testo né in un campo", async () => {
    const read = vi.mocked(settings);
    read.mockReset();
    read.mockResolvedValue([]);
    const host = document.createElement("div");
    const field = document.createElement("div");
    document.body.append(host, field);
    const engine = createTextEngine(host, { onChange: () => {}, onSelectionChange: () => {} });
    const cell = createTextEngine(field, { onChange: () => {}, onSelectionChange: () => {}, field: true });
    await vi.waitFor(() => expect(host.querySelector(".cm-gutters")).not.toBeNull());
    const press = (target: Element) => {
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 4, clientY: 4 });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(press(host.querySelector(".cm-content")!)).toBe(false);
    expect(document.getElementById("context-menu")).toBeNull();
    expect(press(field.querySelector(".cm-content")!)).toBe(false);
    expect(press(host.querySelector(".cm-gutters")!)).toBe(true);
    const items = [...document.querySelectorAll<HTMLButtonElement>("#context-menu [role=menuitem]")];
    expect(items.map((item) => item.textContent)).toEqual([
      "Nascondi i numeri di riga",
      "Nascondi le frecce per piegare",
      "Piega tutto",
      "Apri tutto",
    ]);
    items[0]!.click();
    expect(setSetting).toHaveBeenCalledWith("editor.line-numbers", false);
    engine.destroy();
    cell.destroy();
    host.remove();
    field.remove();
  });
});

describe("preferenze all'apertura", () => {
  it("una vista nuova parte dalle preferenze lette dall'ultima, e tre cambi insieme sono un disegno solo", async () => {
    const read = vi.mocked(settings);
    read.mockReset();
    read.mockResolvedValue([entry(EDITOR_LINE_NUMBERS_KEY, false), entry(EDITOR_SPELLCHECK_KEY, false), entry(EDITOR_VIM_KEY, true)]);
    const first = document.createElement("div");
    document.body.append(first);
    const one = createTextEngine(first, { onChange: () => {}, onSelectionChange: () => {} });
    const view = EditorView.findFromDOM(first)!;
    const dispatch = vi.spyOn(view, "dispatch");
    await vi.waitFor(() => expect(getCM(view)).not.toBeNull());
    // Vim, numeri di riga e correttore cambiano in una transazione sola.
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(first.querySelector(".cm-lineNumbers")).toBeNull();
    expect(view.contentDOM.getAttribute("spellcheck")).toBe("false");
    // La seconda vista nasce già così, prima che la rilettura arrivi.
    read.mockReturnValue(new Promise(() => {}));
    const second = document.createElement("div");
    document.body.append(second);
    const two = createTextEngine(second, { onChange: () => {}, onSelectionChange: () => {} });
    const view2 = EditorView.findFromDOM(second)!;
    expect(second.querySelector(".cm-lineNumbers")).toBeNull();
    expect(view2.contentDOM.getAttribute("spellcheck")).toBe("false");
    expect(getCM(view2)).not.toBeNull();
    one.destroy();
    two.destroy();
    first.remove();
    second.remove();
  });
});
