// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => {
  const listeners = new Map<string, Set<() => void>>();
  const on = vi.fn((event: string, callback: () => void) => {
    const set = listeners.get(event) ?? new Set<() => void>();
    set.add(callback);
    listeners.set(event, set);
    return () => set.delete(callback);
  });
  return { listeners, on, loadBookmarks: vi.fn(), shown: { kind: "empty" }, loadWorkspaces: vi.fn() };
});
vi.mock("./store", () => ({ on: fake.on, state: { expanded: new Set(), activeSpace: null } }));
vi.mock("./kernel", () => ({ onEvent: () => () => {} }));
vi.mock("./layout", () => ({ layout: { focus: "main", panes: { main: { tabs: [] } } }, pane: () => null,
  activeTab: () => null, documents: () => [] }));
vi.mock("./bookmarks", () => ({ loadBookmarks: fake.loadBookmarks, bookmarkLoadSnapshot: () => fake.shown,
  listBookmarks: () => [], listGroups: () => [] }));
vi.mock("./workspaces", () => ({ loadWorkspaces: fake.loadWorkspaces,
  workspaceLoadSnapshot: () => ({ kind: "empty" }) }));
vi.mock("./shell-commands", () => ({ openBookmarkTarget: vi.fn(), applyWorkspaceById: vi.fn() }));
vi.mock("../ui/views", () => ({ primaryView: () => undefined }));
vi.mock("../ui/menu", () => ({ showContextMenu: vi.fn() }));
vi.mock("../ui/notify", () => ({ notify: vi.fn() }));
vi.mock("../ui/tooltip", () => ({ setTooltip: vi.fn() }));
vi.mock("../i18n/strings", () => ({ t: (key: string) => key }));

import { openLifetime } from "../ui/lifetime";
import { refreshPanel, registeredPanels } from "../ui/panel-host";
import { setSidePanelController, type SidePanel } from "../ui/side-panels";
import { mountBookmarksPanel, openBookmarksPanel, toggleBookmarksPanel } from "./bookmarks-ui";
import { loadWorkspaceFlow, mountWorkspacesPanel, toggleWorkspacesPanel } from "./workspaces-ui";

const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

afterEach(() => {
  fake.listeners.clear();
  fake.on.mockClear();
  document.body.replaceChildren();
});

describe("shell panel lifetimes", () => {
  it("remounts exactly one panel per owner and never resurrects panels after disposal", async () => {
    document.body.innerHTML = '<aside id="sidebar"></aside>';
    fake.loadBookmarks.mockResolvedValue({ kind: "empty" });
    fake.loadWorkspaces.mockResolvedValue({ kind: "empty" });
    const first = openLifetime();
    mountBookmarksPanel(first);
    mountWorkspacesPanel(first);
    await settle();
    expect(document.querySelectorAll("#bookmarks-panel, #workspaces-panel")).toHaveLength(2);
    first.close();
    for (const callback of fake.listeners.get("vault") ?? []) callback();
    await settle();
    expect(document.querySelectorAll("#bookmarks-panel, #workspaces-panel")).toHaveLength(0);

    const second = openLifetime();
    mountBookmarksPanel(second);
    mountWorkspacesPanel(second);
    await settle();
    expect(document.querySelectorAll("#bookmarks-panel, #workspaces-panel")).toHaveLength(2);
    second.close();
    expect(document.querySelectorAll("#bookmarks-panel, #workspaces-panel")).toHaveLength(0);
  });
});

describe("segnalibri e workspace passano dal registro dei pannelli", () => {
  it("si dichiarano a panel-host, e l'host non ridisegna ciò che non si vede", async () => {
    document.body.innerHTML = '<aside id="sidebar"></aside>';
    fake.loadBookmarks.mockResolvedValue({ kind: "empty" });
    fake.loadWorkspaces.mockResolvedValue({ kind: "empty" });
    const life = openLifetime();
    mountBookmarksPanel(life);
    mountWorkspacesPanel(life);
    await settle();

    const bookmarks = registeredPanels().find((panel) => panel.id === "shell:bookmarks");
    const workspaces = registeredPanels().find((panel) => panel.id === "shell:workspaces");
    expect(bookmarks?.placement).toBe("left_sidebar");
    expect(workspaces?.placement).toBe("left_sidebar");
    // La rinomina invecchia i segnalibri per maschera dichiarata, non per
    // un'iscrizione privata al bus.
    expect(bookmarks?.refresh.kinds).toEqual(["document_renamed"]);
    expect(workspaces?.refresh.kinds).toEqual([]);
    expect(fake.on.mock.calls.map(([event]) => event)).not.toContain("document_renamed");

    // Nascosti: l'host non li ridisegna. La visibilità è il DOM, non un flag.
    const bookmarksEl = document.getElementById("bookmarks-panel")!;
    const workspacesEl = document.getElementById("workspaces-panel")!;
    expect(bookmarks?.visible?.()).toBe(false);
    await refreshPanel("shell:bookmarks");
    expect(bookmarksEl.childElementCount).toBe(0);

    toggleBookmarksPanel();
    toggleWorkspacesPanel();
    await settle();
    expect(bookmarks?.visible?.()).toBe(true);
    expect(workspaces?.visible?.()).toBe(true);
    expect(bookmarksEl.hidden).toBe(false);
    expect(workspacesEl.hidden).toBe(false);
    expect(bookmarksEl.querySelector(".panel-title")).not.toBeNull();
    expect(workspacesEl.querySelector(".panel-title")).not.toBeNull();

    life.close();
    expect(registeredPanels().map((panel) => panel.id)).not.toContain("shell:bookmarks");
    expect(registeredPanels().map((panel) => panel.id)).not.toContain("shell:workspaces");
  });
});

/// La barra laterale come la shell la tiene a finestra stretta e sul
/// telefono: un cassetto, chiuso finché qualcuno non lo apre.
function closedDrawer() {
  const open = new Set<SidePanel>();
  const reveal = vi.fn((side: SidePanel) => { open.add(side); });
  const teardown = setSidePanelController({
    visible: (side) => open.has(side),
    reveal,
    toggle: (side) => { if (open.has(side)) open.delete(side); else open.add(side); },
    dismiss: (side) => { open.delete(side); },
  });
  return { open, reveal, teardown };
}

describe("un elenco di segnalibri che non si è potuto leggere", () => {
  it("non si mostra come vuoto: lo si dice, e «Riprova» rilegge", async () => {
    document.body.innerHTML = '<aside id="sidebar"></aside>';
    fake.shown = { kind: "failed" };
    fake.loadBookmarks.mockResolvedValue({ kind: "failed" });
    const life = openLifetime();
    try {
      mountBookmarksPanel(life);
      openBookmarksPanel();
      await vi.waitFor(() => expect(document.querySelector("#bookmarks-panel [role=status]")?.textContent).toBe("bookmarks.unread"));
      const panel = document.getElementById("bookmarks-panel")!;
      expect(panel.textContent).not.toContain("bookmarks.empty");
      const retry = [...panel.querySelectorAll("button")].find((button) => button.textContent === "app.retry")!;
      fake.shown = { kind: "empty" };
      fake.loadBookmarks.mockClear();
      retry.click();
      await vi.waitFor(() => expect(panel.textContent).toContain("bookmarks.empty"));
      expect(fake.loadBookmarks).toHaveBeenCalled();
      expect(panel.textContent).not.toContain("bookmarks.unread");
    } finally {
      fake.shown = { kind: "empty" };
      life.close();
    }
  });
});

// Segnalibri e workspace stanno nella barra laterale: a finestra stretta e sul
// telefono la barra è un cassetto chiuso, e un comando che li mostra senza
// aprirlo non farebbe vedere niente.
describe("i pannelli della barra si vedono anche quando la barra è un cassetto", () => {
  it("aprire i segnalibri o caricare un workspace apre anche la barra", async () => {
    document.body.innerHTML = '<aside id="sidebar"></aside>';
    fake.loadBookmarks.mockResolvedValue({ kind: "empty" });
    fake.loadWorkspaces.mockResolvedValue({ kind: "empty" });
    const life = openLifetime();
    const drawer = closedDrawer();
    try {
      mountBookmarksPanel(life);
      mountWorkspacesPanel(life);
      await settle();
      openBookmarksPanel();
      expect(document.getElementById("bookmarks-panel")!.hidden).toBe(false);
      expect(drawer.open.has("sidebar")).toBe(true);
      drawer.open.clear();
      loadWorkspaceFlow();
      expect(document.getElementById("workspaces-panel")!.hidden).toBe(false);
      expect(drawer.open.has("sidebar")).toBe(true);
      expect(drawer.reveal.mock.calls).toEqual([["sidebar"], ["sidebar"]]);
    } finally {
      drawer.teardown();
      life.close();
    }
  });

  it("«mostra o nascondi» con la barra chiusa mostra e apre; con la barra aperta nasconde", async () => {
    document.body.innerHTML = '<aside id="sidebar"></aside>';
    fake.loadBookmarks.mockResolvedValue({ kind: "empty" });
    fake.loadWorkspaces.mockResolvedValue({ kind: "empty" });
    const life = openLifetime();
    const drawer = closedDrawer();
    try {
      mountBookmarksPanel(life);
      mountWorkspacesPanel(life);
      await settle();
      for (const [toggle, id] of [[toggleBookmarksPanel, "bookmarks-panel"], [toggleWorkspacesPanel, "workspaces-panel"]] as const) {
        const el = document.getElementById(id)!;
        // Il pannello non è nascosto ma la barra è chiusa: non si vede, e il
        // gesto lo mostra invece di nasconderlo.
        el.hidden = false;
        drawer.open.clear();
        toggle();
        expect(el.hidden, id).toBe(false);
        expect(drawer.open.has("sidebar"), id).toBe(true);
        // Adesso si vede: lo stesso gesto lo nasconde, la barra resta.
        toggle();
        expect(el.hidden, id).toBe(true);
        expect(drawer.open.has("sidebar"), id).toBe(true);
      }
    } finally {
      drawer.teardown();
      life.close();
    }
  });
});
