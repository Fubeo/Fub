// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SurfaceScrollLink, SurfaceScrollPoint } from "../editors/core/registry";
import { api } from "../host/ipc";
import type { KernelEvent } from "../host/contract";
import { openLifetime, type Lifetime } from "../ui/lifetime";
import { panes, type Pane } from "./document-controller-state";
import { forwardNotice } from "./kernel";
import { state } from "./store";
import {
  _resetResumeForTest,
  _spotForTest,
  arriveSpots,
  captureOpenSpots,
  dropPendingResume,
  expectArrival,
  flushSpots,
  loadSpots,
  mountResume,
  onResumed,
  RESUME_MAX_SPOTS,
  RESUME_SPOTS_KEY,
} from "./resume";

function fakePane(
  id: string,
  doc: string,
  initial: SurfaceScrollPoint | null,
): { runtime: Pane; follow: ReturnType<typeof vi.fn>; triggerScroll: () => void; setPoint: (p: SurfaceScrollPoint | null) => void } {
  let pt = initial;
  const scrollListeners = new Set<() => void>();
  const follow = vi.fn();
  const scrollLink: SurfaceScrollLink = {
    point: () => pt,
    follow,
    onScroll: (fn) => {
      scrollListeners.add(fn);
      return () => scrollListeners.delete(fn);
    },
  };
  const runtime = {
    id,
    shown: { k: "doc", doc },
    surface: { scrollLink },
  } as unknown as Pane;
  return {
    runtime,
    follow,
    triggerScroll: () => {
      for (const fn of scrollListeners) fn();
    },
    setPoint: (next) => {
      pt = next;
    },
  };
}

describe("state/resume (T9)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    panes.clear();
    _resetResumeForTest("spot");
  });

  afterEach(() => {
    panes.clear();
    _resetResumeForTest("spot");
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("con un filtro legge il punto solo dei documenti che lasciano il riquadro", () => {
    const stays = fakePane("main", "Note/Resta.md", { offset: 10, top: 0 });
    const goes = fakePane("side", "Note/Va.md", { offset: 20, top: 4 });
    const read = vi.spyOn(stays.runtime.surface!.scrollLink!, "point");
    panes.set("main", stays.runtime);
    panes.set("side", goes.runtime);

    captureOpenSpots((paneId) => paneId === "side");
    expect(read).not.toHaveBeenCalled();
    expect(_spotForTest("Note/Resta.md")).toBeUndefined();
    expect(_spotForTest("Note/Va.md")).toEqual({ offset: 20, top: 4 });
  });

  it("captures open spots, flushes to viewState, and reloads defensively", async () => {
    const setSpy = vi.spyOn(api, "setViewState").mockResolvedValue(undefined);
    const p = fakePane("main", "Note/A.md", { offset: 420, top: 12 });
    panes.set("main", p.runtime);

    captureOpenSpots();
    expect(_spotForTest("Note/A.md")).toEqual({ offset: 420, top: 12 });

    await flushSpots();
    expect(setSpy).toHaveBeenCalledWith(RESUME_SPOTS_KEY, {
      v: 1,
      spots: [["Note/A.md", { offset: 420, top: 12 }]],
    });

    // Lettura difensiva: v !== 1 si scarta senza errori.
    vi.spyOn(api, "viewState").mockResolvedValue({ v: 2, spots: [["Note/A.md", { offset: 10, top: 0 }]] });
    await loadSpots();
    expect(_spotForTest("Note/A.md")).toBeUndefined();
  });

  it("resumes on arriveSpots when mode is spot, notifies listeners, and respects explicitPage & dropPendingResume", () => {
    const p = fakePane("main", "Note/B.md", { offset: 300, top: 8 });
    panes.set("main", p.runtime);
    captureOpenSpots();

    const notified = vi.fn();
    const stop = onResumed(notified);

    // Con explicitPage non riprende.
    expectArrival("main", "Note/B.md", 5);
    arriveSpots();
    vi.advanceTimersByTime(50);
    expect(p.follow).not.toHaveBeenCalled();

    // Con dropPendingResume non riprende.
    expectArrival("main", "Note/B.md", null);
    dropPendingResume("main");
    arriveSpots();
    vi.advanceTimersByTime(50);
    expect(p.follow).not.toHaveBeenCalled();

    // Senza explicitPage riprende e avvisa.
    expectArrival("main", "Note/B.md", null);
    arriveSpots();
    vi.advanceTimersByTime(50);
    expect(p.follow).toHaveBeenCalledWith({ offset: 300, top: 8 });
    expect(notified).toHaveBeenCalledWith({
      paneId: "main",
      doc: "Note/B.md",
      point: { offset: 300, top: 8 },
      pdfPage: null,
    });
    stop();
  });

  it("un salto arrivato dopo il montaggio ferma la ripresa già in programma, e un altro giro no", () => {
    const p = fakePane("main", "Note/B.md", { offset: 300, top: 8 });
    panes.set("main", p.runtime);
    captureOpenSpots();
    const notified = vi.fn();
    onResumed(notified);

    // `openDocument` ha già disegnato: il salto arriva prima del fotogramma.
    expectArrival("main", "Note/B.md", null);
    arriveSpots();
    dropPendingResume("main");
    vi.advanceTimersByTime(50);
    expect(p.follow).not.toHaveBeenCalled();
    expect(notified).not.toHaveBeenCalled();
    // E non torna a un giro successivo.
    arriveSpots();
    vi.advanceTimersByTime(50);
    expect(p.follow).not.toHaveBeenCalled();

    // Due giri nello stesso fotogramma: la ripresa resta, una volta sola.
    expectArrival("main", "Note/B.md", null);
    arriveSpots();
    arriveSpots();
    vi.advanceTimersByTime(50);
    arriveSpots();
    vi.advanceTimersByTime(50);
    expect(p.follow).toHaveBeenCalledTimes(1);
    expect(notified).toHaveBeenCalledTimes(1);
  });

  it("dice a che pagina è arrivata una superficie a pagine (il PDF), per «Ripreso a pagina N»", () => {
    const p = fakePane("main", "Libri/C.pdf", { offset: 6, top: 3000 });
    let page = 1;
    p.follow.mockImplementation((pt: SurfaceScrollPoint) => {
      page = pt.offset + 1;
    });
    (p.runtime.surface as unknown as { pages: { current(): number } }).pages = { current: () => page };
    panes.set("main", p.runtime);
    captureOpenSpots();

    const notified = vi.fn();
    const stop = onResumed(notified);
    expectArrival("main", "Libri/C.pdf", null);
    arriveSpots();
    vi.advanceTimersByTime(50);
    expect(notified).toHaveBeenCalledWith(expect.objectContaining({ doc: "Libri/C.pdf", pdfPage: 7 }));
    stop();
  });

  it("enforces LRU ceiling of 400 spots", () => {
    for (let i = 0; i < RESUME_MAX_SPOTS + 5; i++) {
      const p = fakePane("main", `Note/${i}.md`, { offset: i + 1, top: 0 });
      panes.set("main", p.runtime);
      captureOpenSpots();
    }
    expect(_spotForTest("Note/0.md")).toBeUndefined();
    expect(_spotForTest(`Note/${RESUME_MAX_SPOTS + 4}.md`)).toEqual({
      offset: RESUME_MAX_SPOTS + 5,
      top: 0,
    });
  });
});

describe("il punto è del file, non del nome", () => {
  const A = "Note/A.md";
  const AT = { offset: 420, top: 12 };
  let life: Lifetime;
  let disk: Map<string, unknown>;

  const emit = (event: KernelEvent, vault?: string): void =>
    forwardNotice({ event, origin: { actor: { kind: "user" }, batch: null }, ...(vault === undefined ? {} : { vault }) });
  const renamed = (from: string, to: string, vault?: string): void => emit({ type: "document_renamed", from, to }, vault);
  /// Un riquadro che mostra `doc` fermo a `AT`, col punto già ricordato.
  const reading = (doc: string, at = AT) => {
    const p = fakePane("main", doc, at);
    panes.set("main", p.runtime);
    expectArrival("main", doc, null);
    captureOpenSpots();
    return p;
  };
  const spotsOf = (doc: string, at = AT) => ({ v: 1, spots: [[doc, at]] });

  beforeEach(() => {
    vi.useFakeTimers();
    panes.clear();
    _resetResumeForTest("spot");
    disk = new Map();
    state.vaultRoot = "/uno";
    vi.spyOn(api, "viewState").mockImplementation((async (_key: string, vault?: string) => disk.get(vault ?? state.vaultRoot) ?? null) as typeof api.viewState);
    vi.spyOn(api, "setViewState").mockImplementation(async (_key, value, vault) => void disk.set(vault ?? state.vaultRoot, value));
    life = openLifetime();
    mountResume(life);
  });
  afterEach(() => {
    life.close();
    state.vaultRoot = "";
    panes.clear();
    _resetResumeForTest("spot");
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("rinominato o spostato, il punto lo segue, e arriva sul disco", async () => {
    reading(A);
    panes.clear();
    renamed(A, "Note/B.md");
    emit({ type: "entry_renamed", from: "Note/B.md", to: "Archivio/B.md", kind: "document" });
    expect(_spotForTest(A)).toBeUndefined();
    expect(_spotForTest("Note/B.md")).toBeUndefined();
    expect(_spotForTest("Archivio/B.md")).toEqual(AT);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(disk.get("/uno")).toEqual(spotsOf("Archivio/B.md"));
  });

  it("chi prende il nome di prima non eredita il punto, nemmeno con una rinomina", () => {
    reading(A);
    panes.clear();
    renamed(A, "Note/B.md");
    renamed("Note/Altra.md", "Note/B.md");
    expect(_spotForTest(A)).toBeUndefined();
    expect(_spotForTest("Note/B.md")).toBeUndefined();
  });

  it("rinominato prima che il riquadro arrivi al punto, ci arriva lo stesso", () => {
    const p = reading(A);
    expectArrival("main", A, null);
    renamed(A, "Note/B.md");
    p.runtime.shown = { k: "doc", doc: "Note/B.md" };
    arriveSpots();
    vi.advanceTimersByTime(50);
    expect(p.follow).toHaveBeenCalledWith(AT);
  });

  it("cancellato mentre è aperto, il riquadro che se ne va non lo rimette; un file nuovo parte da capo", () => {
    const p = reading(A);
    emit({ type: "document_removed", id: A });
    // Il giro di disegno che toglie la linguetta legge il punto di chi se ne va.
    captureOpenSpots();
    expect(_spotForTest(A)).toBeUndefined();
    expectArrival("main", A, null);
    arriveSpots();
    vi.advanceTimersByTime(50);
    expect(p.follow).not.toHaveBeenCalled();
    // Il file nuovo ha il suo.
    p.setPoint({ offset: 7, top: 0 });
    captureOpenSpots();
    expect(_spotForTest(A)).toEqual({ offset: 7, top: 0 });
  });

  it("ripristinato dal cestino col suo nome, ritrova il punto", () => {
    reading(A);
    emit({ type: "document_removed", id: A });
    renamed(".trash/A.2026-12-23T10-00-00.md", A);
    expect(_spotForTest(A)).toEqual(AT);
  });

  it("le rinomine riconosciute mentre il vault si apre valgono per il suo punto, non per quello di prima", async () => {
    disk.set("/due", spotsOf(A, { offset: 9, top: 0 }));
    reading(A);
    await flushSpots();
    // Il vault nuovo parla prima che la finestra sappia la sua radice.
    renamed(A, "Note/B.md", "/due");
    expect(_spotForTest(A)).toEqual(AT);
    state.vaultRoot = "/due";
    const loading = loadSpots();
    renamed("Note/B.md", "Note/C.md", "/due");
    await loading;
    expect(_spotForTest("Note/C.md")).toEqual({ offset: 9, top: 0 });
    expect(_spotForTest(A)).toBeUndefined();
    expect(disk.get("/uno")).toEqual(spotsOf(A));
  });

  it("un punto registrato mentre si apre un altro vault si scrive nel suo", async () => {
    const written = vi.mocked(api.setViewState);
    reading(A);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(written.mock.lastCall![2]).toBe("/uno");
  });

  it("una lettura fallita non è una memoria vuota: i punti di prima restano, coi nuovi", async () => {
    disk.set("/uno", { v: 1, spots: [["Note/Vecchia.md", { offset: 9, top: 0 }], [A, { offset: 1, top: 0 }], ["Note/Spostata.md", AT]] });
    vi.mocked(api.viewState).mockRejectedValueOnce(new Error("illeggibile"));
    await loadSpots();
    reading(A);
    renamed("Note/Spostata.md", "Archivio/Spostata.md");
    await flushSpots();
    expect(disk.get("/uno")).toEqual({ v: 1, spots: [["Note/Vecchia.md", { offset: 9, top: 0 }], ["Archivio/Spostata.md", AT], [A, AT]] });
    expect(_spotForTest("Note/Vecchia.md")).toEqual({ offset: 9, top: 0 });
  });

  it("finché la memoria non si legge non si scrive niente, e si riprova", async () => {
    disk.set("/uno", spotsOf("Note/Vecchia.md"));
    vi.mocked(api.viewState).mockRejectedValue(new Error("illeggibile"));
    await loadSpots();
    reading(A);
    await flushSpots();
    expect(api.setViewState).not.toHaveBeenCalled();
    vi.mocked(api.viewState).mockImplementation((async (_key: string, vault?: string) => disk.get(vault ?? state.vaultRoot) ?? null) as typeof api.viewState);
    await flushSpots();
    expect(disk.get("/uno")).toEqual({ v: 1, spots: [["Note/Vecchia.md", AT], [A, AT]] });
  });

  it("una scrittura fallita si ripete al salvataggio dopo", async () => {
    reading(A);
    vi.mocked(api.setViewState).mockRejectedValueOnce(new Error("disco pieno"));
    await flushSpots().catch(() => {});
    expect(disk.get("/uno")).toBeUndefined();
    await flushSpots();
    expect(disk.get("/uno")).toEqual(spotsOf(A));
  });
});
