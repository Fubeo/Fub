// @vitest-environment happy-dom
// La scheda PDF con un `PdfEngine` finto che conta rese e chiusure: la pagina
// di partenza dal `subpath`, PgSu/PgGiù/Home/Fine, la cache delle immagini
// ferme, il motore chiuso da ferma, il file mancante, il PDF rotto, le rese
// interrotte e le risposte tardive dopo `destroy`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../../i18n/strings";
import { openLifetime, type Lifetime } from "../../../../ui/lifetime";
import { makePdfJsLoader, PDFJS_VERSION, type PdfEngine, type PdfJsModule } from "../../../media/pdf-engine";
import { CardCache } from "../../../canvas/card-cache";
import { snapshotPart, type CardContext, type CardMode, type CardView } from "../contract";
import type { CanvasNode } from "../../../canvas/model";
import { contentBox } from "../../../canvas/ink-fit";
import { PDF_CARD_MAX_SCALE, pdfCardFirstPage, pdfCardRenderer, pdfCardStartPage, pdfPagesReader, type PdfCardPort } from "./pdf";

const PATH = "Corsi/manuale.pdf";
const WIDTH = 320;

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

interface FakeEngine extends PdfEngine {
  readonly renders: { index: number; scale: number }[];
  destroyed: number;
  /// Se c'è, la resa della pagina `index` aspetta questa promessa.
  hold: Map<number, Deferred<void>>;
}

function fakeEngine(pages: number, size: readonly [number, number] = [600, 800]): FakeEngine {
  const engine: FakeEngine = {
    pageCount: pages,
    renders: [],
    destroyed: 0,
    hold: new Map(),
    search: async () => [],
    pageSize: async () => size,
    renderArea: async () => true,
    async renderPage(index, canvas, scale = 1) {
      engine.renders.push({ index, scale });
      const held = engine.hold.get(index);
      if (held) await held.promise;
      canvas.width = Math.ceil(size[0] * scale);
      canvas.height = Math.ceil(size[1] * scale);
      canvas.dataset.page = String(index + 1);
    },
    destroy() {
      engine.destroyed += 1;
    },
  };
  return engine;
}

interface Bench {
  readonly host: HTMLElement;
  readonly cache: CardCache;
  readonly lifetime: Lifetime;
  readonly port: PdfCardPort & { reads: number; loads: number; changed: (() => void) | null; unwatched: number };
  readonly missing: { count: number };
  readonly size: { width: number; height: number };
  readonly zoom: { value: number };
  /// Le pagine dette con `pageChanged`, in ordine.
  readonly changes: number[];
  /// Quante volte la scheda ha detto che la pagina in vista è cambiata (T19).
  readonly shown: { count: number };
  mount(mode: CardMode, subpath?: string | null, initialPage?: number | null): CardView;
}

function bench(options: {
  engine?: () => Promise<PdfEngine>;
  read?: () => Promise<Uint8Array | null>;
  cache?: CardCache;
} = {}): Bench {
  const host = document.createElement("div");
  document.body.append(host);
  const cache = options.cache ?? new CardCache();
  const lifetime = openLifetime();
  const missing = { count: 0 };
  const size = { width: WIDTH, height: 400 };
  const zoom = { value: 1 };
  const changes: number[] = [];
  const shown = { count: 0 };
  const port: Bench["port"] = {
    reads: 0,
    loads: 0,
    changed: null,
    unwatched: 0,
    async read() {
      port.reads += 1;
      return options.read ? options.read() : new Uint8Array([1, 2, 3]);
    },
    async load() {
      port.loads += 1;
      return options.engine ? options.engine() : fakeEngine(5);
    },
    watch(_path, changed) {
      port.changed = changed;
      return () => {
        port.unwatched += 1;
      };
    },
  };
  const renderer = pdfCardRenderer(port);
  const node: CanvasNode = { id: "n1", type: "file", file: PATH, x: 0, y: 0, width: WIDTH, height: 400 } as CanvasNode;
  return {
    host,
    cache,
    lifetime,
    port,
    missing,
    size,
    zoom,
    changes,
    shown,
    mount(mode, subpath = null, initialPage) {
      const context: CardContext = {
        ...(initialPage === undefined ? {} : { initialPage }),
        pageChanged: (page) => {
          changes.push(page);
        },
        pageShown: () => {
          shown.count += 1;
        },
        path: PATH,
        subpath,
        documentId: "Lavagne/studio.canvas",
        lifetime,
        snapshots: cache,
        size: () => size,
        zoom: () => zoom.value,
        missing: () => {
          missing.count += 1;
        },
      };
      return renderer.mount(node, host, mode, context);
    },
  };
}

function screen(host: HTMLElement): HTMLCanvasElement {
  const canvas = host.querySelector<HTMLCanvasElement>(".canvas-card-pdf-page");
  if (!canvas) throw new Error("manca il canvas della pagina");
  return canvas;
}

function status(host: HTMLElement): HTMLElement {
  return host.querySelector<HTMLElement>(".canvas-card-pdf-status")!;
}

function message(host: HTMLElement): HTMLElement {
  return host.querySelector<HTMLElement>(".canvas-card-pdf-message")!;
}

function button(host: HTMLElement, which: "previous" | "next"): HTMLButtonElement {
  return host.querySelector<HTMLButtonElement>(`.canvas-card-pdf-${which}`)!;
}

function press(view: CardView, key: string, init: KeyboardEventInit = {}): boolean {
  return view.key!(new KeyboardEvent("keydown", { key, ...init }));
}

beforeEach(() => {
  vi.stubGlobal("devicePixelRatio", 1);
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("la pagina di partenza", () => {
  it("legge #page=N dal subpath, da 1", () => {
    expect(pdfCardStartPage("#page=3")).toBe(3);
    expect(pdfCardStartPage(null)).toBeNull();
    expect(pdfCardStartPage("#page=0")).toBeNull();
    expect(pdfCardStartPage("#page=abc")).toBeNull();
    expect(pdfCardStartPage("#Titolo")).toBeNull();
  });

  it("parte dalla pagina del subpath e la disegna larga quanto la scheda", async () => {
    const engine = fakeEngine(24);
    const b = bench({ engine: async () => engine });
    const view = b.mount("live", "#page=3");
    expect(view.page!()).toBe(3);
    await settle();
    expect(engine.renders).toEqual([{ index: 2, scale: WIDTH / 600 }]);
    expect(status(b.host).textContent).toBe(t("canvas.card.page", { page: 3, pages: 24 }));
    expect(screen(b.host).hidden).toBe(false);
    expect(screen(b.host).width).toBe(WIDTH);
    view.destroy();
  });

  it.each(["#page=0", "#page=abc", "#page=99", null])("con %s parte dalla prima", async (subpath) => {
    const engine = fakeEngine(5);
    const b = bench({ engine: async () => engine });
    const view = b.mount("live", subpath);
    await settle();
    expect(view.page!()).toBe(1);
    expect(engine.renders.map((r) => r.index)).toEqual([0]);
    view.destroy();
  });

  it("una pagina orizzontale si adatta alla larghezza", async () => {
    const engine = fakeEngine(1, [800, 600]);
    const b = bench({ engine: async () => engine });
    const view = b.mount("live");
    await settle();
    expect(engine.renders).toEqual([{ index: 0, scale: WIDTH / 800 }]);
    expect(screen(b.host).width).toBe(WIDTH);
    expect(screen(b.host).height).toBe(Math.ceil(600 * (WIDTH / 800)));
    view.destroy();
  });

  it("la resa segue lo zoom, al più due volte la scheda", async () => {
    vi.stubGlobal("devicePixelRatio", 2);
    const engine = fakeEngine(2);
    const b = bench({ engine: async () => engine });
    b.zoom.value = 3;
    const view = b.mount("live");
    await settle();
    expect(engine.renders[0]!.scale).toBe((WIDTH * PDF_CARD_MAX_SCALE) / 600);
    view.destroy();
  });
});

describe("la pagina ricordata (T36)", () => {
  it("vince quella ricordata, poi il subpath, poi la prima", () => {
    expect(pdfCardFirstPage({ subpath: "#page=3", initialPage: 7 })).toBe(7);
    expect(pdfCardFirstPage({ subpath: "#page=3", initialPage: null })).toBe(3);
    expect(pdfCardFirstPage({ subpath: "#page=3" })).toBe(3);
    expect(pdfCardFirstPage({ subpath: null, initialPage: null })).toBe(1);
    // Una pagina ricordata che non è un intero da 1 in su non conta.
    expect(pdfCardFirstPage({ subpath: "#page=3", initialPage: 0 })).toBe(3);
    expect(pdfCardFirstPage({ subpath: "#page=3", initialPage: 2.5 })).toBe(3);
    expect(pdfCardFirstPage({ subpath: null, initialPage: Number.NaN })).toBe(1);
  });

  it("parte dalla pagina ricordata, anche con un altro #page", async () => {
    const engine = fakeEngine(24);
    const b = bench({ engine: async () => engine });
    const view = b.mount("live", "#page=3", 9);
    expect(view.page!()).toBe(9);
    await settle();
    expect(engine.renders.map((r) => r.index)).toEqual([8]);
    expect(status(b.host).textContent).toBe(t("canvas.card.page", { page: 9, pages: 24 }));
    // Partire da lì non è un cambio.
    expect(b.changes).toEqual([]);
    view.destroy();
  });

  it("ferma, mostra dalla cache la pagina ricordata", async () => {
    const cache = new CardCache();
    const first = bench({ cache, engine: async () => fakeEngine(5) });
    const live = first.mount("live", null, 4);
    await settle();
    live.destroy();
    const second = bench({ cache });
    const view = second.mount("snapshot", null, 4);
    expect(screen(second.host).hidden).toBe(false);
    expect(second.port.reads).toBe(0);
    view.destroy();
  });

  it("una pagina ricordata oltre la fine torna alla prima, e lo dice", async () => {
    const engine = fakeEngine(5);
    const b = bench({ engine: async () => engine });
    const view = b.mount("live", "#page=3", 40);
    await settle();
    expect(view.page!()).toBe(1);
    expect(engine.renders.map((r) => r.index)).toEqual([0]);
    expect(b.changes).toEqual([1]);
    view.destroy();
  });

  it("dice ogni pagina voltata, e niente quando la pagina non cambia", async () => {
    const b = bench({ engine: async () => fakeEngine(4) });
    const view = b.mount("live");
    await settle();
    press(view, "PageDown");
    press(view, "End");
    press(view, "PageDown");
    press(view, "Home");
    press(view, "PageUp");
    await settle();
    expect(b.changes).toEqual([2, 4, 1]);
    view.destroy();
  });

  it("il file cambiato con meno pagine resta all'ultima, e lo dice", async () => {
    let pages = 6;
    const b = bench({ engine: async () => fakeEngine(pages) });
    const view = b.mount("live", null, 6);
    await settle();
    expect(b.changes).toEqual([]);
    pages = 3;
    b.port.changed!();
    await settle();
    expect(view.page!()).toBe(3);
    expect(b.changes).toEqual([3]);
    view.destroy();
  });
});

describe("i tasti e le frecce", () => {
  it("PgGiù e PgSu cambiano pagina, Home e Fine vanno agli estremi", async () => {
    const engine = fakeEngine(4);
    const b = bench({ engine: async () => engine });
    const view = b.mount("live");
    await settle();

    expect(press(view, "PageDown")).toBe(true);
    await settle();
    expect(view.page!()).toBe(2);
    expect(status(b.host).textContent).toBe(t("canvas.card.page", { page: 2, pages: 4 }));

    expect(press(view, "End")).toBe(true);
    await settle();
    expect(view.page!()).toBe(4);
    // Oltre l'ultima: il tasto è della scheda, ma non si ridisegna niente.
    const before = engine.renders.length;
    expect(press(view, "PageDown")).toBe(true);
    await settle();
    expect(view.page!()).toBe(4);
    expect(engine.renders.length).toBe(before);

    expect(press(view, "PageUp")).toBe(true);
    await settle();
    expect(view.page!()).toBe(3);
    expect(press(view, "Home")).toBe(true);
    await settle();
    expect(view.page!()).toBe(1);
    expect(engine.renders.map((r) => r.index)).toEqual([0, 1, 3, 2]);
    view.destroy();
  });

  it("gli altri tasti e i tasti con modificatori non sono della scheda", async () => {
    const b = bench();
    const view = b.mount("live");
    await settle();
    expect(press(view, "ArrowDown")).toBe(false);
    expect(press(view, "PageDown", { ctrlKey: true })).toBe(false);
    expect(view.page!()).toBe(1);
    view.destroy();
  });

  it("da ferma i tasti non cambiano pagina", async () => {
    const b = bench();
    const view = b.mount("snapshot", "#page=2");
    expect(press(view, "PageDown")).toBe(false);
    expect(view.page!()).toBe(2);
    expect(b.port.loads).toBe(0);
    view.destroy();
  });

  it("le frecce ci sono solo con più pagine, e sfogliano", async () => {
    const b = bench();
    const view = b.mount("live");
    await settle();
    expect(button(b.host, "next").hidden).toBe(false);
    expect(button(b.host, "previous").disabled).toBe(true);
    button(b.host, "next").click();
    await settle();
    expect(view.page!()).toBe(2);
    button(b.host, "previous").click();
    await settle();
    expect(view.page!()).toBe(1);
    view.destroy();
  });

  it("un PDF di una pagina non ha frecce", async () => {
    const b = bench({ engine: async () => fakeEngine(1) });
    const view = b.mount("live");
    await settle();
    expect(button(b.host, "previous").hidden).toBe(true);
    expect(button(b.host, "next").hidden).toBe(true);
    expect(status(b.host).textContent).toBe(t("canvas.card.page", { page: 1, pages: 1 }));
    view.destroy();
  });
});

describe("la cache e la scheda ferma", () => {
  it("mette la pagina disegnata nella cache, alla sua parte", async () => {
    const b = bench();
    const view = b.mount("live", "#page=2");
    await settle();
    const cached = b.cache.get(PATH, snapshotPart("page-2", WIDTH));
    expect(cached).toBeDefined();
    expect(cached!.bytes).toBe(WIDTH * Math.ceil(800 * (WIDTH / 600)) * 4);
    // Il canvas in vista non è quello della cache, che la cache può chiudere.
    expect(cached!.bitmap).not.toBe(screen(b.host));
    view.destroy();
  });

  it("da ferma chiude il motore e tiene l'immagine della pagina", async () => {
    const engine = fakeEngine(3);
    const b = bench({ engine: async () => engine });
    const view = b.mount("live");
    await settle();
    view.setMode("snapshot");
    expect(engine.destroyed).toBe(1);
    expect(screen(b.host).hidden).toBe(false);
    expect(screen(b.host).width).toBe(WIDTH);
    expect(button(b.host, "next").hidden).toBe(true);
    view.destroy();
    expect(engine.destroyed).toBe(1);
  });

  it("montata ferma mostra la pagina dalla cache senza aprire il file", async () => {
    const cache = new CardCache();
    const first = bench({ cache });
    const live = first.mount("live", "#page=2");
    await settle();
    live.destroy();

    const second = bench({ cache });
    const view = second.mount("snapshot", "#page=2");
    expect(second.port.reads).toBe(0);
    expect(screen(second.host).hidden).toBe(false);
    expect(screen(second.host).width).toBe(WIDTH);
    view.destroy();
  });

  it("montata ferma senza cache non mostra niente e non apre il file", () => {
    const b = bench();
    const view = b.mount("snapshot");
    expect(b.port.reads).toBe(0);
    expect(screen(b.host).hidden).toBe(true);
    expect(status(b.host).hidden).toBe(true);
    view.destroy();
  });

  it("tornata viva su una pagina in cache non la ridisegna", async () => {
    const engine = fakeEngine(3);
    const b = bench({ engine: async () => engine });
    const view = b.mount("live");
    await settle();
    view.setMode("snapshot");
    view.setMode("live");
    await settle();
    expect(b.port.loads).toBe(2);
    expect(engine.renders.length).toBe(1);
    expect(press(view, "PageDown")).toBe(true);
    await settle();
    expect(engine.renders.length).toBe(2);
    view.destroy();
  });

  it("resize ridisegna alla nuova larghezza", async () => {
    const engine = fakeEngine(3);
    const b = bench({ engine: async () => engine });
    const view = b.mount("live");
    await settle();
    b.size.width = 640;
    view.resize!();
    await settle();
    expect(engine.renders.map((r) => r.scale)).toEqual([WIDTH / 600, 640 / 600]);
    expect(b.cache.get(PATH, snapshotPart("page-1", 640))).toBeDefined();
    expect(screen(b.host).width).toBe(640);
    view.destroy();
  });

  it("il file cambiato dimentica la cache e, da viva, si riapre", async () => {
    const engine = fakeEngine(3);
    const b = bench({ engine: async () => engine });
    const view = b.mount("live");
    await settle();
    b.port.changed!();
    expect(b.cache.get(PATH, snapshotPart("page-1", WIDTH))).toBeUndefined();
    await settle();
    expect(b.port.loads).toBe(2);
    expect(engine.destroyed).toBe(1);
    expect(engine.renders.length).toBe(2);
    view.destroy();
    expect(b.port.unwatched).toBe(1);
  });
});

describe("la pagina per l'inchiostro (T19)", () => {
  /// Mette `element` sullo schermo nel rettangolo dato, in pixel del client.
  function place(element: Element, left: number, top: number, width: number, height: number): void {
    element.getBoundingClientRect = () => ({ left, top, width, height, x: left, y: top, right: left + width, bottom: top + height, toJSON: () => ({}) }) as DOMRect;
  }

  /// La scheda a zoom 2 in (10, 20), la pagina larga quanto lei sotto una
  /// testata alta 36 unità: 72 pixel sullo schermo.
  function onScreen(b: Bench): void {
    place(b.host, 10, 20, WIDTH * 2, 800);
    const canvas = screen(b.host);
    place(canvas, 10, 20 + 72, WIDTH * 2, canvas.height * 2);
  }

  it("da viva dà la pagina in vista, la sua misura in punti e dove sta nella scheda", async () => {
    const engine = fakeEngine(5, [595, 842]);
    const b = bench({ engine: async () => engine });
    const view = b.mount("live", "#page=2");
    expect(view.pageBox!()).toBeNull();
    await settle();
    onScreen(b);
    const height = screen(b.host).height;
    expect(view.pageBox!()).toEqual({ page: 2, size: { width: 595, height: 842 }, rect: { x: 0, y: 36, width: WIDTH, height } });
    expect(b.shown.count).toBe(1);
    // Voltata la pagina, la 3 quando la sua immagine è in vista.
    expect(press(view, "PageDown")).toBe(true);
    await settle();
    onScreen(b);
    expect(view.pageBox!()!.page).toBe(3);
    expect(b.shown.count).toBe(2);
    view.destroy();
    expect(view.pageBox!()).toBeNull();
  });

  it("da ferma dà la pagina dell'immagine ferma, anche montata senza essere mai stata viva", async () => {
    const cache = new CardCache();
    const first = bench({ cache, engine: async () => fakeEngine(9, [842, 595]) });
    const live = first.mount("live", "#page=5");
    await settle();
    // Diventata ferma con la pagina 5: l'immagine ferma ha l'inchiostro della 5.
    live.setMode("snapshot");
    onScreen(first);
    expect(live.pageBox!()).toMatchObject({ page: 5, size: { width: 842, height: 595 } });
    live.destroy();

    const second = bench({ cache });
    const view = second.mount("snapshot", "#page=5");
    expect(second.port.reads).toBe(0);
    onScreen(second);
    expect(view.pageBox!()).toMatchObject({ page: 5, size: { width: 842, height: 595 }, rect: { x: 0, y: 36, width: WIDTH } });
    view.destroy();
  });

  it("senza una pagina in vista dà null: mai stata viva e senza immagine, o il file cambiato", async () => {
    const b = bench();
    const view = b.mount("snapshot");
    onScreen(b);
    expect(view.pageBox!()).toBeNull();
    expect(b.shown.count).toBe(0);
    view.destroy();

    const changed = bench({ engine: async () => fakeEngine(3) });
    const snap = changed.mount("live");
    await settle();
    changed.port.changed!();
    snap.setMode("snapshot");
    expect(snap.pageBox!()).toBeNull();
    // La pagina è comparsa e poi è andata via: due avvisi.
    expect(changed.shown.count).toBe(2);
    snap.destroy();
  });

  it("un'immagine ferma senza la misura della pagina non dà una pagina", () => {
    const cache = new CardCache();
    const bitmap = document.createElement("canvas");
    bitmap.width = WIDTH;
    bitmap.height = 400;
    cache.put(PATH, snapshotPart("page-1", WIDTH), { bitmap, bytes: WIDTH * 400 * 4 });
    const b = bench({ cache });
    const view = b.mount("snapshot");
    onScreen(b);
    expect(screen(b.host).hidden).toBe(false);
    expect(view.pageBox!()).toBeNull();
    view.destroy();
  });

  it("col corpo che non si misura vale l'ultima misura della stessa pagina, finché la scheda non cambia misura", async () => {
    const b = bench({ engine: async () => fakeEngine(2, [595, 842]) });
    const view = b.mount("live");
    await settle();
    onScreen(b);
    const box = view.pageBox!();
    expect(box).not.toBeNull();
    place(screen(b.host), 0, 0, 0, 0);
    expect(view.pageBox!()).toEqual(box);
    b.size.width = WIDTH + 40;
    expect(view.pageBox!()).toBeNull();
    view.destroy();
  });
});

describe("la pagina intera e il contenuto (T39)", () => {
  function place(element: Element, left: number, top: number, width: number, height: number): void {
    element.getBoundingClientRect = () => ({ left, top, width, height, x: left, y: top, right: left + width, bottom: top + height, toJSON: () => ({}) }) as DOMRect;
  }

  it("la pagina non è più adattata alla larghezza: la sua proporzione va in --page-ratio", async () => {
    const b = bench({ engine: async () => fakeEngine(3, [595, 842]) });
    const view = b.mount("live");
    await settle();
    const canvas = screen(b.host);
    expect(canvas.style.width).toBe("");
    expect(canvas.style.height).toBe("");
    expect(Number(canvas.style.getPropertyValue("--page-ratio"))).toBeCloseTo(595 / 842, 12);
    view.destroy();
  });

  it("contentAspect è la proporzione della pagina in punti, da viva e da ferma; null senza pagina", async () => {
    const cache = new CardCache();
    const b = bench({ cache, engine: async () => fakeEngine(3, [842, 595]) });
    const view = b.mount("live");
    expect(view.contentAspect!()).toBeNull();
    await settle();
    expect(view.contentAspect!()).toBeCloseTo(842 / 595, 12);
    view.setMode("snapshot");
    expect(view.contentAspect!()).toBeCloseTo(842 / 595, 12);
    view.destroy();
    expect(view.contentAspect!()).toBeNull();

    const empty = bench();
    const blank = empty.mount("snapshot");
    expect(blank.contentAspect!()).toBeNull();
    blank.destroy();
  });

  it("senza la misura in punti vale la proporzione dell'immagine ferma", () => {
    const cache = new CardCache();
    const bitmap = document.createElement("canvas");
    bitmap.width = WIDTH;
    bitmap.height = 400;
    cache.put(PATH, snapshotPart("page-1", WIDTH), { bitmap, bytes: WIDTH * 400 * 4 });
    const b = bench({ cache });
    const view = b.mount("snapshot");
    expect(view.contentAspect!()).toBeCloseTo(WIDTH / 400, 12);
    view.destroy();
  });

  it("pageBox è il riquadro della pagina intera, al centro della scheda", async () => {
    // La scheda 320 × 400 a zoom 2; una pagina 600 × 800 (3:4) entra alta
    // 400 e larga 300, a x = 10: la geometria di structure.css.
    const b = bench({ engine: async () => fakeEngine(2, [600, 800]) });
    const view = b.mount("live");
    await settle();
    place(b.host, 10, 20, WIDTH * 2, 800);
    place(screen(b.host), 10 + 20, 20, 600, 800);
    expect(view.pageBox!()).toEqual({ page: 1, size: { width: 600, height: 800 }, rect: { x: 10, y: 0, width: 300, height: 400 } });
    // Lo stesso riquadro che dà la regola dell'inchiostro con la proporzione della pagina.
    expect(contentBox(b.size, view.contentAspect!()!)).toEqual(view.pageBox!()!.rect);
    view.destroy();
  });
});

describe("i casi limite", () => {
  it("il file mancante lo dice alla tela, senza aprire pdf.js", async () => {
    const b = bench({ read: async () => null });
    const view = b.mount("live");
    await settle();
    expect(b.missing.count).toBe(1);
    expect(b.port.loads).toBe(0);
    expect(message(b.host).hidden).toBe(true);
    view.destroy();
  });

  it("un PDF cifrato o rotto dice che non si può mostrare", async () => {
    const b = bench({ engine: async () => { throw new Error("PasswordException"); } });
    const view = b.mount("live");
    await settle();
    expect(message(b.host).hidden).toBe(false);
    expect(message(b.host).textContent).toBe(t("canvas.card.unreadable", { name: "manuale.pdf" }));
    expect(press(view, "PageDown")).toBe(false);
    view.destroy();
  });

  it("una resa fallita dice che non si può mostrare", async () => {
    const engine = fakeEngine(2);
    engine.renderPage = async () => { throw new Error("rotto"); };
    const b = bench({ engine: async () => engine });
    const view = b.mount("live");
    await settle();
    expect(message(b.host).textContent).toBe(t("canvas.card.unreadable", { name: "manuale.pdf" }));
    view.destroy();
  });

  it("mentre carica dice «Apro…»", async () => {
    const reading = deferred<Uint8Array | null>();
    const b = bench({ read: () => reading.promise });
    const view = b.mount("live");
    expect(message(b.host).textContent).toBe(t("canvas.card.loading"));
    reading.resolve(new Uint8Array([1]));
    await settle();
    expect(message(b.host).hidden).toBe(true);
    view.destroy();
  });

  it("una resa interrotta da un'altra: vince l'ultima", async () => {
    const engine = fakeEngine(4);
    const first = deferred<void>();
    engine.hold.set(0, first);
    const b = bench({ engine: async () => engine });
    const view = b.mount("live");
    await settle();
    expect(press(view, "PageDown")).toBe(true);
    await settle();
    expect(screen(b.host).width).toBe(WIDTH);
    first.resolve();
    await settle();
    // La pagina 1 arriva tardi e non entra né in vista né in cache.
    expect(b.cache.get(PATH, snapshotPart("page-1", WIDTH))).toBeUndefined();
    expect(b.cache.get(PATH, snapshotPart("page-2", WIDTH))).toBeDefined();
    expect(view.page!()).toBe(2);
    expect(status(b.host).textContent).toBe(t("canvas.card.page", { page: 2, pages: 4 }));
    view.destroy();
  });

  it("destroy mentre pdf.js carica: il motore tardivo si chiude e non tocca niente", async () => {
    const engine = fakeEngine(3);
    const loading = deferred<PdfEngine>();
    const b = bench({ engine: () => loading.promise });
    const view = b.mount("live");
    await settle();
    view.destroy();
    expect(b.host.childElementCount).toBe(0);
    loading.resolve(engine);
    await settle();
    expect(engine.destroyed).toBe(1);
    expect(engine.renders.length).toBe(0);
    expect(b.cache.get(PATH, snapshotPart("page-1", WIDTH))).toBeUndefined();
  });

  it("destroy mentre legge: i byte tardivi non aprono niente", async () => {
    const reading = deferred<Uint8Array | null>();
    const b = bench({ read: () => reading.promise });
    const view = b.mount("live");
    view.destroy();
    reading.resolve(null);
    await settle();
    expect(b.port.loads).toBe(0);
    expect(b.missing.count).toBe(0);
  });

  it("destroy mentre disegna: la pagina tardiva non entra in cache", async () => {
    const engine = fakeEngine(3);
    const held = deferred<void>();
    engine.hold.set(0, held);
    const b = bench({ engine: async () => engine });
    const view = b.mount("live");
    await settle();
    view.destroy();
    held.resolve();
    await settle();
    expect(engine.destroyed).toBe(1);
    expect(b.cache.get(PATH, snapshotPart("page-1", WIDTH))).toBeUndefined();
  });

  it("chiudere la vita della scheda la smonta come destroy", async () => {
    const engine = fakeEngine(3);
    const b = bench({ engine: async () => engine });
    b.mount("live");
    await settle();
    b.lifetime.close();
    expect(engine.destroyed).toBe(1);
    expect(b.host.childElementCount).toBe(0);
    expect(b.port.unwatched).toBe(1);
  });
});

/// Un pdf.js come la 6.3.289 (quella fissata): il documento caricato non ha
/// `destroy`, lo ha il task di caricamento. Il finto è questo, non il vecchio
/// documento con `destroy`, così il test segue l'API vera (T91, rotta 6).
function pdfJsSix(): { module: PdfJsModule; closedTasks: { count: number } } {
  const closedTasks = { count: 0 };
  const document = {
    numPages: 3,
    getPage: async (): Promise<never> => {
      throw new Error("in questo test nessuna pagina si disegna");
    },
  };
  const module = {
    version: PDFJS_VERSION,
    GlobalWorkerOptions: { workerSrc: "" },
    getDocument: () => ({
      promise: Promise.resolve(document),
      destroy: async () => {
        closedTasks.count += 1;
      },
    }),
  } as unknown as PdfJsModule;
  return { module, closedTasks };
}

describe("smontare una scheda PDF (T91)", () => {
  it("con pdf.js 6 chiude il task di caricamento e non avvisa", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { module, closedTasks } = pdfJsSix();
    const load = makePdfJsLoader(async () => module, new URL("/pdf.worker.mjs", location.href).href);
    const b = bench({ engine: () => load(new Uint8Array([1, 2, 3])) });
    const view = b.mount("live");
    await settle();
    expect(b.host.querySelector(".canvas-card-pdf")).not.toBeNull();
    expect(() => view.destroy()).not.toThrow();
    expect(closedTasks.count).toBe(1);
    expect(b.host.querySelector(".canvas-card-pdf")).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("lo stato per la tela (T93)", () => {
  /** Lo stato che la radice della scheda dice in `data-card-state`. */
  function stateOf(host: HTMLElement): string | undefined {
    return host.querySelector<HTMLElement>(".canvas-card-pdf")?.dataset.cardState;
  }

  it("dice che cosa mostra: caricando, la pagina, e niente da ferma senza cache", async () => {
    const reading = deferred<Uint8Array | null>();
    const b = bench({ read: () => reading.promise });
    const view = b.mount("live");
    expect(stateOf(b.host)).toBe("loading");
    reading.resolve(new Uint8Array([1]));
    await settle();
    expect(stateOf(b.host)).toBe("content");
    view.destroy();
    const frozen = bench();
    const frozenView = frozen.mount("snapshot");
    expect(stateOf(frozen.host)).toBe("placeholder");
    frozenView.destroy();
  });

  it("un PDF che non si legge o una resa fallita dice illeggibile; il file che manca dice mancante", async () => {
    const broken = bench({ engine: async () => { throw new Error("PasswordException"); } });
    const brokenView = broken.mount("live");
    await settle();
    expect(stateOf(broken.host)).toBe("unreadable");
    brokenView.destroy();
    const failed = fakeEngine(2);
    failed.renderPage = async () => { throw new Error("rotto"); };
    const render = bench({ engine: async () => failed });
    const renderView = render.mount("live");
    await settle();
    expect(stateOf(render.host)).toBe("unreadable");
    renderView.destroy();
    const missing = bench({ read: async () => null });
    const missingView = missing.mount("live");
    await settle();
    expect(stateOf(missing.host)).toBe("missing");
    missingView.destroy();
  });

  it("smettere di essere viva non lascia l'ultimo stato: un'illeggibile da ferma dice niente", async () => {
    const b = bench({ engine: async () => { throw new Error("rotto"); } });
    const view = b.mount("live");
    await settle();
    expect(stateOf(b.host)).toBe("unreadable");
    view.setMode("snapshot");
    expect(stateOf(b.host)).toBe("placeholder");
    expect(message(b.host).hidden).toBe(true);
    view.destroy();
  });
});

describe("le pagine per «Spargi le pagine» (T72)", () => {
  /** Una porta che legge `bytes` (o niente) e apre il motore `engine`. */
  function pagesPort(options: {
    bytes?: Uint8Array | null;
    read?: () => Promise<Uint8Array | null>;
    load?: () => Promise<PdfEngine>;
  }) {
    const loaded: FakeEngine[] = [];
    const port: PdfCardPort = {
      read: options.read ?? (async () => (options.bytes === undefined ? new Uint8Array([1]) : options.bytes)),
      load: async () => {
        if (options.load) return options.load();
        const engine = fakeEngine(24, [612, 792]);
        loaded.push(engine);
        return engine;
      },
      watch: () => () => {},
    };
    return { port, loaded };
  }

  it("conta le pagine e chiude il motore", async () => {
    const { port, loaded } = pagesPort({});
    expect(await pdfPagesReader(port).count("a.pdf")).toBe(24);
    expect(loaded).toHaveLength(1);
    expect(loaded[0]!.destroyed).toBe(1);
  });

  it("misura le pagine chieste, nello stesso ordine, e chiude il motore una volta", async () => {
    const { port, loaded } = pagesPort({});
    const sizes = await pdfPagesReader(port).sizes("a.pdf", [3, 9]);
    expect(sizes).toEqual([{ width: 612, height: 792 }, { width: 612, height: 792 }]);
    expect(loaded).toHaveLength(1);
    expect(loaded[0]!.destroyed).toBe(1);
  });

  it("un file che manca, o non si apre, dà null e non lancia", async () => {
    expect(await pdfPagesReader(pagesPort({ bytes: null }).port).count("a.pdf")).toBeNull();
    expect(await pdfPagesReader(pagesPort({ bytes: null }).port).sizes("a.pdf", [1, 2])).toEqual([null, null]);
    const broken = pagesPort({ load: async () => { throw new Error("rotto"); } });
    expect(await pdfPagesReader(broken.port).count("a.pdf")).toBeNull();
    const unreadable = pagesPort({ read: async () => { throw new Error("niente"); } });
    expect(await pdfPagesReader(unreadable.port).count("a.pdf")).toBeNull();
  });

  it("un PDF senza pagine non si conta, e una pagina senza misura è null da sola", async () => {
    expect(await pdfPagesReader(pagesPort({ load: async () => fakeEngine(0) }).port).count("a.pdf")).toBeNull();
    const odd = pagesPort({ load: async () => ({ ...fakeEngine(2), async pageSize(index: number) { if (index === 1) throw new Error("x"); return [600, 800] as const; } }) });
    expect(await pdfPagesReader(odd.port).sizes("a.pdf", [1, 2])).toEqual([{ width: 600, height: 800 }, null]);
  });
});

describe("la scheda PDF nella nota (T45)", () => {
  /// Un motore che sa stendere il testo: conta le pagine chieste e scrive un
  /// pezzo per pagina; `holdText` fa aspettare la prossima.
  function textEngine(pages: number): FakeEngine & { texts: number[]; holdText: Deferred<void> | null } {
    const engine = Object.assign(fakeEngine(pages), { texts: [] as number[], holdText: null as Deferred<void> | null });
    engine.renderText = async (index, container) => {
      engine.texts.push(index);
      const held = engine.holdText;
      if (held) await held.promise;
      const piece = document.createElement("span");
      piece.textContent = `pagina ${index + 1}`;
      container.append(piece);
    };
    return engine;
  }

  function layer(host: HTMLElement): HTMLElement | null {
    return host.querySelector<HTMLElement>(".canvas-card-pdf-text");
  }

  it("la parte: #page=3 mostra la pagina 3 con «3 / 6»; un PDF di mille pagine ne disegna una", async () => {
    const engine = fakeEngine(6);
    const b = bench({ engine: async () => engine });
    const view = b.mount("live", "#page=3");
    await settle();
    expect(view.page!()).toBe(3);
    expect(status(b.host).textContent).toBe(t("canvas.card.page", { page: 3, pages: 6 }));
    expect(engine.renders.map((r) => r.index)).toEqual([2]);
    expect(b.changes).toEqual([]);
    view.destroy();

    const thousand = fakeEngine(1000);
    const big = bench({ engine: async () => thousand });
    const one = big.mount("live", "#page=1000");
    await settle();
    expect(status(big.host).textContent).toBe(t("canvas.card.page", { page: 1000, pages: 1000 }));
    expect(thousand.renders.map((r) => r.index)).toEqual([999]);
    one.destroy();
  });

  it("#page= oltre la fine parte dalla prima e lo dice a chi ospita", async () => {
    const b = bench({ engine: async () => fakeEngine(6) });
    const view = b.mount("live", "#page=9");
    await settle();
    expect(view.page!()).toBe(1);
    expect(b.changes).toEqual([1]);
    expect(status(b.host).textContent).toBe(t("canvas.card.page", { page: 1, pages: 6 }));
    view.destroy();
  });

  it("le frecce della tastiera sfogliano come PgSu e PgGiù; con un modificatore no", async () => {
    const b = bench({ engine: async () => fakeEngine(3) });
    const view = b.mount("live");
    await settle();
    expect(press(view, "ArrowRight")).toBe(true);
    await settle();
    expect(view.page!()).toBe(2);
    expect(press(view, "ArrowLeft")).toBe(true);
    await settle();
    expect(view.page!()).toBe(1);
    expect(press(view, "ArrowRight", { shiftKey: true })).toBe(false);
    expect(view.page!()).toBe(1);
    view.destroy();
  });

  it("un PDF protetto da una password lo dice col suo nome", async () => {
    const locked = Object.assign(new Error("No password given"), { name: "PasswordException" });
    const b = bench({ engine: async () => { throw locked; } });
    const view = b.mount("live");
    await settle();
    expect(message(b.host).textContent).toBe(t("canvas.card.pdf_locked", { name: "manuale.pdf" }));
    expect(b.host.querySelector<HTMLElement>(".canvas-card-pdf")?.dataset.cardState).toBe("unreadable");
    view.destroy();
  });

  it("il testo della pagina si stende quando arriva il puntatore, mai da solo", async () => {
    const engine = textEngine(4);
    const b = bench({ engine: async () => engine });
    const view = b.mount("live");
    await settle();
    expect(engine.texts).toEqual([]);
    expect(layer(b.host)).toBeNull();

    b.host.querySelector(".canvas-card-pdf")!.dispatchEvent(new Event("pointerenter"));
    await settle();
    expect(engine.texts).toEqual([0]);
    const first = layer(b.host)!;
    expect(first.textContent).toBe("pagina 1");
    // Sopra il canvas, con la proporzione della pagina.
    expect(first.previousElementSibling).toBe(screen(b.host));
    expect(first.style.getPropertyValue("--page-ratio")).toBe(String(600 / 800));

    // Un'altra pagina: lo strato è suo.
    expect(press(view, "PageDown")).toBe(true);
    await settle();
    expect(engine.texts).toEqual([0, 1]);
    expect(b.host.querySelectorAll(".canvas-card-pdf-text")).toHaveLength(1);
    expect(layer(b.host)!.textContent).toBe("pagina 2");

    // Ferma: il motore si chiude e il testo va via.
    view.setMode("snapshot");
    expect(layer(b.host)).toBeNull();
    view.destroy();
  });

  it("uno strato chiesto per una pagina che nel frattempo è cambiata non entra", async () => {
    const engine = textEngine(4);
    const b = bench({ engine: async () => engine });
    const view = b.mount("live");
    await settle();
    engine.holdText = deferred<void>();
    const held = engine.holdText;
    b.host.querySelector(".canvas-card-pdf")!.dispatchEvent(new Event("focusin"));
    await settle();
    engine.holdText = null;
    expect(press(view, "PageDown")).toBe(true);
    await settle();
    held.resolve();
    await settle();
    expect(b.host.querySelectorAll(".canvas-card-pdf-text")).toHaveLength(1);
    expect(layer(b.host)!.textContent).toBe("pagina 2");
    view.destroy();
    expect(layer(b.host)).toBeNull();
  });

  it("senza `renderText` la pagina si guarda lo stesso", async () => {
    const b = bench({ engine: async () => fakeEngine(2) });
    const view = b.mount("live");
    await settle();
    b.host.querySelector(".canvas-card-pdf")!.dispatchEvent(new Event("pointerenter"));
    await settle();
    expect(layer(b.host)).toBeNull();
    expect(screen(b.host).hidden).toBe(false);
    view.destroy();
  });
});
