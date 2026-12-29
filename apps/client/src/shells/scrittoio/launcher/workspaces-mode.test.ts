// @vitest-environment happy-dom
//
// I workspace nel lanciatore (T17): caricamento, file mancante e «Annulla».
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultLayout, layout, openIn, type Layout } from "../../../state/layout";
import type { ShellGeometry } from "../../../state/shell-geometry";
import { emit, emptyMeta, enterVaultVisit, leaveVaultVisit, state } from "../../../state/store";
import {
  clearCurrentWorkspace,
  currentWorkspaceId,
  forgetWorkspaces,
  setCurrentWorkspace,
} from "../../../state/workspace-current";

const world = vi.hoisted(() => ({
  workspaces: [] as {
    id: string;
    name: string;
    panes: number;
    tabs: number;
    layout: Layout;
    expanded?: string[];
    activeSpace?: string | null;
    geometry?: ShellGeometry;
    missingDocs?: string[];
    undeclaredViews?: string[];
  }[],
  appliedLayouts: [] as Layout[],
  notified: [] as { message: string; tone: string; action?: { label: string; run: () => void }; withdrawn: number }[],
  /// Una scheda tiene del testo, e la disposizione non cambia.
  refused: false,
  /// Quello che succede mentre si calcola il workspace, o mentre lo si applica.
  during: { compute: null as (() => void) | null, apply: null as (() => void) | null },
}));

vi.mock("../../../host/ipc", () => ({
  api: {
    viewState: async () => null,
    setViewState: async () => {},
  },
}));

vi.mock("../../../i18n/strings", () => ({
  t: (key: string, params?: Record<string, unknown>) => (params ? `${key}:${JSON.stringify(params)}` : key),
}));

vi.mock("../../../state/shell-layout", () => ({
  applyShellLayout: async (next: Layout) => {
    world.appliedLayouts.push(structuredClone(next));
    if (world.refused) return false;
    Object.assign(layout, structuredClone(next));
    world.during.apply?.();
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
    return w
      ? {
          id: w.id,
          name: w.name,
          layout: w.layout,
          expanded: w.expanded ?? [],
          activeSpace: w.activeSpace ?? null,
          ...(w.geometry ? { geometry: structuredClone(w.geometry) } : {}),
          updated: 0,
        }
      : null;
  },
  applyWorkspace: async (id: string) => {
    const w = world.workspaces.find((each) => each.id === id);
    world.during.compute?.();
    if (!w) return null;
    return {
      layout: structuredClone(w.layout),
      ...(w.geometry ? { geometry: structuredClone(w.geometry) } : {}),
      report: {
        panes: w.panes,
        tabs: w.tabs,
        missingDocs: w.missingDocs ?? [],
        undeclaredViews: w.undeclaredViews ?? [],
        prunedHistory: 0,
      },
    };
  },
}));

vi.mock("../../../state/workspaces-ui", () => ({
  saveWorkspaceFlow: async () => null,
}));

vi.mock("../../../ui/notify", () => ({
  notify: (message: string, tone: string, action?: { label: string; run: () => void }) => {
    const entry = { message, tone, action, withdrawn: 0 };
    world.notified.push(entry);
    return {
      withdraw: () => {
        entry.withdrawn += 1;
      },
      rewrite: () => {},
    };
  },
}));

vi.mock("../../../ui/views", () => ({
  primaryView: () => undefined,
}));

import {
  loadWorkspaceWithUndo,
  renderWorkspaceCard,
  resetWorkspaceUndo,
  undoLastWorkspaceLoad,
  workspaceRows,
} from "./workspaces-mode";

beforeEach(() => {
  resetWorkspaceUndo();
  forgetWorkspaces();
  enterVaultVisit("");
  state.meta = emptyMeta();
  state.expanded = new Set();
  state.activeSpace = null;
  document.body.innerHTML = "";
  Object.assign(layout, defaultLayout());
  openIn(layout.focus, "Prima.md");
  world.workspaces = [];
  world.appliedLayouts = [];
  world.notified = [];
  world.refused = false;
});

afterEach(() => {
  resetWorkspaceUndo();
  document.body.innerHTML = "";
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

  it("segnala i file mancanti aprendo comunque il resto", async () => {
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

    const card = renderWorkspaceCard({ id: "w1", name: "Nuovo", layout: target, expanded: [], activeSpace: null, updated: 0 });
    expect(card.querySelector(".wsv-map .wsv-p .wsv-n")?.textContent).toBe("Resta");
  });

  it("carica cartelle, spazio attivo e geometria, e Annulla ripristina quelli di prima e l'id corrente precedente", async () => {
    document.body.innerHTML = `
      <aside id="sidebar"></aside>
      <div id="divider-sidebar" aria-valuenow="240"></div>
      <aside id="right-pane" hidden></aside>
      <div id="divider-inspector" aria-valuenow="300"></div>
      <nav id="views-ribbon">
        <button data-panel="notes" aria-pressed="true"></button>
      </nav>
    `;
    state.meta = { ...emptyMeta(), spaces: ["Casa", "Lavoro"] };
    state.expanded = new Set(["Diario"]);
    state.activeSpace = "Casa";
    setCurrentWorkspace("w0");

    const restored: ShellGeometry[] = [];
    const onRestore = (e: Event) => {
      restored.push((e as CustomEvent<ShellGeometry>).detail);
    };
    window.addEventListener("shell:restore-geometry", onRestore);

    try {
      const target = defaultLayout();
      openIn(target.focus, "Dopo.md", target);
      const nextGeometry: ShellGeometry = { sidebar: { visible: false, width: 220 }, panel: "search" };
      world.workspaces.push({
        id: "w1",
        name: "Lavoro",
        panes: 1,
        tabs: 1,
        layout: target,
        expanded: ["Progetti"],
        activeSpace: "Lavoro",
        geometry: nextGeometry,
      });

      const res = await loadWorkspaceWithUndo("w1");
      expect(res.ok).toBe(true);
      expect([...state.expanded]).toEqual(["Progetti"]);
      expect(state.activeSpace).toBe("Lavoro");
      expect(restored).toEqual([nextGeometry]);
      expect(currentWorkspaceId()).toBe("w1");

      expect(await undoLastWorkspaceLoad()).toBe(true);
      expect([...state.expanded]).toEqual(["Diario"]);
      expect(state.activeSpace).toBe("Casa");
      expect(currentWorkspaceId()).toBe("w0");
      expect(restored).toHaveLength(2);
      expect(restored[1]).toEqual({
        sidebar: { visible: true, width: 240 },
        inspector: { visible: false, width: 300 },
        panel: "notes",
        railOrder: ["notes"],
        hiddenPanels: [],
      });
    } finally {
      window.removeEventListener("shell:restore-geometry", onRestore);
    }
  });

  it("se intanto si apre un altro vault, il workspace di prima non ne tocca niente", async () => {
    const target = defaultLayout();
    openIn(target.focus, "Dopo.md", target);
    world.workspaces.push({ id: "w1", name: "Lavoro", panes: 1, tabs: 1, layout: target, expanded: ["Lavoro"] });
    const elsewhere = () => {
      leaveVaultVisit();
      enterVaultVisit("/altro");
      state.expanded.clear();
    };

    world.during.compute = elsewhere;
    expect((await loadWorkspaceWithUndo("w1")).ok).toBe(false);
    expect(world.appliedLayouts).toEqual([]);

    world.during.compute = null;
    world.during.apply = elsewhere;
    expect((await loadWorkspaceWithUndo("w1")).ok).toBe(false);
    expect([...state.expanded]).toEqual([]);
    expect(currentWorkspaceId()).toBeNull();
    expect(world.notified).toEqual([]);
    world.during.apply = null;
  });

  it("dopo un cambio di vault Annulla risponde false, non tocca il layout e ritira l'avviso", async () => {
    const target = defaultLayout();
    openIn(target.focus, "Dopo.md", target);
    world.workspaces.push({ id: "w1", name: "Lavoro", panes: 1, tabs: 1, layout: target });

    await loadWorkspaceWithUndo("w1");
    const firstNotice = world.notified[world.notified.length - 1]!;
    const appliedAfterLoad = world.appliedLayouts.length;

    emit("vault", "/altro");
    expect(firstNotice.withdrawn).toBe(1);
    expect(await undoLastWorkspaceLoad()).toBe(false);
    expect(world.appliedLayouts).toHaveLength(appliedAfterLoad);
    expect(layout.panes[layout.focus]!.tabs).toEqual([{ k: "doc", doc: "Dopo.md" }]);

    // Anche senza segnale `vault`, un cambio di permanenza (`vaultVisit`) blocca Annulla.
    await loadWorkspaceWithUndo("w1");
    const secondNotice = world.notified[world.notified.length - 1]!;
    const appliedAfterSecond = world.appliedLayouts.length;

    leaveVaultVisit();
    enterVaultVisit("/altro");
    expect(await undoLastWorkspaceLoad()).toBe(false);
    expect(secondNotice.withdrawn).toBe(1);
    expect(world.appliedLayouts).toHaveLength(appliedAfterSecond);
  });

  it("con una vista mancante mostra workspaces.applied_partial tenendo l'azione Annulla", async () => {
    const target = defaultLayout();
    openIn(target.focus, "Resta.md", target);
    world.workspaces.push(
      {
        id: "w1",
        name: "ConVista",
        panes: 1,
        tabs: 1,
        layout: target,
        missingDocs: ["Sparita.md"],
        undeclaredViews: ["acme:mancante"],
      },
      {
        id: "w2",
        name: "SoloVista",
        panes: 1,
        tabs: 1,
        layout: target,
        undeclaredViews: ["acme:mancante"],
      },
    );

    const both = await loadWorkspaceWithUndo("w1");
    expect(both.ok).toBe(true);
    expect(both.undeclaredViews).toEqual(["acme:mancante"]);
    const first = world.notified[world.notified.length - 1]!;
    expect(first.message).toBe('workspaces.applied_partial:{"missing":"Sparita.md","views":"acme:mancante"}');
    expect(first.action?.label).toBe("finestra.workspaces.undo");

    await loadWorkspaceWithUndo("w2");
    const second = world.notified[world.notified.length - 1]!;
    expect(second.message).toBe('workspaces.applied_partial:{"missing":"—","views":"acme:mancante"}');
    expect(second.action?.label).toBe("finestra.workspaces.undo");
  });

  it("il lanciatore segna il workspace scelto dal pannello laterale", () => {
    const lay = defaultLayout();
    world.workspaces.push(
      { id: "a", name: "Scrittura", panes: 1, tabs: 1, layout: lay },
      { id: "b", name: "Ricerca", panes: 1, tabs: 1, layout: lay },
    );

    setCurrentWorkspace("b");
    const marked = workspaceRows("").flatMap((r) => (r.kind === "workspace" ? [[r.id, r.current]] : []));
    expect(marked).toEqual([
      ["a", false],
      ["b", true],
    ]);

    clearCurrentWorkspace();
    const cleared = workspaceRows("").flatMap((r) => (r.kind === "workspace" ? [[r.id, r.current]] : []));
    expect(cleared).toEqual([
      ["a", false],
      ["b", false],
    ]);
  });
});
