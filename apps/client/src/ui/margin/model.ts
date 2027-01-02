// Il modello puro del margine (barra destra): schede, gruppi e riquadri.
// Nessun accesso a DOM, IPC o stato di vista: lo salva e lo legge `render.ts`.
import { mediaKindOfId } from "../../editors/media/media-types";
import { cutText } from "../../rules/short-text";
import { formatKindOf } from "../format-kind";

export type MarginGroup =
  | "nota"
  | "pdf"
  | "svg"
  | "ex"
  | "canvas"
  | "docx"
  | "xlsx"
  | "img"
  | "vault";

export type BoxHeight = "fit" | "fill" | number;

export interface MarginBox {
  readonly view: string;
  readonly h: BoxHeight;
}

export interface MarginTab {
  readonly id: string;
  readonly group: MarginGroup;
  readonly name: string | null;
  readonly icon: string;
  readonly boxes: readonly MarginBox[];
}

export interface MarginLayout {
  readonly v: 1;
  readonly side: "file" | "vault";
  readonly vtab: string;
  readonly last: Readonly<Partial<Record<MarginGroup, string>>>;
  readonly seq: number;
  readonly tabs: readonly MarginTab[];
}

export interface MarginView {
  readonly id: string;
  readonly kind: "document" | "vault" | "surface";
  readonly group?: MarginGroup;
}

export const MARGIN_KEY = "margin.layout";
export const MARGIN_GROUPS: readonly MarginGroup[] = [
  "nota",
  "pdf",
  "svg",
  "ex",
  "canvas",
  "docx",
  "xlsx",
  "img",
  "vault",
];
export const BOX_MIN = 76;
export const BOX_MAX = 1600;
export const TAB_NAME_MAX = 20;
export const FILL_FALLBACK = 220;
export const ADD_MAX = 240;

export const TAB_ICONS: readonly string[] = [
  "outline",
  "note",
  "link",
  "branch",
  "task",
  "calendar",
  "tag",
  "properties",
  "comment",
  "search",
  "gauge",
  "bookmark",
  "pin",
  "clock",
  "book",
  "folder",
  "user",
  "flag",
  "eye",
  "pencil",
  "graph",
  "nodes",
  "cloud",
  "bell",
  "layers",
  "highlighter",
  "compare",
  "pdf",
  "type",
  "drop",
];

export const DEFAULT_TABS: readonly MarginTab[] = [
  {
    id: "n1",
    group: "nota",
    name: null,
    icon: "outline",
    boxes: [
      { view: "outline", h: "fit" },
      { view: "history", h: "fill" },
    ],
  },
  {
    id: "n2",
    group: "nota",
    name: null,
    icon: "link",
    boxes: [
      { view: "backlinks", h: "fill" },
      { view: "properties", h: "fit" },
    ],
  },
  {
    id: "n3",
    group: "nota",
    name: null,
    icon: "graph",
    boxes: [{ view: "graph.local", h: "fill" }],
  },
  {
    id: "p1",
    group: "pdf",
    name: null,
    icon: "outline",
    boxes: [{ view: "pdf.outline", h: "fill" }],
  },
  {
    id: "p2",
    group: "pdf",
    name: null,
    icon: "highlighter",
    boxes: [
      { view: "pdf.notes", h: "fill" },
      { view: "pdf.info", h: "fit" },
    ],
  },
  // Le schede di un'immagine, di un audio o di un video, come `i1` e `i2`
  // del simulatore: «Dettagli» del file e le note che lo mostrano.
  {
    id: "i1",
    group: "img",
    name: null,
    icon: "properties",
    boxes: [{ view: "media.info", h: "fill" }],
  },
  {
    id: "i2",
    group: "img",
    name: null,
    icon: "link",
    boxes: [{ view: "media.notes", h: "fill" }],
  },
  {
    // I Livelli hanno un'altezza loro, e non «quanto il contenuto» come nel
    // simulatore: il loro elenco si disegna a pezzi e vuole un'altezza finita
    // (un disegno può avere migliaia di oggetti). A filo c'è la Cronologia,
    // come nel simulatore: con due, i Livelli si stringevano sopra il Design.
    id: "s1",
    group: "svg",
    name: null,
    icon: "layers",
    boxes: [
      { view: "draw.layers", h: ADD_MAX },
      { view: "draw.design", h: "fit" },
      { view: "draw.resources", h: "fit" },
      { view: "draw.history", h: "fill" },
    ],
  },
  {
    id: "s2",
    group: "svg",
    name: null,
    icon: "eye",
    boxes: [{ view: "draw.accessibility", h: "fit" }],
  },
  {
    id: "x1",
    group: "docx",
    name: null,
    icon: "o-review",
    boxes: [
      { view: "rich.side.revisions", h: "fit" },
      { view: "rich.side.comments", h: "fill" },
    ],
  },
  {
    id: "x2",
    group: "docx",
    name: null,
    icon: "properties",
    boxes: [{ view: "rich.side.properties", h: "fit" }],
  },
  {
    // La scheda dei disegni di Excalidraw, come `e1` del simulatore (`vault.js:151`).
    id: "e1",
    group: "ex",
    name: null,
    icon: "layers",
    boxes: [
      { view: "ex.layers", h: "fit" },
      { view: "ex.design", h: "fit" },
      { view: "ex.history", h: "fill" },
    ],
  },
  {
    id: "c1",
    group: "xlsx",
    name: null,
    icon: "f-xlsx",
    boxes: [
      { view: "grid.side.cell", h: "fit" },
      { view: "grid.side.comments", h: "fill" },
    ],
  },
  {
    id: "c2",
    group: "xlsx",
    name: null,
    icon: "properties",
    boxes: [{ view: "grid.side.properties", h: "fit" }],
  },
  {
    id: "l1",
    group: "canvas",
    name: null,
    icon: "grid",
    boxes: [{ view: "canvas.cards", h: "fill" }],
  },
  {
    id: "v1",
    group: "vault",
    name: null,
    icon: "calendar",
    boxes: [
      { view: "calendar", h: "fit" },
      { view: "tasks", h: "fill" },
    ],
  },
  {
    id: "v2",
    group: "vault",
    name: null,
    icon: "tag",
    boxes: [
      { view: "tags", h: "fill" },
      { view: "queries", h: "fit" },
    ],
  },
];

const GROUP_SET: ReadonlySet<string> = new Set(MARGIN_GROUPS);

function isGroup(value: unknown): value is MarginGroup {
  return typeof value === "string" && GROUP_SET.has(value);
}

function clampHeight(n: number): number {
  return Math.max(BOX_MIN, Math.min(BOX_MAX, Math.round(n)));
}

function trimName(raw: string | null): string | null {
  if (raw === null) return null;
  const trimmed = cutText(raw.trim(), TAB_NAME_MAX);
  return trimmed.length > 0 ? trimmed : null;
}

function cloneTab(tab: MarginTab): MarginTab {
  return {
    ...tab,
    boxes: tab.boxes.map((b) => ({ ...b })),
  };
}

export function marginGroup(path: string): MarginGroup | null {
  const lower = path.toLowerCase();
  if (lower.endsWith(".excalidraw") || lower.endsWith(".excalidraw.md")) return "ex";
  if (lower.endsWith(".md")) return "nota";
  if (lower.endsWith(".svg")) return "svg";
  if (lower.endsWith(".canvas")) return "canvas";
  // I documenti e i fogli seguono la stessa tabella che dà l'etichetta al
  // percorso: un `.odt`, un `.rtf` o un `.xlsm` hanno le schede del loro
  // editor come un `.docx` o un `.xlsx`, non «Nessun file a fuoco».
  const kind = formatKindOf(path);
  if (kind === "word" || kind === "odt") return "docx";
  if (kind === "sheet") return "xlsx";
  const media = mediaKindOfId(path);
  if (media === "pdf") return "pdf";
  if (media === "image" || media === "video" || media === "audio") return "img";
  return null;
}

export function allowedIn(view: MarginView, group: MarginGroup): boolean {
  if (view.kind === "vault") return group === "vault";
  if (view.kind === "document") return group !== "vault";
  return view.group !== undefined && view.group === group;
}

export function defaultLayout(): MarginLayout {
  return {
    v: 1,
    side: "file",
    vtab: "v1",
    last: { nota: "n1", svg: "s1", docx: "x1", ex: "e1", xlsx: "c1", canvas: "l1", img: "i1" },
    seq: 0,
    tabs: DEFAULT_TABS.map(cloneTab),
  };
}

export function withSeededGroups(layout: MarginLayout): MarginLayout {
  const present = new Set<MarginGroup>(layout.tabs.map((t) => t.group));
  const usedIds = new Set<string>(layout.tabs.map((t) => t.id));
  const added: MarginTab[] = [];
  const nextLast: Partial<Record<MarginGroup, string>> = { ...layout.last };
  let nextVtab = layout.vtab;

  for (const group of MARGIN_GROUPS) {
    if (present.has(group)) continue;
    const defaults = DEFAULT_TABS.filter((t) => t.group === group && !usedIds.has(t.id));
    if (defaults.length === 0) continue;
    for (const tab of defaults) {
      added.push(cloneTab(tab));
      usedIds.add(tab.id);
    }
    if (group === "vault") {
      if (!layout.tabs.some((t) => t.id === nextVtab && t.group === "vault")) {
        nextVtab = defaults[0]!.id;
      }
    } else if (!nextLast[group]) {
      nextLast[group] = defaults[0]!.id;
    }
  }

  if (added.length === 0) return layout;
  return {
    ...layout,
    vtab: nextVtab,
    last: nextLast,
    tabs: [...layout.tabs, ...added],
  };
}

export function parseLayout(raw: unknown): MarginLayout {
  if (!raw || typeof raw !== "object") return defaultLayout();
  const obj = raw as Record<string, unknown>;
  if (obj.v !== 1) return defaultLayout();
  if (obj.side !== "file" && obj.side !== "vault") return defaultLayout();
  if (typeof obj.vtab !== "string") return defaultLayout();
  if (typeof obj.seq !== "number" || !Number.isFinite(obj.seq) || obj.seq < 0) {
    return defaultLayout();
  }
  if (!Array.isArray(obj.tabs)) return defaultLayout();

  const seenIds = new Set<string>();
  const tabs: MarginTab[] = [];

  for (const rawTab of obj.tabs) {
    if (!rawTab || typeof rawTab !== "object") return defaultLayout();
    const t = rawTab as Record<string, unknown>;
    if (typeof t.id !== "string" || t.id.length === 0 || seenIds.has(t.id)) {
      return defaultLayout();
    }
    if (!isGroup(t.group)) return defaultLayout();
    if (t.name !== null && typeof t.name !== "string") return defaultLayout();
    if (typeof t.icon !== "string" || t.icon.length === 0) return defaultLayout();
    if (!Array.isArray(t.boxes)) return defaultLayout();

    seenIds.add(t.id);
    const seenViews = new Set<string>();
    const boxes: MarginBox[] = [];
    let hasFill = false;

    for (const rawBox of t.boxes) {
      if (!rawBox || typeof rawBox !== "object") return defaultLayout();
      const b = rawBox as Record<string, unknown>;
      if (typeof b.view !== "string" || b.view.length === 0) return defaultLayout();
      let h: BoxHeight;
      if (b.h === "fit") {
        h = "fit";
      } else if (b.h === "fill") {
        if (hasFill) {
          h = FILL_FALLBACK;
        } else {
          h = "fill";
          hasFill = true;
        }
      } else if (typeof b.h === "number" && Number.isFinite(b.h)) {
        h = clampHeight(b.h);
      } else {
        return defaultLayout();
      }
      if (seenViews.has(b.view)) continue;
      seenViews.add(b.view);
      boxes.push({ view: b.view, h });
    }

    tabs.push({
      id: t.id,
      group: t.group,
      name: trimName(t.name),
      icon: t.icon,
      boxes,
    });
  }

  const last: Partial<Record<MarginGroup, string>> = {};
  if (obj.last && typeof obj.last === "object") {
    for (const [k, v] of Object.entries(obj.last as Record<string, unknown>)) {
      if (isGroup(k) && k !== "vault" && typeof v === "string") {
        last[k] = v;
      }
    }
  }

  return withSeededGroups({
    v: 1,
    side: obj.side,
    vtab: obj.vtab,
    last,
    seq: Math.floor(obj.seq),
    tabs,
  });
}

export function fromInspectorTab(
  layout: MarginLayout,
  viewId: string | null,
  views: readonly MarginView[],
): MarginLayout {
  if (!viewId) return layout;
  const view = views.find((v) => v.id === viewId);
  if (!view) return layout;
  const targetGroup: MarginGroup | undefined =
    view.kind === "vault" ? "vault" : view.kind === "document" ? "nota" : view.group;
  if (!targetGroup) return layout;
  const tab = layout.tabs.find(
    (t) => t.group === targetGroup && t.boxes.some((b) => b.view === viewId),
  );
  if (!tab) return layout;
  if (targetGroup === "vault") {
    return { ...layout, side: "vault", vtab: tab.id };
  }
  return {
    ...layout,
    last: { ...layout.last, [targetGroup]: tab.id },
  };
}

/// La scheda ricordata di un gruppo: quella che si vede, o che si vedrà passandoci.
export function groupTab(layout: MarginLayout, group: MarginGroup): MarginTab | null {
  const preferredId = group === "vault" ? layout.vtab : layout.last[group];
  if (preferredId) {
    const found = layout.tabs.find((t) => t.id === preferredId && t.group === group);
    if (found) return found;
  }
  return layout.tabs.find((t) => t.group === group) ?? null;
}

export function currentTab(
  layout: MarginLayout,
  fileGroup: MarginGroup | null,
): MarginTab | null {
  if (layout.side === "vault") return groupTab(layout, "vault");
  if (!fileGroup) return null;
  return groupTab(layout, fileGroup);
}

export function shownBoxes(
  tab: MarginTab,
  available: ReadonlySet<string>,
): readonly MarginBox[] {
  return tab.boxes.filter((b) => available.has(b.view));
}

export function picked(layout: MarginLayout, tabId: string): MarginLayout {
  const tab = layout.tabs.find((t) => t.id === tabId);
  if (!tab) return layout;
  if (tab.group === "vault") {
    return { ...layout, side: "vault", vtab: tab.id };
  }
  return {
    ...layout,
    side: "file",
    last: { ...layout.last, [tab.group]: tab.id },
  };
}

function replaceTab(
  layout: MarginLayout,
  tabId: string,
  fn: (tab: MarginTab) => MarginTab | null,
): MarginLayout {
  const idx = layout.tabs.findIndex((t) => t.id === tabId);
  if (idx < 0) return layout;
  const current = layout.tabs[idx]!;
  const updated = fn(current);
  if (!updated || updated === current) return layout;
  const tabs = layout.tabs.slice();
  tabs[idx] = updated;
  return { ...layout, tabs };
}

export function withBox(
  layout: MarginLayout,
  tabId: string,
  view: MarginView,
  h: BoxHeight,
): MarginLayout {
  return replaceTab(layout, tabId, (tab) => {
    if (!allowedIn(view, tab.group)) return null;
    if (tab.boxes.some((b) => b.view === view.id)) return null;
    let nextH: BoxHeight =
      typeof h === "number" ? clampHeight(h) : h;
    if (nextH === "fill" && tab.boxes.some((b) => b.h === "fill")) {
      nextH = FILL_FALLBACK;
    }
    return { ...tab, boxes: [...tab.boxes, { view: view.id, h: nextH }] };
  });
}

export function withoutBox(
  layout: MarginLayout,
  tabId: string,
  viewId: string,
): MarginLayout {
  return replaceTab(layout, tabId, (tab) => {
    if (!tab.boxes.some((b) => b.view === viewId)) return null;
    return { ...tab, boxes: tab.boxes.filter((b) => b.view !== viewId) };
  });
}

/** Porta il riquadro al posto `to` della sua scheda. Con `available` i posti
 * sono quelli che si vedono: un riquadro la cui view manca resta nella
 * disposizione, e non conta come un posto. */
export function movedBox(
  layout: MarginLayout,
  tabId: string,
  viewId: string,
  to: number,
  available?: ReadonlySet<string>,
): MarginLayout {
  return replaceTab(layout, tabId, (tab) => {
    const shown = available ? shownBoxes(tab, available) : tab.boxes;
    const from = shown.findIndex((b) => b.view === viewId);
    if (from < 0) return null;
    const item = shown[from]!;
    const others = shown.filter((b) => b !== item);
    const clamped = Math.max(0, Math.min(others.length, to));
    if (clamped === from) return null;
    const boxes = tab.boxes.filter((b) => b !== item);
    const at = clamped === 0 ? boxes.indexOf(others[0]!) : boxes.indexOf(others[clamped - 1]!) + 1;
    boxes.splice(at, 0, item);
    return { ...tab, boxes };
  });
}

export function boxToTab(
  layout: MarginLayout,
  fromTabId: string,
  viewId: string,
  toTabId: string,
): MarginLayout {
  if (fromTabId === toTabId) return layout;
  const fromIdx = layout.tabs.findIndex((t) => t.id === fromTabId);
  const toIdx = layout.tabs.findIndex((t) => t.id === toTabId);
  if (fromIdx < 0 || toIdx < 0) return layout;
  const fromTab = layout.tabs[fromIdx]!;
  const toTab = layout.tabs[toIdx]!;
  if (fromTab.group !== toTab.group) return layout;
  const box = fromTab.boxes.find((b) => b.view === viewId);
  if (!box) return layout;
  if (toTab.boxes.some((b) => b.view === viewId)) return layout;

  const arrivedH: BoxHeight =
    box.h === "fill" && toTab.boxes.some((b) => b.h === "fill")
      ? FILL_FALLBACK
      : box.h;

  const tabs = layout.tabs.slice();
  tabs[fromIdx] = {
    ...fromTab,
    boxes: fromTab.boxes.filter((b) => b.view !== viewId),
  };
  tabs[toIdx] = {
    ...toTab,
    boxes: [...toTab.boxes, { view: box.view, h: arrivedH }],
  };
  return { ...layout, tabs };
}

export function withHeight(
  layout: MarginLayout,
  tabId: string,
  viewId: string,
  h: BoxHeight,
  measured: ReadonlyMap<string, number>,
): MarginLayout {
  return replaceTab(layout, tabId, (tab) => {
    const idx = tab.boxes.findIndex((b) => b.view === viewId);
    if (idx < 0) return null;
    const nextH: BoxHeight = typeof h === "number" ? clampHeight(h) : h;
    const boxes = tab.boxes.map((b) => {
      if (b.view === viewId) return { ...b, h: nextH };
      if (nextH === "fill" && b.h === "fill") {
        const px = measured.get(b.view) ?? FILL_FALLBACK;
        return { ...b, h: clampHeight(px) };
      }
      return b;
    });
    return { ...tab, boxes };
  });
}

export function withTab(
  layout: MarginLayout,
  group: MarginGroup,
  name: string,
  icon: string,
  id = `m${layout.seq + 1}`,
): { readonly layout: MarginLayout; readonly id: string } {
  const seq = layout.seq + 1;
  const tab: MarginTab = {
    id,
    group,
    name: trimName(name),
    icon,
    boxes: [],
  };
  const next: MarginLayout = {
    ...layout,
    seq,
    tabs: [...layout.tabs, tab],
  };
  return { layout: next, id };
}

export function renamedTab(
  layout: MarginLayout,
  tabId: string,
  name: string | null,
): MarginLayout {
  return replaceTab(layout, tabId, (tab) => ({ ...tab, name: trimName(name) }));
}

export function withIcon(
  layout: MarginLayout,
  tabId: string,
  icon: string,
): MarginLayout {
  return replaceTab(layout, tabId, (tab) => ({ ...tab, icon }));
}

export function withoutTab(layout: MarginLayout, tabId: string): MarginLayout {
  const tab = layout.tabs.find((t) => t.id === tabId);
  if (!tab) return layout;
  const siblings = layout.tabs.filter((t) => t.group === tab.group);
  if (siblings.length < 2) return layout;

  const tabs = layout.tabs.filter((t) => t.id !== tabId);
  const firstRemaining = tabs.find((t) => t.group === tab.group)!;
  if (tab.group === "vault") {
    return {
      ...layout,
      vtab: layout.vtab === tabId ? firstRemaining.id : layout.vtab,
      tabs,
    };
  }
  const last = { ...layout.last };
  if (last[tab.group] === tabId) {
    last[tab.group] = firstRemaining.id;
  }
  return { ...layout, last, tabs };
}

export function movedTab(
  layout: MarginLayout,
  tabId: string,
  to: number,
): MarginLayout {
  const tab = layout.tabs.find((t) => t.id === tabId);
  if (!tab) return layout;
  const groupIndices: number[] = [];
  for (let i = 0; i < layout.tabs.length; i++) {
    if (layout.tabs[i]!.group === tab.group) groupIndices.push(i);
  }
  const groupTabs = groupIndices.map((i) => layout.tabs[i]!);
  const from = groupTabs.findIndex((t) => t.id === tabId);
  if (from < 0) return layout;
  const reordered = groupTabs.slice();
  const [moved] = reordered.splice(from, 1);
  const clamped = Math.max(0, Math.min(reordered.length, to));
  reordered.splice(clamped, 0, moved!);
  if (reordered.every((t, i) => t === groupTabs[i])) return layout;

  const tabs = layout.tabs.slice();
  for (let i = 0; i < groupIndices.length; i++) {
    tabs[groupIndices[i]!] = reordered[i]!;
  }
  return { ...layout, tabs };
}
