// @vitest-environment happy-dom
// La barra di lettura dei PDF lunghi: il conto, la testata, l'archivio per
// vault e ciò che succede a una rinomina o a un guasto dello stato di vista.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  stored: null as unknown,
  readFails: false,
  writes: [] as unknown[],
  /// Il vault nominato da ogni scrittura.
  vaults: [] as (string | undefined)[],
  writeFails: false,
  enabled: true as unknown,
  events: new Map<string, Set<(event: never) => void>>(),
  any: new Set<(notice: never) => void>(),
}));
vi.mock("../host/ipc", () => ({
  api: {
    viewState: async () => {
      if (world.readFails) throw new Error("stato illeggibile");
      return world.stored;
    },
    setViewState: async (_key: string, value: unknown, vault?: string) => {
      if (world.writeFails) throw new Error("disco pieno");
      world.stored = value;
      world.writes.push(value);
      world.vaults.push(vault);
    },
  },
}));
vi.mock("../host/query", () => ({
  settings: async () => [{ spec: { key: "files.read-progress" }, value: world.enabled }],
}));
vi.mock("../state/kernel", () => ({
  onEvent: (kind: string, listener: (event: never) => void) => {
    const list = world.events.get(kind) ?? new Set();
    world.events.set(kind, list.add(listener));
    return () => list.delete(listener);
  },
  onAnyEvent: (listener: (notice: never) => void) => {
    world.any.add(listener);
    return () => world.any.delete(listener);
  },
}));
vi.mock("./commands", () => ({ allCommands: () => [], readBinding: () => "" }));

import { panes, type Pane } from "../state/document-controller-state";
import { state } from "../state/store";
import { openLifetime, type Lifetime } from "./lifetime";
import {
  _resetReadProgressForTest,
  drawReadProgress,
  flushReadProgress,
  loadReadProgress,
  mountReadProgress,
  readProgressPercent,
  readingOf,
  recordReadPage,
} from "./read-progress";

const emit = (kind: string, event: object): void => {
  for (const listener of world.any) listener({ event: { type: kind, ...event } } as never);
  for (const listener of world.events.get(kind) ?? []) listener(event as never);
};

/// Un riquadro che mostra un PDF: `at` lo ferma su una pagina, `pass` ci passa.
function pdfPane(id: string, doc: string, total: number) {
  let far = 1;
  const listeners = new Set<() => void>();
  const surface = {
    pages: {
      current: () => far,
      furthest: () => far,
      total: () => total,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
  };
  const pane = { id, shown: { k: "doc", doc }, surface } as unknown as Pane;
  panes.set(id, pane);
  const head = document.createElement("div");
  head.className = "ph-doc";
  document.body.append(head);
  drawReadProgress(pane, head, doc, "Manuale");
  const pass = (page: number): void => {
    far = page;
    for (const listener of [...listeners]) listener();
  };
  return {
    pane,
    head,
    listeners,
    pass,
    at: (page: number): void => {
      pass(page);
      vi.advanceTimersByTime(200);
    },
    bar: () => head.querySelector<HTMLElement>(":scope > i.rp-bar"),
  };
}

let life: Lifetime;
beforeEach(async () => {
  vi.useFakeTimers();
  life = openLifetime();
  mountReadProgress(life);
  await loadReadProgress();
});
afterEach(() => {
  life.close();
  _resetReadProgressForTest();
  panes.clear();
  world.events.clear();
  world.writes.length = 0;
  world.vaults.length = 0;
  state.vaultRoot = "";
  Object.assign(world, { stored: null, readFails: false, writeFails: false, enabled: true });
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("quanto si è letto", () => {
  it("11 pagine: mai; 12: 8% a pagina 1 e 100% in fondo; tornare indietro non lo abbassa", () => {
    recordReadPage("corto.pdf", 11, 11);
    expect(readProgressPercent("corto.pdf", 11)).toBe(0);
    recordReadPage("lungo.pdf", 1, 12);
    expect(readProgressPercent("lungo.pdf", 12)).toBe(8);
    recordReadPage("lungo.pdf", 12, 12);
    recordReadPage("lungo.pdf", 3, 12);
    expect(readProgressPercent("lungo.pdf", 12)).toBe(100);
    recordReadPage("enorme.pdf", 1, 2000);
    expect(readProgressPercent("enorme.pdf", 2000)).toBe(1);
  });
});

describe("la testata", () => {
  it("la riga segue le pagine a cui ci si ferma, non quelle attraversate, e non torna indietro", () => {
    const pdf = pdfPane("p1", "manuale.pdf", 20);
    pdf.at(6);
    expect(pdf.bar()!.style.getPropertyValue("--rp")).toBe("30%");
    expect(pdf.bar()!.getAttribute("aria-hidden")).toBe("true");
    expect(pdf.head.getAttribute("aria-label")).toContain("30%");
    pdf.pass(20);
    pdf.at(7);
    expect(pdf.bar()!.style.getPropertyValue("--rp")).toBe("35%");
    pdf.at(2);
    expect(pdf.bar()!.style.getPropertyValue("--rp")).toBe("35%");
  });

  it("lo stesso PDF in due riquadri: avanzano tutt'e due", () => {
    const one = pdfPane("p1", "manuale.pdf", 20);
    const two = pdfPane("p2", "manuale.pdf", 20);
    one.at(10);
    expect(two.bar()!.style.getPropertyValue("--rp")).toBe("50%");
  });

  it("undici pagine: nessuna riga e nessun nome in più", () => {
    const pdf = pdfPane("p1", "corto.pdf", 11);
    pdf.at(11);
    expect(pdf.bar()).toBeNull();
    expect(pdf.head.hasAttribute("aria-label")).toBe(false);
  });

  it("spenta dalle Impostazioni sparisce subito da ogni riquadro, e riaccesa ricorda", async () => {
    const pdf = pdfPane("p1", "manuale.pdf", 20);
    pdf.at(10);
    world.enabled = false;
    emit("setting_changed", { key: "files.read-progress" });
    await vi.advanceTimersByTimeAsync(0);
    expect(pdf.bar()).toBeNull();
    expect(pdf.head.hasAttribute("aria-label")).toBe(false);
    expect(readingOf("manuale.pdf")).toEqual({ pages: 20, pct: 0 });
    world.enabled = true;
    emit("setting_changed", { key: "files.read-progress" });
    await vi.advanceTimersByTimeAsync(0);
    expect(pdf.bar()!.style.getPropertyValue("--rp")).toBe("50%");
  });

  it("il riquadro passa a un altro file: la riga se ne va e il PDF non è più seguito", () => {
    const pdf = pdfPane("p1", "manuale.pdf", 20);
    pdf.at(10);
    pdf.pane.shown = { k: "doc", doc: "nota.md" };
    pdf.pane.surface = null;
    drawReadProgress(pdf.pane, pdf.head, "nota.md", "nota");
    expect(pdf.bar()).toBeNull();
    expect(pdf.listeners.size).toBe(0);
  });
});

describe("l'archivio del vault", () => {
  it("chiuso e riaperto Fub, la riga riparte da dov'era", async () => {
    pdfPane("p1", "manuale.pdf", 20).at(10);
    await flushReadProgress();
    expect(world.stored).toEqual({ v: 1, max: [["manuale.pdf", 10]] });
    _resetReadProgressForTest();
    await loadReadProgress();
    const again = pdfPane("p1", "manuale.pdf", 20);
    expect(again.bar()!.style.getPropertyValue("--rp")).toBe("50%");
  });

  it("la chiusura non perde la pagina appena raggiunta", async () => {
    pdfPane("p1", "manuale.pdf", 20).pass(9);
    await flushReadProgress();
    expect(world.stored).toEqual({ v: 1, max: [["manuale.pdf", 9]] });
  });

  it("un valore di una versione nuova o rotto si ignora", async () => {
    world.stored = { v: 2, max: [["x.pdf", 10]] };
    await loadReadProgress();
    expect(readProgressPercent("x.pdf", 20)).toBe(0);
    world.stored = { v: 1, max: [["x.pdf"], [3, 4], ["y.pdf", "9"], ["z.pdf", 10]] };
    await loadReadProgress();
    expect(readProgressPercent("z.pdf", 20)).toBe(50);
  });

  it("uno stato che non si legge non viene sovrascritto", async () => {
    world.readFails = true;
    await loadReadProgress();
    recordReadPage("manuale.pdf", 10, 20);
    await flushReadProgress();
    expect(world.writes).toEqual([]);
  });

  it("una scrittura fallita si ritenta alla prossima", async () => {
    recordReadPage("manuale.pdf", 10, 20);
    world.writeFails = true;
    await expect(flushReadProgress()).rejects.toThrow();
    world.writeFails = false;
    await flushReadProgress();
    expect(world.stored).toEqual({ v: 1, max: [["manuale.pdf", 10]] });
  });

  it("passando a un altro vault, le pagine del primo non restano", async () => {
    recordReadPage("manuale.pdf", 10, 20);
    await flushReadProgress();
    world.stored = null;
    await loadReadProgress();
    expect(readProgressPercent("manuale.pdf", 20)).toBe(0);
  });

  it("una pagina letta mentre si apre un altro vault si scrive nel suo", async () => {
    // L'host apre già l'altro, e una scrittura senza nome finirebbe lì: la finestra
    // è ancora nel vault di prima, finché l'apertura non risponde.
    state.vaultRoot = "/uno";
    recordReadPage("manuale.pdf", 10, 20);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(world.vaults).toEqual(["/uno"]);
    // Risposto: ciò che era in attesa del vault di prima non si scrive nel nuovo.
    recordReadPage("manuale.pdf", 12, 20);
    state.vaultRoot = "/due";
    await loadReadProgress();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(world.vaults).toEqual(["/uno"]);
  });

  it("al massimo 400 file: escono quelli visti da più tempo", () => {
    for (let i = 0; i < 400; i++) recordReadPage(`${i}.pdf`, 5, 20);
    recordReadPage("0.pdf", 2, 20);
    recordReadPage("nuovo.pdf", 5, 20);
    expect(readProgressPercent("0.pdf", 20)).toBe(25);
    expect(readProgressPercent("1.pdf", 20)).toBe(0);
  });

  it("una rinomina porta con sé la pagina; un'eliminazione la tiene, per un ripristino", async () => {
    recordReadPage("vecchio.pdf", 10, 20);
    emit("entry_renamed", { from: "vecchio.pdf", to: "nuovo.pdf" });
    expect(readingOf("nuovo.pdf")).toEqual({ pages: 20, pct: 50 });
    expect(readingOf("vecchio.pdf")).toBeNull();
    emit("entry_removed", { id: "nuovo.pdf" });
    await flushReadProgress();
    expect(world.stored).toEqual({ v: 1, max: [["nuovo.pdf", 10]] });
  });
});
