// @vitest-environment happy-dom
// Uno script `.js`: la pagina Script (il percorso, le righe, il codice da
// leggere) e il Sorgente, come nel simulatore (`scJsPage`). Niente si esegue.

import { afterEach, describe, expect, it, vi } from "vitest";
import { findTextEditorOrThrow } from "../test-support";
import type { EditorSurface } from "../../core/registry";
import { toggleCounterpart } from "../../core/surface-modes";
import { isScriptDocument, lineAtByte, mountScriptSurface, SCRIPT_MODES, scriptLines, scriptTitle } from "./script";

let surface: EditorSurface | null = null;

afterEach(() => {
  surface?.destroy();
  surface = null;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function mount(text: string) {
  const parent = document.createElement("div");
  parent.className = "pane-editor";
  document.body.append(parent);
  const onChange = vi.fn();
  surface = mountScriptSurface({ paneId: "p1", documentId: "script/conta-parole.js", parent }, { onChange, onSelectionChange: vi.fn() });
  surface.buffer!.setDoc(text);
  return { parent, surface, onChange };
}

describe("uno script .js", () => {
  it("si riconosce dall'estensione, e il resto resta testo", () => {
    expect(isScriptDocument("a/b.js")).toBe(true);
    expect(isScriptDocument("a/b.MJS")).toBe(true);
    expect(isScriptDocument("a/b.cjs")).toBe(true);
    expect(isScriptDocument("a/b.json")).toBe(false);
    expect(isScriptDocument("a/b.txt")).toBe(false);
    expect(scriptTitle("script/conta-parole.js")).toBe("conta-parole");
    expect(scriptLines("a\nb\n")).toBe(3);
  });

  it("ha Script e Sorgente, come il simulatore, e parte da Script", () => {
    expect(SCRIPT_MODES.map((mode) => [mode.id, mode.contextMode, mode.icon])).toEqual([
      ["reading", "reading", "code"],
      ["source", "source", "pencil"],
    ]);
    const { surface, parent } = mount("const a = 1;\n");
    expect(surface.defaultMode).toBe("reading");
    expect(parent.dataset.scriptMode).toBe("reading");
    surface.setMode("source");
    expect(parent.dataset.scriptMode).toBe("source");
    expect(() => surface.setMode("live_preview")).toThrow(RangeError);
    expect(toggleCounterpart(SCRIPT_MODES, "reading")).toBeUndefined();
  });

  it("la pagina mostra il percorso, le righe e il codice com'è scritto", () => {
    const { parent } = mount("// conta\nconst n = 2;");
    const page = parent.querySelector<HTMLElement>(".script-page")!;
    expect(page.querySelector(".cm-fub-page-title")!.textContent).toBe("conta-parole");
    expect(page.querySelector(".script-file-path")!.textContent).toBe("script/conta-parole.js");
    expect(page.querySelector(".script-meta")!.textContent).toBe("2 righe · JavaScript");
    expect(page.querySelector(".script-code code")!.textContent).toBe("// conta\nconst n = 2;");
  });

  it("una riga sola si dice al singolare", () => {
    const { parent } = mount("x");
    expect(parent.querySelector(".script-meta")!.textContent).toBe("1 riga · JavaScript");
  });

  it("ciò che si scrive nel Sorgente arriva alla pagina quando torna davanti", () => {
    const { surface, parent, onChange } = mount("a();");
    surface.setMode("source");
    findTextEditorOrThrow(parent).dispatch({ changes: { from: 0, insert: "b();\n" }, userEvent: "input" });
    expect(onChange).toHaveBeenCalledTimes(1);
    surface.setMode("reading");
    expect(parent.querySelector(".script-code code")!.textContent).toBe("b();\na();");
    expect(parent.querySelector(".script-meta")!.textContent).toBe("2 righe · JavaScript");
  });

  it("Ctrl+Z vale nel Sorgente; nella pagina il tasto passa", () => {
    const { surface, parent } = mount("a();");
    expect(surface.history!("undo")).toBeNull();
    surface.setMode("source");
    findTextEditorOrThrow(parent).dispatch({ changes: { from: 0, insert: "b" }, userEvent: "input" });
    expect(surface.history!("undo")).toBe(true);
    expect(surface.buffer!.getDoc()).toBe("a();");
  });

  it("non esegue il codice: niente eval né Function", () => {
    const evalSpy = vi.spyOn(globalThis, "eval");
    const FunctionSpy = vi.spyOn(globalThis, "Function");
    mount("globalThis.__preso = true;");
    expect(evalSpy).not.toHaveBeenCalled();
    expect(FunctionSpy).not.toHaveBeenCalled();
    expect((globalThis as { __preso?: boolean }).__preso).toBeUndefined();
  });

  it("la pagina ha l'icona dello script, un nome per il codice e si tiene da parte", () => {
    const { parent, surface } = mount("const a = 1;");
    const page = parent.querySelector<HTMLElement>(".script-page")!;
    expect(page.querySelector(".cm-fub-page-icon")!.textContent).toBe("📜");
    expect(page.querySelector(".script-code")!.getAttribute("aria-label")).toBeTruthy();
    expect(surface.parking).toEqual({ weight: 1 });
    surface.setMode("source");
    expect(page.hidden).toBe(true);
    surface.setMode("reading");
    expect(page.hidden).toBe(false);
  });

  it("un cambio da un altro riquadro ridisegna la pagina dopo una pausa", () => {
    vi.useFakeTimers();
    try {
      const { parent, surface } = mount("a");
      surface.buffer!.syncDoc("a\nb");
      expect(parent.querySelector(".script-code code")!.textContent).toBe("a");
      vi.advanceTimersByTime(200);
      expect(parent.querySelector(".script-code code")!.textContent).toBe("a\nb");
    } finally {
      vi.useRealTimers();
    }
  });

  it("dalla pagina un rimando porta alla riga, senza passare al Sorgente", () => {
    expect(lineAtByte("ab\ncd\nef", 0)).toBe(0);
    expect(lineAtByte("ab\ncd\nef", 4)).toBe(1);
    expect(lineAtByte("è\nx", 3)).toBe(1);
    const { parent, surface } = mount("a\nb\nc");
    expect(surface.reveal!({ span: { start: 4, end: 5 } } as never)).toBe(true);
    expect(parent.dataset.scriptMode).toBe("reading");
  });

  it("Ctrl+F dalla pagina passa al Sorgente e apre la sua barra dopo il fuoco dell'ospite", async () => {
    const parent = document.createElement("div");
    parent.className = "pane-editor";
    document.body.append(parent);
    // L'ospite fa come il controller: cambia modalità, poi dà il fuoco.
    const requestMode = vi.fn((mode: string) => {
      surface!.setMode(mode);
      surface!.focus?.();
    });
    surface = mountScriptSurface({ paneId: "p1", documentId: "script/conta-parole.js", parent }, { onChange: vi.fn(), onSelectionChange: vi.fn(), requestMode });
    surface.buffer!.setDoc("const conta = 1;\n");
    expect(surface.find?.()).toBe(true);
    expect(requestMode).toHaveBeenCalledWith("source");
    expect(parent.dataset.scriptMode).toBe("source");
    // La barra si apre dopo il fuoco dell'ospite, che altrimenti riporterebbe
    // il cursore nel testo (il campo lo prende aprendosi: `select()`).
    expect(parent.querySelector(".cm-search")).toBeNull();
    await Promise.resolve();
    expect(parent.querySelector(".cm-search input[name=search]")).not.toBeNull();
  });

  it("senza un ospite che cambia modalità, Ctrl+F dalla pagina lascia fare alla shell", () => {
    const { surface, parent } = mount("const a = 1;\n");
    expect(surface.find?.()).toBe(false);
    expect(parent.dataset.scriptMode).toBe("reading");
    expect(parent.querySelector(".cm-search")).toBeNull();
  });

  it("smontata, il riquadro torna pulito", () => {
    const { parent } = mount("a();");
    surface!.destroy();
    surface = null;
    expect(parent.dataset.scriptMode).toBeUndefined();
    expect(parent.querySelector(".script-page")).toBeNull();
  });
});
