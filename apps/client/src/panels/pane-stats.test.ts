// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SurfaceStatus, SurfaceStatusItem } from "../editors/core/registry";
import { documentSessions } from "../state/document-session";
import { registerGraphPane } from "./graph-pane";
import { graphCountText, paneStatsItems } from "./pane-stats";

const statusOf = (items: SurfaceStatusItem[]): SurfaceStatus => ({ counts: true, items: () => items, subscribe: () => () => {} });

afterEach(() => vi.restoreAllMocks());

describe("la nota in cima al menu ⋯", () => {
  it("dice le voci di stato e il salvataggio, separati da un punto", () => {
    vi.spyOn(documentSessions, "get").mockReturnValue({ saveState: () => "salvato" } as never);
    const items = paneStatsItems("a.md", statusOf([{ id: "words", text: "12 parole" }]));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ note: true });
    expect(items[0]!.label).toMatch(/^12 parole · \S/);
  });

  it("una voce che si preme diventa un gesto del menu, senza ripetersi nella nota", () => {
    vi.spyOn(documentSessions, "get").mockReturnValue(undefined);
    const open = vi.fn();
    const items = paneStatsItems("a.md", statusOf([{ id: "zoom", text: "100%", hint: "Un clic rimette lo zoom", open }]));
    expect(items.map((item) => [item.label, item.note === true, item.description])).toEqual([
      ["100%", false, "Un clic rimette lo zoom"],
    ]);
    items[0]!.run?.();
    expect(open).toHaveBeenCalledOnce();
  });

  it("dice anche le viste `status_bar`, che sotto il foglio non si vedono più", () => {
    vi.spyOn(documentSessions, "get").mockReturnValue({ saveState: () => "salvato" } as never);
    const host = document.createElement("span");
    host.id = "views-status";
    const view = document.createElement("div");
    view.textContent = "  3   collegamenti ";
    host.append(view, document.createElement("div"));
    document.body.append(host);
    try {
      const items = paneStatsItems("a.md", statusOf([{ id: "words", text: "12 parole" }]));
      expect(items[0]!.label).toMatch(/^12 parole · 3 collegamenti · \S/);
    } finally {
      host.remove();
    }
  });

  it("un PDF non dice il salvataggio, come nel simulatore", () => {
    vi.spyOn(documentSessions, "get").mockReturnValue({ saveState: () => "salvato" } as never);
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
