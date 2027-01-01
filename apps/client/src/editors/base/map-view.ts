// La vista Mappa di una Base: il planisfero coi segnaposto, e le tessere se la
// macchina le ammette e chi guarda le attiva. Chi la monta la tiene fra un
// disegno e l'altro: le note cambiano con `place`, il resto rimane com'è.
import { api } from "../../host/ipc";
import { settings } from "../../host/query";
import { errorText, isErrorKind } from "../../host/errors";
import { t } from "../../i18n/strings";
import { MAP_TILE_HOSTS_KEY, allowedBaseTileUrl, baseTileUrl, cellText, type BasePlan, type BaseRow } from "./data";

const SVG = "http://www.w3.org/2000/svg";

/// Le tessere della vista Mappa. Le scarica l'host (`map_tile`), soltanto da
/// un host che `map.tile-hosts` ammette su questa macchina: il file `.base`
/// non può darlo.
export interface BaseMapTiles {
  /// Gli host ammessi (`map.tile-hosts`): servono a non chiedere ciò che
  /// l'host rifiuterebbe e a dire perché; l'autorità resta l'host.
  hosts(): Promise<readonly string[]>;
  /// I byte di una tessera, già controllati dall'host.
  tile(url: string, kind: "raster" | "vector"): Promise<ArrayBuffer>;
  /// Apre le Impostazioni sulla riga `key`.
  readonly openSettings?: (key: string) => void;
}

/// Il raggio di un segnaposto, nelle misure del disegno.
const MARKER_RADIUS = 5;

/// Se la riga ha le coordinate della vista, e quindi un segnaposto.
export function placed(row: BaseRow, config: NonNullable<BasePlan["map"]>): { lat: number; lon: number } | null {
  const lat = row.values[config.lat_key], lon = row.values[config.lon_key];
  if (lat?.kind !== "number" || lon?.kind !== "number" || !Number.isFinite(lat.value) || !Number.isFinite(lon.value)) return null;
  return Math.abs(lat.value) > 90 || Math.abs(lon.value) > 180 ? null : { lat: lat.value, lon: lon.value };
}

/// Quante tessere una vista chiede insieme.
const TILES_PER_VIEW = 2;

/// Il tipo con cui una tessera diventa un blob. L'host ha già controllato tipo
/// dichiarato e primi byte: qui si sceglie soltanto l'etichetta.
function tileMime(kind: "raster" | "vector", bytes: ArrayBuffer): string {
  if (kind === "vector") return "image/svg+xml";
  const head = new Uint8Array(bytes, 0, Math.min(4, bytes.byteLength));
  if (head[0] === 0x89 && head[1] === 0x50) return "image/png";
  if (head[0] === 0xff && head[1] === 0xd8) return "image/jpeg";
  return "image/webp";
}

/// Le tessere della Mappa nell'app: gli host dalla riga di macchina
/// `map.tile-hosts`, i byte dal comando `map_tile` dell'host.
export function appMapTiles(openSettings?: (key: string) => void): BaseMapTiles {
  return {
    hosts: async () => {
      const value = (await settings()).find((entry) => entry.spec.key === MAP_TILE_HOSTS_KEY)?.value;
      return Array.isArray(value) ? value.filter((host): host is string => typeof host === "string") : [];
    },
    tile: (url, kind) => api.mapTile(url, kind),
    ...(openSettings ? { openSettings } : {}),
  };
}

function button(text: string, action: () => void): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = text;
  element.addEventListener("click", action);
  return element;
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string>): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

export interface MapView {
  readonly wrapper: HTMLElement;
  /// I segnaposto di queste note, al posto di quelli di prima.
  readonly place: (page: readonly BaseRow[]) => void;
  /// Lascia le tessere, quelle chieste e quelle dipinte.
  readonly release: () => void;
}

export function createMapView(options: {
  readonly config: NonNullable<BasePlan["map"]>;
  readonly tileHosts: readonly string[];
  readonly tileSource: BaseMapTiles | undefined;
  readonly open: (doc: string) => void;
}): MapView {
  const { config, tileHosts, open } = options;
  const wrapper = document.createElement("div");
  wrapper.className = "base-map";
  wrapper.dataset.provider = "offline";
  // Un'applicazione, non un'immagine: tiene i suoi tasti (frecce, + e -) e
  // contiene i segnaposto, che sono pulsanti raggiungibili col Tab.
  const atlas = svg("svg", { viewBox: "0 0 720 360", role: "application", "aria-label": t("base.map.label"), tabindex: "0" });
  atlas.classList.add("base-map-atlas");
  const world = svg("g", {});
  const tiles = svg("g", { class: "base-map-tiles" });
  const grid = svg("g", { class: "base-map-grid" });
  const mercatorY = (lat: number) => {
    const phi = Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI / 180;
    return (1 - Math.asinh(Math.tan(phi)) / Math.PI) * 180;
  };
  world.append(tiles);
  for (let lon = -150; lon <= 150; lon += 30) grid.append(svg("line", { x1: String((lon + 180) * 2), x2: String((lon + 180) * 2), y1: "0", y2: "360", stroke: "currentColor", opacity: ".25" }));
  for (let lat = -60; lat <= 60; lat += 30) grid.append(svg("line", { x1: "0", x2: "720", y1: String(mercatorY(lat)), y2: String(mercatorY(lat)), stroke: "currentColor", opacity: ".25" }));
  const markers = svg("g", {});
  let zoom = 1, x = 0, y = 0;
  world.append(grid, markers);
  const place = (page: readonly BaseRow[]): void => markers.replaceChildren(...page.flatMap((row) => {
    const at = placed(row, config);
    if (!at) return [];
    const name = config.label_key ? cellText(row.values[config.label_key]) || row.doc : row.doc;
    const marker = svg("circle", { cx: String((at.lon + 180) * 2), cy: String(mercatorY(at.lat)), r: String(MARKER_RADIUS / zoom), class: "base-map-marker", "data-doc": row.doc, role: "button", tabindex: "0", "aria-label": name });
    // Nello stile, non nell'attributo: lì vincerebbe il colore del tema.
    const color = config.color_key ? row.values[config.color_key] : undefined;
    if (color?.kind === "text" && /^#[0-9a-fA-F]{3,8}$/.test(color.value)) marker.style.setProperty("fill", color.value);
    marker.append(svg("title", {}));
    marker.querySelector("title")!.textContent = name;
    marker.addEventListener("click", () => open(row.doc));
    // Invio e Spazio sono il clic del pulsante, come per un `button`: uno solo.
    marker.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); marker.dispatchEvent(new MouseEvent("click", { bubbles: true })); } });
    return [marker];
  }));
  atlas.append(world);
  // Il centro della vista resta sul mondo: la mappa non si perde trascinandola.
  const update = () => {
    x = Math.max(360 - 720 * zoom, Math.min(360, x));
    y = Math.max(180 - 360 * zoom, Math.min(180, y));
    world.setAttribute("transform", `translate(${x} ${y}) scale(${zoom})`);
  };
  // Segnaposto e griglia hanno la stessa misura a ogni ingrandimento: se
  // crescessero con la mappa, due note vicine non si separerebbero mai.
  const resize = () => {
    world.style.setProperty("--map-zoom", String(zoom));
    grid.setAttribute("stroke-width", String(1 / zoom));
    for (const marker of markers.children) marker.setAttribute("r", String(MARKER_RADIUS / zoom));
  };
  const provider = config.provider;
  const tileSource = options.tileSource;
  const template = provider?.url_template;
  const kind = provider && provider.kind !== "offline" ? provider.kind : null;
  // Il sito del modello, se la Base chiede la rete con un indirizzo che
  // l'host accetterebbe; poi se questa macchina lo ammette.
  const site = provider?.network && kind && template && tileSource ? baseTileUrl(template, kind, 1, 0, 0)?.hostname ?? null : null;
  const tileUrlAt = (level: number, col: number, row: number): string | null =>
    kind && template ? allowedBaseTileUrl(template, kind, tileHosts, level, col, row) : null;
  const firstTile = site ? tileUrlAt(1, 0, 0) : null;
  const attribution = document.createElement("p");
  attribution.className = "base-map-attribution";
  let tileRequest: AbortController | null = null;
  const tileUrls = new Set<string>();
  // Il livello delle tessere chieste o dipinte; 0 senza tessere.
  let tileLevel = 0;
  const releaseTiles = () => {
    tileLevel = 0;
    tileRequest?.abort();
    tileRequest = null;
    for (const url of tileUrls) URL.revokeObjectURL(url);
    tileUrls.clear();
    tiles.replaceChildren();
  };
  const providerName = (): string => provider?.attribution ?? site ?? "";
  // Tessere non ammesse su questa macchina: lo si dice, col rimando alla
  // riga delle Impostazioni che le ammette.
  const showNotAllowed = (name: string) => {
    wrapper.dataset.provider = "offline";
    wrapper.querySelector(".base-map-enable")?.remove();
    attribution.replaceChildren(t("base.map.tiles_not_allowed", { site: name }));
    const openSettings = tileSource?.openSettings;
    if (openSettings) {
      const link = button(t("base.map.open_settings"), () => openSettings(MAP_TILE_HOSTS_KEY));
      link.className = "link-button base-map-settings";
      attribution.append(" ", link);
    }
  };
  const paintTiles = async () => {
    if (!tileSource || !kind || !firstTile || wrapper.dataset.provider === "offline") return;
    // Un livello copre tutto il mondo: finché non cambia, le sue tessere restano.
    const level = Math.min(3, Math.floor(Math.log2(zoom)) + 1), count = 2 ** level;
    if (level === tileLevel) return;
    releaseTiles();
    tileLevel = level;
    const request = new AbortController();
    tileRequest = request;
    const cells: { col: number; row: number }[] = [];
    for (let col = 0; col < count; col++) for (let row = 0; row < count; row++) cells.push({ col, row });
    const images: (SVGElement | undefined)[] = [];
    let next = 0;
    // Le tessere le scarica l'host (`map_tile`), che fa rispettare host
    // ammessi, redirect, peso e tipo; qui al più TILES_PER_VIEW insieme.
    const worker = async (): Promise<void> => {
      while (next < cells.length && !request.signal.aborted) {
        const index = next++;
        const { col, row } = cells[index]!;
        const url = tileUrlAt(level, col, row);
        if (!url) throw { kind: "permission_denied", message: "" };
        const bytes = await tileSource.tile(url, kind);
        if (request.signal.aborted || !wrapper.isConnected) return;
        const blobUrl = URL.createObjectURL(new Blob([bytes], { type: tileMime(kind, bytes) }));
        tileUrls.add(blobUrl);
        images[index] = svg("image", { x: String(col * 720 / count), y: String(row * 360 / count), width: String(720 / count), height: String(360 / count), preserveAspectRatio: "none", href: blobUrl });
      }
    };
    try {
      await Promise.all(Array.from({ length: TILES_PER_VIEW }, worker));
      if (request.signal.aborted || !wrapper.isConnected) return;
      tiles.replaceChildren(...images.filter((image): image is SVGElement => image !== undefined));
      attribution.textContent = providerName();
    } catch (reason) {
      if (request.signal.aborted) return;
      request.abort();
      releaseTiles();
      if (isErrorKind(reason, "permission_denied")) { showNotAllowed(site ?? ""); return; }
      wrapper.dataset.provider = "offline";
      attribution.textContent = t("base.map.tiles_failed", { reason: errorText(reason) });
      // Il consenso resta: un altro clic riprova.
      const retry = wrapper.querySelector<HTMLButtonElement>(".base-map-enable");
      if (retry) retry.hidden = false;
    }
  };
  // Il punto `at` (del disegno; il centro, coi pulsanti e i tasti) resta fermo.
  const zoomBy = (factor: number, at = { x: 360, y: 180 }) => {
    const next = Math.max(1, Math.min(8, zoom * factor)), by = next / zoom;
    x = at.x - (at.x - x) * by;
    y = at.y - (at.y - y) * by;
    zoom = next;
    resize();
    update();
    if (wrapper.dataset.provider !== "offline") void paintTiles();
  };
  let drag: { pointer: number; x: number; y: number } | null = null;
  atlas.addEventListener("pointerdown", (event) => { if (event.button !== 0 || drag || (event.target as Element).closest(".base-map-marker")) return; drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY }; atlas.setPointerCapture(event.pointerId); });
  atlas.addEventListener("pointermove", (event) => { if (!drag || event.pointerId !== drag.pointer) return; const bounds = atlas.getBoundingClientRect(); x += (event.clientX - drag.x) * 720 / bounds.width; y += (event.clientY - drag.y) * 360 / bounds.height; drag = { pointer: drag.pointer, x: event.clientX, y: event.clientY }; update(); });
  atlas.addEventListener("pointerup", (event) => { if (event.pointerId === drag?.pointer) drag = null; });
  atlas.addEventListener("lostpointercapture", (event) => { if (event.pointerId === drag?.pointer) drag = null; });
  atlas.addEventListener("wheel", (event) => {
    event.preventDefault();
    // Una rotella mossa solo di lato non ingrandisce e non riduce.
    if (event.deltaY === 0) return;
    const bounds = atlas.getBoundingClientRect();
    zoomBy(event.deltaY < 0 ? 1.2 : 1 / 1.2, { x: (event.clientX - bounds.left) * 720 / bounds.width, y: (event.clientY - bounds.top) * 360 / bounds.height });
  }, { passive: false });
  atlas.addEventListener("keydown", (event) => {
    // Con Ctrl, Cmd o Alt sono scorciatoie dell'app, non della mappa.
    if (event.target !== atlas || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "+" || event.key === "=") zoomBy(1.2);
    else if (event.key === "-") zoomBy(1 / 1.2);
    else if (event.key === "ArrowLeft") x += 25;
    else if (event.key === "ArrowRight") x -= 25;
    else if (event.key === "ArrowUp") y += 25;
    else if (event.key === "ArrowDown") y -= 25;
    else return;
    event.preventDefault(); update();
  });
  if (firstTile && kind) {
    // Il sito è ammesso: il pulsante è il consenso per questa vista.
    attribution.textContent = t("base.map.offline", { provider: providerName() });
    const enable = button(t("base.map.enable"), () => {
      enable.hidden = true;
      atlas.focus();
      wrapper.dataset.provider = kind;
      attribution.textContent = t("base.map.tiles_loading", { provider: providerName() });
      void paintTiles();
    });
    enable.classList.add("base-map-enable");
    wrapper.append(enable);
  } else if (site) {
    showNotAllowed(site);
  } else {
    attribution.textContent = kind ? t("base.map.tiles_denied") : t("base.map.offline_only");
  }
  const zoomIn = button("+", () => zoomBy(1.2));
  zoomIn.setAttribute("aria-label", t("base.map.zoom_in"));
  const zoomOut = button("−", () => zoomBy(1 / 1.2));
  zoomOut.setAttribute("aria-label", t("base.map.zoom_out"));
  wrapper.append(zoomIn, zoomOut, atlas, attribution);
  return { wrapper, place, release: releaseTiles };
}
