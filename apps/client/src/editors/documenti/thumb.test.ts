// @vitest-environment happy-dom
// La miniatura dei documenti (T23): la coda (al più due insieme, solo le
// schede che si vedono), la memoria per (documento, revisione), il lavoro
// vecchio scartato, il documento rotto; e il pittore sopra il worker finto,
// che apre, dipinge sulla carta bianca e chiude.
import { afterEach, describe, expect, it, vi } from "vitest";
import { DocumentPackageFailure } from "../../host/contract-documents";
import { openLifetime } from "../../ui/lifetime";
import { DocWorkerCallError } from "./engine/client";
import { createFakeDocWorker, type FakeDocWorker } from "./engine/fake-worker";
import { createDocFontRegistry, type FontFaceLike } from "./fonts/faces";
import { createFakeCanvas, type FakeCanvas } from "./paint/fake-canvas";
import {
  createDocThumbs,
  createThumbRenderer,
  ThumbAborted,
  ThumbUnavailable,
  type ThumbPackage,
  type ThumbRender,
} from "./thumb";

const settle = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

const pkg = (text: string, revision = "1"): ThumbPackage => ({ bytes: new TextEncoder().encode(text), revision, lang: "it-IT" });

interface Pending {
  readonly doc: ThumbPackage;
  readonly stale: () => boolean;
  readonly resolve: (url: string | null) => void;
  readonly reject: (error: unknown) => void;
}

/// Un pittore che risponde a mano: le chiamate aspettano in `pending`.
function manualRender(): { render: ThumbRender; pending: Pending[] } {
  const pending: Pending[] = [];
  const render: ThumbRender = (doc, stale) =>
    new Promise((resolve, reject) => {
      pending.push({ doc, stale, resolve, reject });
    });
  return { render, pending };
}

const shown = Promise.resolve(true);

function target(): HTMLElement {
  const el = document.createElement("div");
  el.textContent = "prima";
  document.body.append(el);
  return el;
}

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("createDocThumbs", () => {
  it("fa al più due miniature insieme, e tutte alla fine", async () => {
    const { render, pending } = manualRender();
    const thumbs = createDocThumbs({ read: async (path) => pkg(path), render });
    const targets = Array.from({ length: 5 }, target);
    const done = targets.map((el, i) => thumbs.show(`Doc ${i}.docx`, el, openLifetime(), shown));
    await settle();
    expect(pending).toHaveLength(2);
    for (let served = 0; served < 5; served++) {
      await settle();
      expect(pending.length - served).toBeLessThanOrEqual(2);
      pending[served]!.resolve(`data:image/png;base64,${served}`);
    }
    await Promise.all(done);
    expect(targets.map((el) => el.querySelector<HTMLImageElement>(".dx-th img")?.getAttribute("src"))).toEqual(
      [0, 1, 2, 3, 4].map((i) => `data:image/png;base64,${i}`),
    );
  });

  it("aspetta che la scheda si veda, e non fa niente se non si vedrà", async () => {
    const { render, pending } = manualRender();
    const read = vi.fn(async (path: string) => pkg(path));
    const thumbs = createDocThumbs({ read, render });
    let see!: (visible: boolean) => void;
    const el = target();
    const done = thumbs.show("A.docx", el, openLifetime(), new Promise((resolve) => (see = resolve)));
    await settle();
    expect(read).not.toHaveBeenCalled();
    see(false);
    await done;
    expect(read).not.toHaveBeenCalled();
    expect(pending).toHaveLength(0);
    expect(el.textContent).toBe("prima");
  });

  it("tiene la miniatura per documento e revisione, le più recenti", async () => {
    const revisions = new Map<string, string>([["A.docx", "1"], ["B.docx", "1"], ["C.docx", "1"]]);
    const render = vi.fn<ThumbRender>(async (doc) => `data:${new TextDecoder().decode(doc.bytes)}@${doc.revision}`);
    const thumbs = createDocThumbs({ read: async (path) => pkg(path, revisions.get(path)!), render, keep: 2 });
    const show = async (path: string): Promise<string | null | undefined> => {
      const el = target();
      await thumbs.show(path, el, openLifetime(), shown);
      return el.querySelector("img")?.getAttribute("src");
    };
    expect(await show("A.docx")).toBe("data:A.docx@1");
    expect(await show("A.docx")).toBe("data:A.docx@1");
    expect(render).toHaveBeenCalledTimes(1);
    // Il file è cambiato: la revisione nuova è un'altra miniatura.
    revisions.set("A.docx", "2");
    expect(await show("A.docx")).toBe("data:A.docx@2");
    expect(render).toHaveBeenCalledTimes(2);
    // Le due più recenti: A@2 e B; C spinge fuori A@2, e A si rifà.
    await show("B.docx");
    await show("C.docx");
    expect(render).toHaveBeenCalledTimes(4);
    await show("C.docx");
    await show("B.docx");
    expect(render).toHaveBeenCalledTimes(4);
    await show("A.docx");
    expect(render).toHaveBeenCalledTimes(5);
  });

  it("scarta il lavoro di una scheda chiusa, in coda o a metà, e lascia il posto", async () => {
    const { render, pending } = manualRender();
    const read = vi.fn(async (path: string) => pkg(path));
    const thumbs = createDocThumbs({ read, render });
    const lives = [openLifetime(), openLifetime(), openLifetime()];
    const els = lives.map(() => target());
    const done = lives.map((life, i) => thumbs.show(`D${i}.docx`, els[i]!, life, shown));
    await settle();
    expect(pending).toHaveLength(2);
    // La terza, in coda, va via: non si legge nemmeno.
    lives[2]!.close();
    // La prima, a metà: il pittore la vede vecchia, e il suo risultato si scarta.
    lives[0]!.close();
    expect(pending[0]!.stale()).toBe(true);
    pending[0]!.reject(new ThumbAborted());
    pending[1]!.resolve("data:ok");
    await Promise.all(done);
    expect(read.mock.calls.map(([path]) => path)).toEqual(["D0.docx", "D1.docx"]);
    expect(els[0]!.textContent).toBe("prima");
    expect(els[2]!.textContent).toBe("prima");
    expect(els[1]!.querySelector("img")?.getAttribute("src")).toBe("data:ok");
    // I posti sono tornati liberi.
    const again = thumbs.show("E.docx", target(), openLifetime(), shown);
    await settle();
    expect(pending).toHaveLength(3);
    pending[2]!.resolve("data:e");
    await again;
  });

  it("una miniatura finita per una scheda già chiusa resta in memoria ma non si mette", async () => {
    const { render, pending } = manualRender();
    const thumbs = createDocThumbs({ read: async (path) => pkg(path), render });
    const life = openLifetime();
    const el = target();
    const done = thumbs.show("A.docx", el, life, shown);
    await settle();
    life.close();
    pending[0]!.resolve("data:a");
    await done;
    expect(el.textContent).toBe("prima");
    const again = target();
    await thumbs.show("A.docx", again, openLifetime(), shown);
    expect(pending).toHaveLength(1);
    expect(again.querySelector("img")?.getAttribute("src")).toBe("data:a");
  });

  it("un documento che il motore non apre è rotto, con l'avviso, e si ricorda", async () => {
    const render = vi.fn<ThumbRender>(async () => {
      throw new DocWorkerCallError({ code: "unreadable", message: "not a document" });
    });
    const thumbs = createDocThumbs({ read: async (path) => pkg(path), render });
    for (let i = 0; i < 2; i++) {
      const el = target();
      await thumbs.show("Rotto.docx", el, openLifetime(), shown);
      const th = el.querySelector<HTMLElement>(".dx-th");
      expect(th?.hasAttribute("data-broken")).toBe(true);
      expect(th?.querySelector("svg")?.getAttribute("width")).toBe("22");
      expect(th?.querySelector("img")).toBeNull();
    }
    expect(render).toHaveBeenCalledTimes(1);
  });

  it("un pacchetto che l'host non legge è rotto; un file che manca passa alla scheda", async () => {
    const missing = { kind: "not_found", message: "Lettera.docx" };
    const read = vi.fn(async (path: string): Promise<ThumbPackage> => {
      if (path === "Grande.docx") throw new DocumentPackageFailure({ kind: "too_large", limit: 1 });
      if (path === "Guasto.docx") throw new DocumentPackageFailure({ kind: "unreadable_package" });
      throw missing;
    });
    const render = vi.fn<ThumbRender>();
    const thumbs = createDocThumbs({ read, render });
    for (const path of ["Grande.docx", "Guasto.docx"]) {
      const el = target();
      await thumbs.show(path, el, openLifetime(), shown);
      expect(el.querySelector(".dx-th")?.hasAttribute("data-broken")).toBe(true);
    }
    await expect(thumbs.show("Lettera.docx", target(), openLifetime(), shown)).rejects.toBe(missing);
    expect(render).not.toHaveBeenCalled();
  });

  it("un guasto del worker si riprova una volta da solo: l'altra miniatura non paga", async () => {
    const { render, pending } = manualRender();
    const thumbs = createDocThumbs({ read: async (path) => pkg(path), render });
    const good = target();
    const bad = target();
    const done = [thumbs.show("Buono.docx", good, openLifetime(), shown), thumbs.show("Cattivo.docx", bad, openLifetime(), shown)];
    await settle();
    // Il guasto del cattivo fa cadere anche il buono.
    const trap = (): DocWorkerCallError => new DocWorkerCallError({ code: "trap", message: "unreachable" });
    pending[0]!.reject(trap());
    pending[1]!.reject(trap());
    await settle();
    // Le riprove, una alla volta.
    expect(pending).toHaveLength(3);
    pending[2]!.resolve("data:buono");
    await settle();
    expect(pending).toHaveLength(4);
    expect(new TextDecoder().decode(pending[3]!.doc.bytes)).toBe("Cattivo.docx");
    pending[3]!.reject(trap());
    await Promise.all(done);
    expect(good.querySelector("img")?.getAttribute("src")).toBe("data:buono");
    expect(bad.querySelector(".dx-th")?.hasAttribute("data-broken")).toBe(true);
  });

  it("senza il motore la miniatura non c'è, e non si ricorda", async () => {
    const render = vi.fn<ThumbRender>(async () => {
      throw new DocWorkerCallError({ code: "load_failed", message: "offline" });
    });
    const thumbs = createDocThumbs({ read: async (path) => pkg(path), render });
    const el = target();
    await expect(thumbs.show("A.docx", el, openLifetime(), shown)).rejects.toBeInstanceOf(ThumbUnavailable);
    expect(el.textContent).toBe("prima");
    await expect(thumbs.show("A.docx", target(), openLifetime(), shown)).rejects.toBeInstanceOf(ThumbUnavailable);
    expect(render).toHaveBeenCalledTimes(2);
  });
});

function registry() {
  const createFace = (name: string): FontFaceLike => {
    const face: FontFaceLike = { family: name, load: async () => face };
    return face;
  };
  return createDocFontRegistry({ createFace, fontSet: null, digest: async (b) => [...b].join(".") });
}

function painter(opts: { idleMs?: number } = {}) {
  const workers: FakeDocWorker[] = [];
  const canvases: { canvas: FakeCanvas; width: number; height: number }[] = [];
  const renderer = createThumbRenderer({
    port: () => {
      const worker = createFakeDocWorker();
      workers.push(worker);
      return worker;
    },
    fonts: { twins: async () => [], registry: registry() },
    canvas: (width, height) => {
      const canvas = createFakeCanvas();
      canvases.push({ canvas, width, height });
      return { ctx: canvas.ctx, url: () => `data:image/png;base64,${canvases.length}` };
    },
    widthPx: 200,
    waitMs: 200,
    quietMs: 20,
    ...(opts.idleMs !== undefined ? { idleMs: opts.idleMs } : {}),
  });
  return { renderer, workers, canvases };
}

describe("createThumbRenderer", () => {
  it("apre il documento, dipinge la pagina 1 sulla carta bianca e lo chiude", async () => {
    const { renderer, workers, canvases } = painter();
    const url = await renderer.render(pkg("Cara Anna ti scrivo"), () => false);
    expect(url).toBe("data:image/png;base64,1");
    expect(workers).toHaveLength(1);
    const [{ canvas, width, height }] = canvases;
    // La pagina A4 del documento finto, larga 200 px (densità 1).
    expect(width).toBe(200);
    expect(height).toBe(Math.round(841.9 * (200 / 595.3)));
    const calls = canvas!.calls;
    const paper = calls.indexOf('fillStyle="#ffffff"');
    expect(paper).toBeGreaterThanOrEqual(0);
    expect(calls[paper + 1]).toBe(`fillRect(0,0,${width},${height})`);
    expect(calls.some((call) => call.startsWith("fillText("))).toBe(true);
    await settle();
    expect(workers[0]!.openDocIds()).toEqual([]);
    renderer.dispose();
  });

  it("le miniature dopo la prima usano lo stesso worker, che si chiude quando non serve", async () => {
    const { renderer, workers } = painter({ idleMs: 40 });
    await renderer.render(pkg("uno"), () => false);
    await renderer.render(pkg("due"), () => false);
    expect(workers).toHaveLength(1);
    expect(workers[0]!.listenerCount()).toBeGreaterThan(0);
    await vi.waitFor(() => expect(workers[0]!.listenerCount()).toBe(0));
    // Dopo, un worker nuovo.
    await renderer.render(pkg("tre"), () => false);
    expect(workers).toHaveLength(2);
    renderer.dispose();
  });

  it("una miniatura che non serve più si ferma, e il documento si chiude", async () => {
    const { renderer, workers, canvases } = painter();
    let stale = false;
    const done = renderer.render(pkg("vecchio"), () => stale);
    stale = true;
    await expect(done).rejects.toBeInstanceOf(ThumbAborted);
    await settle();
    expect(canvases).toHaveLength(0);
    expect(workers[0]!.openDocIds()).toEqual([]);
    renderer.dispose();
  });

  it("gli errori del motore passano a chi chiede, col loro codice", async () => {
    const { renderer, workers } = painter();
    await renderer.render(pkg("primo"), () => false);
    workers[0]!.simulateTrap();
    await expect(renderer.render(pkg("secondo"), () => false)).rejects.toMatchObject({ code: "trap" });
    renderer.dispose();
    await expect(renderer.render(pkg("terzo"), () => false)).rejects.toMatchObject({ code: "closed" });
  });
});
