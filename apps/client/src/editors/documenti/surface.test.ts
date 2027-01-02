// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { DocumentPackageFailure, type ReadPackage } from "../../host/contract-documents";
import { PackageSessions, type PackageSessionPort } from "../../state/document-session-package";
import { createManualDriver, liveState, setMotionDriver } from "../../moto";
import type { SurfaceMountContext } from "../core/registry";
import { RICH_PROFILE } from "../core/component-surfaces";
import { RICH_PAGE_MODE, RICH_READING_MODE, RICH_WRITING_MODE } from "./modes";
import type { DocDrawing, DocPos, DocSelection } from "./engine/protocol";
import { createFakeDocWorker, FAKE_PAGE, type FakeDocWorker } from "./engine/fake-worker";
import { DocEngine } from "./engine/shared";
import { createDocFontRegistry } from "./fonts/faces";
import type { FontFaceLike } from "./fonts/faces";
import { createFakeCanvas, fakePath } from "./paint/fake-canvas";
import type { DocumentHandle, DxPartContext } from "./context";
import { t } from "../../i18n/strings";
import { clearHistory, recentNotices } from "../../ui/notify";
import { dxText } from "./strings";
import { mount as mountInput } from "./input";
import { mount as mountViews } from "./views";
import { mountProof } from "./proof";
import type { ProofChecker } from "./proof/proof";
import { DX_GAP, DX_PX } from "./attrs";
import { layPages, mountDocumentiSurface, pageAt, pagesNear, type DocumentiSurfaceDeps } from "./surface";

const meta = { v: 1, format: "docx", readonly: null, missing: [], lang: "it-IT", body_only: false, size: 0 } as unknown as ReadPackage["meta"];

function registry() {
  const createFace = (name: string): FontFaceLike => {
    const face: FontFaceLike = { family: name, load: async () => face };
    return face;
  };
  return createDocFontRegistry({ createFace, fontSet: null, digest: async (b) => [...b].join(".") });
}

/** Un fotogramma dopo il lavoro in corso, come `requestAnimationFrame`. */
const frame = (run: () => void): (() => void) => {
  let live = true;
  queueMicrotask(() => live && run());
  return () => {
    live = false;
  };
};

/// Le sessioni del pacchetto sopra un worker finto e un host finto: il file è un testo.
function host(text = "Cara Anna ti scrivo", read?: () => Promise<ReadPackage>) {
  const workers: FakeDocWorker[] = [];
  const file = { text, revision: 1 };
  const port = {
    readPackage: vi.fn(read ?? (async (): Promise<ReadPackage> => ({ meta, bytes: new TextEncoder().encode(file.text), revision: String(file.revision) }))),
    writePackage: vi.fn(async (_header: { readonly base: string }, bytes: Uint8Array) => {
      file.text = new TextDecoder().decode(bytes);
      file.revision += 1;
      return { revision: String(file.revision) };
    }),
    saveDraft: vi.fn(async () => {}),
    readDraftPackage: vi.fn(async () => null),
    discardDraft: vi.fn(async () => {}),
    documentClosed: vi.fn(async () => {}),
  };
  const checked: PackageSessionPort = port;
  const sessions = new PackageSessions<DocEngine>({
    port: checked,
    vault: () => null,
    openKey: () => "chiave",
    engine: ({ crashed }) => new DocEngine({
      port: () => {
        const worker = createFakeDocWorker();
        workers.push(worker);
        return worker;
      },
      crashed,
      fonts: { twins: async () => [], registry: registry() },
      system: async () => [],
    }),
  });
  return { sessions, port, workers, file };
}

function mount(over: Partial<DocumentiSurfaceDeps> = {}, text = "Cara Anna ti scrivo", h = host(text), paneId = "pane:1", card: Pick<SurfaceMountContext, "compact" | "escapeLeaves"> = {}) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const surface = mountDocumentiSurface(RICH_PROFILE, { paneId, documentId: "Lettere/Lettera.docx", parent, ...card }, {
    sessions: h.sessions,
    paintContext: () => createFakeCanvas().ctx,
    paintPath: fakePath,
    frame,
    observeSize: () => () => {},
    ...over,
  });
  const root = parent.querySelector<HTMLElement>(".dx")!;
  return { ...h, worker: () => h.workers[0]!, parent, root, surface, readPackage: h.port.readPackage, closed: h.port.documentClosed };
}

const opened = (root: HTMLElement) => vi.waitFor(() => expect(root.hasAttribute("data-loading")).toBe(false));

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("l'impaginazione della superficie (T21)", () => {
  it("le pagine una sotto l'altra con lo spazio fra le due, la più larga dà la larghezza", () => {
    expect(layPages([{ w: 595, h: 842 }, { w: 842, h: 595 }])).toEqual({ tops: [0, 842 + DX_GAP], pw: 842, sh: 842 + DX_GAP + 595 });
    expect(layPages([])).toEqual({ tops: [], pw: 0, sh: 0 });
  });

  it("si dipinge da un'altezza sopra a due sotto, si lascia oltre quattro sopra o cinque sotto", () => {
    const tops = Array.from({ length: 12 }, (_, i) => i * 100);
    const heights = tops.map(() => 90);
    const near = pagesNear(tops, heights, 1, 500, 100);
    expect(near.paint).toEqual([4, 5, 6]);
    expect(near.release).toEqual([0, 11]);
  });

  it("la pagina letta è quella che tiene il punto", () => {
    expect(pageAt([0, 100, 200], 0)).toBe(0);
    expect(pageAt([0, 100, 200], 150)).toBe(1);
    expect(pageAt([0, 100, 200], 900)).toBe(2);
    expect(pageAt([], 10)).toBe(0);
  });

});

describe("la superficie del documento nuovo (T21)", () => {
  it("apre il documento: la carta delle due pagine, le tessere, la pagina e le parole nella banda", async () => {
    const { root, surface, readPackage, worker } = mount();
    expect(root.dataset.mode).toBe("pagina");
    expect(root.querySelector(".dx-load")?.getAttribute("aria-busy")).toBe("true");
    expect(root.querySelector(".dx-load b")?.textContent).toBe("Lettera.docx");
    await opened(root);
    expect(readPackage).toHaveBeenCalledWith("Lettere/Lettera.docx", "chiave");
    expect(root.dataset.fmt).toBe("docx");
    expect(root.querySelector(".dx-load")?.getAttribute("aria-busy")).toBe("false");
    const papers = root.querySelectorAll<HTMLElement>(".dx-paper");
    expect(papers).toHaveLength(2);
    expect(papers[1]!.style.getPropertyValue("--t")).toBe(String(841.9 + DX_GAP));
    await vi.waitFor(() => expect(papers[0]!.querySelector(".dx-tile")).not.toBeNull());
    await vi.waitFor(() => expect(surface.status?.items().map((item) => item.id)).toEqual(["page", "words"]));
    expect(surface.status?.items()[1]?.text).toContain("4");
    expect(worker().openDocIds()).toHaveLength(1);
    surface.destroy();
  });

  it("i modi: Lettura sulla radice e nello stato; senza modifiche niente da annullare", async () => {
    const { root, surface } = mount();
    await opened(root);
    expect(surface.history?.("undo")).toBe(false);
    surface.setMode?.(RICH_READING_MODE);
    expect(root.dataset.mode).toBe("lettura");
    expect(() => surface.setMode?.("inventato")).toThrow();
    surface.destroy();
  });

  it("in Lettura i segni di revisione spariscono, quando nessun riquadro del documento ci scrive", async () => {
    const h = host();
    const cmd = vi.spyOn(DocEngine.prototype, "cmd");
    const one = mount({}, undefined, h, "pane:1");
    one.surface.setMode?.(RICH_READING_MODE);
    await opened(one.root);
    const asked = () => cmd.mock.calls.flatMap(([, id, params]) =>
      id === "review.markup" ? [(params as { readonly value: string }).value] : []);
    // Aperto già in Lettura: senza segni dalla prima pagina.
    expect(asked()).toEqual(["noMarkup"]);
    // Un altro riquadro lo apre in Pagina: lì si scrive, i segni tornano.
    const two = mount({}, undefined, h, "pane:2");
    await opened(two.root);
    await vi.waitFor(() => expect(asked()).toEqual(["noMarkup", "allMarkup"]));
    // Chiuso quello in cui si scrive, resta chi legge: spariscono di nuovo.
    two.surface.destroy();
    await vi.waitFor(() => expect(asked()).toEqual(["noMarkup", "allMarkup", "noMarkup"]));
    // Chiuso anche l'ultimo non c'è più niente da chiedere.
    one.surface.destroy();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(asked()).toHaveLength(3);
  });

  it("in Scrittura il motore impagina la colonna sul riquadro, finché nessun riquadro mostra le pagine", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    const h = host();
    const cmd = vi.spyOn(DocEngine.prototype, "cmd");
    const asked = () => cmd.mock.calls.flatMap(([, id, params]): (number | string)[] =>
      id === "view.webLayout" ? [(params as { readonly width: number }).width] : id === "view.printLayout" ? ["pagine"] : []);
    // 800 px meno i 40 del palco, a 96/72 px per punto, meno i 72 punti dei margini del prototipo.
    const one = mount({}, undefined, h, "pane:1");
    one.surface.setMode?.(RICH_WRITING_MODE);
    await opened(one.root);
    await vi.waitFor(() => expect(asked()).toEqual([498]));
    // Un riquadro in Pagina accanto: si torna alle pagine stampate.
    const two = mount({}, undefined, h, "pane:2");
    await opened(two.root);
    await vi.waitFor(() => expect(asked()).toEqual([498, "pagine"]));
    two.surface.setMode?.(RICH_WRITING_MODE);
    await vi.waitFor(() => expect(asked()).toEqual([498, "pagine", 498]));
    two.surface.setMode?.(RICH_PAGE_MODE);
    await vi.waitFor(() => expect(asked()).toEqual([498, "pagine", 498, "pagine"]));
    // Chiuso quello in Pagina, la colonna torna; nessun comando cambia il documento.
    two.surface.destroy();
    await vi.waitFor(() => expect(asked()).toEqual([498, "pagine", 498, "pagine", 498]));
    expect(one.surface.history?.("undo")).toBe(false);
    one.surface.destroy();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(asked()).toHaveLength(5);
  });

  it("il documento che non si apre lo dice, senza restare in attesa", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { root, surface } = mount({}, "", host("", async () => Promise.reject(new Error("io"))));
    await vi.waitFor(() => expect(root.querySelector(".dx-load")?.getAttribute("aria-busy")).toBe("false"));
    expect(root.querySelector(".dx-load span")?.textContent).toContain("Lettera.docx");
    expect(root.hasAttribute("data-loading")).toBe(true);
    surface.destroy();
  });

  it("un file che non si apre si riprova: le parti lo sanno, e aperto si scrive", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let broken = true;
    const good: ReadPackage = { meta, bytes: new TextEncoder().encode("Cara Anna"), revision: "1" };
    let ctx!: DxPartContext;
    const told: string[] = [];
    const { root, surface } = mount({
      parts: [{
        name: "prova",
        mount: (context) => {
          ctx = context;
          return context.file.subscribe(() => told.push(context.file.status()));
        },
      }],
    }, "", host("", async () => {
      if (broken) throw new DocumentPackageFailure({ kind: "unreadable_package" });
      return good;
    }));
    await vi.waitFor(() => expect(ctx.file.status()).toBe("failed"));
    expect(ctx.file.error()).toMatchObject({ detail: { kind: "unreadable_package" } });
    expect(ctx.state.get().broken).toBe(true);
    await expect(ctx.file.bytes()).rejects.toThrow();
    // Ancora rotto: si dice di nuovo, la promessa non rifiuta.
    await ctx.file.retry();
    expect(ctx.file.status()).toBe("failed");
    broken = false;
    await ctx.file.retry();
    await opened(root);
    expect(ctx.file.status()).toBe("open");
    expect(ctx.file.error()).toBeNull();
    expect(ctx.state.get().broken).toBe(false);
    expect(new TextDecoder().decode(await ctx.file.bytes())).toBe("Cara Anna");
    expect(told.filter((status, i) => status !== told[i - 1])).toEqual(["failed", "opening", "failed", "opening", "open"]);
    surface.destroy();
  });

  it("il documento si scopre con la prima pagina dipinta", async () => {
    const draws: (() => void)[] = [];
    const { root, surface } = mount({ frame: (run) => (draws.push(run), () => {}) });
    await vi.waitFor(() => expect(draws.length).toBeGreaterThan(0));
    expect(root.hasAttribute("data-loading")).toBe(true);
    const tick = setInterval(() => {
      for (const run of draws.splice(0)) run();
    }, 1);
    await opened(root);
    clearInterval(tick);
    expect(root.querySelector("canvas.dx-tile")).not.toBeNull();
    surface.destroy();
  });

  it("smontata chiude il documento, la chiave e il worker, e smonta le parti", async () => {
    const dispose = vi.fn();
    const { root, parent, surface, worker, closed } = mount({ parts: [{ name: "prova", mount: () => dispose }] });
    await opened(root);
    surface.destroy();
    surface.destroy();
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(parent.querySelector(".dx")).toBeNull();
    await vi.waitFor(() => expect(closed).toHaveBeenCalledExactlyOnceWith("chiave", null));
    await vi.waitFor(() => expect(worker().listenerCount()).toBe(0));
  });

  it("smontata mentre apre non lascia il documento aperto né la carta", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { parent, surface, workers, closed } = mount({}, "x", host("x", async () => {
      await gate;
      return { meta, bytes: new TextEncoder().encode("x"), revision: "1" };
    }));
    surface.destroy();
    release();
    await gate;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(parent.querySelector(".dx-paper")).toBeNull();
    expect(workers.flatMap((worker) => worker.openDocIds())).toEqual([]);
    // La sessione chiude la chiave dopo la lettura che l'ha aperta.
    expect(closed).toHaveBeenCalledExactlyOnceWith("chiave", null);
  });

  it("due riquadri dello stesso documento: un motore, un annulla, un salvataggio, e chi scrive fa ridipingere l'altro", async () => {
    const h = host();
    let docA: DocumentHandle | null = null;
    let docB: DocumentHandle | null = null;
    const a = mount({ parts: [{ name: "prova", mount: (ctx) => ((docA = ctx.doc), () => {}) }] }, "", h, "pane:a");
    const b = mount({ parts: [{ name: "prova", mount: (ctx) => ((docB = ctx.doc), () => {}) }] }, "", h, "pane:b");
    await opened(a.root);
    await opened(b.root);
    expect(h.workers).toHaveLength(1);
    // La chiave di ciò che è uno per documento (il pennello di «Copia formato»).
    expect(docA!.shared).toBe(docB!.shared);
    expect(h.port.readPackage).toHaveBeenCalledTimes(1);
    expect(b.surface.history?.("undo")).toBe(false);
    await vi.waitFor(() => expect(b.root.querySelector(".dx-paper .dx-tile")).not.toBeNull());
    const posted = vi.spyOn(h.workers[0]!, "post");
    const asked = (type: string): number => posted.mock.calls.filter(([envelope]) => JSON.stringify(envelope).includes(`"type":"${type}"`)).length;

    await docA!.cmd("text.insert", { text: "ciao " });
    // B rimisura e rilegge le sue pagine, e può annullare ciò che A ha scritto.
    await vi.waitFor(() => expect(asked("pageSize")).toBeGreaterThanOrEqual(2));
    await vi.waitFor(() => expect(asked("display")).toBeGreaterThanOrEqual(1));
    expect(b.surface.history?.("undo")).toBe(true);

    // A se ne va: la sessione resta di B. B se ne va: salva e chiude.
    a.surface.destroy();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(h.port.documentClosed).not.toHaveBeenCalled();
    b.surface.destroy();
    await vi.waitFor(() => expect(h.port.documentClosed).toHaveBeenCalledOnce());
    expect(h.port.writePackage).toHaveBeenCalledOnce();
    expect(h.file.revision).toBe(2);
    expect(h.workers[0]!.openDocIds()).toEqual([]);
  });
});

describe("la superficie per la shell (T32)", () => {
  const withCtx = (h = host(), card = {}, extra: Partial<DocumentiSurfaceDeps> = {}) => {
    let ctx!: DxPartContext;
    const m = mount({ ...extra, parts: [{ name: "prova", mount: (c) => ((ctx = c), () => {}) }, ...(extra.parts ?? [])] }, "", h, "pane:1", card);
    return { ...m, ctx };
  };
  const at = (off: number) => ({ story: "body", path: [0], off }) as unknown as DocPos;

  it("tiene il documento da sé: il nome, la chiusura e il perché della sola lettura", async () => {
    const h = host();
    const { surface, root, ctx } = withCtx(h);
    await opened(root);
    const holding = surface.holding!;
    const told = vi.fn();
    const stop = holding.subscribe(told);
    expect(holding.id()).toBe("Lettere/Lettera.docx");
    expect(holding.closed()).toBe(false);
    expect(holding.readOnlyWhy()).toBeNull();
    h.sessions.rename("Lettere/Lettera.docx", "Lettere/Addio.docx");
    expect(holding.id()).toBe("Lettere/Addio.docx");
    expect(told).toHaveBeenCalled();
    expect(ctx.layers.ime.getAttribute("aria-label")).toBe("Addio.docx");
    stop();
    surface.destroy();
  });

  it("nel riquadro porta la sua barra e la sua mini-barra: la shell non ci mette le proprie", async () => {
    const { surface, root } = withCtx();
    await opened(root);
    expect(surface.ownBar).toBe(true);
    expect(surface.ownMiniBar).toBe(true);
    surface.destroy();
  });

  it("un file che non si riscrive dice perché, con le parole delle fasce", async () => {
    const locked = { ...meta, readonly: "import", format: "doc" } as ReadPackage["meta"];
    const { surface, root } = withCtx(host("", async () => ({ meta: locked, bytes: new TextEncoder().encode("x"), revision: "1" })));
    await opened(root);
    expect(surface.holding!.readOnlyWhy()).toContain("Lettera.docx");
    expect(surface.holding!.readOnlyWhy()).toContain(".doc");
    // La shell che lo lascia libero non lo rende scrivibile.
    surface.setReadOnly?.(false);
    expect(surface.history?.("undo")).toBe(false);
    surface.destroy();
  });

  it("la shell lo ferma e lo lascia andare", async () => {
    const { surface, root, ctx } = withCtx();
    await opened(root);
    expect(ctx.state.get().readonly).toBe(false);
    await ctx.doc.cmd("text.insert", { text: "ciao " });
    surface.setReadOnly?.(true);
    expect(ctx.state.get().readonly).toBe(true);
    expect(surface.history?.("undo")).toBe(false);
    surface.setReadOnly?.(false);
    expect(ctx.state.get().readonly).toBe(false);
    expect(surface.history?.("undo")).toBe(true);
    surface.destroy();
  });

  it("dà il testo scelto alla shell e lo dice quando cambia", async () => {
    const onSelectionChange = vi.fn();
    const { surface, root, ctx } = withCtx(undefined, {}, { onSelectionChange });
    await opened(root);
    expect(surface.selectedText?.()).toBeNull();
    ctx.pane.setSelection({ anchor: at(0), focus: at(4) } as DocSelection);
    // Il motore non ha ancora risposto: niente, non il testo di prima.
    expect(surface.selectedText?.()).toBeNull();
    await vi.waitFor(() => expect(surface.selectedText?.()).toEqual({ primary: "Cara", secondary: [] }));
    expect(onSelectionChange).toHaveBeenCalled();
    ctx.pane.setSelection(null);
    expect(surface.selectedText?.()).toBeNull();
    surface.destroy();
  });

  it("nella scheda di una nota è una colonna sola: senza le parti del riquadro, e con la barra della shell", async () => {
    const side = vi.fn(() => () => {});
    const { surface, root, ctx } = withCtx(undefined, { compact: true, escapeLeaves: true }, { parts: [{ name: "side", paneOnly: true, mount: side }] });
    await opened(root);
    expect(root.dataset.mode).toBe("scrittura");
    expect(root.dataset.compact).toBe("");
    expect(ctx.state.get().mode).toBe("scrittura");
    expect(ctx.compact).toBe(true);
    expect(ctx.escapeLeaves).toBe(true);
    expect(side).not.toHaveBeenCalled();
    expect(surface.defaultMode).toBe(RICH_WRITING_MODE);
    expect(surface.ownBar).toBe(false);
    surface.destroy();
  });

  it("nella scheda il vassoio non si vede, ma le sue azioni ci sono, senza i commenti", async () => {
    const { mount: mountBar } = await import("./bar");
    const part = { name: "bar", mount: mountBar };
    const card = withCtx(undefined, { compact: true }, { parts: [part] });
    const pane = withCtx(undefined, {}, { parts: [part] });
    await opened(card.root);
    await opened(pane.root);
    expect(pane.root.querySelector(".dx-bar")).not.toBeNull();
    expect(pane.surface.editorActions?.has("rich.comment")).toBe(true);
    expect(card.root.querySelector(".dx-bar")).toBeNull();
    expect(card.surface.editorActions?.has("markdown.bold")).toBe(true);
    expect(card.surface.editorActions?.has("rich.comment")).toBe(false);
    expect(card.surface.editorActions?.selectionBox?.()).toBeNull();
    card.surface.destroy();
    pane.surface.destroy();
  });
});

describe("chiudere con una modifica in volo (T26)", () => {
  const withDoc = async (h: ReturnType<typeof host>) => {
    let doc: DocumentHandle | null = null;
    const m = mount({ parts: [{ name: "prova", mount: (ctx) => ((doc = ctx.doc), () => {}) }] }, "", h);
    await opened(m.root);
    return { ...m, doc: doc! as DocumentHandle };
  };
  const closedOnce = (h: ReturnType<typeof host>) => vi.waitFor(() => expect(h.port.documentClosed).toHaveBeenCalledOnce());

  it("l'ultimo comando partito si salva anche se il riquadro si chiude prima della risposta", async () => {
    const h = host("Anna");
    const { surface, doc } = await withDoc(h);
    const typed = doc.cmd("text.insert", { text: "Cara " });
    surface.destroy();
    await typed;
    await closedOnce(h);
    expect(h.port.writePackage).toHaveBeenCalledOnce();
    expect(h.file.text).toContain("Cara ");
  });

  it("lo stato chiesto dopo un comando lo trova già fatto, anche se il comando è ancora in fila", async () => {
    const { surface, doc } = await withDoc(host("Anna"));
    expect((await doc.state([])).undo).toBe(false);
    const typed = doc.cmd("text.insert", { text: "Cara " });
    expect((await doc.state([])).undo).toBe(true);
    await typed;
    surface.destroy();
  });

  it("un disegno che sta ancora preparando il suo PNG si aspetta, e si salva", async () => {
    const h = host("Anna");
    const { surface, doc } = await withDoc(h);
    let ready!: (drawing: DocDrawing) => void;
    const drawn = doc.setDrawing(new Promise((resolve) => (ready = resolve)));
    surface.destroy();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(h.port.documentClosed).not.toHaveBeenCalled();
    ready({ svg: '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"></svg>', png: "UE5H" });
    await drawn;
    await closedOnce(h);
    expect(h.port.writePackage).toHaveBeenCalledOnce();
    expect(h.file.text).toContain("\ufffc");
  });

  it("le pagine si rimisurano quando un comando ne cambia le misure, e non a ogni lettera", async () => {
    const h = host();
    let ctx: DxPartContext | null = null;
    const { root, surface } = mount({ parts: [{ name: "prova", mount: (c) => ((ctx = c), () => {}) }] }, "", h);
    await opened(root);
    const asked: string[] = [];
    const worker = h.workers[0]!;
    const post = worker.post.bind(worker);
    vi.spyOn(worker, "post").mockImplementation((envelope) => {
      asked.push((envelope as { request: { type: string } }).request.type);
      post(envelope);
    });
    const measured = (): number => asked.filter((type) => type === "pageSize").length;
    expect(ctx!.pane.view().pages).toEqual([FAKE_PAGE, FAKE_PAGE]);
    expect(root.querySelector<HTMLElement>(".dx-paper")!.style.getPropertyValue("--ml")).toBe("72");

    await ctx!.doc.cmd("text.insert", { text: "a" });
    await vi.waitFor(() => expect(measured()).toBe(2));
    await ctx!.doc.cmd("text.insert", { text: "b" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(measured()).toBe(2);
    const page = { ...FAKE_PAGE, margins: [36, 36, 36, 36] as const };
    worker.measure(page, "altra");
    await ctx!.doc.cmd("text.insert", { text: "c" });
    await vi.waitFor(() => expect(root.querySelector<HTMLElement>(".dx-paper")!.style.getPropertyValue("--ml")).toBe("36"));
    expect(ctx!.pane.view().pages).toEqual([page, page]);
    surface.destroy();
  });

  it("la carta nuova arriva dal basso, quella di troppo sbiadisce e poi se ne va; all'apertura niente moto", async () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    try {
      const h = host();
      let ctx: DxPartContext | null = null;
      const { root, surface } = mount({ parts: [{ name: "prova", mount: (c) => ((ctx = c), () => {}) }] }, "", h);
      await opened(root);
      expect(root.querySelectorAll(".dx-paper")).toHaveLength(2);
      expect(driver.plays).toHaveLength(0);
      const worker = h.workers[0]!;

      worker.measure(FAKE_PAGE, "tre", 3);
      await ctx!.doc.cmd("text.insert", { text: "a" });
      await vi.waitFor(() => expect(root.querySelectorAll(".dx-paper")).toHaveLength(3));
      const papers = [...root.querySelectorAll<HTMLElement>(".dx-paper")];
      expect(driver.plays.map((play) => play.el)).toEqual([papers[2]]);
      driver.advance(2000);

      worker.measure(FAKE_PAGE, "una", 1);
      await ctx!.doc.cmd("text.insert", { text: "b" });
      await vi.waitFor(() => expect(driver.plays).toHaveLength(3));
      expect(driver.plays.slice(1).map((play) => play.el)).toEqual([papers[1], papers[2]]);
      expect(root.querySelectorAll(".dx-paper")).toHaveLength(3);
      driver.advance(200);
      await vi.waitFor(() => expect([...root.querySelectorAll(".dx-paper")]).toEqual([papers[0]]));
      surface.destroy();
    } finally {
      setMotionDriver(null);
    }
  });

  it("una pagina che torna mentre sbiadisce riprende la sua carta, dall'opacità che ha", async () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    try {
      const h = host();
      let ctx: DxPartContext | null = null;
      const { root, surface } = mount({ parts: [{ name: "prova", mount: (c) => ((ctx = c), () => {}) }] }, "", h);
      await opened(root);
      const papers = [...root.querySelectorAll<HTMLElement>(".dx-paper")];
      const worker = h.workers[0]!;
      worker.measure(FAKE_PAGE, "una", 1);
      await ctx!.doc.cmd("text.insert", { text: "a" });
      await vi.waitFor(() => expect(driver.plays).toHaveLength(1));
      driver.advance(80);
      const half = liveState(papers[1]!)!.pose.opacity!;
      expect(half).toBeLessThan(0.95);

      worker.measure(FAKE_PAGE, "due", 2);
      await ctx!.doc.cmd("text.insert", { text: "b" });
      await vi.waitFor(() => expect(driver.plays).toHaveLength(2));
      expect([...root.querySelectorAll(".dx-paper")]).toEqual(papers);
      expect(liveState(papers[1]!)!.pose.opacity).toBeCloseTo(half, 5);
      driver.advance(400);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect([...root.querySelectorAll(".dx-paper")]).toEqual(papers);
      expect(liveState(papers[1]!)).toBeNull();
      surface.destroy();
    } finally {
      setMotionDriver(null);
    }
  });

  it("un comando che non riesce non lascia il documento aperto", async () => {
    const h = host("Anna");
    const { surface, doc } = await withDoc(h);
    const wrong = doc.cmd("arrange.nudge", { dx: 1, dy: 0 }).catch(() => "no");
    surface.destroy();
    expect(await wrong).toBe("no");
    await closedOnce(h);
    expect(h.port.writePackage).not.toHaveBeenCalled();
  });
});

describe("le viste sul guscio (T28)", () => {
  const views = { parts: [{ name: "views", mount: mountViews }] };

  it("di notte la carta del file resta bianca, l'adattata e Scrittura vestono il tema", async () => {
    document.documentElement.dataset.theme = "dark";
    try {
      const { root, parent, surface } = mount(views);
      parent.classList.add("look-file");
      await opened(root);
      const dress = () => [root.dataset.paper, root.dataset.ink];
      expect(dress()).toEqual(["white", "light"]);
      parent.classList.replace("look-file", "look-adattato");
      await vi.waitFor(() => expect(dress()).toEqual(["adapt", "dark"]));
      parent.classList.replace("look-adattato", "look-file");
      await vi.waitFor(() => expect(dress()).toEqual(["white", "light"]));
      surface.setMode?.(RICH_WRITING_MODE);
      parent.classList.replace("look-file", "look-tema");
      await vi.waitFor(() => expect(dress()).toEqual(["adapt", "dark"]));
      surface.destroy();
    } finally {
      delete document.documentElement.dataset.theme;
    }
  });

  it("la scala dello stato è quella della carta", async () => {
    const seen: DxPartContext[] = [];
    const { root, surface } = mount({ parts: [{ name: "prova", mount: (ctx) => (seen.push(ctx), () => {}) }] });
    await opened(root);
    const stage = root.querySelector<HTMLElement>(".dx-stage")!;
    const before = parseFloat(stage.style.getPropertyValue("--u"));
    const { zoom } = seen[0]!.state.get();
    seen[0]!.state.set({ zoom: zoom * 2 });
    expect(parseFloat(stage.style.getPropertyValue("--u"))).toBeCloseTo(before * 2);
    surface.destroy();
    seen[0]!.state.set({ zoom });
    expect(parseFloat(stage.style.getPropertyValue("--u"))).toBeCloseTo(before * 2);
  });
});

describe("scrivere nel documento (T24)", () => {
  const input = { parts: [{ name: "input", mount: mountInput }] };
  const commands = (posted: { mock: { calls: unknown[][] } }, name: string): number =>
    posted.mock.calls.filter(([envelope]) => JSON.stringify(envelope).includes(`"${name}"`)).length;
  const type = (ime: HTMLElement, text: string): void => {
    ime.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: text, bubbles: true, cancelable: true }));
  };

  it("le lettere e Invio vanno al motore come comandi; il documento cambia e si può annullare", async () => {
    const { root, surface, worker } = mount(input);
    await opened(root);
    const ime = root.querySelector<HTMLTextAreaElement>(".dx-ime")!;
    const posted = vi.spyOn(worker(), "post");
    type(ime, "ciao");
    ime.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(commands(posted, "text.newParagraph")).toBe(1));
    expect(commands(posted, "text.insert")).toBe(1);
    await vi.waitFor(() => expect(surface.history?.("undo")).toBe(true));
    expect(ime.value).toBe("");
    surface.destroy();
  });

  it("la banda riconta le parole dopo una modifica, e con del testo scelto dice quante sono di quante", async () => {
    let ctx!: DxPartContext;
    const { root, surface, worker } = mount({
      parts: [...input.parts, { name: "prova", mount: (context) => ((ctx = context), () => {}) }],
    });
    await opened(root);
    const words = () => surface.status?.items().find((item) => item.id === "words")?.text;
    await vi.waitFor(() => expect(words()).toBe(t("rich.status.words", { count: "4" })));
    const posted = vi.spyOn(worker(), "post");
    const at = (off: number) => ({ story: "body", path: [0], off }) as const;
    ctx.pane.setSelection({ anchor: at(0), focus: at(0) });
    await ctx.doc.cmd("text.insert", { text: "Oggi " });
    await vi.waitFor(() => expect(words()).toBe(t("rich.status.words", { count: "5" })), { timeout: 2000 });

    ctx.pane.setSelection({ anchor: at(0), focus: at(9) });
    await vi.waitFor(() => expect(words()).toBe(t("rich.status.words.selected", { selected: "2", count: "5" })), { timeout: 2000 });
    ctx.pane.setSelection({ anchor: at(3), focus: at(3) });
    expect(words()).toBe(t("rich.status.words", { count: "5" }));

    // Una scelta nuova non mostra il conto di quella di prima.
    const all = t("rich.status.words", { count: "5" });
    ctx.pane.setSelection({ anchor: at(0), focus: at(9) });
    await vi.waitFor(() => expect(words()).toContain("2"), { timeout: 2000 });
    ctx.pane.setSelection({ anchor: at(0), focus: at(4) });
    expect(words()).toBe(all);

    // Un oggetto scelto non è testo, anche se la parte degli oggetti lo dice dopo la selezione.
    ctx.pane.setSelection({ anchor: at(0), focus: at(4) });
    ctx.state.set({ selectedObject: "o1" });
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(words()).toBe(t("rich.status.words", { count: "5" }));
    ctx.state.set({ selectedObject: null });
    await vi.waitFor(() => expect(words()).toBe(t("rich.status.words.selected", { selected: "1", count: "5" })), { timeout: 2000 });

    // Chiusa mentre aspetta: non chiede più niente.
    ctx.pane.setSelection({ anchor: at(0), focus: at(9) });
    const asked = commands(posted, "countWords");
    surface.destroy();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(commands(posted, "countWords")).toBe(asked);
    // Contare non è un comando: il motore scorderebbe le celle scelte.
    expect(commands(posted, "review.wordCount")).toBe(0);
  });

  it("celle scelte che non ci sono più: quel tasto e quelli già in fila non scrivono, lo si dice una volta, i prossimi vanno al cursore", async () => {
    let ctx!: DxPartContext;
    const { root, surface, worker } = mount({
      parts: [...input.parts, { name: "prova", mount: (context) => ((ctx = context), () => {}) }],
    });
    await opened(root);
    const ime = root.querySelector<HTMLTextAreaElement>(".dx-ime")!;
    const text = async () => (await ctx.doc.find("Cara Anna", null)).total;
    await ctx.doc.cmd("table.selectCell");
    expect(ctx.pane.selection()?.cells).toBeDefined();
    clearHistory();
    worker().forgetCells();
    const posted = vi.spyOn(worker(), "post");
    // Di fila: gli altri sono già in coda quando il primo torna rifiutato.
    type(ime, "x");
    type(ime, "y");
    const undone = ctx.doc.undo(-1);
    const read = ctx.doc.cmd("caret.home");
    await expect(undone).rejects.toMatchObject({ code: "cells" });
    await read;
    expect(commands(posted, "text.insert")).toBe(1);
    expect(commands(posted, "edit.undo")).toBe(0);
    expect(commands(posted, "caret.home")).toBe(1);
    expect(ctx.pane.selection()).toEqual({ anchor: { story: "body", path: [0], off: 0 }, focus: { story: "body", path: [0], off: 0 } });
    type(ime, "z");
    await ctx.doc.state([]);
    expect(recentNotices().map(({ text: said, times }) => [said, times])).toEqual([[dxText("cellsLost"), 1]]);
    expect(await text()).toBe(1);
    expect((await ctx.doc.find("zCara", null)).total).toBe(1);
    for (const lost of ["x", "y"]) expect((await ctx.doc.find(lost, null)).total).toBe(0);
    expect(ctx.pane.selection()).toEqual({ anchor: { story: "body", path: [0], off: 1 }, focus: { story: "body", path: [0], off: 1 } });
    surface.destroy();
  });

  it("una lettera composta sopra celle che non ci sono più non si scrive, né i tasti già in fila; ritrovate, restano in ordine", async () => {
    let ctx!: DxPartContext;
    const { root, surface, worker } = mount({
      parts: [...input.parts, { name: "prova", mount: (context) => ((ctx = context), () => {}) }],
    });
    await opened(root);
    const ime = root.querySelector<HTMLTextAreaElement>(".dx-ime")!;
    const found = async (text: string) => (await ctx.doc.find(text, null)).total;
    const compose = (text: string): void => {
      ime.dispatchEvent(new CompositionEvent("compositionstart"));
      ime.dispatchEvent(Object.defineProperty(new CompositionEvent("compositionend"), "data", { value: text }));
    };
    await ctx.doc.cmd("table.selectCell");
    worker().forgetCells();
    compose("è");
    type(ime, "y");
    await ctx.doc.state([]);
    expect(await found("Cara")).toBe(1);
    for (const lost of ["è", "y"]) expect(await found(lost)).toBe(0);

    await ctx.doc.cmd("table.selectCell");
    compose("è");
    type(ime, "y");
    await ctx.doc.state([]);
    expect(await found("èy")).toBe(1);
    surface.destroy();
  });

  it("dopo la modifica di un altro riquadro le celle scelte si richiedono una volta, e perse sono un cursore", async () => {
    let ctx!: DxPartContext;
    const h = host();
    const one = mount({ parts: [...input.parts, { name: "prova", mount: (context) => ((ctx = context), () => {}) }] }, undefined, h);
    await opened(one.root);
    let other!: DxPartContext;
    const two = mount({ parts: [{ name: "prova", mount: (context) => ((other = context), () => {}) }] }, undefined, h, "pane:2");
    await opened(two.root);
    await ctx.doc.cmd("table.selectCell");
    const chosen = ctx.pane.selection();
    const posted = vi.spyOn(one.worker(), "post");
    await other.doc.cmd("text.insert", { text: "a" });
    expect(posted.mock.calls.map(([envelope]) => JSON.stringify(envelope)).find((sent) => sent.includes('"text.insert"'))).toContain('"pane":"pane:2"');
    await vi.waitFor(() => expect(commands(posted, "caret")).toBe(1), { timeout: 2000 });
    expect(ctx.pane.selection()?.cells).toBe(chosen?.cells);
    one.worker().forgetCells();
    await other.doc.cmd("text.insert", { text: "b" });
    await vi.waitFor(() => expect(ctx.pane.selection()?.cells).toBeUndefined(), { timeout: 2000 });
    expect(ctx.pane.selection()?.focus).toEqual(ctx.pane.selection()?.anchor);
    expect(commands(posted, "caret")).toBe(2);
    one.surface.destroy();
    two.surface.destroy();
  });

  describe("la casella dove sta il cursore, tolta da un altro riquadro", () => {
    const inBox: DocPos = { story: { part: 7 }, path: [0], off: 2 };
    const body = (off: number): DocSelection => ({ anchor: { story: "body", path: [0], off }, focus: { story: "body", path: [0], off } });
    const setup = async () => {
      let ctx!: DxPartContext;
      let other!: DxPartContext;
      const h = host();
      const one = mount({ parts: [...input.parts, { name: "prova", mount: (context) => ((ctx = context), () => {}) }] }, undefined, h);
      const two = mount({ parts: [{ name: "prova", mount: (context) => ((other = context), () => {}) }] }, undefined, h, "pane:2");
      await opened(one.root);
      await opened(two.root);
      ctx.pane.setSelection({ anchor: inBox, focus: inBox });
      await ctx.doc.caret();
      expect(ctx.pane.selection()?.focus).toEqual(inBox);
      clearHistory();
      const ime = one.root.querySelector<HTMLTextAreaElement>(".dx-ime")!;
      return {
        ctx,
        ime,
        /** Il riquadro 2 la toglie, e scrive in fondo. */
        remove: async () => {
          one.worker().dropStories();
          await other.doc.cmd("text.insert", { text: "b" }, { selection: body(19) });
        },
        press: (key: string, init: KeyboardEventInit = {}) => ime.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init })),
        text: async () => new TextDecoder().decode(await ctx.file.bytes()),
        notices: () => recentNotices().map(({ text: said, times }) => [said, times]),
        close: () => {
          one.surface.destroy();
          two.surface.destroy();
        },
      };
    };
    const told = [[dxText("storyLost"), 1]];

    it("da fermo: il cursore si disegna nel corpo; la prima lettera non si scrive e lo si dice, poi si riparte da lì", async () => {
      const { ctx, ime, remove, text, notices, close } = await setup();
      await remove();
      await vi.waitFor(() => expect(ctx.pane.selection()).toEqual(body(3)), { timeout: 2000 });
      expect(ctx.pane.caret()?.selection).toEqual(body(3));
      expect(ctx.pane.caret()?.caret).not.toBeNull();
      expect(notices()).toEqual([]);
      type(ime, "x");
      type(ime, "y");
      await ctx.doc.state([]);
      expect(await text()).toBe("Cara Anna ti scrivob");
      expect(notices()).toEqual(told);
      type(ime, "z");
      await ctx.doc.state([]);
      expect(await text()).toBe("Carza Anna ti scrivob");
      expect(notices()).toEqual(told);
      close();
    });

    it("prima che il riquadro se ne accorga: ciò che si batte non finisce altrove", async () => {
      const { ctx, ime, remove, text, notices, close } = await setup();
      await remove();
      type(ime, "x");
      type(ime, "y");
      await ctx.doc.state([]);
      expect(await text()).toBe("Cara Anna ti scrivob");
      expect(ctx.pane.selection()).toEqual(body(3));
      expect(notices()).toEqual(told);
      close();
    });

    it("nemmeno dopo un tasto che muove il cursore o sceglie tutto", async () => {
      for (const [key, init] of [["ArrowRight", {}], ["a", { ctrlKey: true }]] as const) {
        const { ctx, ime, remove, press, text, notices, close } = await setup();
        await remove();
        press(key, init);
        type(ime, "x");
        await ctx.doc.state([]);
        expect(ctx.pane.selection()?.focus.story).toBe("body");
        expect(await text()).toBe("Cara Anna ti scrivob");
        expect(notices()).toEqual(told);
        close();
      }
    });
  });

  describe("celle scelte perse da fermo, perché un altro riquadro ha scritto", () => {
    /** Il riquadro 1 ha scelto le celle, il 2 scrive «b» in fondo e i nomi non valgono più: l'1 ha un cursore che nessuno ha messo lì. */
    const lost = async () => {
      let ctx!: DxPartContext;
      let other!: DxPartContext;
      const h = host();
      const one = mount({ parts: [...input.parts, { name: "prova", mount: (context) => ((ctx = context), () => {}) }] }, undefined, h);
      const two = mount({ parts: [{ name: "prova", mount: (context) => ((other = context), () => {}) }] }, undefined, h, "pane:2");
      await opened(one.root);
      await opened(two.root);
      await ctx.doc.cmd("table.selectCell");
      one.worker().forgetCells();
      const end: DocPos = { story: "body", path: [0], off: 19 };
      await other.doc.cmd("text.insert", { text: "b" }, { selection: { anchor: end, focus: end } });
      await vi.waitFor(() => expect(ctx.pane.selection()?.cells).toBeUndefined(), { timeout: 2000 });
      clearHistory();
      const ime = one.root.querySelector<HTMLTextAreaElement>(".dx-ime")!;
      return {
        ctx,
        ime,
        press: (key: string) => ime.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })),
        text: async () => new TextDecoder().decode(await ctx.file.bytes()),
        notices: () => recentNotices().map(({ text: said, times }) => [said, times]),
        posted: vi.spyOn(one.worker(), "post"),
        close: () => {
          one.surface.destroy();
          two.surface.destroy();
        },
      };
    };
    const told = [[dxText("cellsLost"), 1]];

    it("Canc non parte, né ciò che è già in fila; lo si dice una volta, poi si riparte dal cursore", async () => {
      const { ctx, ime, press, text, notices, posted, close } = await lost();
      // Le letture della barra e della banda non consumano il ricordo, né la copia.
      await ctx.doc.state([]);
      await ctx.doc.caret();
      await ctx.doc.cmd("edit.copy");
      press("Delete");
      type(ime, "x");
      await ctx.doc.state([]);
      expect(await text()).toBe("Cara Anna ti scrivob");
      expect(notices()).toEqual(told);
      expect(commands(posted, "text.delete") + commands(posted, "text.insert")).toBe(0);
      press("Delete");
      await ctx.doc.state([]);
      expect(await text()).toBe("ara Anna ti scrivob");
      expect(notices()).toEqual(told);
      close();
    });

    it("una lettera, anche composta, un incolla e un disegno neanche", async () => {
      const drawing = { svg: "<svg/>", png: "", w: 10, h: 10 } as unknown as DocDrawing;
      const acts: ((at: Awaited<ReturnType<typeof lost>>) => unknown)[] = [
        ({ ime }) => type(ime, "x"),
        ({ ime }) => {
          ime.dispatchEvent(new CompositionEvent("compositionstart"));
          ime.dispatchEvent(Object.defineProperty(new CompositionEvent("compositionend"), "data", { value: "è" }));
        },
        ({ ctx }) => ctx.doc.cmd("edit.paste", { text: "x" }).catch(() => {}),
        ({ ctx }) => ctx.doc.setDrawing(Promise.resolve(drawing)).catch(() => {}),
      ];
      for (const act of acts) {
        const at = await lost();
        act(at);
        await at.ctx.doc.state([]);
        expect(await at.text()).toBe("Cara Anna ti scrivob");
        expect(at.notices()).toEqual(told);
        expect(commands(at.posted, "setDrawing")).toBe(0);
        at.close();
      }
    });

    it("un clic, una freccia o un comando col suo punto lo cancellano", async () => {
      const at = (off: number): DocPos => ({ story: "body", path: [0], off });
      const choices: ((ctx: DxPartContext, press: (key: string) => unknown) => unknown)[] = [
        (ctx) => ctx.doc.cmd("caret.set", { pos: at(1) }),
        (_ctx, press) => press("ArrowRight"),
        (ctx) => ctx.pane.setSelection({ anchor: at(1), focus: at(1) }),
        (ctx) => ctx.doc.cmd("text.insert", { text: "" }, { selection: { anchor: at(1), focus: at(1) } }),
      ];
      for (const choice of choices) {
        const { ctx, press, text, notices, close } = await lost();
        choice(ctx, press);
        press("Delete");
        await ctx.doc.state([]);
        expect(await text()).toBe("Cra Anna ti scrivob");
        expect(notices()).toEqual([]);
        close();
      }
    });

    it("Annulla va, e non lo cancella: il cursore non l'ha ancora scelto nessuno", async () => {
      const { ctx, press, text, notices, posted, close } = await lost();
      // Il documento finto non sa annullare: conta che la domanda gli arrivi.
      await expect(ctx.doc.undo(-1)).rejects.toMatchObject({ code: "command" });
      expect(commands(posted, "edit.undo")).toBe(1);
      expect(notices()).toEqual([]);
      press("Delete");
      await ctx.doc.state([]);
      expect(await text()).toBe("Cara Anna ti scrivob");
      expect(notices()).toEqual(told);
      close();
    });
  });

  it("riletto da fuori, il conto del testo scelto si rifà sul documento nuovo", async () => {
    let ctx!: DxPartContext;
    const { root, surface, sessions, file } = mount({
      parts: [{ name: "prova", mount: (context) => ((ctx = context), () => {}) }],
    });
    await opened(root);
    const words = () => surface.status?.items().find((item) => item.id === "words")?.text;
    const at = (off: number) => ({ story: "body", path: [0], off }) as const;
    ctx.pane.setSelection({ anchor: at(0), focus: at(9) });
    await vi.waitFor(() => expect(words()).toBe(t("rich.status.words.selected", { selected: "2", count: "4" })), { timeout: 2000 });
    file.text = "a b c d e f g h i";
    file.revision += 1;
    await sessions.handleExternalChange("Lettere/Lettera.docx", { actor: { kind: "watcher" }, batch: null });
    await vi.waitFor(() => expect(words()).toBe(t("rich.status.words", { count: "9" })), { timeout: 2000 });
    await vi.waitFor(() => expect(words()).toBe(t("rich.status.words.selected", { selected: "5", count: "9" })), { timeout: 2000 });
    surface.destroy();
  });

  it("riletto da fuori, il cursore fermo si chiede al motore nuovo, che gli dà il suo posto", async () => {
    let ctx!: DxPartContext;
    const { root, surface, sessions, file, worker } = mount({
      parts: [...input.parts!, { name: "prova", mount: (context) => ((ctx = context), () => {}) }],
    });
    await opened(root);
    await ctx.doc.cmd("caret.set", { pos: { story: "body", path: [0], off: 2 } });
    expect(ctx.pane.caret()).not.toBeNull();
    const posted = vi.spyOn(worker(), "post");
    file.revision += 1;
    await sessions.handleExternalChange("Lettere/Lettera.docx", { actor: { kind: "watcher" }, batch: null });
    await vi.waitFor(() => expect(commands(posted, "caret")).toBeGreaterThan(0), { timeout: 2000 });
    await vi.waitFor(() => expect(ctx.pane.caret()).not.toBeNull());
    expect(ctx.pane.selection()?.focus).toEqual({ story: "body", path: [0], off: 2 });
    surface.destroy();
  });

  it("in Lettura non si scrive; smontata non ascolta più", async () => {
    const { root, surface, worker } = mount(input);
    await opened(root);
    const ime = root.querySelector<HTMLTextAreaElement>(".dx-ime")!;
    const posted = vi.spyOn(worker(), "post");
    surface.setMode?.(RICH_READING_MODE);
    await vi.waitFor(() => expect(root.dataset.mode).toBe("lettura"));
    type(ime, "no");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(commands(posted, "text.insert")).toBe(0);
    surface.destroy();
    type(ime, "no");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(commands(posted, "text.insert")).toBe(0);
  });
});

describe("il correttore nel riquadro (T31)", () => {
  it("segna la parola sulla carta, la sua voce di menu la sostituisce, e smontato non chiede più", async () => {
    const check = vi.fn<ProofChecker["check"]>(async (segments) => ({
      segments: segments.map((text) => {
        const start = text.indexOf("Anna");
        return start < 0 ? [] : [{ start, end: start + 4, kind: "spelling", rule: "spelling", message: "Parola sconosciuta", suggestions: ["Alda"] }];
      }),
    }) as unknown as Awaited<ReturnType<ProofChecker["check"]>>);
    const stop = vi.fn();
    const checker: ProofChecker = { check, addWord: async () => null, onChange: () => stop };
    const { root, surface } = mount({ parts: [{ name: "proof", mount: (ctx) => mountProof(ctx, checker) }] });
    await opened(root);
    await vi.waitFor(() => expect(root.querySelectorAll(".dx-marks .dx-proof")).toHaveLength(1));
    const mark = root.querySelector<HTMLElement>(".dx-proof")!;
    const px = (name: string): number => Number.parseFloat(mark.style.getPropertyValue(name)) * DX_PX;
    const u = Number.parseFloat(root.style.getPropertyValue("--u")) / DX_PX || 1;
    const entries = surface.contextMenu?.({ x: (px("--x") + 1) * u, y: (px("--y") + 1) * u });
    const replace = entries?.context?.find((entry) => typeof entry === "object" && "label" in entry && entry.label === "Alda");
    expect(replace).toBeDefined();
    (replace as { run(): void }).run();
    await vi.waitFor(() => expect(root.querySelectorAll(".dx-proof")).toHaveLength(0));
    await vi.waitFor(() => expect(check.mock.lastCall?.[0].join("")).toContain("Alda"));
    surface.destroy();
    expect(stop).toHaveBeenCalledOnce();
  });
});
