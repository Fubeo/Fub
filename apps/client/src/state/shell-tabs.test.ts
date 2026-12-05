// @vitest-environment happy-dom
//
// La linguetta della shell (T19): apertura singola, esclusione dalla persistenza
// con lettura invariata delle disposizioni vecchie, smontaggio e id sconosciuto.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  defaultLayout,
  isValidShellTabId,
  layout,
  parseLayout,
  persistableLayout,
  openIn,
} from "./layout";
import {
  mountShellTabInPane,
  openShellTab,
  registerShellTab,
  resetShellTabs,
  shellTabSpec,
  unmountShellTabFromPane,
} from "./shell-tabs";

beforeEach(() => {
  resetShellTabs();
  Object.assign(layout, defaultLayout());
});

afterEach(() => {
  resetShellTabs();
  Object.assign(layout, defaultLayout());
  document.body.replaceChildren();
});

describe("shell-tabs (T19)", () => {
  it("valida gli id ammessi e scarta quelli malformati", () => {
    expect(isValidShellTabId("settings")).toBe(true);
    expect(isValidShellTabId("cornice.graph-2")).toBe(true);
    expect(isValidShellTabId("Settings")).toBe(false);
    expect(isValidShellTabId("1abc")).toBe(false);
    expect(isValidShellTabId("a/b")).toBe(false);
    expect(isValidShellTabId("")).toBe(false);
  });

  it("registra una linguetta finta e la apre due volte lasciando una sola pillola", () => {
    const mounted = vi.fn();
    const disposed = vi.fn();
    const unregister = registerShellTab("finta.pagina", {
      label: () => "Pagina finta",
      icon: "settings",
      mount: (host, life) => {
        mounted(host);
        host.textContent = "Contenuto finto";
        life.add(disposed);
      },
    });
    expect(shellTabSpec("finta.pagina")?.label()).toBe("Pagina finta");

    openIn(layout.focus, "Nota.md");
    expect(openShellTab("finta.pagina")).toBe(true);
    expect(openShellTab("finta.pagina")).toBe(true);

    const tabs = layout.panes[layout.focus]!.tabs;
    expect(tabs.filter((t) => t.k === "shell")).toEqual([{ k: "shell", shell: "finta.pagina" }]);

    const host = document.createElement("div");
    expect(mountShellTabInPane("finta.pagina", layout.focus, host)).toBe(true);
    expect(host.textContent).toBe("Contenuto finto");
    expect(mounted).toHaveBeenCalledTimes(1);

    // Togliere la registrazione smonta la pagina e chiude la linguetta.
    unregister();
    expect(disposed).toHaveBeenCalledTimes(1);
    expect(host.textContent).toBe("");
    expect(layout.panes[layout.focus]!.tabs.some((t) => t.k === "shell")).toBe(false);
  });

  it("esclude le linguette della shell dalla disposizione salvata e legge uguale le disposizioni vecchie", () => {
    const unregister = registerShellTab("impostazioni", {
      label: () => "Impostazioni",
      icon: "settings",
      mount: () => {},
    });
    openIn(layout.focus, "Uno.md");
    openShellTab("impostazioni");
    expect(layout.panes[layout.focus]!.tabs).toHaveLength(2);

    const saved = persistableLayout(layout);
    expect(saved.panes[layout.focus]!.tabs).toEqual([{ k: "doc", doc: "Uno.md" }]);
    expect(saved.panes[layout.focus]!.active).toBe(0);

    // Una disposizione vecchia (senza shell tab, anche con stringhe legacy) si legge identica.
    const legacy = {
      v: 2,
      tree: { k: "leaf", pane: "p1" },
      panes: { p1: { tabs: ["Vecchia.md", { k: "view", view: "graph" }], active: 1 } },
      focus: "p1",
    };
    const parsed = parseLayout(legacy);
    expect(parsed).not.toBeNull();
    expect(parsed!.panes["p1"]!.tabs).toEqual([
      { k: "doc", doc: "Vecchia.md" },
      { k: "view", view: "graph" },
    ]);
    unregister();
  });

  it("un id sconosciuto fallisce il montaggio e non lascia niente montato", () => {
    const host = document.createElement("div");
    expect(mountShellTabInPane("sconosciuta", layout.focus, host)).toBe(false);
    expect(host.childElementCount).toBe(0);
    unmountShellTabFromPane(layout.focus);
  });
});
