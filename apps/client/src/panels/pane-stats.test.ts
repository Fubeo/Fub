// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SurfaceStatus, SurfaceStatusItem } from "../editors/core/registry";
import { documentSessions } from "../state/document-session";
import type { SaveState } from "../state/saving";
import { registerGraphPane } from "./graph-pane";
import { graphCountText, paneStatsItems } from "./pane-stats";

const statusOf = (items: SurfaceStatusItem[]): SurfaceStatus => ({ counts: true, items: () => items, subscribe: () => () => {} });

afterEach(() => vi.restoreAllMocks());

describe("la nota in cima al menu ⋯", () => {
  it("dice le voci di stato e il salvataggio, separati da un punto", () => {
    vi.spyOn(documentSessions, "saveState").mockReturnValue("salvato");
    const items = paneStatsItems("a.md", statusOf([{ id: "words", text: "12 parole" }]));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ note: true });
    expect(items[0]!.label).toMatch(/^12 parole · \S/);
  });

  it("di un file che non si è potuto leggere non dice «Salvato», il resto sì", () => {
    const saveState = vi.spyOn(documentSessions, "saveState");
    const unread: SurfaceStatus = { ...statusOf([]), unreadable: () => true };
    const says = (state: SaveState, status: SurfaceStatus | null): string[] => {
      saveState.mockReturnValue(state);
      return paneStatsItems("a.svg", status).map((item) => item.label);
    };
    expect(says("salvato", statusOf([]))).toEqual(["Salvato"]);
    expect(says("salvato", unread)).toEqual([]);
    // Ciò che resta da scrivere o da risolvere si dice sempre.
    for (const state of ["non_salvato", "in_corso", "fallito", "conflitto"] as const) {
      expect(says(state, unread), state).toEqual(says(state, statusOf([])));
      expect(says(state, unread), state).toHaveLength(1);
    }
  });

  it("un documento a pacchetto (un Word, senza sessione di testo) dice il suo stato", () => {
    const word = (id: string): SaveState | null => (id === "Lettera.docx" ? "salvato" : null);
    documentSessions.attachPackages({ connect: () => {}, saveState: word } as never);
    expect(documentSessions.get("Lettera.docx")).toBeUndefined();
    expect(paneStatsItems("Lettera.docx", statusOf([])).map((item) => item.label)).toEqual(["Salvato"]);
    expect(paneStatsItems("Lettera.docx", { ...statusOf([]), unreadable: () => true })).toEqual([]);
  });

  it("una voce che si preme diventa un gesto del menu, senza ripetersi nella nota", () => {
    vi.spyOn(documentSessions, "saveState").mockReturnValue(null);
    const open = vi.fn();
    const items = paneStatsItems("a.md", statusOf([{ id: "zoom", text: "100%", hint: "Un clic rimette lo zoom", open }]));
    expect(items.map((item) => [item.label, item.note === true, item.description])).toEqual([
      ["100%", false, "Un clic rimette lo zoom"],
    ]);
    items[0]!.run?.();
    expect(open).toHaveBeenCalledOnce();
  });

  // Come le monta `ui/views.ts` (`mountSpec`): un pannello col titolo, che la
  // pelle nascondeva sotto il foglio, e il contenuto.
  function viewsHost(...views: Array<{ id: string; title: string; body: string; hidden?: boolean }>): HTMLElement {
    const host = document.createElement("span");
    host.id = "views-status";
    for (const view of views) {
      const panel = document.createElement("div");
      panel.className = "declared-view-panel";
      panel.dataset.viewId = view.id;
      const title = document.createElement("div");
      title.className = "panel-title";
      title.textContent = view.title;
      const body = document.createElement("div");
      body.className = "declared-view";
      body.dataset.viewId = view.id;
      body.hidden = view.hidden === true;
      body.innerHTML = view.body;
      panel.append(title, body);
      host.append(panel);
    }
    document.body.append(host);
    return host;
  }

  it("dice il contenuto delle viste `status_bar`, senza il titolo né i bottoni", () => {
    vi.spyOn(documentSessions, "saveState").mockReturnValue("salvato");
    const host = viewsHost(
      { id: "stats", title: "Statistiche", body: "<div><span>Parole: 12 · Caratteri: 60</span><span>~1 min di lettura</span></div>" },
      { id: "plugin.x", title: "Plugin", body: "<div><span>  3   collegamenti </span><button>Apri</button></div>" },
      { id: "plugin.chiuso", title: "Chiuso", body: "<span>non si vede</span>", hidden: true },
    );
    try {
      const items = paneStatsItems("a.md", null);
      expect(items[0]!.label).toMatch(/^Parole: 12 · Caratteri: 60 · ~1 min di lettura · 3 collegamenti · \S/);
      expect(items[0]!.label).not.toMatch(/Statistiche|Apri|non si vede/);
    } finally {
      host.remove();
    }
  });

  it("i bottoni delle viste `status_bar` diventano gesti del menu, che premono quelli veri", () => {
    vi.spyOn(documentSessions, "saveState").mockReturnValue(null);
    const host = viewsHost(
      { id: "plugin.x", title: "Plugin", body: '<div><span>3 collegamenti</span><button title="Apre l\'elenco">Apri</button><button disabled>Spento</button><button aria-label="Aggiorna"></button></div>' },
      { id: "plugin.chiuso", title: "Chiuso", body: "<button>Nascosto</button>", hidden: true },
    );
    try {
      const pressed = vi.fn();
      host.querySelector("button")!.addEventListener("click", pressed);
      const items = paneStatsItems("a.md", null);
      expect(items.map((item) => [item.label, item.note === true, item.description])).toEqual([
        ["3 collegamenti", true, undefined],
        ["Apri", false, "Apre l'elenco"],
        ["Aggiorna", false, undefined],
      ]);
      items[1]!.run?.();
      expect(pressed).toHaveBeenCalledOnce();
      expect(paneStatsItems("a.pdf", null).map((item) => item.label), "un PDF non ha le viste del testo").toEqual([]);
    } finally {
      host.remove();
    }
  });

  it("le parole del nucleo si fanno da parte se la superficie conta da sé", () => {
    vi.spyOn(documentSessions, "saveState").mockReturnValue(null);
    const host = viewsHost({ id: "stats", title: "Statistiche", body: "<span>Parole: 1234</span>" });
    try {
      expect(paneStatsItems("a.docx", statusOf([{ id: "words", text: "1.234 parole" }]))[0]!.label).toBe("1.234 parole");
    } finally {
      host.remove();
    }
  });

  it("«non è testo» non entra nella nota, e un PDF non dice le viste", () => {
    vi.spyOn(documentSessions, "saveState").mockReturnValue(null);
    const host = viewsHost({ id: "stats", title: "Statistiche", body: '<div data-key="not_text"><span>Questo file non è testo</span></div>' });
    try {
      expect(paneStatsItems("a.bin", null)).toEqual([]);
      expect(paneStatsItems("libro.pdf", { counts: false, items: () => [{ id: "page", text: "Pagina 3 di 12" }], subscribe: () => () => {} })[0]!.label).toBe("Pagina 3 di 12");
    } finally {
      host.remove();
    }
  });

  it("su un riquadro che prende il fuoco solo adesso tace le viste, che parlano ancora dell'altro", () => {
    vi.spyOn(documentSessions, "saveState").mockReturnValue(null);
    const host = viewsHost({ id: "stats", title: "Statistiche", body: "<span>Parole: 99</span>" });
    try {
      expect(paneStatsItems("b.md", null, "", false)).toEqual([]);
    } finally {
      host.remove();
    }
  });

  it("un PDF non dice il salvataggio, come nel simulatore", () => {
    vi.spyOn(documentSessions, "saveState").mockReturnValue("salvato");
    expect(paneStatsItems("libro.pdf", null)).toEqual([]);
  });

  it("senza documento né voci non c'è nulla", () => {
    expect(paneStatsItems(null, null)).toEqual([]);
  });

  it("sul grafo dice il conto, appena arriva", () => {
    const section = document.createElement("section");
    section.className = "pane";
    section.dataset.pane = "g1";
    const host = document.createElement("div");
    section.append(host);
    document.body.append(section);
    const pane = registerGraphPane(host, { setMode: () => {}, note: () => null });
    try {
      const id = "g1";
      expect(graphCountText(id)).toBe("");
      pane.update({ count: { notes: 34, links: 44 } });
      expect(graphCountText(id)).toMatch(/34/);
      expect(paneStatsItems(null, null, graphCountText(id))[0]).toMatchObject({ note: true });
    } finally {
      pane.dispose();
      section.remove();
    }
  });
});
