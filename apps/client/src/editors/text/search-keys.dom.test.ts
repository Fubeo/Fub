// @vitest-environment happy-dom
import { closeSearchPanel, openSearchPanel, SearchQuery, searchPanelOpen, setSearchQuery } from "@codemirror/search";
import { type EditorView, runScopeHandlers } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";
import { createTextEngine } from "./engine";
import { findTextEditorOrThrow } from "./test-support";

const key = (init: KeyboardEventInit) => new KeyboardEvent("keydown", { ctrlKey: true, bubbles: true, cancelable: true, ...init });
const graph = () => key({ key: "G", keyCode: 71, shiftKey: true });

describe("Ctrl+Maiusc+G dentro una nota", () => {
  afterEach(() => document.body.replaceChildren());

  function mount(): EditorView {
    const host = document.createElement("div");
    document.body.append(host);
    createTextEngine(host, { onChange: () => {}, onSelectionChange: () => {} }).setDoc("gatto cane gatto cane gatto");
    return findTextEditorOrThrow(host);
  }

  it("a barra chiusa passa alla shell, che apre il grafo", () => {
    const view = mount();
    const event = graph();
    view.contentDOM.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(searchPanelOpen(view.state)).toBe(false);
  });

  it("a barra aperta torna al risultato precedente", () => {
    const view = mount();
    openSearchPanel(view);
    (document.activeElement as HTMLElement | null)?.blur();
    view.dispatch({ selection: { anchor: 22 }, effects: setSearchQuery.of(new SearchQuery({ search: "gatto" })) });
    expect(runScopeHandlers(view, graph(), "search-panel")).toBe(true);
    expect(view.state.selection.main.from).toBe(11);
    closeSearchPanel(view);
    expect(runScopeHandlers(view, graph(), "editor")).toBe(false);
  });

  it("Ctrl+G resta «trova il successivo»", () => {
    const view = mount();
    view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: "gatto" })) });
    expect(runScopeHandlers(view, key({ key: "g", keyCode: 71 }), "editor")).toBe(true);
  });
});
