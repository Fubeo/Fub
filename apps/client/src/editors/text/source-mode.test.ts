// @vitest-environment happy-dom
// Il Sorgente accanto a una superficie che non è di testo (la Base): una sola
// delle due si vede, il testo scritto va alla sessione come una battuta e la
// superficie lo riceve quando torna davanti.

import { afterEach, describe, expect, it, vi } from "vitest";
import { baseSourceMode, baseSurfaceModes } from "../base/data";
import { findTextEditorOrThrow } from "./test-support";
import type { EditorSurface, SurfaceMountContext } from "../core/registry";
import type { DocumentUpdate, EditorChange } from "../core/text-operation";
import { withTextSource } from "./source-mode";
import { toggleCounterpart } from "../core/surface-modes";
import { icon } from "../../ui/icons";

afterEach(() => document.body.replaceChildren());

function fakeInner(context: SurfaceMountContext) {
  const root = document.createElement("div");
  root.className = "base-surface";
  context.parent.append(root);
  let doc = "";
  const calls: string[] = [];
  const surface: EditorSurface = {
    family: "structured",
    profile: "base",
    surfaceId: context.paneId,
    modes: baseSurfaceModes(),
    setMode: (mode) => calls.push(`mode:${mode}`),
    buffer: {
      setDoc: (text) => { doc = text; calls.push("set"); },
      syncDoc: (update: DocumentUpdate | string) => { doc = typeof update === "string" ? update : update.text; calls.push("sync"); },
      getDoc: () => doc,
    },
    focus: () => calls.push("focus"),
    setReadOnly: (readOnly) => calls.push(`ro:${readOnly}`),
    destroy: () => { calls.push("destroy"); root.remove(); },
  };
  return { surface, root, calls, doc: () => doc };
}

function mount(extra: Partial<SurfaceMountContext> = {}) {
  const parent = document.createElement("div");
  parent.className = "pane-editor";
  const notice = document.createElement("p");
  parent.append(notice);
  document.body.append(parent);
  const context = { paneId: "pane:1", documentId: "Libri.base", parent, formatId: "base", ...extra } as SurfaceMountContext;
  let inner!: ReturnType<typeof fakeInner>;
  const changes: EditorChange[] = [];
  const surface = withTextSource(context, (ctx) => (inner = fakeInner(ctx)).surface, {
    mode: baseSourceMode(),
    onChange: (change) => changes.push(change),
    onSelectionChange: () => {},
  });
  return { surface, parent, notice, inner, changes };
}

describe("il Sorgente accanto alla Base", () => {
  it("una scheda o una superficie ospitata resta con la sola Tabella", () => {
    for (const extra of [{ compact: true }, { hosted: true }] as const) {
      const { surface, inner } = mount(extra);
      // Nessun involucro: è la superficie della Base, senza «Sorgente».
      expect(surface).toBe(inner.surface);
      expect(surface.modes.map((mode) => mode.id)).toEqual(["base"]);
      surface.destroy();
    }
  });

  it("aggiunge Sorgente alla Tabella, con le figure del simulatore", () => {
    const { surface } = mount();
    expect(surface.modes.map((mode) => [mode.id, mode.icon, mode.contextMode])).toEqual([
      ["base", "table", "live_preview"],
      ["source", "code", "source"],
    ]);
    // La Base incorporata in una nota resta con la sola Tabella.
    expect(baseSurfaceModes().map((mode) => mode.id)).toEqual(["base"]);
    // La figura c'è davvero, non ripiega sulla penna del ruolo.
    expect(icon("table")).toContain("M4.5 10h15");
    // Come nel simulatore Ctrl+E non porta al Sorgente di una Base, e la
    // modalità si ricorda per file.
    expect(toggleCounterpart(surface.modes, surface.defaultMode)).toBeUndefined();
    expect(surface.modePerDocument).toBe(true);
    surface.destroy();
  });

  it("mostra una vista sola e nasconde soltanto le parti della superficie", () => {
    const { surface, parent, notice, inner } = mount();
    expect(parent.dataset.textSource).toBe("off");
    expect(inner.root.dataset.sourceTwin).toBe("");
    expect(notice.dataset.sourceTwin).toBeUndefined();
    surface.setMode("source");
    expect(parent.dataset.textSource).toBe("on");
    surface.setMode("base");
    expect(parent.dataset.textSource).toBe("off");
    expect(inner.calls).toContain("mode:base");
    surface.destroy();
    expect(parent.dataset.textSource).toBeUndefined();
    expect(inner.calls).toContain("destroy");
  });

  it("ciò che si scrive nel Sorgente va alla sessione e alla Tabella quando torna", () => {
    const { surface, parent, inner, changes } = mount();
    surface.buffer!.setDoc("views:\n  - type: table\n");
    expect(inner.doc()).toBe("views:\n  - type: table\n");
    surface.setMode("source");
    const editor = findTextEditorOrThrow(parent);
    editor.dispatch({ changes: { from: 0, insert: "# libri\n" }, userEvent: "input" });
    expect(changes).toHaveLength(1);
    expect(surface.buffer!.getDoc()).toBe("# libri\nviews:\n  - type: table\n");
    // Nascosta, la Tabella non si ricarica a ogni battuta.
    expect(inner.doc()).toBe("views:\n  - type: table\n");
    surface.setMode("base");
    expect(inner.doc()).toBe("# libri\nviews:\n  - type: table\n");
    surface.destroy();
  });

  it("un testo da fuori arriva a tutte e due, e la sola lettura pure", () => {
    const { surface, inner } = mount();
    surface.buffer!.setDoc("a: 1\n");
    surface.buffer!.syncDoc("a: 2\n");
    expect(surface.buffer!.getDoc()).toBe("a: 2\n");
    expect(inner.doc()).toBe("a: 2\n");
    surface.setReadOnly!(true);
    expect(inner.calls).toContain("ro:true");
    surface.destroy();
  });

  it("col Sorgente davanti un testo da fuori arriva anche alla Tabella, battute del Sorgente comprese", () => {
    const { surface, parent, inner } = mount();
    surface.buffer!.setDoc("a: 1\n");
    surface.setMode("source");
    // Una scrittura della Base (o del disco) col Sorgente davanti: la Tabella
    // la riceve subito, perché il suo gesto la aspetta per finire.
    surface.buffer!.syncDoc("a: 1\nb: 2\n");
    expect(inner.doc()).toBe("a: 1\nb: 2\n");
    // Il Sorgente scrive: la Tabella nascosta resta com'era...
    findTextEditorOrThrow(parent).dispatch({ changes: { from: 0, insert: "# x\n" }, userEvent: "input" });
    expect(inner.doc()).toBe("a: 1\nb: 2\n");
    // ...e il testo che arriva dopo, che le contiene, le porta tutte.
    surface.buffer!.syncDoc({ text: "# x\na: 1\nb: 2\nc: 3\n", operation: null });
    expect(inner.doc()).toBe("# x\na: 1\nb: 2\nc: 3\n");
    expect(surface.buffer!.getDoc()).toBe("# x\na: 1\nb: 2\nc: 3\n");
    inner.calls.length = 0;
    surface.setMode("base");
    expect(inner.calls).toEqual(["mode:base"]);
    surface.destroy();
  });

  it("Ctrl+Z: la storia del Sorgente là, e il tasto passa nella Tabella senza storia", () => {
    const { surface, parent } = mount();
    surface.buffer!.setDoc("a: 1\n");
    expect(surface.history!("undo")).toBeNull();
    surface.setMode("source");
    findTextEditorOrThrow(parent).dispatch({ changes: { from: 0, insert: "# x\n" }, userEvent: "input" });
    expect(surface.history!("undo")).toBe(true);
    expect(surface.buffer!.getDoc()).toBe("a: 1\n");
    surface.destroy();
  });

  it("col Sorgente davanti la selezione di celle non c'è", () => {
    let selected: { count: number } | null = { count: 3 };
    const listeners = new Set<() => void>();
    const parent = document.createElement("div");
    document.body.append(parent);
    const context = { paneId: "pane:1", documentId: "Libri.base", parent, formatId: "base" } as SurfaceMountContext;
    const surface = withTextSource(context, (ctx) => ({
      ...fakeInner(ctx).surface,
      cellSelection: {
        read: () => selected as never,
        subscribe: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
      },
    }), { mode: baseSourceMode(), onChange: () => {}, onSelectionChange: () => {} });
    const heard = vi.fn();
    const stop = surface.cellSelection!.subscribe(heard);
    expect(surface.cellSelection!.read()).toEqual({ count: 3 });
    surface.setMode("source");
    expect(heard).toHaveBeenCalledTimes(1);
    expect(surface.cellSelection!.read()).toBeNull();
    surface.setMode("base");
    expect(surface.cellSelection!.read()).toEqual({ count: 3 });
    stop();
    expect(listeners.size).toBe(0);
    selected = null;
    surface.destroy();
  });

  it("se la vista si rompe smontando, il riquadro torna pulito", () => {
    const parent = document.createElement("div");
    const broken = withTextSource(
      { paneId: "pane:2", documentId: "B.base", parent, formatId: "base" } as SurfaceMountContext,
      (ctx) => ({ ...fakeInner(ctx).surface, destroy: () => { throw new Error("rotta"); } }),
      { mode: baseSourceMode(), onChange: () => {}, onSelectionChange: () => {} },
    );
    expect(parent.dataset.textSource).toBe("off");
    expect(() => broken.destroy()).toThrow("rotta");
    expect(parent.dataset.textSource).toBeUndefined();
    expect(parent.querySelector("[data-source-twin]")).toBeNull();
    expect(parent.querySelector(".cm-editor")).toBeNull();
  });

  it("rifiuta una modalità che non conosce", () => {
    const { surface } = mount();
    expect(() => surface.setMode("reading")).toThrow(RangeError);
    surface.destroy();
    vi.restoreAllMocks();
  });
});
