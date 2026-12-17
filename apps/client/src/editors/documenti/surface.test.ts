// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReadPackage } from "../../host/contract-documents";
import { RICH_PROFILE } from "../core/component-surfaces";
import { RICH_READING_MODE } from "../rich/surface";
import { createFakeDocWorker, type FakeDocWorker } from "./engine/fake-worker";
import { createDocFontRegistry } from "./fonts/faces";
import type { FontFaceLike } from "./fonts/faces";
import { createFakeCanvas } from "./paint/fake-canvas";
import { DX_GAP, DX_PX, fitZoom, layPages, mountDocumentiSurface, openKey, pageAt, pagesNear, type DocumentiSurfaceDeps } from "./surface";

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

function mount(over: Partial<DocumentiSurfaceDeps> = {}, text = "Cara Anna ti scrivo") {
  const worker: FakeDocWorker = createFakeDocWorker();
  const parent = document.createElement("div");
  document.body.append(parent);
  const closed = vi.fn();
  const readPackage = vi.fn(async (): Promise<ReadPackage> => ({ meta, bytes: new TextEncoder().encode(text), revision: "1" }));
  const surface = mountDocumentiSurface(RICH_PROFILE, { paneId: "pane:1", documentId: "Lettere/Lettera.docx", parent }, {
    port: () => worker,
    packages: { readPackage },
    closed,
    fonts: { twins: async () => [], registry: registry() },
    system: async () => [],
    paintContext: () => createFakeCanvas().ctx,
    frame,
    observeSize: () => () => {},
    ...over,
  });
  const root = parent.querySelector<HTMLElement>(".dx")!;
  return { worker, parent, root, surface, closed, readPackage };
}

const opened = (root: HTMLElement) => vi.waitFor(() => expect(root.hasAttribute("data-loading")).toBe(false));

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("l'impaginazione della superficie (T21)", () => {
  it("lo zoom segue la larghezza, al più 1,25 e dentro 0,25–3", () => {
    expect(fitZoom(40 + 595 * DX_PX, 595)).toBeCloseTo(1);
    expect(fitZoom(4000, 595)).toBe(1.25);
    expect(fitZoom(60, 595)).toBe(0.25);
    expect(fitZoom(800, 0)).toBe(1);
  });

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

  it("la chiave di apertura ha solo i caratteri che l'host accetta", () => {
    expect(openKey("pane:1/a b")).toBe("dx-pane_1_a_b");
    expect(openKey("x".repeat(100))).toHaveLength(64);
  });
});

describe("la superficie del documento nuovo (T21)", () => {
  it("apre il documento: la carta delle due pagine, le tessere, la pagina e le parole nella banda", async () => {
    const { root, surface, readPackage, worker } = mount();
    expect(root.dataset.mode).toBe("pagina");
    expect(root.querySelector(".dx-load")?.getAttribute("aria-busy")).toBe("true");
    expect(root.querySelector(".dx-load b")?.textContent).toBe("Lettera.docx");
    await opened(root);
    expect(readPackage).toHaveBeenCalledWith("Lettere/Lettera.docx", "dx-pane_1");
    expect(root.dataset.fmt).toBe("docx");
    expect(root.querySelector(".dx-load")?.getAttribute("aria-busy")).toBe("false");
    const papers = root.querySelectorAll<HTMLElement>(".dx-paper");
    expect(papers).toHaveLength(2);
    expect(papers[1]!.style.getPropertyValue("--t")).toBe(String(841.9 + DX_GAP));
    await vi.waitFor(() => expect(papers[0]!.querySelector(".dx-tile")).not.toBeNull());
    await vi.waitFor(() => expect(surface.status?.items().map((item) => item.id)).toEqual(["page", "words"]));
    expect(surface.status?.items()[1]?.text).toContain("4");
    expect(worker.openDocIds()).toHaveLength(1);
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

  it("il documento che non si apre lo dice, senza restare in attesa", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { root, surface } = mount({ packages: { readPackage: async () => Promise.reject(new Error("io")) } });
    await vi.waitFor(() => expect(root.querySelector(".dx-load")?.getAttribute("aria-busy")).toBe("false"));
    expect(root.querySelector(".dx-load span")?.textContent).toContain("Lettera.docx");
    expect(root.hasAttribute("data-loading")).toBe(true);
    surface.destroy();
  });

  it("smontata chiude il documento, la chiave e il worker, e smonta le parti", async () => {
    const dispose = vi.fn();
    const { root, parent, surface, worker, closed } = mount({ parts: [{ name: "prova", mount: () => dispose }] });
    await opened(root);
    surface.destroy();
    surface.destroy();
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(closed).toHaveBeenCalledExactlyOnceWith("dx-pane_1");
    expect(parent.querySelector(".dx")).toBeNull();
    await vi.waitFor(() => expect(worker.listenerCount()).toBe(0));
  });

  it("smontata mentre apre non lascia il documento aperto né la carta", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { parent, surface, worker, closed } = mount({
      packages: {
        readPackage: async () => {
          await gate;
          return { meta, bytes: new TextEncoder().encode("x"), revision: "1" };
        },
      },
    });
    surface.destroy();
    release();
    await gate;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(parent.querySelector(".dx-paper")).toBeNull();
    expect(worker.openDocIds()).toEqual([]);
    // La chiave si richiude anche dopo la lettura che l'ha riaperta.
    expect(closed).toHaveBeenCalledTimes(2);
    expect(closed).toHaveBeenLastCalledWith("dx-pane_1");
  });
});
