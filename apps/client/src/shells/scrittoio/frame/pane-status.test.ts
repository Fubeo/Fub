// @vitest-environment happy-dom
//
// La riga di stato del riquadro (T11): segue il riquadro a fuoco, si spegne
// con `data-status-off`, mostra il percorso, lo stato di salvataggio, le
// parole / somma celle, i suggerimenti, il selettore della modalità e
// «Esci dalla concentrazione».
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";

const world = vi.hoisted(() => ({
  layout: { focus: "p1" } as { focus: string },
  docs: new Map<string, string | null>([["p1", "Progetti/Mostra.md"]]),
  panes: new Map<string, unknown>(),
  sessions: new Map<string, { saveState: () => string }>(),
  saveSummary: { state: "salvato", count: 0 },
  sessionListeners: new Set<() => void>(),
  commands: [] as { id: string; run?: () => void }[],
  modeMenuOpened: 0,
  menusClosed: 0,
  lang: "it",
  langListeners: new Set<() => void>(),
}));

vi.mock("../../../panels/document-head", () => ({
  registerPaneStatusFooter: () => {},
}));

vi.mock("../../../host/query", () => ({
  settings: () => Promise.resolve([]),
}));

vi.mock("../../../state/kernel", () => ({
  onEvent: () => () => {},
}));

vi.mock("../../../i18n/strings", () => ({
  t: (key: string, args?: Record<string, string | number>) => {
    if (key === "grafo.count.summary" && args) {
      return world.lang === "en"
        ? `${args.notes} notes · ${args.links} links`
        : `${args.notes} note · ${args.links} collegamenti`;
    }
    if (key === "grafo.mode.explore") return world.lang === "en" ? "Explore" : "Esplora";
    if (key === "grafo.mode.edit") return world.lang === "en" ? "Edit" : "Modifica";
    return key;
  },
  resolvedLanguage: () => world.lang,
  onLanguage: (fn: () => void) => {
    world.langListeners.add(fn);
    return () => world.langListeners.delete(fn);
  },
}));

vi.mock("../../../state/layout", () => ({
  layout: world.layout,
  activeDoc: (paneId?: string) => world.docs.get(paneId ?? world.layout.focus) ?? null,
  activeTab: (paneId?: string) => {
    const doc = world.docs.get(paneId ?? world.layout.focus);
    return doc ? { k: "doc", doc } : null;
  },
  tabLabel: (tab: { doc: string }) => tab.doc.split("/").pop()?.replace(/\.md$/, "") ?? tab.doc,
}));

vi.mock("../../../state/document-controller", () => ({
  paneOf: (id: string) => world.panes.get(id),
  selectedMode: (pane: { mode?: unknown } | undefined) => pane?.mode,
}));

vi.mock("../../../state/document-session", () => ({
  documentSessions: {
    get: (doc: string) => world.sessions.get(doc) ?? null,
    saveState: (doc: string) => world.sessions.get(doc)?.saveState() ?? null,
    saveSummary: () => world.saveSummary,
    subscribe: (fn: () => void) => {
      world.sessionListeners.add(fn);
      return () => world.sessionListeners.delete(fn);
    },
  },
}));

vi.mock("../../../state/mode-menu", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../state/mode-menu")>();
  return {
    modeIcon: () => "pencil",
    graphModeSummary: actual.graphModeSummary,
    openModeMenu: () => {
      world.modeMenuOpened++;
    },
  };
});

vi.mock("../../../ui/menu", () => ({
  closeContextMenu: () => {
    world.menusClosed++;
  },
  showContextMenu: () => {},
}));

vi.mock("../../../ui/commands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../ui/commands")>()),
  allCommands: () => world.commands,
}));

vi.mock("../../../ui/tooltip", () => ({
  setTooltip: () => {},
}));

import { emit, state } from "../../../state/store";
import { mountPaneStatus } from "./pane-status";

let life: Lifetime;

const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
  await new Promise((done) => setTimeout(done, 0));
};

function makePane(label = "Scrittura", words?: string, cellValues?: number[]) {
  const active = { id: "m0", contextMode: "live_preview", label: () => label };
  const other = { id: "m1", contextMode: "reading", label: () => "Lettura" };
  return {
    mode: active,
    surface: {
      modes: [active, other],
      status: words
        ? { counts: true, items: () => [{ id: "words", text: words }], subscribe: () => () => {} }
        : undefined,
      cellSelection: cellValues
        ? { read: () => ({ values: () => cellValues, locale: "it-IT" }), subscribe: () => () => {} }
        : undefined,
    },
  };
}

beforeEach(() => {
  document.body.innerHTML = `<div id="app"><section id="panes"><section class="pane focus" data-pane="p1"></section></section></div>`;
  state.vaultRoot = "/vault";
  world.layout.focus = "p1";
  world.docs.clear();
  world.docs.set("p1", "Progetti/Mostra.md");
  world.docs.set("p2", "Note/Diario.md");
  world.panes.clear();
  world.panes.set("p1", makePane("Scrittura", "42 parole"));
  world.panes.set("p2", makePane("Lettura", "120 parole"));
  world.sessions.clear();
  world.sessions.set("Progetti/Mostra.md", { saveState: () => "salvato" });
  world.sessions.set("Note/Diario.md", { saveState: () => "fallito" });
  world.saveSummary = { state: "salvato", count: 0 };
  world.sessionListeners.clear();
  world.commands = [];
  world.modeMenuOpened = 0;
  world.menusClosed = 0;
  world.lang = "it";
  world.langListeners.clear();
  life = openLifetime();
});

afterEach(() => {
  life.close();
  state.vaultRoot = "";
  document.body.replaceChildren();
});

describe("la riga di stato del riquadro (T11)", () => {
  it("un file che non si è letto, o senza sessione, non dice «Salvato»; letto di nuovo sì", () => {
    let unread = true;
    const heard = new Set<() => void>();
    const pane = makePane("Modifica");
    Object.assign(pane.surface, {
      status: { counts: true, items: () => [], unreadable: () => unread, subscribe: (fn: () => void) => (heard.add(fn), () => heard.delete(fn)) },
    });
    world.panes.set("p1", pane);
    const save = mountPaneStatus(life)!.querySelector<HTMLElement>(".status-save")!;
    expect(save.hidden).toBe(true);
    unread = false;
    for (const fn of heard) fn();
    expect(save.hidden).toBe(false);
    expect(save.dataset.state).toBe("done");
    world.sessions.delete("Progetti/Mostra.md");
    emit("active-doc", "Progetti/Mostra.md");
    expect(save.hidden).toBe(true);
    life.close();
    expect(heard.size).toBe(0);
  });

  it("monta footer.pane-status sotto #panes e segue il riquadro a fuoco", () => {
    const footer = mountPaneStatus(life)!;
    expect(footer).not.toBeNull();
    expect(footer.parentElement?.id).toBe("panes");
    expect(footer.querySelector(".crumbs .cur")?.textContent).toBe("Mostra");
    expect(footer.querySelector<HTMLElement>(".status-save")?.dataset.state).toBe("done");
    // Le parole e le altre voci della superficie non stanno più nella riga:
    // le dice la nota in cima al menu ⋯ (`pane-stats.ts`), come nel simulatore.
    expect(footer.querySelector(".status-words")?.textContent).toBe("");
    expect(footer.querySelector("[data-surface-item]")).toBeNull();
    // La modalità non sta nella riga: la sceglie la figura nella testata del foglio.
    expect(footer.querySelector(".status-mode")).toBeNull();

    // Cambia il fuoco al secondo riquadro: percorso, salvataggio fallito e parole si aggiornano.
    world.layout.focus = "p2";
    emit("active-doc", "Note/Diario.md");
    expect(footer.querySelector(".crumbs .cur")?.textContent).toBe("Diario");
    expect(footer.querySelector<HTMLElement>(".status-save")?.dataset.state).toBe("fail");
    expect(footer.querySelector(".status-save span")?.textContent).toBe("finestra.status.failed");
    // Un salvataggio fallito accende la riga, e solo lui di `.cap-l` si vede.
    expect(footer.dataset.saveAlert).toBe("");
    expect(footer.dataset.fit).toBe("row");

    world.layout.focus = "p1";
    emit("active-doc", "Progetti/Mostra.md");
    expect(footer.dataset.saveAlert).toBeUndefined();
    expect(footer.dataset.fit).toBe("none");
  });

  it("di solito non si vede, come nel simulatore: c'è in concentrazione e non con data-status-off", async () => {
    const footer = mountPaneStatus(life)!;
    const app = document.getElementById("app")!;
    expect(footer.dataset.fit, "suggerimenti spenti, nessuna somma: niente riga").toBe("none");

    app.setAttribute("data-focus-mode", "");
    await settle();
    expect(footer.dataset.fit).toBe("row");

    app.setAttribute("data-status-off", "");
    await settle();
    expect(footer.dataset.fit).toBe("none");

    app.removeAttribute("data-status-off");
    await settle();
    expect(footer.dataset.fit).toBe("row");
  });

  it("le viste `status_bar` non accendono la riga: si leggono nella nota del menu ⋯", async () => {
    const footer = mountPaneStatus(life)!;
    const words = footer.querySelector<HTMLElement>("#views-status")!;
    const view = document.createElement("div");
    view.dataset.viewId = "plugin.conta";
    view.textContent = "3 attività";
    words.append(view);
    await settle();
    expect(footer.dataset.views).toBeUndefined();
    expect(words.hidden).toBe(true);
    expect(footer.dataset.fit).toBe("none");
  });

  it("mostra Esci dalla concentrazione solo in modo concentrazione e invoca il comando", async () => {
    const toggle = vi.fn();
    world.commands.push({ id: "shell.focus.toggle", run: toggle });
    const footer = mountPaneStatus(life)!;
    const exit = footer.querySelector<HTMLButtonElement>(".status-focus-exit")!;
    const app = document.getElementById("app")!;

    expect(exit.hidden).toBe(true);
    app.setAttribute("data-focus-mode", "");
    await settle();
    expect(exit.hidden).toBe(false);

    exit.click();
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it("senza documento resta montata ma vuota", () => {
    world.docs.set("p1", null);
    const footer = mountPaneStatus(life)!;
    expect(footer.isConnected).toBe(true);
    expect(footer.querySelector(".crumbs")?.children.length).toBe(0);
    expect(footer.querySelector<HTMLElement>(".status-save")?.hidden).toBe(true);
    expect(footer.querySelector<HTMLElement>(".status-words")?.hidden).toBe(true);
  });

  it("mostra la somma delle celle scelte al posto delle parole", () => {
    world.panes.set("p1", makePane("Scrittura", "42 parole", [10, 20, 30]));
    const footer = mountPaneStatus(life)!;
    expect(footer.dataset.selectionSum).toBe("");
    expect(footer.querySelector<HTMLElement>("#status-sum")?.hidden).toBe(false);
    // La somma sta nel lato destro e accende la riga finché le celle sono scelte.
    expect(footer.querySelector("#status-sum")?.parentElement?.className).toBe("cap-r");
    expect(footer.dataset.fit).toBe("row");
  });

  it("non si monta se #status-band è presente (telefono)", () => {
    const band = document.createElement("footer");
    band.id = "status-band";
    document.body.append(band);
    expect(mountPaneStatus(life)).toBeNull();
  });

  it("la struttura dichiara il container stato per la riga stretta", async () => {
    const sheets = (await import("../../../theme/scrittoio/structure/sheets.css?raw")).default;
    expect(sheets).toContain("container: stato / inline-size");
    expect(sheets).toContain("@container stato (max-width: 620px)");
    expect(sheets).toContain("@container stato (max-width: 520px)");
  });

});
