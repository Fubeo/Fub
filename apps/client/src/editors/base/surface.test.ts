// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { IndexQuery, IndexResult } from "../../host/contract";
import { forwardNotice } from "../../state/kernel";
import type { SurfaceMenuItem } from "../core/editor-menu";
import { mountBaseSurface } from "./surface";
import type { BaseDocumentWrites } from "./data";
import { filterProperties, parseFilter } from "./filter";
import type { NoticeAction } from "../../ui/notify";
import { closeContextMenu } from "../../ui/menu";

// Le voci del menu aperto, o del suo sottomenu.
const menuButtons = (selector = "#context-menu") => [...document.querySelectorAll<HTMLButtonElement>(`${selector} button`)].filter((each) => each.querySelector(".menu-label") !== null);
const menuLabels = (selector = "#context-menu") => menuButtons(selector).map((each) => each.querySelector(".menu-label")!.textContent);
const menuItem = (label: string, selector = "#context-menu"): HTMLButtonElement => {
  const found = menuButtons(selector).find((each) => each.querySelector(".menu-label")!.textContent === label);
  if (!found) throw new Error(`nessuna voce «${label}»: ${menuLabels(selector).join(", ")}`);
  return found;
};
// «Ordina», la colonna, il verso: il gesto del menu di «Ordina».
const sortBy = async (host: HTMLElement, column: string, descending = false): Promise<void> => {
  closeContextMenu();
  host.querySelector<HTMLButtonElement>(".base-tool-sort")!.click();
  menuItem(column).click();
  await vi.waitFor(() => expect(document.querySelector(".context-submenu button")).not.toBeNull());
  menuItem(descending ? "Decrescente" : "Crescente", ".context-submenu").click();
};
// Un sottomenu del menu di «Ordina» («Raggruppa», «Ordine dei gruppi»):
// le sue voci, quella con la spunta, e la scelta di una.
const sortSubmenu = async (host: HTMLElement, label: string) => {
  closeContextMenu();
  host.querySelector<HTMLButtonElement>(".base-tool-sort")!.click();
  menuItem(label).click();
  await vi.waitFor(() => expect(document.querySelector(".context-submenu button")).not.toBeNull());
  const buttons = menuButtons(".context-submenu");
  return {
    labels: buttons.map((each) => each.querySelector(".menu-label")!.textContent),
    checked: buttons.find((each) => each.getAttribute("aria-checked") === "true")?.querySelector(".menu-label")!.textContent ?? null,
    pick: (choice: string) => menuItem(choice, ".context-submenu").click(),
  };
};

// Gli avvisi della shell: la prova guarda che cosa la Base dice e quale gesto
// offre, senza il centro avvisi.
const notified = vi.hoisted(() => [] as { message: string; tone?: string; action?: unknown }[]);
vi.mock("../../ui/notify", () => ({
  notify: (message: string, tone?: string, action?: unknown) => { notified.push({ message, tone, action }); },
}));

const count = 20_000;
const values = Array.from({ length: count }, (_, index) => ({
  doc: `${String(index).padStart(5, "0")}.md`,
  values: { status: { kind: "text", value: "ready" } },
}));

function query(query: IndexQuery): Promise<IndexResult> {
  if (query.kind === "documents") {
    const offset = query.page?.offset ?? 0;
    return Promise.resolve({ kind: "documents", value: {
      offset, total: count,
      items: Array.from({ length: Math.min(256, count - offset) }, (_, index) => ({
        doc: values[offset + index]!.doc, properties: [],
      })),
    } });
  }
  if (query.kind !== "custom" || typeof query.query !== "object" || !query.query) throw new Error("unexpected query");
  if (!("op" in query.query) || typeof query.query.op !== "string") throw new Error("malformed Base operation");
  const request = query.query;
  if (request.op === "parse") return Promise.resolve({ kind: "custom", value: { views: ["Table"] } });
  if (request.op === "plan") return Promise.resolve({ kind: "custom", value: {
    view: "Table", view_type: "table", columns: ["status"], column_labels: {},
    required_props: [], all_properties: false, group: null, limit: null, map: null, create_defaults: {},
  } });
  if (request.op === "derive") return Promise.resolve({ kind: "custom", value: { rows: values, summaries: {} } });
  throw new Error("unexpected Base operation");
}

describe("Base table windows", () => {
  it("scrolls twenty thousand derived notes with bounded DOM and invalidates on member changes", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const queries = vi.fn(query);
    const surface = mountBaseSurface("base", { paneId: "base-test", documentId: "views/all.base", parent: host }, {
      queryIndex: queries,
      invokeCommand: vi.fn(async () => ({})),
      viewState: async () => null,
      setViewState: async () => {},
      onOpenDocument: () => {},
    });
    try {
      surface.buffer.setDoc("views:\n  - {name: Table, type: table}\n");
      await vi.waitFor(() => expect(host.querySelectorAll(".base-table tbody tr[data-doc]").length).toBeGreaterThan(0));
      expect(host.querySelectorAll(".base-table tbody tr[data-doc]").length).toBeLessThan(50);
      const viewport = host.querySelector<HTMLElement>(".base-table-viewport")!;
      viewport.scrollTop = 10_000 * 38;
      viewport.dispatchEvent(new Event("scroll"));
      expect(host.querySelector('[data-doc="10000.md"]')).not.toBeNull();
      expect(host.querySelectorAll(".base-table tbody tr[data-doc]").length).toBeLessThan(50);
      const before = queries.mock.calls.filter(([q]) => q.kind === "documents").length;
      forwardNotice({ event: { type: "document_changed", id: "member.md", changes: { aspects: ["frontmatter"], properties: ["status"], tags_added: [], tags_removed: [] } }, origin: { actor: { kind: "kernel" }, batch: null } });
      await vi.waitFor(() => expect(queries.mock.calls.filter(([q]) => q.kind === "documents").length).toBeGreaterThan(before));
    } finally {
      surface.destroy();
      host.remove();
    }
  });

  it("al primo disegno mostra le righe che stanno nel tetto, anche se la finestra vuota è bassa", async () => {
    // Una finestra con l'altezza del contenuto: vuota, è alta quanto
    // l'intestazione. Prima la Base disegnava allora tre righe su otto.
    const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("base-table-viewport") ? 36 : 0;
    });
    const host = document.createElement("div");
    document.body.append(host);
    const surface = mountBaseSurface("base", { paneId: "base-first", documentId: "views/all.base", parent: host }, {
      queryIndex: query,
      invokeCommand: vi.fn(async () => ({})),
      viewState: async () => null,
      setViewState: async () => {},
      onOpenDocument: () => {},
    });
    try {
      surface.buffer.setDoc("views:\n  - {name: Table, type: table}\n");
      await vi.waitFor(() => expect(host.querySelectorAll(".base-table tbody tr[data-doc]").length).toBeGreaterThan(0));
      // Il tetto è 560 px a righe di 36: almeno quindici righe.
      expect(host.querySelectorAll(".base-table tbody tr[data-doc]").length).toBeGreaterThanOrEqual(15);
    } finally {
      surface.destroy();
      host.remove();
      height.mockRestore();
    }
  });
});

describe("Base, la vista Mappa", () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).buffer;
  const mapQuery = async (request: IndexQuery): Promise<IndexResult> => {
    if (request.kind === "documents") return { kind: "documents", value: { total: 1, offset: 0, items: [{ doc: "pin.md", properties: [] }] } };
    if (request.kind !== "custom" || typeof request.query !== "object" || !request.query) throw new Error("unexpected");
    if (!("op" in request.query) || typeof request.query.op !== "string") throw new Error("malformed operation");
    const op = request.query.op;
    if (op === "parse") return { kind: "custom", value: { views: ["Map"] } };
    if (op === "plan") return { kind: "custom", value: {
      view: "Map", view_type: "map", columns: [], column_labels: {}, required_props: [], all_properties: false,
      group: null, limit: null, create_defaults: {},
      map: { lat_key: "lat", lon_key: "lon", label_key: null, color_key: null,
        provider: { kind: "raster", network: true, url_template: "https://tiles.example.test/{z}/{x}/{y}.png", attribution: "Tiles" } },
    } };
    return { kind: "custom", value: { rows: [{ doc: "pin.md", values: { lat: { kind: "number", value: 0 }, lon: { kind: "number", value: 0 } } }], summaries: {} } };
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
});

describe("Base raggruppata", () => {
  const rows = [
    { doc: "a.md", values: { status: { kind: "text", value: "fatto" } } },
    { doc: "b.md", values: { status: { kind: "text", value: "aperto" } } },
    { doc: "c.md", values: { status: { kind: "text", value: "fatto" } } },
    { doc: "d.md", values: { status: { kind: "empty" } } },
  ];
  const grouped = (viewType: string) => (request: IndexQuery): Promise<IndexResult> => {
    if (request.kind === "documents") {
      return Promise.resolve({ kind: "documents", value: { offset: 0, total: rows.length, items: rows.map(({ doc }) => ({ doc, properties: [] })) } });
    }
    if (request.kind !== "custom" || typeof request.query !== "object" || !request.query || !("op" in request.query)) throw new Error("unexpected query");
    const op = request.query.op;
    if (op === "parse") return Promise.resolve({ kind: "custom", value: { views: ["Vista"] } });
    if (op === "plan") return Promise.resolve({ kind: "custom", value: {
      view: "Vista", view_type: viewType, columns: ["status"], column_labels: {},
      required_props: [], all_properties: false, group: "status", limit: null, map: null, create_defaults: {},
    } });
    if (op === "derive") return Promise.resolve({ kind: "custom", value: { rows, summaries: {} } });
    throw new Error("unexpected Base operation");
  };
  const mount = (viewType: string, saved: Record<string, unknown> = {}) => {
    const host = document.createElement("div");
    document.body.append(host);
    const setViewState = vi.fn(async () => {});
    const surface = mountBaseSurface("base", { paneId: `base-${viewType}`, documentId: "views/gruppi.base", parent: host }, {
      queryIndex: grouped(viewType),
      invokeCommand: vi.fn(async () => ({})),
      viewState: async <T,>(key: string) => (saved[key] ?? null) as T | null,
      setViewState,
      onOpenDocument: () => {},
    });
    surface.buffer.setDoc(`views:\n  - {name: Vista, type: ${viewType}, group: {key: status}}\n`);
    return { host, setViewState, done: () => { surface.destroy(); host.remove(); } };
  };
  const toggles = (host: HTMLElement) =>
    [...host.querySelectorAll<HTMLButtonElement>(".base-group-toggle")].map((toggle) => toggle.textContent);
  // «Raggruppa» sta in «Ordina»: il popover lo porta nel documento.

  it("la tabella intercala un'intestazione per gruppo, nell'ordine della vista, e un gruppo si chiude", async () => {
    const { host, done } = mount("table");
    try {
      await vi.waitFor(() => expect(toggles(host)).toEqual(["fatto (2)", "aperto (1)", "∅ (1)"]));
      const docs = () => [...host.querySelectorAll<HTMLElement>(".base-table tbody tr[data-doc]")].map((tr) => tr.dataset.doc);
      expect(docs()).toEqual(["a.md", "c.md", "b.md", "d.md"]);
      const first = host.querySelector<HTMLButtonElement>(".base-group-toggle")!;
      expect(first.getAttribute("aria-expanded")).toBe("true");
      first.click();
      expect(docs()).toEqual(["b.md", "d.md"]);
      expect(host.querySelector(".base-group-toggle")!.getAttribute("aria-expanded")).toBe("false");
      host.querySelector<HTMLButtonElement>(".base-group-toggle")!.click();
      expect(docs()).toEqual(["a.md", "c.md", "b.md", "d.md"]);
    } finally { done(); }
  });

  it("«Raggruppa» nella barra toglie i gruppi e lo ricorda per vista, senza riscrivere il file", async () => {
    const { host, setViewState, done } = mount("table");
    try {
      await vi.waitFor(() => expect(toggles(host)).toHaveLength(3));
      // «Raggruppa» sta nel menu di «Ordina», dopo le colonne.
      const menu = await sortSubmenu(host, "Raggruppa");
      expect(menu.checked).toBe("Raggruppa per status");
      menu.pick("Senza gruppi");
      expect(toggles(host)).toEqual([]);
      await vi.waitFor(() => expect(setViewState).toHaveBeenCalledWith("base.group:views/gruppi.base:Vista", ""));
    } finally { done(); }
    const again = mount("table", { "base.group:views/gruppi.base:Vista": "" });
    try {
      await vi.waitFor(() => expect(again.host.querySelectorAll(".base-table tbody tr[data-doc]").length).toBe(4));
      expect(toggles(again.host)).toEqual([]);
      expect((await sortSubmenu(again.host, "Raggruppa")).checked).toBe("Senza gruppi");
      closeContextMenu();
    } finally { again.done(); }
  });

  it("l'ordine dei gruppi si sceglie per vista, il gruppo vuoto resta in fondo, e si ricorda", async () => {
    const { host, setViewState, done } = mount("table");
    try {
      await vi.waitFor(() => expect(toggles(host)).toHaveLength(3));
      const order = await sortSubmenu(host, "Ordine dei gruppi");
      expect(order.labels).toEqual(["Gruppi come le righe", "Gruppi dalla A alla Z", "Gruppi dalla Z alla A"]);
      expect(order.checked).toBe("Gruppi come le righe");
      order.pick("Gruppi dalla A alla Z");
      expect(toggles(host)).toEqual(["aperto (1)", "fatto (2)", "∅ (1)"]);
      (await sortSubmenu(host, "Ordine dei gruppi")).pick("Gruppi dalla Z alla A");
      expect(toggles(host)).toEqual(["fatto (2)", "aperto (1)", "∅ (1)"]);
      await vi.waitFor(() => expect(setViewState).toHaveBeenCalledWith("base.group-order:views/gruppi.base:Vista", "desc"));
      (await sortSubmenu(host, "Raggruppa")).pick("Senza gruppi");
      // Senza gruppi l'ordine dei gruppi non ha voce.
      closeContextMenu();
      host.querySelector<HTMLButtonElement>(".base-tool-sort")!.click();
      expect(menuLabels()).toContain("Raggruppa");
      expect(menuLabels()).not.toContain("Ordine dei gruppi");
      closeContextMenu();
    } finally { done(); }
    const again = mount("cards", { "base.group-order:views/gruppi.base:Vista": "asc" });
    try {
      await vi.waitFor(() => expect(again.host.querySelectorAll("section.base-group").length).toBe(3));
      expect([...again.host.querySelectorAll<HTMLElement>("section.base-group")].map((s) => s.dataset.group)).toEqual(["aperto", "fatto", ""]);
    } finally { again.done(); }
  });

  it("schede ed elenco mettono ogni gruppo nella sua sezione", async () => {
    for (const viewType of ["cards", "list"]) {
      const { host, done } = mount(viewType);
      try {
        await vi.waitFor(() => expect(host.querySelectorAll("section.base-group").length).toBe(3));
        const section = host.querySelector<HTMLElement>('section.base-group[data-group="fatto"]')!;
        expect([...section.querySelectorAll<HTMLElement>(".base-card")].map((card) => card.dataset.doc)).toEqual(["a.md", "c.md"]);
        section.querySelector<HTMLButtonElement>(".base-group-toggle")!.click();
        expect(host.querySelector('section.base-group[data-group="fatto"] .base-card')).toBeNull();
      } finally { done(); }
    }
  });
});

describe("il tasto destro nella base", () => {
  it("su una cella offre il valore e la nota della riga; sull'intestazione la colonna", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const opened: string[] = [];
    const peeked: string[] = [];
    const invokeCommand = vi.fn(async () => ({}));
    const surface = mountBaseSurface("base", { paneId: "base-menu", documentId: "views/all.base", parent: host }, {
      queryIndex: query,
      invokeCommand,
      viewState: async () => null,
      setViewState: async () => {},
      onOpenDocument: (doc) => void opened.push(doc),
      onPeekDocument: (doc) => void peeked.push(doc),
    });
    const pointing = vi.spyOn(document, "elementFromPoint");
    try {
      surface.buffer.setDoc("views:\n  - {name: Table, type: table}\n");
      await vi.waitFor(() => expect(host.querySelector('[data-doc="00000.md"] .base-cell')).not.toBeNull());
      pointing.mockReturnValue(host.querySelector('[data-doc="00000.md"] .base-cell input'));
      const menu = surface.contextMenu!({ x: 1, y: 1 })!;
      expect(menu.target).toEqual({ kind: "cell", ref: "status" });
      expect(menu.note).toEqual({ kind: "note", id: "00000.md" });
      const items = menu.context as readonly SurfaceMenuItem[];
      // Come nel prototipo (C19, riga 4252): prima la nota, poi la cella.
      expect(items.map((item) => item.id)).toEqual(["base.row.open", "base.row.peek", "base.row.copy_link", "base.row.copy", "base.cell.copy", "base.cell.search", "base.cell.clear"]);
      items.find((item) => item.id === "base.row.open")!.run!();
      expect(opened).toEqual(["00000.md"]);
      // «Sbircia» porta la nota della riga alla sbirciata, senza aprirla.
      expect(items.find((item) => item.id === "base.row.peek")!.label).toBe("Sbircia");
      items.find((item) => item.id === "base.row.peek")!.run!();
      expect(peeked).toEqual(["00000.md"]);
      expect(opened).toEqual(["00000.md"]);
      items.find((item) => item.id === "base.cell.search")!.run!();
      expect(host.querySelector<HTMLInputElement>(".base-search")!.value).toBe("ready");

      pointing.mockReturnValue(host.querySelector('th[data-column="status"]'));
      const column = surface.contextMenu!({ x: 1, y: 1 })!;
      expect(column.target).toEqual({ kind: "column", ref: "status", name: "status" });
      // Le voci del clic sull'intestazione, negli stessi gruppi.
      expect(column.context!.map((item) => typeof item === "string" ? item : item.id)).toEqual([
        "base.column.sort.asc", "base.column.sort.desc", "—", "base.column.group", "base.column.summary",
        "—", "base.column.rename", "base.column.type", "—", "base.column.copy", "base.column.hide",
      ]);

      surface.setReadOnly!(true);
      pointing.mockReturnValue(host.querySelector('[data-doc="00000.md"] .base-cell'));
      const locked = surface.contextMenu!({ x: 1, y: 1 })!;
      expect((locked.context as readonly SurfaceMenuItem[]).find((item) => item.id === "base.cell.clear")!.enabled).toBe(false);
      expect(invokeCommand).not.toHaveBeenCalled();
    } finally {
      pointing.mockRestore();
      surface.destroy();
      host.remove();
    }
  });
});

describe("la barra della Base scrive solo la chiave toccata", () => {
  interface Keys { filters?: unknown; sort?: unknown; order?: unknown }
  const notes = [
    { doc: "Opere/Nebbia.md", properties: [{ key: "stato", value: "Arrivata" }, { key: "artista", value: "Elena Sala" }, { key: "consegna", value: "2026-11-10" }] },
    { doc: "Opere/Campo.md", properties: [{ key: "stato", value: "In prestito" }, { key: "artista", value: "Pietro Neri" }, { key: "consegna", value: "2026-11-20" }] },
  ];
  const KEYS = ["filters", "sort", "order"] as const;
  // Il file come lo riscriverebbe il core: una riga per chiave, perché la
  // prova guardi quali righe «Nel file .base» mostra.
  const text = (keys: Keys) => [
    "views:", "  - name: Tabella", "    type: table",
    ...KEYS.filter((key) => keys[key] !== undefined).map((key) => `    ${key}: ${JSON.stringify(keys[key])}`),
    "  - name: Bacheca", "    type: kanban", "",
  ].join("\n");
  type Fail = { kind: string; message: string } | null;
  interface MountOptions {
    sourceInNote?: boolean;
    container?: string | null;
    documentWrites?: BaseDocumentWrites;
    onOpenDocument?: (doc: string) => void;
    /// Le note al posto di quelle della prova: valori nella forma del contratto.
    rows?: { doc: string; properties: { key: string; value: unknown }[] }[];
    /// `base.view.set` risponde «niente da cambiare», senza revisione.
    unchanged?: boolean;
    /// Come il core: il piano chiede solo le proprietà delle colonne e del
    /// filtro, le righe arrivano con quelle, e il filtro toglie le righe.
    narrow?: boolean;
    /// Anche la seconda vista è una tabella.
    twoTables?: boolean;
  }
  // Un filtro della prova come lo applicherebbe il core, per le sole forme
  // che le prove scrivono: una condizione «contiene» o «è» su una proprietà.
  const keeps = (filter: unknown, properties: { key: string; value: unknown }[]): boolean => {
    const condition = (filter as { condition?: { property?: string; op: string; value?: unknown } }).condition;
    if (!condition?.property) return true;
    const found = properties.find(({ key }) => key === condition.property);
    if (!found) return false;
    const text = String((found.value as { value?: unknown })?.value ?? found.value).toLowerCase();
    const wanted = String(condition.value).toLowerCase();
    return condition.op === "is" ? text === wanted : text.includes(wanted);
  };
  const mount = (initial: Keys = {}, { documentWrites, onOpenDocument, rows: ownRows, unchanged, narrow, twoTables, ...options }: MountOptions = {}) => {
    const keys: Keys = { ...initial };
    const rows = ownRows ?? notes;
    let revision = 1;
    let fail: Fail = null;
    const host = document.createElement("div");
    document.body.append(host);
    const queryIndex = async (request: IndexQuery): Promise<IndexResult> => {
      if (request.kind === "documents") {
        const select = request.select;
        const items = select?.kind === "keys" ? rows.map(({ doc, properties }) => ({ doc, properties: properties.filter(({ key }) => select.keys.includes(key)) })) : rows;
        return { kind: "documents", value: { offset: 0, total: rows.length, items } };
      }
      if (request.kind !== "custom" || typeof request.query !== "object" || !request.query || !("op" in request.query)) throw new Error("unexpected query");
      const query = request.query as { op: string; view?: string | null };
      if (query.op === "parse") return { kind: "custom", value: { views: ["Tabella", "Bacheca"], types: ["table", twoTables ? "table" : "kanban"] } };
      if (query.op === "plan") {
        const board = query.view === "Bacheca";
        const columns = (keys.order as string[] | undefined) ?? ["stato", "artista"];
        const required = [...new Set([...columns, ...(board ? [] : filterProperties(parseFilter(keys.filters ?? "all")))])];
        return { kind: "custom", value: {
          view: board ? "Bacheca" : "Tabella", view_type: board && !twoTables ? "kanban" : "table",
          columns, column_labels: {},
          required_props: narrow ? required : [], all_properties: !narrow, group: board && !twoTables ? "stato" : null, limit: null, map: null, create_defaults: {},
          filters: board ? "all" : keys.filters ?? "all", sort: board ? [] : keys.sort ?? [], order: board ? [] : keys.order ?? [],
        } };
      }
      if (query.op === "derive") {
        const shown = narrow && query.view !== "Bacheca" ? rows.filter(({ properties }) => keeps(keys.filters ?? "all", properties)) : rows;
        return { kind: "custom", value: { summaries: {}, rows: shown.map(({ doc, properties }) => ({
          doc, values: Object.fromEntries(properties.map(({ key, value }) => [key, { kind: "text", value: String(value) }])),
        })) } };
      }
      throw new Error("unexpected Base operation");
    };
    const invokeCommand = vi.fn(async (command: string, args?: Record<string, unknown>) => {
      if (command !== "base.view.set") return {};
      if (fail) throw fail;
      if (unchanged) return { notify: "Niente da cambiare", effect: { kind: "none" }, undo: null };
      const key = args!.key as keyof Keys;
      if (args!.value === undefined) delete keys[key];
      else keys[key] = JSON.parse(args!.value as string);
      revision++;
      return { notify: `${key} scritto`, effect: { kind: "custom", ns: "fub.base", payload: { revision: `r${revision}` } }, undo: { label: `Rimetti ${key}`, steps: [{ kind: "command" as const, command: "base.view.set", args: { key } }] } };
    });
    const surface = mountBaseSurface("base", { paneId: "base-gesti", documentId: "Opere.base", parent: host }, {
      queryIndex, invokeCommand, viewState: async () => null, setViewState: async () => {}, onOpenDocument: onOpenDocument ?? (() => {}),
      revision: () => `r${revision}`, documentWrites,
    }, options);
    surface.buffer.setDoc(text(keys));
    return {
      host, surface, invokeCommand,
      failNext: (next: Fail) => { fail = next; },
      // L'host rimanda il testo del file dopo il comando, come la sessione.
      deliver: () => surface.buffer.syncDoc(text(keys)),
      // Il file cambiato da un'altra parte: un'altra finestra, il sorgente.
      changeElsewhere: (change: (keys: Keys) => void) => { change(keys); revision++; surface.buffer.syncDoc(text(keys)); },
      done: () => { surface.destroy(); host.remove(); },
    };
  };
  const ready = (host: HTMLElement) => vi.waitFor(() => expect(host.querySelectorAll(".base-table tbody tr[data-doc]").length).toBe(2));
  const press = (root: ParentNode, label: string): void => {
    const button = [...root.querySelectorAll<HTMLButtonElement>("button")].find((each) => each.textContent === label);
    if (!button) throw new Error(`nessun pulsante «${label}»`);
    button.click();
  };
  const popover = (className: string) => document.querySelector<HTMLElement>(`.${className}`)!;
  const chips = (host: HTMLElement) => [...host.querySelectorAll(".base-chip-text")].map((chip) => chip.textContent);
  const lastSet = (invokeCommand: ReturnType<typeof vi.fn>) => {
    const sets = invokeCommand.mock.calls.filter(([command]) => command === "base.view.set");
    return sets[sets.length - 1]?.[1] as Record<string, unknown> | undefined;
  };
  const settled = (host: HTMLElement) => vi.waitFor(() => expect(host.querySelector(".base-bar")!.getAttribute("aria-busy")).toBe("false"));

  it("il filtro composto a vista scrive `filters` con la revisione, e «Nel file .base» mostra la riga", async () => {
    const { host, invokeCommand, deliver, done } = mount();
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>(".base-tool-filter")!.click();
      const pop = popover("base-filter-popover");
      expect(pop.querySelector(".base-pop-title")!.textContent).toBe("Filtro della vista Tabella");
      press(pop, "Aggiungi una condizione");
      const value = pop.querySelector<HTMLInputElement>(".base-filter-value")!;
      value.value = "Arrivata";
      value.dispatchEvent(new Event("input"));
      // La ricerca sa dire solo «contiene», e lo dice.
      expect(pop.querySelector<HTMLInputElement>(".base-filter-search")!.value).toBe("[stato:Arrivata]");
      expect(pop.textContent).toContain("Come ricerca «è» diventa «contiene»");
      press(pop, "Applica");
      const filter = { condition: { property: "stato", op: "is", value: "Arrivata" } };
      expect(lastSet(invokeCommand)).toEqual({ doc: "Opere.base", view: "Tabella", key: "filters", value: JSON.stringify(filter), base: "r1" });
      deliver();
      await vi.waitFor(() => expect(host.querySelector<HTMLDetailsElement>(".base-written")!.hidden).toBe(false));
      expect([...host.querySelectorAll(".base-written-lines > span")].map((line) => line.textContent)).toEqual([
        "Dalla riga 4", `+     filters: ${JSON.stringify(filter)}`,
      ]);
      await vi.waitFor(() => expect(chips(host)).toEqual(["stato è Arrivata"]));
      await settled(host);
    } finally { done(); }
  });

  it("lo stesso filtro si scrive come ricerca: un «oppure» resta ricerca e la forma a vista lo dice", async () => {
    const { host, invokeCommand, done } = mount();
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>(".base-tool-filter")!.click();
      const pop = popover("base-filter-popover");
      const search = pop.querySelector<HTMLInputElement>(".base-filter-search")!;
      search.value = "[stato:Arrivata]";
      search.dispatchEvent(new Event("input"));
      // Una ricerca che la forma a vista sa dire ricompare a vista.
      expect(pop.querySelector<HTMLInputElement>(".base-filter-value")!.value).toBe("Arrivata");
      expect(pop.querySelector<HTMLSelectElement>(".base-filter-op")!.value).toBe("contains");
      search.value = '[stato:Arrivata] OR [stato:"In prestito"]';
      search.dispatchEvent(new Event("input"));
      expect(pop.querySelector(".base-filter-row")).toBeNull();
      expect(pop.textContent).toContain("la forma a vista non lo sa dire: resta come ricerca");
      press(pop, "Applica");
      expect(JSON.parse(lastSet(invokeCommand)!.value as string)).toEqual({ or: [
        { condition: { property: "stato", op: "contains", value: "Arrivata" } },
        { condition: { property: "stato", op: "contains", value: "In prestito" } },
      ] });
    } finally { done(); }
  });

  it("una ricerca che la Base non sa filtrare non si applica, e dice perché", async () => {
    const { host, invokeCommand, done } = mount();
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>(".base-tool-filter")!.click();
      const pop = popover("base-filter-popover");
      const search = pop.querySelector<HTMLInputElement>(".base-filter-search")!;
      search.value = "tela";
      search.dispatchEvent(new Event("input"));
      expect(pop.textContent).toContain("«tela» la Base non lo sa filtrare");
      const apply = [...pop.querySelectorAll<HTMLButtonElement>("button")].find((each) => each.textContent === "Applica")!;
      expect(apply.disabled).toBe(true);
      search.value = "[stato:Arrivata";
      search.dispatchEvent(new Event("input"));
      expect(apply.disabled).toBe(true);
      expect(lastSet(invokeCommand)).toBeUndefined();
    } finally { done(); }
  });

  it("la × di un'etichetta toglie quella condizione o quell'ordinamento, e basta", async () => {
    const stato = { condition: { property: "stato", op: "contains", value: "Arrivata" } };
    const artista = { condition: { property: "artista", op: "is", value: "Elena Sala" } };
    const { host, invokeCommand, deliver, done } = mount({ filters: { and: [stato, artista] }, sort: [{ key: "consegna", descending: true }] });
    try {
      await ready(host);
      await vi.waitFor(() => expect(chips(host)).toEqual(["stato contiene Arrivata", "artista è Elena Sala", "consegna ↓"]));
      host.querySelector<HTMLButtonElement>('.base-chip button[aria-label="Togli il filtro stato contiene Arrivata"]')!.click();
      expect(lastSet(invokeCommand)).toEqual({ doc: "Opere.base", view: "Tabella", key: "filters", value: JSON.stringify(artista), base: "r1" });
      // Finché il file nuovo non torna, un secondo gesto partirebbe da un piano
      // vecchio: la barra è spenta.
      host.querySelector<HTMLButtonElement>('.base-chip button[aria-label="Togli l\'ordinamento per consegna"]')!.click();
      expect(invokeCommand.mock.calls.filter(([command]) => command === "base.view.set")).toHaveLength(1);
      deliver();
      await settled(host);
      host.querySelector<HTMLButtonElement>('.base-chip button[aria-label="Togli l\'ordinamento per consegna"]')!.click();
      expect(lastSet(invokeCommand)).toEqual({ doc: "Opere.base", view: "Tabella", key: "sort", base: "r2" });
    } finally { done(); }
  });

  it("Ordina apre il menu delle colonne: un solo criterio, che sostituisce, scrivendo soltanto `sort`", async () => {
    const { host, invokeCommand, deliver, done } = mount();
    try {
      await ready(host);
      const button = host.querySelector<HTMLButtonElement>(".base-tool-sort")!;
      expect(button.getAttribute("aria-haspopup")).toBe("menu");
      button.click();
      expect(button.getAttribute("aria-expanded")).toBe("true");
      // Come `#b-s` del prototipo: «Ordina per», poi una voce per colonna.
      expect(document.querySelector("#context-menu")!.textContent).toContain("Ordina per");
      expect(menuLabels()).toEqual(["stato", "artista", "consegna", "Raggruppa"]);
      menuItem("consegna").click();
      await vi.waitFor(() => expect(document.querySelector(".context-submenu button")).not.toBeNull());
      expect(menuLabels(".context-submenu")).toEqual(["Crescente", "Decrescente"]);
      expect(menuButtons(".context-submenu").map((each) => each.getAttribute("aria-checked"))).toEqual(["false", "false"]);
      menuItem("Crescente", ".context-submenu").click();
      expect(lastSet(invokeCommand)).toEqual({ doc: "Opere.base", view: "Tabella", key: "sort", value: JSON.stringify([{ key: "consegna", descending: false }]), base: "r1" });
      deliver();
      await settled(host);
      // Il verso scelto ha la spunta; l'altro sostituisce il criterio.
      host.querySelector<HTMLButtonElement>(".base-tool-sort")!.click();
      menuItem("consegna").click();
      await vi.waitFor(() => expect(document.querySelector(".context-submenu button")).not.toBeNull());
      expect(menuButtons(".context-submenu").map((each) => each.getAttribute("aria-checked"))).toEqual(["true", "false"]);
      menuItem("Decrescente", ".context-submenu").click();
      expect(JSON.parse(lastSet(invokeCommand)!.value as string)).toEqual([{ key: "consegna", descending: true }]);
      deliver();
      await settled(host);
      // Un'altra colonna non si aggiunge: prende il posto di consegna.
      await sortBy(host, "stato");
      expect(JSON.parse(lastSet(invokeCommand)!.value as string)).toEqual([{ key: "stato", descending: false }]);
    } finally { done(); }
  });

  it("Proprietà mostra, nasconde e riordina le colonne (spunta, Alt+freccia, trascinamento) scrivendo `order`", async () => {
    const { host, invokeCommand, deliver, done } = mount();
    const order = () => JSON.parse(lastSet(invokeCommand)!.value as string);
    const column = (key: string) => popover("base-columns-popover").querySelector<HTMLLIElement>(`.base-column[data-column="${key}"]`)!;
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>(".base-tool-columns")!.click();
      expect([...popover("base-columns-popover").querySelectorAll<HTMLInputElement>(".base-column input")].map((box) => box.checked)).toEqual([true, true, true, false]);
      column("consegna").querySelector("input")!.click();
      expect(order()).toEqual(["stato", "artista", "consegna"]);
      deliver();
      await settled(host);
      column("consegna").querySelector("input")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, bubbles: true }));
      expect(order()).toEqual(["stato", "consegna", "artista"]);
      deliver();
      await settled(host);
      column("artista").dispatchEvent(new Event("dragstart"));
      const drop = new Event("drop", { cancelable: true });
      column("stato").dispatchEvent(new Event("dragover", { cancelable: true }));
      column("stato").dispatchEvent(drop);
      expect(order()).toEqual(["artista", "stato", "consegna"]);
      deliver();
      await settled(host);
      column("stato").querySelector("input")!.click();
      expect(order()).toEqual(["artista", "consegna"]);
      expect(invokeCommand.mock.calls.every(([command, args]) => command !== "base.view.set" || (args as { key: string }).key === "order")).toBe(true);
    } finally { done(); }
  });

  // IMP-147: la colonna della nota c'è sempre nella tabella, anche quando il
  // piano non dà nessuna colonna (una Base nuova, senza `order`).
  const listed = () => [...popover("base-columns-popover").querySelectorAll<HTMLLIElement>(".base-column")]
    .map((item) => `${item.dataset.column}:${item.querySelector<HTMLInputElement>("input")!.checked ? "sì" : "no"}`);

  it("Proprietà di una Base nuova elenca la colonna della nota, fissa, e dice perché non c'è altro", async () => {
    const bare = notes.map(({ doc }) => ({ doc, properties: [] }));
    const { host, invokeCommand, done } = mount({ order: [] }, { rows: bare });
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>(".base-tool-columns")!.click();
      expect(listed()).toEqual(["file.name:sì"]);
      const note = popover("base-columns-popover").querySelector<HTMLLIElement>(".base-column-fixed")!;
      expect(note.querySelector("label")!.textContent).toBe("File");
      expect(note.textContent).toContain("sempre la prima");
      expect(popover("base-columns-popover").textContent).toContain("non hanno ancora proprietà");
      expect(popover("base-columns-popover").textContent).not.toContain("Trascina per cambiare l'ordine");
      const box = note.querySelector<HTMLInputElement>("input")!;
      expect(box.getAttribute("aria-disabled")).toBe("true");
      expect(document.getElementById(box.getAttribute("aria-describedby")!)!.textContent).toBe("sempre la prima");
      box.click();
      box.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true }));
      expect(box.checked).toBe(true);
      expect(invokeCommand).not.toHaveBeenCalled();
    } finally { done(); }
  });

  it("Proprietà di una Base a più colonne mette la nota in cima e sposta solo le altre", async () => {
    const { host, invokeCommand, done } = mount({ order: ["stato", "artista", "consegna"] });
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>(".base-tool-columns")!.click();
      expect(listed()).toEqual(["file.name:sì", "stato:sì", "artista:sì", "consegna:sì"]);
      expect(popover("base-columns-popover").textContent).toContain("Trascina per cambiare l'ordine");
      // La prima colonna che si sposta non sale sopra la nota.
      popover("base-columns-popover").querySelector<HTMLInputElement>('.base-column[data-column="stato"] input')!
        .dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, bubbles: true }));
      expect(invokeCommand).not.toHaveBeenCalled();
      popover("base-columns-popover").querySelector<HTMLInputElement>('.base-column[data-column="artista"] input')!
        .dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, bubbles: true }));
      expect(JSON.parse(lastSet(invokeCommand)!.value as string)).toEqual(["artista", "stato", "consegna"]);
    } finally { done(); }
  });

  it("Proprietà lascia `file.name` dove il file lo scrive, e non lo elenca due volte", async () => {
    const { host, invokeCommand, deliver, done } = mount({ order: ["stato", "file.name", "artista"] });
    const order = () => JSON.parse(lastSet(invokeCommand)!.value as string);
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>(".base-tool-columns")!.click();
      expect(listed()).toEqual(["file.name:sì", "stato:sì", "artista:sì", "consegna:no"]);
      popover("base-columns-popover").querySelector<HTMLInputElement>('.base-column[data-column="artista"] input')!
        .dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, bubbles: true }));
      expect(order()).toEqual(["artista", "file.name", "stato"]);
      deliver();
      await settled(host);
      popover("base-columns-popover").querySelector<HTMLInputElement>('.base-column[data-column="consegna"] input')!.click();
      expect(order()).toEqual(["artista", "file.name", "stato", "consegna"]);
    } finally { done(); }
  });

  it("un patch rifiutato o un file cambiato altrove non scrivono, e la Base lo dice", async () => {
    const { host, invokeCommand, failNext, done } = mount();
    try {
      await ready(host);
      failNext({ kind: "bad_args", message: "La chiave è scritta in YAML di flusso" });
      await sortBy(host, "stato");
      await vi.waitFor(() => expect(host.querySelector(".base-status")!.textContent).toBe("Niente è stato scritto nel file .base: La chiave è scritta in YAML di flusso"));
      expect(host.querySelector<HTMLDetailsElement>(".base-written")!.hidden).toBe(true);
      await settled(host);
      failNext({ kind: "conflict", message: "revisione diversa" });
      await sortBy(host, "stato");
      await vi.waitFor(() => expect(host.querySelector(".base-status")!.textContent).toContain("Il file .base è cambiato altrove: niente è stato scritto"));
      expect(invokeCommand).toHaveBeenCalledTimes(2);
    } finally { done(); }
  });

  it("in sola lettura i gesti si vedono ma non scrivono, e la barra dice perché", async () => {
    const stato = { condition: { property: "stato", op: "contains", value: "Arrivata" } };
    const { host, surface, invokeCommand, done } = mount({ filters: stato });
    try {
      await ready(host);
      surface.setReadOnly!(true);
      expect(host.querySelector<HTMLElement>(".base-note")!.hidden).toBe(false);
      expect(host.querySelector(".base-note")!.textContent).toContain("Sola lettura");
      expect(chips(host)).toEqual(["stato contiene Arrivata"]);
      expect(host.querySelector(".base-chip button")).toBeNull();
      host.querySelector<HTMLButtonElement>(".base-tool-filter")!.click();
      const apply = [...popover("base-filter-popover").querySelectorAll<HTMLButtonElement>("button")].find((each) => each.textContent === "Applica")!;
      expect(apply.disabled).toBe(true);
      host.querySelector<HTMLButtonElement>(".base-tool-columns")!.click();
      // Le caselle restano raggiungibili col fuoco, ma inerti.
      const boxes = [...popover("base-columns-popover").querySelectorAll<HTMLInputElement>("input")];
      expect(boxes.every((box) => box.getAttribute("aria-disabled") === "true" && !box.disabled)).toBe(true);
      boxes[0]!.click();
      expect(boxes[0]!.checked).toBe(true);
      expect(invokeCommand).not.toHaveBeenCalled();
    } finally { done(); }
  });

  it("una Base scritta dentro una nota si guarda con la stessa barra, non si riscrive, e si apre la sua nota", async () => {
    const onOpenDocument = vi.fn();
    const { host, invokeCommand, done } = mount({ sort: [{ key: "stato", descending: false }] }, { sourceInNote: true, container: "Mostra.md", onOpenDocument });
    try {
      await ready(host);
      expect(host.querySelector(".base-note")!.textContent).toContain("un blocco dentro la nota");
      expect(host.querySelector(".base-chip button")).toBeNull();
      host.querySelector<HTMLButtonElement>(".base-tool-sort")!.click();
      expect(menuItem("stato").getAttribute("aria-disabled") === "true" || menuItem("stato").disabled).toBe(true);
      menuItem("stato").click();
      expect(document.querySelector(".context-submenu button")).toBeNull();
      expect(invokeCommand).not.toHaveBeenCalled();
      const openFile = host.querySelector<HTMLButtonElement>(".base-open-file")!;
      expect(openFile.hidden).toBe(false);
      expect(openFile.textContent).toBe("Apri come file");
      openFile.click();
      expect(onOpenDocument).toHaveBeenCalledWith("Mostra.md");
    } finally { done(); }
  });

  it("un gesto salva prima il .base, annuncia la sua scrittura e offre Annulla", async () => {
    const order: string[] = [];
    const withdraw = vi.fn();
    const documentWrites: BaseDocumentWrites = {
      flush: vi.fn(async () => { order.push("flush"); return []; }),
      expect: vi.fn((doc: string) => { order.push(`expect ${doc}`); return withdraw; }),
    };
    const { host, invokeCommand, deliver, done } = mount({}, { documentWrites });
    notified.length = 0;
    try {
      await ready(host);
      await sortBy(host, "stato");
      await vi.waitFor(() => expect(notified.map((each) => each.message)).toEqual(["sort scritto"]));
      expect(order).toEqual(["flush", "expect Opere.base"]);
      // Annunciata prima del comando: il suo evento arriva mentre scrive.
      expect(vi.mocked(documentWrites.expect).mock.invocationCallOrder[0]!).toBeLessThan(invokeCommand.mock.invocationCallOrder[0]!);
      // Il comando ha scritto: l'annuncio lo consuma l'evento, non si ritira.
      expect(withdraw).not.toHaveBeenCalled();
      const action = notified[0]!.action as NoticeAction;
      expect(action.label).toBe("Annulla");
      expect(action.hint).toBe("Rimetti sort");
      deliver();
      await settled(host);
      await action.run();
      expect(invokeCommand).toHaveBeenLastCalledWith("vault.undo", undefined, undefined, [{ kind: "command", command: "base.view.set", args: { key: "sort" } }]);
      expect(documentWrites.expect).toHaveBeenCalledTimes(2);
    } finally { done(); }
  });

  it("Ctrl+Z fuori da un campo chiede l'Annulla del vault; dentro un campo resta al campo; Ctrl+Y e la sola lettura non chiedono nulla", async () => {
    const { host, surface, invokeCommand, done } = mount({});
    try {
      await ready(host);
      const press = (target: Element, init: KeyboardEventInit): KeyboardEvent => {
        const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
        target.dispatchEvent(event);
        return event;
      };
      const viewport = host.querySelector<HTMLElement>(".base-table-viewport")!;
      // Fuori da un campo il tasto è della Base, anche senza niente da disfare.
      expect(press(viewport, { key: "z", ctrlKey: true }).defaultPrevented).toBe(true);
      await vi.waitFor(() => expect(invokeCommand).toHaveBeenCalledWith("vault.undo"));
      invokeCommand.mockClear();
      // Dentro il campo di ricerca Ctrl+Z è del campo: il vault non si tocca.
      expect(press(host.querySelector<HTMLInputElement>(".base-search")!, { key: "z", ctrlKey: true }).defaultPrevented).toBe(false);
      // Nessun «rifai» nel vault: Ctrl+Y e Ctrl+Maiusc+Z non si prendono.
      expect(press(viewport, { key: "y", ctrlKey: true }).defaultPrevented).toBe(false);
      expect(press(viewport, { key: "z", ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(false);
      expect(invokeCommand).not.toHaveBeenCalled();
      // In sola lettura la Base non annulla il vault per conto suo.
      surface.setReadOnly!(true);
      expect(press(viewport, { key: "z", ctrlKey: true }).defaultPrevented).toBe(false);
      expect(invokeCommand).not.toHaveBeenCalled();
    } finally { done(); }
  });

  it("un gesto che non scrive ritira l'annuncio, e uno col .base non salvato non parte", async () => {
    const withdraw = vi.fn();
    let unsaved: string[] = [];
    const documentWrites: BaseDocumentWrites = { flush: async () => unsaved, expect: () => withdraw };
    const { host, invokeCommand, done } = mount({}, { documentWrites, unchanged: true });
    try {
      await ready(host);
      await sortBy(host, "stato");
      await vi.waitFor(() => expect(withdraw).toHaveBeenCalledTimes(1));
      await settled(host);
      unsaved = ["Opere.base"];
      const sets = invokeCommand.mock.calls.length;
      await sortBy(host, "artista");
      await vi.waitFor(() => expect(host.querySelector(".base-status")!.textContent).toContain("modifiche che non si sono potute salvare"));
      expect(invokeCommand.mock.calls.length).toBe(sets);
    } finally { done(); }
  });

  // Un gesto partito va fino in fondo anche se la Base si chiude mentre il
  // `.base` si salva (#484): il comando parte con la revisione, e quello che
  // rifiuta lo dice un avviso.
  const heldFlush = () => {
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    let announce: () => void = () => {};
    const reached = new Promise<void>((resolve) => { announce = resolve; });
    const documentWrites: BaseDocumentWrites = { flush: async () => { announce(); await held; return []; }, expect: () => () => {} };
    return { documentWrites, reached, release };
  };
  const addSort = (host: HTMLElement): Promise<void> => sortBy(host, "stato");

  it("un gesto della barra si scrive anche se la Base si chiude mentre il .base si salva (#484)", async () => {
    const { documentWrites, reached, release } = heldFlush();
    const { host, invokeCommand, done } = mount({}, { documentWrites });
    notified.length = 0;
    try {
      await ready(host);
      await addSort(host);
      await reached;
      done();
      release();
      await vi.waitFor(() => expect(lastSet(invokeCommand)).toEqual({ doc: "Opere.base", view: "Tabella", key: "sort", value: JSON.stringify([{ key: "stato", descending: false }]), base: "r1" }));
      await vi.waitFor(() => expect(notified.map((each) => each.message)).toEqual(["sort scritto"]));
    } finally { done(); }
  });

  it("un gesto della barra che il comando rifiuta a Base chiusa lo dice con un avviso (#484)", async () => {
    const { documentWrites, reached, release } = heldFlush();
    const { host, invokeCommand, failNext, done } = mount({}, { documentWrites });
    notified.length = 0;
    try {
      await ready(host);
      await addSort(host);
      await reached;
      failNext({ kind: "conflict", message: "revisione diversa" });
      done();
      release();
      await vi.waitFor(() => expect(notified).toEqual([{ message: "Niente è stato scritto nel file .base: revisione diversa", tone: "guasto", action: undefined }]));
      expect(invokeCommand).toHaveBeenCalledWith("base.view.set", expect.objectContaining({ key: "sort", base: "r1" }));
    } finally { done(); }
  });

  it("il filtro su una data si scrive in ISO; una data sbagliata lo dice e non si applica", async () => {
    const date = (day: number) => ({ kind: "date", value: { year: 2026, month: 11, day, time: null } });
    const rows = [
      { doc: "Opere/Nebbia.md", properties: [{ key: "stato", value: { kind: "text", value: "Arrivata" } }, { key: "consegna", value: date(10) }] },
      { doc: "Opere/Campo.md", properties: [{ key: "stato", value: { kind: "text", value: "In prestito" } }, { key: "consegna", value: date(20) }] },
    ];
    const { host, invokeCommand, done } = mount({}, { rows });
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>(".base-tool-filter")!.click();
      const pop = popover("base-filter-popover");
      press(pop, "Aggiungi una condizione");
      const subject = pop.querySelector<HTMLSelectElement>(".base-filter-subject")!;
      subject.value = "consegna";
      subject.dispatchEvent(new Event("change"));
      const op = pop.querySelector<HTMLSelectElement>(".base-filter-op")!;
      // Una data non si «contiene».
      expect([...op.options].map((each) => each.value)).not.toContain("contains");
      op.value = "less_than";
      op.dispatchEvent(new Event("change"));
      // Il suggerimento è la data come si scrive.
      const value = pop.querySelector<HTMLInputElement>(".base-filter-value")!;
      expect([...pop.querySelectorAll("datalist option")].map((each) => (each as HTMLOptionElement).value)).toEqual(["2026-11-10", "2026-11-20"]);
      value.value = "15/11/2026";
      value.dispatchEvent(new Event("input"));
      expect(pop.textContent).toContain("«15/11/2026» non è una data: scrivila come 2026-03-18.");
      const apply = [...pop.querySelectorAll<HTMLButtonElement>("button")].find((each) => each.textContent === "Applica")!;
      expect(apply.disabled).toBe(true);
      value.value = "2026-11-15";
      value.dispatchEvent(new Event("input"));
      expect(apply.disabled).toBe(false);
      apply.click();
      expect(JSON.parse(lastSet(invokeCommand)!.value as string)).toEqual({ condition: { property: "consegna", op: "less_than", value: "2026-11-15" } });
    } finally { done(); }
  });

  it("il filtro cambiato nel file mentre si compone non si scrive sopra: Ricarica mostra quello nuovo", async () => {
    const { host, invokeCommand, changeElsewhere, done } = mount({ filters: { condition: { property: "stato", op: "contains", value: "Arrivata" } } });
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>(".base-tool-filter")!.click();
      let pop = popover("base-filter-popover");
      const value = pop.querySelector<HTMLInputElement>(".base-filter-value")!;
      value.value = "In prestito";
      value.dispatchEvent(new Event("input"));
      changeElsewhere((keys) => { keys.filters = { condition: { property: "artista", op: "is", value: "Elena Sala" } }; });
      await vi.waitFor(() => expect(pop.querySelector<HTMLElement>(".base-filter-stale")!.hidden).toBe(false));
      const apply = [...pop.querySelectorAll<HTMLButtonElement>("button")].find((each) => each.textContent === "Applica")!;
      expect(apply.disabled).toBe(true);
      press(pop, "Ricarica");
      pop = popover("base-filter-popover");
      expect(pop.querySelector<HTMLSelectElement>(".base-filter-subject")!.value).toBe("artista");
      expect(pop.querySelector<HTMLInputElement>(".base-filter-value")!.value).toBe("Elena Sala");
      expect(lastSet(invokeCommand)).toBeUndefined();
    } finally { done(); }
  });

  it("una condizione appena aggiunta conta come bozza: il file cambiato altrove non la butta", async () => {
    const { host, changeElsewhere, done } = mount({ filters: { condition: { property: "stato", op: "contains", value: "Arrivata" } } });
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>(".base-tool-filter")!.click();
      const pop = popover("base-filter-popover");
      press(pop, "Aggiungi una condizione");
      changeElsewhere((keys) => { keys.filters = { condition: { property: "artista", op: "is", value: "Elena Sala" } }; });
      await vi.waitFor(() => expect(pop.querySelector<HTMLElement>(".base-filter-stale")!.hidden).toBe(false));
      expect(popover("base-filter-popover")).toBe(pop);
      expect(pop.querySelectorAll(".base-filter-row")).toHaveLength(2);
    } finally { done(); }
  });

  it("in Proprietà il fuoco resta sulla casella dopo che il file è tornato; Alt+↓ sposta, Esc chiude", async () => {
    const { host, invokeCommand, deliver, done } = mount({ order: ["stato", "artista"] });
    try {
      await ready(host);
      const button = host.querySelector<HTMLButtonElement>(".base-tool-columns")!;
      button.click();
      const box = () => popover("base-columns-popover").querySelector<HTMLInputElement>('.base-column[data-column="stato"] input')!;
      box().focus();
      box().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true }));
      expect(JSON.parse(lastSet(invokeCommand)!.value as string)).toEqual(["artista", "stato"]);
      // Mentre la scrittura aspetta il file la casella non perde il fuoco.
      expect(document.activeElement).toBe(box());
      deliver();
      await settled(host);
      await vi.waitFor(() => expect(document.activeElement).toBe(box()));
      expect(box().getAttribute("aria-disabled")).toBe("false");
      box().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await vi.waitFor(() => expect(document.querySelector(".base-columns-popover")).toBeNull());
      expect(document.activeElement).toBe(button);
    } finally { done(); }
  });

  it("il testo nuovo seguito dall'evento dello stesso file aggiorna la barra col piano nuovo", async () => {
    const { host, deliver, done } = mount({ sort: [{ key: "stato", descending: false }] });
    try {
      await ready(host);
      await vi.waitFor(() => expect(chips(host)).toEqual(["stato ↑"]));
      host.querySelector<HTMLButtonElement>('.base-chip button[aria-label="Togli l\'ordinamento per stato"]')!.click();
      await Promise.resolve();
      // Il testo arriva e, nello stesso giro, l'evento del file: la ricarica
      // delle righe che ne viene non deve lasciare la barra sul piano vecchio.
      deliver();
      forwardNotice({ event: { type: "document_changed", id: "Opere.base" }, origin: { actor: { kind: "user" }, batch: "b1" } });
      await settled(host);
      await vi.waitFor(() => expect(chips(host)).toEqual([]));
    } finally { done(); }
  });

  it("un gesto lascia la tabella dove era scorsa", async () => {
    const rows = Array.from({ length: 80 }, (_, index) => ({ doc: `Opere/${String(index).padStart(2, "0")}.md`, properties: [{ key: "stato", value: "Arrivata" }] }));
    const { host, deliver, done } = mount({}, { rows });
    try {
      await vi.waitFor(() => expect(host.querySelector(".base-table tbody tr[data-doc]")).not.toBeNull());
      const viewport = host.querySelector<HTMLElement>(".base-table-viewport")!;
      viewport.scrollTop = 900;
      viewport.dispatchEvent(new Event("scroll"));
      await sortBy(host, "stato");
      deliver();
      await settled(host);
      const redrawn = host.querySelector<HTMLElement>(".base-table-viewport")!;
      expect(redrawn).not.toBe(viewport);
      expect(redrawn.scrollTop).toBe(900);
    } finally { done(); }
  });

  it("scorrere senza far comparire righe nuove non rifà quelle che ci sono, né toglie il fuoco", async () => {
    const { host, done } = mount();
    try {
      await ready(host);
      const title = host.querySelector<HTMLButtonElement>(".base-title")!;
      title.focus();
      const viewport = host.querySelector<HTMLElement>(".base-table-viewport")!;
      viewport.scrollLeft = 40;
      viewport.dispatchEvent(new Event("scroll"));
      expect(title.isConnected).toBe(true);
      expect(document.activeElement).toBe(title);
    } finally { done(); }
  });

  it("un filtro che nessuna forma sa dire resta com'è scritto: niente ×, niente Applica", async () => {
    const { host, invokeCommand, done } = mount({ filters: { condition: { property: "tags", op: "contains", value: ["a", "b"] } } });
    try {
      await ready(host);
      expect(chips(host)).toEqual(["Filtro scritto nel file"]);
      expect(host.querySelector(".base-chip button")).toBeNull();
      host.querySelector<HTMLButtonElement>(".base-tool-filter")!.click();
      const pop = popover("base-filter-popover");
      expect(pop.textContent).toContain("si cambia dal file .base");
      expect(pop.querySelector<HTMLInputElement>(".base-filter-search")!.disabled).toBe(true);
      expect([...pop.querySelectorAll<HTMLButtonElement>("button")].find((each) => each.textContent === "Applica")!.disabled).toBe(true);
      expect(invokeCommand).not.toHaveBeenCalled();
    } finally { done(); }
  });

  it("le viste sono linguette: la scelta passa alla vista e la figura dice il tipo", async () => {
    const { host, done } = mount();
    try {
      await ready(host);
      const tabs = () => [...host.querySelectorAll<HTMLButtonElement>(".base-tab[data-view]")];
      expect(tabs().map((tab) => [tab.textContent, tab.getAttribute("aria-pressed"), tab.querySelector("svg")?.dataset.icon])).toEqual([
        ["Tabella", "true", "base-table"], ["Bacheca", "false", "base-board"],
      ]);
      tabs()[1]!.click();
      await vi.waitFor(() => expect(host.querySelector(".base-kanban")).not.toBeNull());
      expect(tabs().map((tab) => tab.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
    } finally { done(); }
  });

  // Le righe con una proprietà che non è una colonna: il piano non la chiede,
  // e le righe lette non la portano.
  const works = [
    { doc: "Opere/Nebbia.md", properties: [{ key: "stato", value: "Arrivata" }, { key: "artista", value: "Elena Sala" }, { key: "tecnica", value: "Olio" }] },
    { doc: "Opere/Campo.md", properties: [{ key: "stato", value: "In prestito" }, { key: "artista", value: "Pietro Neri" }, { key: "tecnica", value: "Tempera" }] },
  ];
  const applyButton = (pop: HTMLElement) => [...pop.querySelectorAll<HTMLButtonElement>("button")].find((each) => each.textContent === "Applica")!;

  it("una proprietà che nessuna nota ha si filtra lo stesso: la barra avverte, Applica resta", async () => {
    const { host, invokeCommand, deliver, done } = mount({}, { rows: works, narrow: true });
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>(".base-tool-filter")!.click();
      let pop = popover("base-filter-popover");
      // Una proprietà delle note che la vista non mostra né chiede: le righe
      // si leggono con tutte le proprietà, quindi è fra le scelte (IMP-413).
      expect(pop.textContent).not.toContain("non è fra le proprietà");
      const search = pop.querySelector<HTMLInputElement>(".base-filter-search")!;
      search.value = "[tecnica:olio]";
      search.dispatchEvent(new Event("input"));
      expect(pop.textContent).not.toContain("non è fra le proprietà");
      // Un nome che nessuna nota ha: la barra avverte, ma non vieta.
      search.value = "[tecnika:olio]";
      search.dispatchEvent(new Event("input"));
      expect(pop.textContent).toContain("«tecnika» non è fra le proprietà delle righe lette: controlla il nome prima di applicare.");
      expect(applyButton(pop).disabled).toBe(false);
      search.value = "[tecnica:olio]";
      search.dispatchEvent(new Event("input"));
      applyButton(pop).click();
      expect(JSON.parse(lastSet(invokeCommand)!.value as string)).toEqual({ condition: { property: "tecnica", op: "contains", value: "olio" } });
      deliver();
      await settled(host);
      await vi.waitFor(() => expect(host.querySelectorAll(".base-table tbody tr[data-doc]").length).toBe(1));
      host.querySelector<HTMLButtonElement>(".base-tool-filter")!.click();
      pop = popover("base-filter-popover");
      expect([...pop.querySelectorAll<HTMLSelectElement>(".base-filter-subject option")].map((each) => each.value)).toContain("tecnica");
    } finally { done(); }
  });

  it("un filtro che non trova niente si corregge: le scelte e i valori vengono dalle righe lette", async () => {
    const { host, deliver, done } = mount({ filters: { condition: { property: "stato", op: "is", value: "Arivata" } } }, { rows: works, narrow: true });
    try {
      await vi.waitFor(() => expect(host.querySelector(".base-table")).not.toBeNull());
      expect(host.querySelectorAll(".base-table tbody tr[data-doc]").length).toBe(0);
      host.querySelector<HTMLButtonElement>(".base-tool-filter")!.click();
      const pop = popover("base-filter-popover");
      expect(pop.querySelector<HTMLSelectElement>(".base-filter-subject")!.value).toBe("stato");
      expect([...pop.querySelectorAll("datalist option")].map((each) => (each as HTMLOptionElement).value)).toEqual(["Arrivata", "In prestito"]);
      const value = pop.querySelector<HTMLInputElement>(".base-filter-value")!;
      value.value = "Arrivata";
      value.dispatchEvent(new Event("input"));
      expect(pop.textContent).not.toContain("non è fra le proprietà");
      applyButton(pop).click();
      deliver();
      await settled(host);
      await vi.waitFor(() => expect(host.querySelectorAll(".base-table tbody tr[data-doc]").length).toBe(1));
    } finally { done(); }
  });

  it("un numero scritto nella lingua per una proprietà mista si cerca come testo, e la barra lo dice", async () => {
    const rows = [
      { doc: "Opere/Nebbia.md", properties: [{ key: "stato", value: { kind: "text", value: "Arrivata" } }, { key: "valore", value: { kind: "number", value: 2600 } }] },
      { doc: "Opere/Campo.md", properties: [{ key: "stato", value: { kind: "text", value: "In prestito" } }, { key: "valore", value: { kind: "text", value: "da stimare" } }] },
    ];
    const { host, done } = mount({}, { rows });
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>(".base-tool-filter")!.click();
      const pop = popover("base-filter-popover");
      press(pop, "Aggiungi una condizione");
      const subject = pop.querySelector<HTMLSelectElement>(".base-filter-subject")!;
      subject.value = "valore";
      subject.dispatchEvent(new Event("change"));
      const value = pop.querySelector<HTMLInputElement>(".base-filter-value")!;
      value.value = "3000,5";
      value.dispatchEvent(new Event("input"));
      expect(pop.textContent).toContain("«3000,5» si cerca come testo, perché questa proprietà non ha solo numeri. Per cercare il numero scrivi 3000.5.");
      expect(applyButton(pop).disabled).toBe(false);
    } finally { done(); }
  });

  it("cambiare vista riporta la tabella in cima", async () => {
    const rows = Array.from({ length: 80 }, (_, index) => ({ doc: `Opere/${String(index).padStart(2, "0")}.md`, properties: [{ key: "stato", value: "Arrivata" }] }));
    const { host, done } = mount({}, { rows, twoTables: true });
    try {
      await vi.waitFor(() => expect(host.querySelector(".base-table tbody tr[data-doc]")).not.toBeNull());
      const viewport = host.querySelector<HTMLElement>(".base-table-viewport")!;
      viewport.scrollTop = 900;
      viewport.dispatchEvent(new Event("scroll"));
      host.querySelectorAll<HTMLButtonElement>(".base-tab")[1]!.click();
      await vi.waitFor(() => expect(host.querySelector<HTMLElement>(".base-table-viewport")).not.toBe(viewport));
      await settled(host);
      expect(host.querySelector<HTMLElement>(".base-table-viewport")!.scrollTop).toBe(0);
    } finally { done(); }
  });

  it("Annulla ritira il suo annuncio se l'evento del .base non arriva, e subito se la Base si chiude", async () => {
    const withdraws: ReturnType<typeof vi.fn>[] = [];
    const documentWrites: BaseDocumentWrites = {
      flush: async () => [],
      expect: () => { const withdraw = vi.fn(); withdraws.push(withdraw); return withdraw; },
    };
    const { host, deliver, done } = mount({}, { documentWrites });
    notified.length = 0;
    let closed = false;
    try {
      await ready(host);
      await sortBy(host, "stato");
      await vi.waitFor(() => expect(notified.length).toBe(1));
      deliver();
      await settled(host);
      const action = notified[0]!.action as NoticeAction;
      // «Annulla» ha annullato un'altra cosa (o niente): nessun evento del
      // .base, e l'annuncio non resta a zittire un cambio vero.
      await action.run();
      expect(withdraws).toHaveLength(2);
      expect(withdraws[1]).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(withdraws[1]).toHaveBeenCalledTimes(1), { timeout: 4000 });
      expect(withdraws[0]).not.toHaveBeenCalled();
      // Chiusa la Base, l'attesa non resta appesa.
      await action.run();
      done();
      closed = true;
      expect(withdraws[2]).toHaveBeenCalledTimes(1);
    } finally { if (!closed) done(); }
  });
});

describe("il fuoco di una cella resta nella tabella (IMP-124)", () => {
  // Il core finto: `plan` e `derive` come `fub-features`, `mutate` che riceve
  // la chiave di colonna e `note.property.set` che riceve il nome della
  // proprietà, con la CAS sul valore letto come il core.
  interface Note { doc: string; stato: string; artista: string }
  const props = (note: Note) => [
    { key: "stato", value: { kind: "text", value: note.stato } },
    { key: "artista", value: { kind: "text", value: note.artista } },
  ];
  const mount = (options: { holdMutate?: boolean; columns?: string[]; order?: string[] } = {}) => {
    const notes: Note[] = [
      { doc: "Opere/Nebbia.md", stato: "Arrivata", artista: "Elena Sala" },
      { doc: "Opere/Campo.md", stato: "In prestito", artista: "Pietro Neri" },
    ];
    // La mutazione in volo: `mutating` dice che il core è stato chiesto, e
    // `release` la lascia rispondere quando la prova lo decide.
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => { release = () => resolve(); });
    let announce: () => void = () => {};
    const mutating = new Promise<void>((resolve) => { announce = () => resolve(); });
    const host = document.createElement("div");
    document.body.append(host);
    const queryIndex = vi.fn(async (request: IndexQuery): Promise<IndexResult> => {
      if (request.kind === "documents") return { kind: "documents", value: { offset: 0, total: notes.length, items: notes.map((note) => ({ doc: note.doc, properties: props(note) })) } };
      const query = request.kind === "custom" ? request.query as { op: string; edits?: { doc: string; key: string; expected: unknown; value?: string | null }[] } : null;
      if (!query) throw new Error("unexpected query");
      if (query.op === "parse") return { kind: "custom", value: { views: ["Tabella"], types: ["table"] } };
      if (query.op === "plan") return { kind: "custom", value: {
        view: "Tabella", view_type: "table", columns: options.columns ?? ["stato", "artista"], column_labels: {}, required_props: [], all_properties: true,
        group: null, limit: null, map: null, create_defaults: {}, filters: "all", sort: [], order: options.order ?? [],
      } };
      if (query.op === "derive") return { kind: "custom", value: { summaries: {}, rows: notes.map((note) => ({
        doc: note.doc, values: Object.fromEntries(props(note).map(({ key, value }) => [key, value])),
      })) } };
      if (query.op === "mutate") {
        announce();
        if (options.holdMutate) await held;
      }
      if (query.op === "mutate") return { kind: "custom", value: { mutations: query.edits!.map((edit) => ({
        doc: edit.doc, key: edit.key, command: edit.value == null ? "note.property.remove" : "note.property.set",
        args: { doc: edit.doc, key: edit.key.replace(/^prop\./, ""), expected: JSON.stringify(edit.expected), ...(edit.value == null ? {} : { value: edit.value }) },
      })) } };
      throw new Error(`unexpected Base operation ${query.op}`);
    });
    const invokeCommand = vi.fn(async (command: string, args: Record<string, unknown> = {}) => {
      if (command !== "note.property.set") return {};
      const note = notes.find((each) => each.doc === args.doc)!;
      const key = args.key as "stato" | "artista";
      const expected = JSON.parse(args.expected as string) as { value?: { value?: unknown } };
      if (expected.value?.value !== note[key]) throw { kind: "conflict", message: "La nota è cambiata: riprova." };
      note[key] = JSON.parse(args.value as string) as string;
      return {};
    });
    const surface = mountBaseSurface("base", { paneId: "base-fuoco", documentId: "Opere.base", parent: host }, {
      queryIndex, invokeCommand, viewState: async () => null, setViewState: async () => {},
      onOpenDocument: () => {}, revision: () => "r1",
    });
    surface.buffer.setDoc("views:\n  - {name: Tabella, type: table}\n");
    return { host, notes, invokeCommand, release, mutating, done: () => { surface.destroy(); host.remove(); } };
  };
  const ready = (host: HTMLElement) => vi.waitFor(() => expect(host.querySelectorAll(".base-table tbody tr[data-doc]").length).toBe(2));
  // La casella di una nota e di una colonna (1: stato, 2: artista).
  const field = (host: HTMLElement, doc: string, column: number) => host.querySelector<HTMLInputElement>(`tr[data-doc="${doc}"] td[data-cell="${column}"] input`);
  const grid = (host: HTMLElement) => host.querySelector(".base-table-viewport");
  const type = (input: HTMLInputElement, text: string) => { input.value = text; input.dispatchEvent(new Event("input", { bubbles: true })); };
  const press = (target: Element, init: KeyboardEventInit): KeyboardEvent => {
    const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  };
  const CTRL_Z: KeyboardEventInit = { key: "z", ctrlKey: true };

  it("Invio scrive la cella e il fuoco va alla griglia: lì Ctrl+Z annulla la scrittura", async () => {
    const { host, notes, invokeCommand, done } = mount();
    try {
      await ready(host);
      const stato = field(host, "Opere/Nebbia.md", 1)!;
      stato.focus();
      type(stato, "Confermata");
      press(stato, { key: "Enter" });
      // Il campo che perde il fuoco con una modifica la manda come `change`.
      stato.dispatchEvent(new Event("change"));
      await vi.waitFor(() => expect(notes[0]!.stato).toBe("Confermata"));
      await vi.waitFor(() => expect(field(host, "Opere/Nebbia.md", 1)?.value).toBe("Confermata"));
      expect(document.activeElement).toBe(grid(host));
      expect(press(document.activeElement!, CTRL_Z).defaultPrevented).toBe(true);
      await vi.waitFor(() => expect(invokeCommand).toHaveBeenLastCalledWith("vault.undo"));
    } finally { done(); }
  });

  it("Tab sposta il fuoco sulla cella dopo, e lì Ctrl+Z è della Base finché non ci si scrive", async () => {
    const { host, notes, invokeCommand, done } = mount();
    try {
      await ready(host);
      const stato = field(host, "Opere/Nebbia.md", 1)!;
      stato.focus();
      type(stato, "Confermata");
      // Il Tab porta il fuoco sulla cella seguente; il campo lasciato manda la modifica.
      field(host, "Opere/Nebbia.md", 2)!.focus();
      stato.dispatchEvent(new Event("change"));
      await vi.waitFor(() => expect(notes[0]!.stato).toBe("Confermata"));
      await vi.waitFor(() => expect(field(host, "Opere/Nebbia.md", 1)?.value).toBe("Confermata"));
      const artista = field(host, "Opere/Nebbia.md", 2)!;
      expect(document.activeElement).toBe(artista);
      expect(press(artista, CTRL_Z).defaultPrevented).toBe(true);
      await vi.waitFor(() => expect(invokeCommand).toHaveBeenLastCalledWith("vault.undo"));
      // Una cella scritta ha il suo campo: Ctrl+Z disfa il testo, non la Base.
      invokeCommand.mockClear();
      type(artista, "Altro");
      expect(press(artista, CTRL_Z).defaultPrevented).toBe(false);
      expect(invokeCommand).not.toHaveBeenCalledWith("vault.undo");
    } finally { done(); }
  });

  it("una finestra che si ridisegna (lo scorrimento) non toglie il fuoco alla sua cella", async () => {
    const { host, done } = mount();
    try {
      await ready(host);
      field(host, "Opere/Campo.md", 2)!.focus();
      grid(host)!.dispatchEvent(new Event("scroll"));
      expect(document.activeElement).toBe(field(host, "Opere/Campo.md", 2));
    } finally { done(); }
  });

  it("Esc lascia la cella senza scriverla e porta il fuoco alla griglia, dove Ctrl+Z è della Base", async () => {
    const { host, notes, invokeCommand, done } = mount();
    try {
      await ready(host);
      const stato = field(host, "Opere/Nebbia.md", 1)!;
      stato.focus();
      type(stato, "Scartata");
      press(stato, { key: "Escape" });
      expect(document.activeElement).toBe(grid(host));
      expect(notes[0]!.stato).toBe("Arrivata");
      expect(press(document.activeElement!, CTRL_Z).defaultPrevented).toBe(true);
      await vi.waitFor(() => expect(invokeCommand).toHaveBeenLastCalledWith("vault.undo"));
    } finally { done(); }
  });

  it("la Base è focalizzabile: un clic sulle sue parti che non si fermano (la riga di stato) le dà il fuoco", async () => {
    // Il browser porta il fuoco al primo antenato focalizzabile del clic: la
    // Base ha `tabindex="-1"`, così un clic sulla scritta «Results» non lascia
    // il fuoco sul corpo della pagina (IMP-124, il resto). Il clic lo fa il
    // browser, che questa prova non simula: il punto è che la Base sia
    // focalizzabile.
    const { host, done } = mount();
    try {
      await ready(host);
      expect(host.querySelector(".base-surface")!.getAttribute("tabindex")).toBe("-1");
    } finally { done(); }
  });

  it("chiudendo la Base una scrittura in attesa parte: il timer non la butta", async () => {
    notified.length = 0;
    const { host, notes, invokeCommand, done } = mount();
    let closed = false;
    try {
      await ready(host);
      const stato = field(host, "Opere/Nebbia.md", 1)!;
      stato.focus();
      type(stato, "Confermata");
      // Il fuoco va alla cella seguente: la scrittura aspetta che il passaggio finisca.
      field(host, "Opere/Nebbia.md", 2)!.focus();
      stato.dispatchEvent(new Event("change"));
      // La Base si chiude prima che il timer scada.
      done();
      closed = true;
      await vi.waitFor(() => expect(notes[0]!.stato).toBe("Confermata"));
      expect(invokeCommand).toHaveBeenCalledWith("note.property.set", expect.objectContaining({ doc: "Opere/Nebbia.md", key: "stato" }));
      expect(notified.filter((each) => each.tone === "guasto")).toEqual([]);
    } finally { if (!closed) done(); }
  });

  it("una scrittura già in volo arriva all'host anche se la Base si chiude nel frattempo", async () => {
    notified.length = 0;
    const { host, notes, invokeCommand, release, mutating, done } = mount({ holdMutate: true });
    let closed = false;
    try {
      await ready(host);
      const stato = field(host, "Opere/Nebbia.md", 1)!;
      stato.focus();
      type(stato, "Confermata");
      field(host, "Opere/Nebbia.md", 2)!.focus();
      stato.dispatchEvent(new Event("change"));
      // La richiesta di mutazione è partita e aspetta il core.
      await mutating;
      done();
      closed = true;
      release();
      await vi.waitFor(() => expect(notes[0]!.stato).toBe("Confermata"));
      expect(invokeCommand).toHaveBeenCalledWith("note.property.set", expect.objectContaining({ doc: "Opere/Nebbia.md", key: "stato" }));
      expect(notified.filter((each) => each.tone === "guasto")).toEqual([]);
    } finally { if (!closed) done(); }
  });

  it("chiudendo la Base una cella scritta e non consegnata (senza Invio, Tab o clic) la scrive", async () => {
    const { host, notes, invokeCommand, done } = mount();
    let closed = false;
    try {
      await ready(host);
      const stato = field(host, "Opere/Nebbia.md", 1)!;
      stato.focus();
      type(stato, "Confermata");
      // Nessun `change`: il fuoco è ancora nella cella quando la Base si chiude.
      done();
      closed = true;
      await vi.waitFor(() => expect(notes[0]!.stato).toBe("Confermata"));
      expect(invokeCommand).toHaveBeenCalledWith("note.property.set", expect.objectContaining({ doc: "Opere/Nebbia.md", key: "stato" }));
    } finally { if (!closed) done(); }
  });

  it("un errore di scrittura dopo la chiusura della Base lo dice con un avviso", async () => {
    notified.length = 0;
    const { host, notes, done } = mount();
    let closed = false;
    try {
      await ready(host);
      // La nota è cambiata sotto la cella: la scrittura non passa (CAS del core).
      notes[0]!.stato = "Altrove";
      const stato = field(host, "Opere/Nebbia.md", 1)!;
      stato.focus();
      type(stato, "Confermata");
      field(host, "Opere/Nebbia.md", 2)!.focus();
      stato.dispatchEvent(new Event("change"));
      done();
      closed = true;
      await vi.waitFor(() => expect(notified.filter((each) => each.tone === "guasto")).toHaveLength(1));
      // L'avviso dice di quale nota è la modifica che non è passata.
      expect(notified.find((each) => each.tone === "guasto")!.message).toContain("Nebbia");
      expect(notes[0]!.stato).toBe("Altrove");
    } finally { if (!closed) done(); }
  });

  it("il filtro non offre `container.*` fra le proprietà; «Proprietà» la mostra ancora fra le nascoste", async () => {
    const { host, done } = mount({ columns: ["stato", "container.folder"], order: ["stato"] });
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>(".base-tool-filter")!.click();
      const pop = document.querySelector<HTMLElement>(".base-filter-popover")!;
      [...pop.querySelectorAll<HTMLButtonElement>("button")].find((each) => each.textContent === "Aggiungi una condizione")!.click();
      const options = [...pop.querySelectorAll<HTMLOptionElement>(".base-filter-subject option")].map((option) => option.value);
      expect(options).toContain("stato");
      expect(options).not.toContain("container.folder");
      host.querySelector<HTMLButtonElement>(".base-tool-columns")!.click();
      expect(document.querySelector('.base-columns-popover .base-column[data-column="container.folder"]')).not.toBeNull();
    } finally { done(); }
  });
});
