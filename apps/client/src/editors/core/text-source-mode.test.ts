// @vitest-environment happy-dom
// Il Sorgente accanto a una superficie che non è di testo (la Base): una sola
// delle due si vede, il testo scritto va alla sessione come una battuta e la
// superficie lo riceve quando torna davanti.

import { afterEach, describe, expect, it, vi } from "vitest";
import { baseSourceMode, baseSurfaceModes } from "../base/data";
import { findTextEditorOrThrow } from "../text/test-support";
import type { EditorSurface, SurfaceMountContext } from "./registry";
import type { DocumentUpdate, EditorChange } from "./text-operation";
import { withTextSource } from "./text-source-mode";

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

function mount() {
  const parent = document.createElement("div");
  parent.className = "pane-editor";
  const notice = document.createElement("p");
  parent.append(notice);
  document.body.append(parent);
  const context = { paneId: "pane:1", documentId: "Libri.base", parent, formatId: "base" } as SurfaceMountContext;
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
  it("aggiunge Sorgente alla Tabella, con le figure del simulatore", () => {
    const { surface } = mount();
    expect(surface.modes.map((mode) => [mode.id, mode.icon, mode.contextMode])).toEqual([
      ["base", "table", "live_preview"],
      ["source", "code", "source"],
    ]);
    // La Base incorporata in una nota resta con la sola Tabella.
    expect(baseSurfaceModes().map((mode) => mode.id)).toEqual(["base"]);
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

  it("rifiuta una modalità che non conosce", () => {
    const { surface } = mount();
    expect(() => surface.setMode("reading")).toThrow(RangeError);
    surface.destroy();
    vi.restoreAllMocks();
  });
});
