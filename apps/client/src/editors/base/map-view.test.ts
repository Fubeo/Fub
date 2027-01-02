// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndexQuery, IndexResult } from "../../host/contract";
import { forwardNotice } from "../../state/kernel";
import { mountBaseSurface } from "./surface";

describe("Base, la vista Mappa", () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).buffer;
  let colorKey: string | null = null;
  let pins: { doc: string; values: Record<string, unknown> }[] | null = null;
  afterEach(() => { colorKey = null; pins = null; });
  const mapQuery = async (request: IndexQuery): Promise<IndexResult> => {
    if (request.kind === "documents") return { kind: "documents", value: { total: pins?.length ?? 1, offset: 0, items: (pins ?? [{ doc: "pin.md" }]).map(({ doc }) => ({ doc, properties: [] })) } };
    if (request.kind !== "custom" || typeof request.query !== "object" || !request.query) throw new Error("unexpected");
    if (!("op" in request.query) || typeof request.query.op !== "string") throw new Error("malformed operation");
    const op = request.query.op;
    if (op === "parse") return { kind: "custom", value: { views: ["Map"] } };
    if (op === "plan") return { kind: "custom", value: {
      view: "Map", view_type: "map", columns: [], column_labels: {}, required_props: [], all_properties: false,
      group: null, limit: null, create_defaults: {},
      map: { lat_key: "lat", lon_key: "lon", label_key: null, color_key: colorKey,
        provider: { kind: "raster", network: true, url_template: "https://tiles.example.test/{z}/{x}/{y}.png", attribution: "Tiles" } },
    } };
    return { kind: "custom", value: { rows: pins ?? [{ doc: "pin.md", values: { lat: { kind: "number", value: 0 }, lon: { kind: "number", value: 0 } } }], summaries: {} } };
  };
  const mount = (hosts: readonly string[], tile: (url: string, kind: "raster" | "vector") => Promise<ArrayBuffer>, openSettings?: (key: string) => void, onOpenDocument: (doc: string) => void = () => {}) => {
    const host = document.createElement("div");
    document.body.append(host);
    const fetchSpy = vi.fn(async () => { throw new Error("la webview non scarica tessere"); });
    vi.stubGlobal("fetch", fetchSpy);
    const surface = mountBaseSurface("base", { paneId: "base-map", documentId: "views/map.base", parent: host }, {
      queryIndex: mapQuery, invokeCommand: vi.fn(async () => ({})), viewState: async () => null,
      setViewState: async () => {}, onOpenDocument,
      mapTiles: { hosts: async () => hosts, tile, ...(openSettings ? { openSettings } : {}) },
    });
    surface.buffer.setDoc("views:\n  - {name: Map, type: map}\n");
    return { host, fetchSpy, done: () => { surface.destroy(); host.remove(); vi.unstubAllGlobals(); } };
  };

  it("è un'applicazione coi suoi tasti, e Invio o Spazio su un segnaposto sono un clic solo che apre la nota", async () => {
    const opened = vi.fn();
    const { host, done } = mount([], vi.fn(async () => PNG), undefined, opened);
    try {
      await vi.waitFor(() => expect(host.querySelector(".base-map-marker")).not.toBeNull());
      // Un'immagine con dentro dei pulsanti non sarebbe raggiungibile: la mappa li contiene.
      expect(host.querySelector(".base-map-atlas")!.getAttribute("role")).toBe("application");
      const marker = host.querySelector<SVGElement>(".base-map-marker")!;
      const clicks = vi.fn();
      marker.addEventListener("click", clicks);
      for (const key of ["Enter", " "]) marker.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      expect(clicks).toHaveBeenCalledTimes(2);
      expect(opened.mock.calls.map(([doc]) => doc)).toEqual(["pin.md", "pin.md"]);
    } finally { done(); }
  });

  it("con l'elenco vuoto dice «tessere non ammesse», rimanda alle Impostazioni e non chiede niente", async () => {
    const tile = vi.fn(async () => PNG);
    const openSettings = vi.fn();
    const { host, fetchSpy, done } = mount([], tile, openSettings);
    try {
      await vi.waitFor(() => expect(host.querySelector(".base-map-attribution")?.textContent).toContain("Tessere non ammesse"));
      expect(host.querySelector(".base-map-attribution")!.textContent).toContain("tiles.example.test");
      expect(host.querySelector(".base-map-enable")).toBeNull();
      host.querySelector<HTMLButtonElement>(".base-map-settings")!.click();
      expect(openSettings).toHaveBeenCalledWith("map.tile-hosts");
      expect(tile).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally { done(); }
  });

  it("con l'host ammesso chiede le tessere all'host solo dopo «Attiva», e le dipinge", async () => {
    const tile = vi.fn(async (_url: string, _kind: "raster" | "vector") => PNG);
    const { host, fetchSpy, done } = mount(["tiles.example.test"], tile);
    try {
      await vi.waitFor(() => expect(host.querySelector(".base-map-enable")).not.toBeNull());
      expect(tile).not.toHaveBeenCalled();
      host.querySelector<HTMLButtonElement>(".base-map-enable")!.click();
      // Livello 1: quattro tessere, dall'host e non da `fetch`.
      await vi.waitFor(() => expect(host.querySelectorAll(".base-map-tiles image").length).toBe(4));
      expect(tile.mock.calls.map(([url]) => url).sort()).toEqual([
        "https://tiles.example.test/1/0/0.png", "https://tiles.example.test/1/0/1.png",
        "https://tiles.example.test/1/1/0.png", "https://tiles.example.test/1/1/1.png",
      ]);
      expect(tile.mock.calls.every(([, kind]) => kind === "raster")).toBe(true);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(host.querySelector(".base-map-attribution")!.textContent).toBe("Tiles");
      expect(host.querySelector<HTMLImageElement>(".base-map-tiles image")!.getAttribute("href")).toMatch(/^blob:/);
    } finally { done(); }
  });

  it("la mappa si trascina anche dalle tessere, e l'ingrandimento le richiede solo a un altro livello", async () => {
    const tile = vi.fn(async (_url: string, _kind: "raster" | "vector") => PNG);
    const { host, done } = mount(["tiles.example.test"], tile);
    try {
      await vi.waitFor(() => expect(host.querySelector(".base-map-enable")).not.toBeNull());
      host.querySelector<HTMLButtonElement>(".base-map-enable")!.click();
      await vi.waitFor(() => expect(host.querySelectorAll(".base-map-tiles image").length).toBe(4));
      const atlas = host.querySelector<SVGSVGElement>(".base-map-atlas")!;
      atlas.setPointerCapture = () => {};
      atlas.getBoundingClientRect = () => new DOMRect(0, 0, 720, 360);
      const image = host.querySelector(".base-map-tiles image")!;
      image.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 100, clientY: 100 }));
      image.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 130, clientY: 110 }));
      expect(atlas.querySelector("g")!.getAttribute("transform")).toBe("translate(30 10) scale(1)");
      const zoomIn = [...host.querySelectorAll<HTMLButtonElement>(".base-map button")].find((each) => each.textContent === "+")!;
      // 1,2 volte: lo stesso livello, le stesse tessere.
      zoomIn.click();
      expect(tile).toHaveBeenCalledTimes(4);
      expect(image.isConnected).toBe(true);
      // Oltre il doppio: il livello 2, sedici tessere.
      for (let step = 0; step < 3; step++) zoomIn.click();
      await vi.waitFor(() => expect(host.querySelectorAll(".base-map-tiles image").length).toBe(16));
      expect(tile).toHaveBeenCalledTimes(20);
    } finally { done(); }
  });

  it("una nota salvata nel vault lascia la mappa dov'è, con le tessere, il consenso e il fuoco", async () => {
    const tile = vi.fn(async (_url: string, _kind: "raster" | "vector") => PNG);
    const { host, done } = mount(["tiles.example.test"], tile);
    try {
      await vi.waitFor(() => expect(host.querySelector(".base-map-enable")).not.toBeNull());
      host.querySelector<HTMLButtonElement>(".base-map-enable")!.click();
      await vi.waitFor(() => expect(host.querySelectorAll(".base-map-tiles image").length).toBe(4));
      host.querySelector<SVGSVGElement>(".base-map-atlas")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
      const marker = host.querySelector<SVGElement>(".base-map-marker")!;
      marker.focus();
      forwardNotice({ event: { type: "document_changed", id: "pin.md", changes: { aspects: ["frontmatter"], properties: ["lat"], tags_added: [], tags_removed: [] } }, origin: { actor: { kind: "kernel" }, batch: null } });
      await vi.waitFor(() => expect(host.querySelector(".base-map-marker")).not.toBe(marker));
      expect(host.querySelector(".base-map-atlas g")!.getAttribute("transform")).toBe("translate(25 0) scale(1)");
      expect(host.querySelectorAll(".base-map-tiles image").length).toBe(4);
      expect(host.querySelector<HTMLButtonElement>(".base-map-enable")!.hidden).toBe(true);
      expect(tile).toHaveBeenCalledTimes(4);
      expect(document.activeElement).toBe(host.querySelector(".base-map-marker"));
    } finally { done(); }
  });

  it("l'ingrandimento tiene fermo il punto sotto il puntatore, e coi pulsanti il centro", async () => {
    const { host, done } = mount([], vi.fn(async () => PNG));
    try {
      await vi.waitFor(() => expect(host.querySelector(".base-map-marker")).not.toBeNull());
      const atlas = host.querySelector<SVGSVGElement>(".base-map-atlas")!;
      atlas.getBoundingClientRect = () => new DOMRect(0, 0, 720, 360);
      const placed = () => /translate\((\S+) (\S+)\) scale\((\S+)\)/.exec(atlas.querySelector("g")!.getAttribute("transform")!)!.slice(1).map(Number);
      const wheel = (deltaY: number) => atlas.dispatchEvent(Object.assign(new MouseEvent("wheel", { clientX: 100, clientY: 50, bubbles: true, cancelable: true }), { deltaY }));
      wheel(-1);
      const [x, y, zoom] = placed() as [number, number, number];
      expect(zoom).toBeCloseTo(1.2);
      expect(100 * zoom + x).toBeCloseTo(100);
      expect(50 * zoom + y).toBeCloseTo(50);
      wheel(1);
      [...host.querySelectorAll<HTMLButtonElement>(".base-map button")].find((each) => each.textContent === "+")!.click();
      const [cx, cy] = placed() as [number, number];
      expect(360 * 1.2 + cx).toBeCloseTo(360);
      expect(180 * 1.2 + cy).toBeCloseTo(180);
    } finally { done(); }
  });

  it("un rifiuto dell'host torna «non ammesse»; un guasto si dice e si riprova", async () => {
    let answer: () => Promise<ArrayBuffer> = async () => { throw { kind: "permission_denied", message: "no" }; };
    const tile = vi.fn(() => answer());
    const { host, done } = mount(["tiles.example.test"], tile, () => {});
    try {
      await vi.waitFor(() => expect(host.querySelector(".base-map-enable")).not.toBeNull());
      host.querySelector<HTMLButtonElement>(".base-map-enable")!.click();
      await vi.waitFor(() => expect(host.querySelector(".base-map-attribution")!.textContent).toContain("Tessere non ammesse"));
      expect(host.querySelector(".base-map-settings")).not.toBeNull();
    } finally { done(); }
    answer = async () => { throw { kind: "io", message: "tiles.example.test non risponde" }; };
    const again = mount(["tiles.example.test"], tile);
    try {
      await vi.waitFor(() => expect(again.host.querySelector(".base-map-enable")).not.toBeNull());
      again.host.querySelector<HTMLButtonElement>(".base-map-enable")!.click();
      await vi.waitFor(() => expect(again.host.querySelector(".base-map-attribution")!.textContent).toContain("non risponde"));
      expect(again.host.querySelector<HTMLButtonElement>(".base-map-enable")!.hidden).toBe(false);
      expect(again.host.querySelectorAll(".base-map-tiles image").length).toBe(0);
    } finally { again.done(); }
  });

  const number = (value: number) => ({ kind: "number", value });
  const press = (host: HTMLElement, key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
    host.querySelector(".base-map-atlas")!.dispatchEvent(event);
    return event;
  };
  const transform = (host: HTMLElement) => host.querySelector(".base-map-atlas g")!.getAttribute("transform");

  it("ingrandendo i segnaposto restano della stessa misura, anche quelli riletti dopo", async () => {
    const { host, done } = mount([], vi.fn(async () => PNG));
    try {
      await vi.waitFor(() => expect(host.querySelector(".base-map-marker")).not.toBeNull());
      for (let step = 0; step < 20; step++) press(host, "+");
      expect(transform(host)).toMatch(/scale\(8\)$/);
      const marker = host.querySelector(".base-map-marker")!;
      expect(Number(marker.getAttribute("r")) * 8).toBeCloseTo(5);
      forwardNotice({ event: { type: "document_changed", id: "pin.md", changes: { aspects: ["frontmatter"], properties: ["lat"], tags_added: [], tags_removed: [] } }, origin: { actor: { kind: "kernel" }, batch: null } });
      await vi.waitFor(() => expect(host.querySelector(".base-map-marker")).not.toBe(marker));
      expect(Number(host.querySelector(".base-map-marker")!.getAttribute("r")) * 8).toBeCloseTo(5);
    } finally { done(); }
  });

  it("il centro della vista resta sul mondo, e una rotella mossa di lato o un tasto con Ctrl non la cambiano", async () => {
    const { host, done } = mount([], vi.fn(async () => PNG));
    try {
      await vi.waitFor(() => expect(host.querySelector(".base-map-marker")).not.toBeNull());
      for (let step = 0; step < 60; step++) { press(host, "ArrowLeft"); press(host, "ArrowUp"); }
      expect(transform(host)).toBe("translate(360 180) scale(1)");
      expect(press(host, "+", { ctrlKey: true }).defaultPrevented).toBe(false);
      press(host, "+");
      const before = transform(host);
      const atlas = host.querySelector<SVGSVGElement>(".base-map-atlas")!;
      atlas.getBoundingClientRect = () => new DOMRect(0, 0, 720, 360);
      atlas.dispatchEvent(Object.assign(new MouseEvent("wheel", { clientX: 100, clientY: 50, bubbles: true, cancelable: true }), { deltaX: 40, deltaY: 0 }));
      expect(transform(host)).toBe(before);
    } finally { done(); }
  });

  it("il colore della nota vince su quello del tema", async () => {
    colorKey = "colore";
    pins = [{ doc: "pin.md", values: { lat: number(0), lon: number(0), colore: { kind: "text", value: "#c0392b" } } }];
    const { host, done } = mount([], vi.fn(async () => PNG));
    try {
      await vi.waitFor(() => expect(host.querySelector(".base-map-marker")).not.toBeNull());
      expect(host.querySelector<SVGElement>(".base-map-marker")!.style.getPropertyValue("fill")).toBe("#c0392b");
    } finally { done(); }
  });

  it("le note senza coordinate non tolgono il posto a quelle che le hanno, e cento non bastano", async () => {
    pins = Array.from({ length: 400 }, (_, index) => ({ doc: `n${index}.md`, values: index < 150 ? {} : { lat: number(index / 10), lon: number(0) } }));
    const { host, done } = mount([], vi.fn(async () => PNG));
    try {
      await vi.waitFor(() => expect(host.querySelectorAll(".base-map-marker").length).toBe(250));
    } finally { done(); }
  });

  it("dopo «Mostra altri» una nota salvata non riporta la mappa alle prime mille", async () => {
    pins = Array.from({ length: 1200 }, (_, index) => ({ doc: `n${index}.md`, values: { lat: number(index / 20), lon: number(0) } }));
    const { host, done } = mount([], vi.fn(async () => PNG));
    const markers = () => host.querySelectorAll(".base-map-marker");
    try {
      await vi.waitFor(() => expect(markers().length).toBe(1000));
      [...host.querySelectorAll<HTMLButtonElement>(".base-body > button")].find((each) => each.textContent?.includes("1200"))!.click();
      expect(markers().length).toBe(1200);
      const before = markers()[0];
      forwardNotice({ event: { type: "document_changed", id: "n0.md", changes: { aspects: ["frontmatter"], properties: ["lat"], tags_added: [], tags_removed: [] } }, origin: { actor: { kind: "kernel" }, batch: null } });
      await vi.waitFor(() => expect(markers()[0]).not.toBe(before));
      expect(markers().length).toBe(1200);
    } finally { done(); }
  });
});
