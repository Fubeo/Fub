// @vitest-environment happy-dom
//
// I workspace nel lanciatore (T17): caricamento, rinomina, file mancante e «Annulla».
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultLayout, layout, openIn, type Layout } from "../../../state/layout";
import { emit } from "../../../state/store";

const world = vi.hoisted(() => ({
  workspaces: [] as { id: string; name: string; panes: number; tabs: number; layout: Layout; missingDocs?: string[] }[],
  appliedLayouts: [] as Layout[],
  renamed: [] as [string, string][],
  notified: [] as { message: string; tone: string; action?: { label: string; run: () => void } }[],
  currentId: null as string | null,
  /// Una scheda tiene del testo, e la disposizione non cambia.
  refused: false,
}));

vi.mock("../../../i18n/strings", () => ({
  t: (key: string, params?: Record<string, unknown>) => (params ? `${key}:${JSON.stringify(params)}` : key),
}));

vi.mock("../../../state/shell-layout", () => ({
  applyShellLayout: async (next: Layout) => {
    world.appliedLayouts.push(structuredClone(next));
    if (world.refused) return false;
    Object.assign(layout, structuredClone(next));
    return true;
  },
}));

vi.mock("../../../state/workspaces", () => ({
  workspaceLoadSnapshot: () => ({
    kind: "ok" as const,
    store: {
      workspaces: world.workspaces.map((w) => ({
        id: w.id,
        name: w.name,
        panes: w.panes,
        tabs: w.tabs,
        updated: 0,
      })),
    },
  }),
  getWorkspace: (id: string) => {
    const w = world.workspaces.find((each) => each.id === id);
    return w ? { id: w.id, name: w.name, layout: w.layout, expanded: [], activeSpace: null, updated: 0 } : null;
  },
  applyWorkspace: async (id: string) => {
    const w = world.workspaces.find((each) => each.id === id);
    if (!w) return null;
    return {
      layout: structuredClone(w.layout),
      report: {
        panes: w.panes,
        tabs: w.tabs,
        missingDocs: w.missingDocs ?? [],
        undeclaredViews: [],
        prunedHistory: 0,
      },
    };
  },
  renameWorkspace: (id: string, next: string) => {
    world.renamed.push([id, next]);
    const w = world.workspaces.find((each) => each.id === id);
    if (!w) return false;
    w.name = next;
    return true;
  },
}));

vi.mock("../../../state/workspaces-ui", () => ({
  currentWorkspaceId: () => world.currentId,
  setCurrentWorkspace: (id: string | null) => {
    world.currentId = id;
  },
  saveWorkspaceFlow: async () => null,
}));

vi.mock("../../../ui/notify", () => ({
  notify: (message: string, tone: string, action?: { label: string; run: () => void }) => {
    world.notified.push({ message, tone, action });
  },
}));

vi.mock("../../../ui/views", () => ({
  primaryView: () => undefined,
}));

import {
  loadWorkspaceWithUndo,
  renameWorkspaceById,
  renderWorkspaceCard,
  resetWorkspaceUndo,
  undoLastWorkspaceLoad,
  workspaceRows,
} from "./workspaces-mode";

beforeEach(() => {
  resetWorkspaceUndo();
  Object.assign(layout, defaultLayout());
  openIn(layout.focus, "Prima.md");
  world.workspaces = [];
  world.appliedLayouts = [];
  world.renamed = [];
  world.notified = [];
  world.currentId = null;
  world.refused = false;
});

afterEach(() => {
  resetWorkspaceUndo();
});

describe("workspaces-mode (T17)", () => {
  it("elenca Salva per prima e poi i workspace filtrati", () => {
    const lay = defaultLayout();
    openIn(lay.focus, "Studio.md", lay);
    world.workspaces.push(
      { id: "w1", name: "Scrittura", panes: 1, tabs: 1, layout: lay },
      { id: "w2", name: "Ricerca", panes: 2, tabs: 3, layout: lay },
    );
    expect(workspaceRows("").map((r) => r.key)).toEqual(["ws:save", "ws:w1", "ws:w2"]);
    expect(workspaceRows("ric").map((r) => r.key)).toEqual(["ws:save", "ws:w2"]);
  });

  it("carica un workspace e permette Annulla ripristinando la disposizione di prima", async () => {
    const target = defaultLayout();
    openIn(target.focus, "Dopo.md", target);
    world.workspaces.push({ id: "w1", name: "Lavoro", panes: 1, tabs: 1, layout: target });

    const res = await loadWorkspaceWithUndo("w1");
    expect(res.ok).toBe(true);
    expect(layout.panes[layout.focus]!.tabs).toEqual([{ k: "doc", doc: "Dopo.md" }]);
    const last = world.notified[world.notified.length - 1];
    expect(last?.action?.label).toBe("finestra.workspaces.undo");

    // Clic su «Annulla»: torna «Prima.md»
    expect(await undoLastWorkspaceLoad()).toBe(true);
    expect(layout.panes[layout.focus]!.tabs).toEqual([{ k: "doc", doc: "Prima.md" }]);
    // Una seconda chiamata non fa nulla
    expect(await undoLastWorkspaceLoad()).toBe(false);
  });

  it("se una scheda tiene del testo non si carica, e l'annullo di prima resta", async () => {
    const target = defaultLayout();
    openIn(target.focus, "Dopo.md", target);
    world.workspaces.push({ id: "w1", name: "Lavoro", panes: 1, tabs: 1, layout: target });
    await loadWorkspaceWithUndo("w1");
    const said = world.notified.length;
    world.refused = true;
    expect((await loadWorkspaceWithUndo("w1")).ok).toBe(false);
    expect(world.notified).toHaveLength(said);
    expect(await undoLastWorkspaceLoad()).toBe(false);
    world.refused = false;
    expect(await undoLastWorkspaceLoad()).toBe(true);
    expect(layout.panes[layout.focus]!.tabs).toEqual([{ k: "doc", doc: "Prima.md" }]);
  });

  it("invalida Annulla se la disposizione cambia dopo il caricamento", async () => {
    const target = defaultLayout();
    openIn(target.focus, "Dopo.md", target);
    world.workspaces.push({ id: "w1", name: "Lavoro", panes: 1, tabs: 1, layout: target });

    await loadWorkspaceWithUndo("w1");
    emit("layout");
    expect(await undoLastWorkspaceLoad()).toBe(false);
  });

  it("segnala i file mancanti aprendo comunque il resto e rinomina sul posto", async () => {
    const target = defaultLayout();
    openIn(target.focus, "Resta.md", target);
    world.workspaces.push({
      id: "w1",
      name: "Vecchio",
      panes: 1,
      tabs: 1,
      layout: target,
      missingDocs: ["Sparita.md"],
    });

    const res = await loadWorkspaceWithUndo("w1");
    expect(res.missingDocs).toEqual(["Sparita.md"]);
    const last = world.notified[world.notified.length - 1];
    expect(last?.message).toContain("finestra.workspaces.loaded_missing");

    expect(await renameWorkspaceById("w1", "Nuovo")).toBe(true);
    expect(world.renamed).toEqual([["w1", "Nuovo"]]);
    expect(await renameWorkspaceById("w1", "   ")).toBe(false);

    const card = renderWorkspaceCard({ id: "w1", name: "Nuovo", layout: target, expanded: [], activeSpace: null, updated: 0 });
    expect(card.querySelector(".wsv-map .wsv-p .wsv-n")?.textContent).toBe("Resta");
  });
});
