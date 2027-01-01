// @vitest-environment happy-dom
// La scheda d'immagine: un raster si riduce al doppio della scheda con una
// sola decodifica e va in cache (la seconda accensione non rilegge), un SVG è
// un `<img>` col blob e mai SVG nel DOM, il tetto di 64 MiB, il file mancante,
// i formati che il motore non decodifica, la revoca degli URL e le risposte
// tardive che non toccano il DOM. La zona di un'immagine (T78): tagliata
// dall'originale alla risoluzione che serve, ruotata nel canvas, con la zona
// nel nome della parte in cache; un SVG tagliato resta un `<img>` vivo.
// `createImageBitmap` e il contesto 2D sono finti: happy-dom non decodifica
// immagini.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IMAGE_CARD_MAX_BYTES, imageCardRenderer, rasterSize, shownAspect, type ImageCardPort, type ImageCardRead } from "./image";
import { CardCache } from "../../../canvas/card-cache";
import type { CardContext, CardMode, CardSnapshot, CardView } from "../contract";
import type { CanvasParts } from "../../../canvas/parts";
import type { CanvasNode } from "../../../canvas/model";
import type { ResourceDescriptor } from "../../../media/media-types";
import { openLifetime } from "../../../../ui/lifetime";
import { t } from "../../../../i18n/strings";

function descriptor(id: string, mime: string, len = 0): ResourceDescriptor {
  return { id, mime, len, handle: "1", kind: "image", revision: "1" } as unknown as ResourceDescriptor;
}

function png(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

/// Un JPEG con APP0 e poi SOF0 di `width`×`height`, o senza SOF.
function jpeg(size: [number, number] | null): Uint8Array {
  const app0 = [0xff, 0xe0, 0x00, 0x04, 0x00, 0x00];
  const sof = size
    ? [0xff, 0xc0, 0x00, 0x0b, 0x08, size[1] >> 8, size[1] & 0xff, size[0] >> 8, size[0] & 0xff, 0x01, 0x01, 0x11, 0x00]
    : [0xff, 0xda, 0x00, 0x02, 0, 0, 0, 0, 0];
  return new Uint8Array([0xff, 0xd8, ...app0, ...sof]);
}

const utf8 = (text: string) => new TextEncoder().encode(text);

interface FakeBitmap {
  width: number;
  height: number;
  closed: number;
  close(): void;
}

function fakeBitmap(width: number, height: number): FakeBitmap {
  const bitmap: FakeBitmap = { width, height, closed: 0, close: () => void (bitmap.closed += 1) };
  return bitmap;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

/// `createImageBitmap` finto: rende un bitmap largo `resizeWidth` se chiesto,
/// sennò `natural`; si può tenere in sospeso.
function stubCreateImageBitmap(natural: [number, number], options: { honorResize?: boolean } = {}) {
  const made: FakeBitmap[] = [];
  const pending: Deferred<void>[] = [];
  let hold = false;
  const create = vi.fn(async (source: unknown, request?: ImageBitmapOptions) => {
    if (hold) {
      const wait = deferred<void>();
      pending.push(wait);
      await wait.promise;
    }
    const base = (source as Partial<FakeBitmap>).width !== undefined && !(source instanceof Blob)
      ? [(source as FakeBitmap).width, (source as FakeBitmap).height] as const
      : natural;
    const width = request?.resizeWidth !== undefined && options.honorResize !== false ? request.resizeWidth : base[0];
    const bitmap = fakeBitmap(width, Math.round((base[1] * width) / base[0]));
    made.push(bitmap);
    return bitmap as unknown as ImageBitmap;
  });
  vi.stubGlobal("createImageBitmap", create);
  return {
    create,
    made,
    hold: () => void (hold = true),
    release: () => {
      hold = false;
      for (const wait of pending.splice(0)) wait.resolve();
    },
  };
}

function fakePort(files: Record<string, ImageCardRead | null | (() => Promise<ImageCardRead | null>)>) {
  const watchers = new Map<string, () => void>();
  const port = {
    read: vi.fn(async (path: string) => {
      const file = files[path];
      if (typeof file === "function") return file();
      return file ?? null;
    }),
    open: vi.fn(),
    unwatched: 0,
    watch: vi.fn((path: string, changed: () => void) => {
      watchers.set(path, changed);
      return () => {
        watchers.delete(path);
        port.unwatched += 1;
      };
    }),
  };
  return { port: port as typeof port & ImageCardPort, change: (path: string) => watchers.get(path)?.() };
}

function node(path: string): CanvasNode {
  return { id: "n1", type: "file", file: path, x: 0, y: 0, width: 300, height: 200 } as CanvasNode;
}

function context(path: string, cache: CardCache, width = 300, parts: CanvasParts | null = null) {
  const missing = vi.fn();
  const lifetime = openLifetime();
  const ctx: CardContext = {
    path,
    subpath: null,
    documentId: "Lavagna.canvas",
    lifetime,
    snapshots: cache,
    size: () => ({ width, height: 200 }),
    zoom: () => 1,
    missing,
    parts,
  };
  return { ctx, missing, lifetime };
}

function mount(port: ImageCardPort, path: string, cache = new CardCache(), mode: CardMode = "live", width = 300, parts: CanvasParts | null = null) {
  const host = document.createElement("div");
  document.body.append(host);
  const { ctx, missing, lifetime } = context(path, cache, width, parts);
  const view: CardView = imageCardRenderer(port).mount(node(path), host, mode, ctx);
  const root = () => host.querySelector<HTMLElement>(".canvas-card-image");
  return { host, view, missing, lifetime, cache, root, state: () => root()?.dataset.cardState };
}

const settle = () => new Promise<void>((done) => setTimeout(done, 0));

let drawn: unknown[];
/// Ogni chiamata al contesto 2D finto, con i suoi argomenti.
let calls: [string, ...unknown[]][];
let urls: string[];
let revoked: string[];

beforeEach(() => {
  drawn = [];
  calls = [];
  urls = [];
  revoked = [];
  let next = 0;
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
    const url = `blob:immagine-${++next}`;
    urls.push(url);
    return url;
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((url: string) => void revoked.push(url));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => ({
      drawImage: (source: unknown, ...rest: unknown[]) => {
        drawn.push(source);
        calls.push(["drawImage", source, ...rest]);
      },
      translate: (...args: unknown[]) => void calls.push(["translate", ...args]),
      rotate: (...args: unknown[]) => void calls.push(["rotate", ...args]),
    }) as unknown as CanvasRenderingContext2D,
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("la riduzione", () => {
  it("chiede a createImageBitmap il doppio della scheda, una volta sola, e mette l'immagine in cache", async () => {
    const raster = stubCreateImageBitmap([20_000, 20_000]);
    const { port } = fakePort({ "Foto/grande.png": { bytes: png(20_000, 20_000), descriptor: descriptor("g", "image/png") } });
    const card = mount(port, "Foto/grande.png");
    await settle();

    // 300 × 2 = 600, arrotondato a 32: 608.
    expect(raster.create).toHaveBeenCalledTimes(1);
    expect(raster.create.mock.calls[0]![0]).toBeInstanceOf(Blob);
    expect(raster.create.mock.calls[0]![1]).toMatchObject({ resizeWidth: 608 });
    expect(card.state()).toBe("picture");
    const canvas = card.host.querySelector("canvas")!;
    expect([canvas.width, canvas.height]).toEqual([608, 608]);
    expect(canvas.getAttribute("aria-label")).toBe("grande.png");
    expect(card.cache.get("Foto/grande.png", "whole@608")?.bitmap).toBe(raster.made[0]);
    expect(card.cache.size()).toBe(608 * 608 * 4);
    // L'URL del raster serve solo a decodificare: revocato subito.
    expect(revoked).toEqual(urls);
  });

  it("un'immagine 1×1 non si ingrandisce: niente resizeWidth", async () => {
    const raster = stubCreateImageBitmap([1, 1]);
    const { port } = fakePort({ "punto.png": { bytes: png(1, 1), descriptor: descriptor("p", "image/png") } });
    const card = mount(port, "punto.png");
    await settle();
    expect(raster.create).toHaveBeenCalledTimes(1);
    expect(raster.create.mock.calls[0]![1]).toBeUndefined();
    expect(card.host.querySelector("canvas")!.width).toBe(1);
  });

  it("legge la larghezza del JPEG dall'intestazione e riduce in una decodifica", async () => {
    expect(rasterSize("JPEG", jpeg([4000, 3000]))).toEqual([4000, 3000]);
    const raster = stubCreateImageBitmap([4000, 3000]);
    const { port } = fakePort({ "f.jpg": { bytes: jpeg([4000, 3000]), descriptor: descriptor("f", "image/jpeg") } });
    mount(port, "f.jpg");
    await settle();
    expect(raster.create).toHaveBeenCalledTimes(1);
    expect(raster.create.mock.calls[0]![1]).toMatchObject({ resizeWidth: 608 });
  });

  it("con la larghezza ignota decodifica una volta, poi riduce il bitmap e chiude l'intero", async () => {
    const raster = stubCreateImageBitmap([3000, 1500]);
    const { port } = fakePort({ "f.jpg": { bytes: jpeg(null), descriptor: descriptor("f", "image/jpeg") } });
    const card = mount(port, "f.jpg");
    await settle();
    expect(raster.create).toHaveBeenCalledTimes(2);
    expect(raster.create.mock.calls[0]![0]).toBeInstanceOf(Blob);
    expect(raster.create.mock.calls[1]![0]).toBe(raster.made[0]);
    expect(raster.create.mock.calls[1]![1]).toMatchObject({ resizeWidth: 608 });
    expect(raster.made[0]!.closed).toBe(1);
    expect(card.cache.get("f.jpg", "whole@608")?.bitmap).toBe(raster.made[1]);
  });

  it("se il motore ignora resizeWidth, riduce in un canvas 2D e chiude il bitmap", async () => {
    const raster = stubCreateImageBitmap([2000, 1000], { honorResize: false });
    const { port } = fakePort({ "a.png": { bytes: png(2000, 1000), descriptor: descriptor("a", "image/png") } });
    const card = mount(port, "a.png");
    await settle();
    expect(raster.made[0]!.closed).toBe(1);
    const cached = card.cache.get("a.png", "whole@608")!;
    expect(cached.bitmap).toBeInstanceOf(HTMLCanvasElement);
    expect([cached.bitmap.width, cached.bitmap.height]).toEqual([608, 304]);
    expect(card.state()).toBe("picture");
  });

  it("senza createImageBitmap decodifica in un <img> fuori dal DOM e riduce in un canvas", async () => {
    vi.stubGlobal("createImageBitmap", undefined);
    vi.spyOn(HTMLImageElement.prototype, "decode").mockResolvedValue(undefined);
    vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(1200);
    vi.spyOn(HTMLImageElement.prototype, "naturalHeight", "get").mockReturnValue(600);
    const { port } = fakePort({ "a.png": { bytes: png(1200, 600), descriptor: descriptor("a", "image/png") } });
    const card = mount(port, "a.png");
    await settle();
    const cached = card.cache.get("a.png", "whole@608")!;
    expect([cached.bitmap.width, cached.bitmap.height]).toEqual([608, 304]);
    expect(card.host.querySelector("img")).toBeNull();
  });

  it("una GIF animata è la sua prima immagine, ferma: un bitmap, nessun <img>", async () => {
    const raster = stubCreateImageBitmap([10, 10]);
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 10, 0, 10, 0]);
    const { port } = fakePort({ "g.gif": { bytes: gif, descriptor: descriptor("g", "image/gif") } });
    const card = mount(port, "g.gif");
    await settle();
    expect(raster.create).toHaveBeenCalledTimes(1);
    expect(card.state()).toBe("picture");
    expect(card.host.querySelector("img")).toBeNull();
  });
});

describe("la cache", () => {
  it("la seconda accensione mostra l'immagine in cache senza leggere né decodificare", async () => {
    const raster = stubCreateImageBitmap([1000, 500]);
    const { port } = fakePort({ "a.png": { bytes: png(1000, 500), descriptor: descriptor("a", "image/png") } });
    const cache = new CardCache();
    const first = mount(port, "a.png", cache);
    await settle();
    first.view.destroy();

    const second = mount(port, "a.png", cache);
    await settle();
    expect(port.read).toHaveBeenCalledTimes(1);
    expect(raster.create).toHaveBeenCalledTimes(1);
    expect(second.state()).toBe("picture");
    expect(drawn[drawn.length - 1]).toBe(raster.made[0]);
  });

  it("ferma mostra l'immagine in cache se c'è, sennò titolo e specie, senza leggere", async () => {
    stubCreateImageBitmap([1000, 500]);
    const { port } = fakePort({ "a.png": { bytes: png(1000, 500), descriptor: descriptor("a", "image/png") } });
    const cache = new CardCache();
    const cold = mount(port, "a.png", cache, "snapshot");
    expect(cold.state()).toBe("placeholder");
    expect(cold.host.textContent).toBe(`${t("canvas.card.image")} · a.png`);
    expect(port.read).not.toHaveBeenCalled();

    cold.view.setMode("live");
    await settle();
    expect(cold.state()).toBe("picture");
    cold.view.destroy();

    const warm = mount(port, "a.png", cache, "snapshot");
    expect(warm.state()).toBe("picture");
    expect(port.read).toHaveBeenCalledTimes(1);
  });

  it("una scheda che cambia misura chiede la nuova larghezza", async () => {
    const raster = stubCreateImageBitmap([4000, 2000]);
    const { port } = fakePort({ "a.png": { bytes: png(4000, 2000), descriptor: descriptor("a", "image/png") } });
    const host = document.createElement("div");
    let width = 300;
    const { ctx } = context("a.png", new CardCache());
    const view = imageCardRenderer(port).mount(node("a.png"), host, "live", { ...ctx, size: () => ({ width, height: 200 }) });
    await settle();
    width = 500;
    view.resize?.();
    await settle();
    expect(raster.create.mock.calls.map((call) => call[1]?.resizeWidth)).toEqual([608, 992]);
    // Un ritocco che arrotonda alla stessa parte non rilegge.
    width = 501;
    view.resize?.();
    await settle();
    expect(port.read).toHaveBeenCalledTimes(2);
  });
});

describe("l'SVG", () => {
  const svg = utf8('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><script>alert(1)</script></svg>');

  it("è un <img> con l'URL del blob, mai un elemento svg nel DOM, e l'URL si revoca a destroy", async () => {
    vi.spyOn(HTMLImageElement.prototype, "decode").mockReturnValue(new Promise(() => {}));
    const { port } = fakePort({ "logo.svg": { bytes: svg, descriptor: descriptor("l", "image/svg+xml") } });
    const card = mount(port, "logo.svg");
    await settle();
    expect(card.state()).toBe("vector");
    const img = card.host.querySelector("img")!;
    expect(img.getAttribute("src")).toBe(urls[0]);
    expect(img.alt).toBe("logo.svg");
    expect(card.host.querySelector("svg, script")).toBeNull();
    expect(revoked).toEqual([]);

    card.view.destroy();
    expect(revoked).toEqual([urls[0]]);
    expect(card.root()).toBeNull();
  });

  it("cambiato con la scheda viva, la copia di prima si lascia andare", async () => {
    vi.spyOn(HTMLImageElement.prototype, "decode").mockResolvedValue(undefined);
    const { port, change } = fakePort({ "logo.svg": { bytes: svg, descriptor: descriptor("l", "image/svg+xml") } });
    const card = mount(port, "logo.svg");
    await settle();
    change("logo.svg");
    await settle();
    expect(urls).toHaveLength(2);
    expect(revoked).toEqual([urls[0]]);
    expect(card.host.querySelector("img")!.getAttribute("src")).toBe(urls[1]);

    card.view.destroy();
    expect(revoked).toEqual(urls);
  });

  it("dipinto, va in cache per la scheda ferma; fermandosi l'URL si revoca", async () => {
    vi.spyOn(HTMLImageElement.prototype, "decode").mockResolvedValue(undefined);
    const { port } = fakePort({ "logo.svg": { bytes: svg, descriptor: descriptor("l", "image/svg+xml") } });
    const card = mount(port, "logo.svg");
    await settle();
    const cached = card.cache.get("logo.svg", "whole@608")!;
    expect([cached.bitmap.width, cached.bitmap.height]).toEqual([608, 304]);

    card.view.setMode("snapshot");
    expect(revoked).toEqual([urls[0]]);
    expect(card.state()).toBe("picture");
    expect(card.host.querySelector("img")).toBeNull();
  });
});

describe("i limiti e gli errori", () => {
  it("oltre 64 MiB dice che è troppo grande e non decodifica", async () => {
    const raster = stubCreateImageBitmap([10, 10]);
    const big = new Uint8Array(IMAGE_CARD_MAX_BYTES + 1);
    big.set(png(10, 10));
    const { port } = fakePort({
      "big.png": { bytes: big, descriptor: descriptor("b", "image/png", big.byteLength) },
      "declared.png": { bytes: png(10, 10), descriptor: descriptor("d", "image/png", IMAGE_CARD_MAX_BYTES + 1) },
    });
    for (const path of ["big.png", "declared.png"]) {
      const card = mount(port, path);
      await settle();
      expect(card.state()).toBe("too-large");
      expect(card.host.querySelector(".canvas-card-message")!.textContent).toBe(t("canvas.card.too_large", { name: path }));
    }
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(raster.create).not.toHaveBeenCalled();
  });

  it("proprio 64 MiB passa", async () => {
    stubCreateImageBitmap([10, 10]);
    const { port } = fakePort({ "ok.png": { bytes: png(10, 10), descriptor: descriptor("o", "image/png", IMAGE_CARD_MAX_BYTES) } });
    const card = mount(port, "ok.png");
    await settle();
    expect(card.state()).toBe("picture");
  });

  it("il file mancante chiama context.missing una volta e non apre il visore", async () => {
    const { port } = fakePort({});
    const card = mount(port, "via.png");
    await settle();
    expect(card.missing).toHaveBeenCalledTimes(1);
    expect(card.state()).toBe("missing");
    card.root()!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(port.open).not.toHaveBeenCalled();
  });

  it("HEIC e un AVIF che il motore non decodifica sono schede di file con «Apri»", async () => {
    const raster = stubCreateImageBitmap([10, 10]);
    raster.create.mockRejectedValueOnce(new DOMException("unsupported", "InvalidStateError"));
    const avif = new Uint8Array([0, 0, 0, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66]);
    const { port } = fakePort({
      "a.heic": { bytes: new Uint8Array([1, 2, 3]), descriptor: descriptor("h", "image/heic") },
      "b.avif": { bytes: avif, descriptor: descriptor("v", "image/avif") },
    });
    for (const path of ["a.heic", "b.avif"]) {
      const card = mount(port, path);
      await settle();
      expect(card.state()).toBe("unreadable");
      expect(card.host.querySelector(".canvas-card-message")!.textContent).toBe(t("canvas.card.unreadable", { name: path }));
      const open = card.host.querySelector<HTMLButtonElement>(".canvas-card-open")!;
      expect(open.textContent).toBe(t("canvas.card.open"));
      open.click();
      expect(port.open).toHaveBeenLastCalledWith(path);
    }
    // L'URL dell'AVIF non decodificato si revoca lo stesso.
    expect(revoked).toEqual(urls);
  });

  it("una lettura che fallisce è una scheda di file, non un errore che esce", async () => {
    const { port } = fakePort({ "x.png": () => Promise.reject(new Error("rete")) });
    const card = mount(port, "x.png");
    await settle();
    expect(card.state()).toBe("unreadable");
  });
});

describe("il ciclo di vita", () => {
  it("il doppio clic apre il visore", async () => {
    stubCreateImageBitmap([10, 10]);
    const { port } = fakePort({ "a.png": { bytes: png(10, 10), descriptor: descriptor("a", "image/png") } });
    const card = mount(port, "a.png");
    await settle();
    card.root()!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(port.open).toHaveBeenCalledWith("a.png");
  });

  it("il doppio clic su «Apri» è già due clic suoi: il visore non si apre una terza volta", async () => {
    const { port } = fakePort({ "x.png": () => Promise.reject(new Error("rete")) });
    const card = mount(port, "x.png");
    await settle();
    card.root()!.querySelector("button")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(port.open).not.toHaveBeenCalled();
  });

  it("l'«Apri» di un errore passato non ascolta più quando la scheda si rifà", async () => {
    const { port, change } = fakePort({ "x.png": () => Promise.reject(new Error("rete")) });
    const card = mount(port, "x.png");
    await settle();
    const old = card.root()!.querySelector("button")!;
    change("x.png");
    await settle();
    old.click();
    expect(port.open).not.toHaveBeenCalled();
    card.root()!.querySelector("button")!.click();
    expect(port.open).toHaveBeenCalledTimes(1);
  });

  it("una lettura che risponde dopo destroy non tocca il DOM e non decodifica", async () => {
    const raster = stubCreateImageBitmap([10, 10]);
    const late = deferred<ImageCardRead | null>();
    const { port } = fakePort({ "a.png": () => late.promise });
    const card = mount(port, "a.png");
    expect(card.state()).toBe("loading");
    card.view.destroy();
    expect(card.host.childElementCount).toBe(0);
    expect(port.unwatched).toBe(1);

    late.resolve({ bytes: png(10, 10), descriptor: descriptor("a", "image/png") });
    await settle();
    expect(card.host.childElementCount).toBe(0);
    expect(raster.create).not.toHaveBeenCalled();
    expect(card.missing).not.toHaveBeenCalled();
  });

  it("una decodifica che finisce dopo destroy chiude il bitmap, non lo mette in cache e revoca l'URL", async () => {
    const raster = stubCreateImageBitmap([10, 10]);
    raster.hold();
    const { port } = fakePort({ "a.png": { bytes: png(10, 10), descriptor: descriptor("a", "image/png") } });
    const card = mount(port, "a.png");
    await settle();
    card.view.destroy();
    expect(revoked).toEqual(urls);
    raster.release();
    await settle();
    expect(raster.made[0]!.closed).toBe(1);
    expect(card.cache.size()).toBe(0);
    expect(card.host.childElementCount).toBe(0);
  });

  it("il file che cambia mentre si decodifica: vince la lettura nuova, la vecchia si chiude", async () => {
    const raster = stubCreateImageBitmap([1000, 500]);
    raster.hold();
    const files = { "a.png": { bytes: png(1000, 500), descriptor: descriptor("a", "image/png") } };
    const { port, change } = fakePort(files);
    const card = mount(port, "a.png");
    await settle();
    expect(raster.create).toHaveBeenCalledTimes(1);

    change("a.png");
    await settle();
    raster.release();
    await settle();
    raster.release();
    await settle();
    expect(port.read).toHaveBeenCalledTimes(2);
    expect(raster.made).toHaveLength(2);
    expect(raster.made[0]!.closed).toBe(1);
    expect(card.cache.get("a.png", "whole@608")?.bitmap).toBe(raster.made[1]);
    expect(card.state()).toBe("picture");
  });

  it("un cambio del file a scheda ferma dimentica la cache e torna a titolo e specie", async () => {
    stubCreateImageBitmap([1000, 500]);
    const { port, change } = fakePort({ "a.png": { bytes: png(1000, 500), descriptor: descriptor("a", "image/png") } });
    const card = mount(port, "a.png");
    await settle();
    card.view.setMode("snapshot");
    expect(card.state()).toBe("picture");
    change("a.png");
    expect(card.cache.size()).toBe(0);
    expect(card.state()).toBe("placeholder");
    expect(port.read).toHaveBeenCalledTimes(1);
  });

  it("destroy chiude la Lifetime: niente più ascolti, setMode non fa niente", async () => {
    stubCreateImageBitmap([10, 10]);
    const { port } = fakePort({ "a.png": { bytes: png(10, 10), descriptor: descriptor("a", "image/png") } });
    const card = mount(port, "a.png", new CardCache(), "snapshot");
    card.view.destroy();
    expect(card.lifetime.closed).toBe(true);
    card.view.setMode("live");
    await settle();
    expect(port.read).not.toHaveBeenCalled();
  });
});

describe("la zona (T78)", () => {
  const zone = (rect: [number, number, number, number], rotate: number | null = null): CanvasParts =>
    ({ kind: "image", rect, rotate, extra: {} });

  it("taglia la zona dall'originale alla risoluzione che serve, la dipinge e la mette in cache col suo nome", async () => {
    const raster = stubCreateImageBitmap([20_000, 10_000]);
    const { port } = fakePort({ "Foto/grafico.png": { bytes: png(20_000, 10_000), descriptor: descriptor("g", "image/png") } });
    const card = mount(port, "Foto/grafico.png", new CardCache(), "live", 300, zone([0.5, 0, 0.5, 1]));
    await settle();

    // La zona è metà della larghezza: per 608 px di zona l'originale si
    // decodifica largo 1216, una volta sola.
    expect(raster.create).toHaveBeenCalledTimes(1);
    expect(raster.create.mock.calls[0]![1]).toMatchObject({ resizeWidth: 1216 });
    const bitmap = raster.made[0]!;
    // Il taglio, poi l'immagine ferma dipinta nella scheda.
    expect(calls.slice(0, -1)).toEqual([["drawImage", bitmap, 608, 0, 608, 608, 0, 0, 608, 608]]);
    expect(calls[calls.length - 1]).toEqual(["drawImage", card.cache.get("Foto/grafico.png", "zone-0.5,0,0.5,1-r0@608")!.bitmap, 0, 0]);
    const canvas = card.host.querySelector("canvas")!;
    expect([canvas.width, canvas.height]).toEqual([608, 608]);
    expect(canvas.getAttribute("aria-label")).toBe(t("canvas.crop.picture_zone", { name: "grafico.png" }));
    expect(card.root()!.hasAttribute("data-card-crop")).toBe(true);
    // La parte dice la zona; l'immagine intera non c'è. Il bitmap
    // decodificato serviva solo a tagliare: chiuso.
    const cached = card.cache.get("Foto/grafico.png", "zone-0.5,0,0.5,1-r0@608")!;
    expect([cached.bitmap.width, cached.bitmap.height]).toEqual([608, 608]);
    expect(card.cache.get("Foto/grafico.png", "whole@608")).toBeUndefined();
    expect(bitmap.closed).toBe(1);
  });

  it("ruota la zona nel canvas: le misure si scambiano e l'originale non si ingrandisce", async () => {
    const raster = stubCreateImageBitmap([1000, 400]);
    const { port } = fakePort({ "striscia.png": { bytes: png(1000, 400), descriptor: descriptor("s", "image/png") } });
    const card = mount(port, "striscia.png", new CardCache(), "live", 300, zone([0, 0, 1, 0.5], 90));
    await settle();

    // Ruotata, la zona è larga quanto è alta nell'originale (200 px): per
    // averne 608 servirebbe un originale più grande, che non c'è.
    expect(raster.create).toHaveBeenCalledTimes(1);
    expect(raster.create.mock.calls[0]![1]).toBeUndefined();
    const canvas = card.host.querySelector("canvas")!;
    expect([canvas.width, canvas.height]).toEqual([200, 1000]);
    expect(calls.slice(0, -1)).toEqual([
      ["translate", 100, 500],
      ["rotate", Math.PI / 2],
      ["drawImage", raster.made[0], 0, 0, 1000, 200, -500, -100, 1000, 200],
    ]);
    expect(canvas.getAttribute("aria-label")).toBe(t("canvas.crop.picture_turned", { name: "striscia.png" }));
    expect(card.cache.get("striscia.png", "zone-0,0,1,0.5-r90@608")).toBeDefined();
  });

  it("due tagli dello stesso file hanno due parti in cache, e la scheda intera la sua", async () => {
    stubCreateImageBitmap([800, 600]);
    const { port } = fakePort({ "a.png": { bytes: png(800, 600), descriptor: descriptor("a", "image/png") } });
    const cache = new CardCache();
    mount(port, "a.png", cache, "live", 300, zone([0, 0, 0.5, 0.5]));
    mount(port, "a.png", cache, "live", 300, zone([0, 0, 0.5, 0.5], 180));
    mount(port, "a.png", cache, "live", 300);
    await settle();
    for (const part of ["zone-0,0,0.5,0.5-r0@608", "zone-0,0,0.5,0.5-r180@608", "whole@608"]) {
      expect(cache.get("a.png", part), part).toBeDefined();
    }
  });

  it("di un JPEG non si sa l'altezza: se la prima decodifica è troppo piccola, una seconda alla misura giusta", async () => {
    const raster = stubCreateImageBitmap([4000, 3000]);
    const { port } = fakePort({ "foto.jpg": { bytes: jpeg([4000, 3000]), descriptor: descriptor("j", "image/jpeg") } });
    mount(port, "foto.jpg", new CardCache(), "live", 300, zone([0, 0, 0.25, 1], 90));
    await settle();
    // Prima a proporzioni quadrate (608), poi con le vere (3/4): 811.
    expect(raster.create.mock.calls.map((call) => (call[1] as ImageBitmapOptions | undefined)?.resizeWidth)).toEqual([608, 811]);
    expect(raster.made[0]!.closed).toBe(1);
    expect(raster.made[1]!.closed).toBe(1);
  });

  it("una GIF si taglia come le altre: dal fotogramma che createImageBitmap decodifica, mai un <img> animato", async () => {
    const raster = stubCreateImageBitmap([100, 100]);
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 100, 0, 100, 0, 0, 0, 0]);
    const { port } = fakePort({ "gira.gif": { bytes: gif, descriptor: descriptor("g", "image/gif") } });
    const card = mount(port, "gira.gif", new CardCache(), "live", 300, zone([0.25, 0.25, 0.5, 0.5]));
    await settle();
    expect(raster.create).toHaveBeenCalledTimes(1);
    expect(card.state()).toBe("picture");
    expect(card.host.querySelector("img")).toBeNull();
  });

  it("un SVG tagliato resta un <img> vivo, mostrato a pezzi; la scheda ferma ha la zona in cache", async () => {
    vi.spyOn(HTMLImageElement.prototype, "decode").mockResolvedValue(undefined);
    const svg = utf8('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"></svg>');
    const { port } = fakePort({ "logo.svg": { bytes: svg, descriptor: descriptor("l", "image/svg+xml") } });
    const card = mount(port, "logo.svg", new CardCache(), "live", 300, zone([0.5, 0, 0.5, 1], 270));
    await settle();
    expect(card.state()).toBe("vector");
    const piece = card.host.querySelector<HTMLElement>(".canvas-card-zone")!;
    expect(piece.dataset.turn).toBe("270");
    expect(piece.querySelector(".canvas-card-zone-frame > img.canvas-card-picture")).not.toBeNull();
    expect(["--zone-x", "--zone-y", "--zone-w", "--zone-h"].map((name) => piece.style.getPropertyValue(name))).toEqual(["0.5", "0", "0.5", "1"]);
    // La zona è 50 × 50 px: ruotata resta quadrata.
    expect(piece.style.getPropertyValue("--zone-ratio")).toBe("1");
    expect(piece.hasAttribute("data-ratio")).toBe(true);
    const cached = card.cache.get("logo.svg", "zone-0.5,0,0.5,1-r270@608")!;
    expect([cached.bitmap.width, cached.bitmap.height]).toEqual([608, 608]);
    expect(calls.some((call) => call[0] === "rotate" && call[1] === (270 * Math.PI) / 180)).toBe(true);
  });

  it("le parti di un'immagine intera e dritta non fanno una zona", async () => {
    stubCreateImageBitmap([10, 10]);
    const { port } = fakePort({ "a.png": { bytes: png(10, 10), descriptor: descriptor("a", "image/png") } });
    const card = mount(port, "a.png", new CardCache(), "live", 300, zone([0, 0, 1, 1], 360));
    await settle();
    expect(card.root()!.hasAttribute("data-card-crop")).toBe(false);
    expect(card.cache.get("a.png", "whole@608")).toBeDefined();
  });
});

describe("la proporzione del contenuto (T39)", () => {
  /// Come `mount`, con un `contentShown` che conta.
  function mountCounting(port: ImageCardPort, path: string, cache = new CardCache(), parts: CanvasParts | null = null) {
    const host = document.createElement("div");
    document.body.append(host);
    const { ctx } = context(path, cache, 300, parts);
    const shown = { count: 0 };
    const view = imageCardRenderer(port).mount(node(path), host, "live", { ...ctx, contentShown: () => void (shown.count += 1) });
    return { host, view, shown, cache };
  }

  it("un raster: la proporzione dell'immagine dipinta, e la tela lo sa quando arriva e quando cambia", async () => {
    stubCreateImageBitmap([4000, 3000]);
    const files: Record<string, ImageCardRead | null> = { "foto.png": { bytes: png(4000, 3000), descriptor: descriptor("f", "image/png") } };
    const { port, change } = fakePort(files);
    const card = mountCounting(port, "foto.png");
    expect(card.view.contentAspect!()).toBeNull();
    await settle();
    expect(card.view.contentAspect!()).toBeCloseTo(4 / 3, 12);
    expect(card.shown.count).toBe(1);
    // Il file sostituito con un quadrato: i tratti si riadattano.
    stubCreateImageBitmap([1000, 1000]);
    files["foto.png"] = { bytes: png(1000, 1000), descriptor: descriptor("f", "image/png") };
    change("foto.png");
    await settle();
    expect(card.view.contentAspect!()).toBe(1);
    // L'immagine nuova si legge con «Carica…» davanti, che non mostra
    // niente: due avvisi, il vuoto e il quadrato.
    expect(card.shown.count).toBe(3);
    // Il file che va via: non si vede niente.
    files["foto.png"] = null;
    change("foto.png");
    await settle();
    expect(card.view.contentAspect!()).toBeNull();
    expect(card.shown.count).toBe(4);
    card.view.destroy();
    expect(card.view.contentAspect!()).toBeNull();
  });

  it("una zona (T78): la proporzione della zona mostrata, girata, non del file", async () => {
    stubCreateImageBitmap([1000, 400]);
    const { port } = fakePort({ "striscia.png": { bytes: png(1000, 400), descriptor: descriptor("s", "image/png") } });
    // La metà sinistra, 500 × 400, girata di 90°: 400 × 500.
    const card = mountCounting(port, "striscia.png", new CardCache(), { kind: "image", rect: [0, 0, 0.5, 1], rotate: 90, extra: {} });
    await settle();
    expect(card.view.contentAspect!()).toBeCloseTo(0.8, 2);
    card.view.destroy();
  });

  it("un SVG: la proporzione del disegno, la stessa da ferma", async () => {
    vi.spyOn(HTMLImageElement.prototype, "decode").mockResolvedValue(undefined);
    const svg = utf8('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"></svg>');
    const { port } = fakePort({ "logo.svg": { bytes: svg, descriptor: descriptor("l", "image/svg+xml") } });
    const card = mountCounting(port, "logo.svg");
    await settle();
    expect(card.view.contentAspect!()).toBe(2);
    expect((card.cache.get("logo.svg", "whole@608") as CardSnapshot | undefined)?.aspect).toBe(2);
    card.view.setMode("snapshot");
    expect(card.view.contentAspect!()).toBe(2);
    // Da viva a ferma la proporzione non cambia: niente da ridisegnare.
    expect(card.shown.count).toBe(1);
    card.view.destroy();
  });

  it("shownAspect: l'immagine intera, la zona, la zona girata; null senza misure", () => {
    const whole = { rect: [0, 0, 1, 1], turn: 0 } as unknown as Parameters<typeof shownAspect>[2];
    const half = (turn: number) => ({ rect: [0, 0, 0.5, 1], turn }) as unknown as Parameters<typeof shownAspect>[2];
    expect(shownAspect(400, 300, whole)).toBeCloseTo(4 / 3, 12);
    expect(shownAspect(1000, 400, half(0))).toBeCloseTo(1.25, 12);
    expect(shownAspect(1000, 400, half(270))).toBeCloseTo(0.8, 12);
    expect(shownAspect(0, 400, whole)).toBeNull();
    expect(shownAspect(NaN, 400, whole)).toBeNull();
  });
});
