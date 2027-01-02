// I tre riquadri del foglio nella barra destra («Cella», «Commenti»,
// «Proprietà del file»), come `xlsx-side.js` del simulatore. Leggono il
// provider con le letture del catalogo (`fub.cellSide`, `fub.comments`,
// `fub.bookFacts`) soltanto mentre si vedono: un riquadro montato in una
// scheda nascosta segna che è vecchio e si rilegge una volta quando torna a
// vista. Dopo un cambio della cartella, della selezione o del foglio aspettano
// la quiete (`QUIET_MS`, `FACTS_QUIET_MS`), così trascinare una selezione non
// legge niente; ognuno ha una lettura sola in volo, e una risposta vecchia non
// scrive mai sopra una nuova.

import type { SurfacePanel, SurfacePanels } from "../../core/registry";
import type { GridEngine } from "../engine";
import { formulaReferences } from "../../text/profiles/formula";
import { columnLabel } from "../model";
import { perche } from "../motivi";
import { ensureOfficeIcons } from "../../../kit/office-bar/icons";
import { icon, registerIcon } from "../../../ui/icons";
import { notify } from "../../../ui/notify";
import { relativeTime } from "../../../ui/when";
import { resolvedLanguage, t } from "../../../i18n/strings";
import { renderCellPanel, type CellSideData, type CellTraceLink, type CellValueKind } from "./cella";
import { renderCommentsPanel, type GridCommentItem } from "./commenti";
import { renderPropertiesPanel } from "./proprieta";
import { gridSideText } from "./strings";

/// Gli id dei riquadri: le linguette del margine li nominano (`ui/margin/model.ts`).
export const GRID_SIDE_CELL = "grid.side.cell";
export const GRID_SIDE_COMMENTS = "grid.side.comments";
export const GRID_SIDE_PROPERTIES = "grid.side.properties";

/// La quiete prima di rileggere la cella o i commenti, come le somme del piede.
const QUIET_MS = 200;
/// Le proprietà contano le celle di tutta la cartella: aspettano di più.
const FACTS_QUIET_MS = 500;

/// Le icone del simulatore che la shell non ha ancora.
const ICONS: Record<string, readonly string[]> = {
  "f-xlsx": [
    "M13 3.75H8.5a3 3 0 0 0-3 3v10.5a3 3 0 0 0 3 3h7a3 3 0 0 0 3-3V9.25",
    "M13 3.75v3.5a2 2 0 0 0 2 2h3.5",
    "M5.5 12.25h13M5.5 16.25h13M10.5 12.25v8",
  ],
  comment: ["M14 5H7.5a3 3 0 0 0-3 3v6a3 3 0 0 0 3 3h.75v3.25L12.5 17h4a3 3 0 0 0 3-3v-3.5"],
};

/// Le icone dei riquadri, una volta sola; la prova dei nomi dei temi le monta.
export function ensureGridSideIcons(): void {
  ensureOfficeIcons();
  for (const [name, paths] of Object.entries(ICONS)) if (icon(name) === "") registerIcon(name, paths);
}

type Json = Record<string, unknown>;

function parse(text: string | null): Json | null {
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" ? (value as Json) : null;
  } catch {
    return null;
  }
}

const str = (value: unknown): string => (typeof value === "string" ? value : "");
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const list = (value: unknown): readonly Json[] =>
  Array.isArray(value) ? value.filter((item): item is Json => !!item && typeof item === "object") : [];

const FORMAT_KEYS = {
  general: "formatGeneral",
  number: "formatNumber",
  currency: "formatCurrency",
  percent: "formatPercent",
  date: "formatDate",
  time: "formatTime",
  text: "formatText",
  custom: "formatCustom",
} as const;

const VALUE_KINDS: readonly CellValueKind[] = ["empty", "text", "number", "date", "bool", "checkbox", "error"];

/// Quando, per chi legge: «2 ore fa»; vuoto se il file non lo dice.
export function whenText(iso: unknown, now = Date.now()): string {
  const at = typeof iso === "string" ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(at) ? relativeTime(at, now) : "";
}

/// Il nome dell'intervallo come lo dice il simulatore: «Tutto il foglio»,
/// «Colonna B», «Righe 3–7» o l'intervallo in A1.
export function rangeLabelText(label: Json): string {
  const kind = str(label.kind);
  const range = str(label.range);
  const from = Array.isArray(label.from) ? (label.from as number[]) : null;
  const to = Array.isArray(label.to) ? (label.to as number[]) : null;
  if (kind === "all") return gridSideText("wholeSheet");
  if (from && to && kind === "columns") {
    const a = columnLabel(num(from[1]));
    const b = columnLabel(num(to[1]));
    return a === b ? gridSideText("columnOne", { name: a }) : gridSideText("columnMany", { from: a, to: b });
  }
  if (from && to && kind === "rows") {
    const a = String(num(from[0]) + 1);
    const b = String(num(to[0]) + 1);
    return a === b ? gridSideText("rowOne", { name: a }) : gridSideText("rowMany", { from: a, to: b });
  }
  return range.replace(/,/g, ", ");
}

/// I riferimenti della formula senza «=», coi colori del campo della cella.
function formulaSpans(formula: string) {
  return formulaReferences(formula).map((ref) => ({ start: ref.from - 1, end: ref.to - 1, colorIndex: ref.color }));
}

function traceLinks(value: unknown): CellTraceLink[] {
  return list(value).map((item) => ({
    sheetId: typeof item.sheet === "string" ? item.sheet : null,
    label: str(item.label),
    range: str(item.range),
    // Più celle non hanno un valore da mostrare: si dice quante sono.
    preview: num(item.cells) > 1 ? gridSideText("cellsCount", { n: num(item.cells) }) : str(item.text),
  }));
}

/// I dati del riquadro «Cella» dalla risposta di `fub.cellSide`.
export function cellSideData(json: Json, locale = resolvedLanguage()): CellSideData {
  if (json.kind === "range") {
    const stats = json.stats && typeof json.stats === "object" ? (json.stats as Json) : null;
    const formatted = stats?.formatted && typeof stats.formatted === "object" ? (stats.formatted as Json) : null;
    const numbers = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
    const say = (key: string): string => str(formatted?.[key]) || numbers.format(num(stats?.[key]));
    return {
      kind: "range",
      rangeLabel: rangeLabelText((json.label as Json | undefined) ?? {}),
      filledCount: num(json.filled),
      ...(stats
        ? { stats: { sum: say("sum"), average: say("average"), min: say("min"), max: say("max"), numbers: num(stats.numbers) } }
        : {}),
      partial: json.partial === true,
    };
  }
  const formula = typeof json.formula === "string" && json.formula !== "" ? json.formula : undefined;
  const valueKind = VALUE_KINDS.find((kind) => kind === json.value) ?? "empty";
  const formatKey = FORMAT_KEYS[str(json.format) as keyof typeof FORMAT_KEYS] ?? "formatGeneral";
  const comment = json.comment && typeof json.comment === "object" ? (json.comment as Json) : null;
  return {
    kind: "single",
    sheetName: str(json.sheetName),
    cellRef: str(json.cell),
    display: str(json.display),
    valueKind,
    formatLabel: gridSideText(formatKey),
    ...(formula ? { formula, formulaRefs: formulaSpans(formula) } : {}),
    stale: json.stale === true,
    ...(comment ? { comment: { author: str(comment.author), repliesCount: num(comment.replies) } } : {}),
    precedents: traceLinks(json.precedents),
    precedentsTotal: num(json.precedentsTotal),
    dependents: traceLinks(json.dependents),
    dependentsTotal: num(json.dependentsTotal),
  };
}

/// I commenti del foglio `sheetId`, dalla risposta di `fub.comments`.
export function sheetComments(json: Json, sheetId: string | null, now = Date.now()): GridCommentItem[] {
  return list(json.comments)
    .filter((item) => sheetId === null || item.sheet === sheetId)
    .map((item) => ({
      sheet: str(item.sheet),
      cell: str(item.cell),
      cellPreview: str(item.display),
      author: str(item.author),
      text: str(item.text),
      when: whenText(item.when, now),
      replies: list(item.replies).map((reply) => ({
        author: str(reply.author),
        text: str(reply.text),
        when: whenText(reply.when, now),
      })),
      resolved: item.resolved === true,
    }));
}

/// La cartella del file, come la dice la scheda delle proprietà di un PDF.
export function folderOf(documentId: string): string {
  const slash = documentId.lastIndexOf("/");
  const folder = slash <= 0 ? "" : documentId.slice(0, slash).split("/").filter(Boolean).join(" / ");
  return folder || gridSideText("vault");
}

export interface GridSidePanels {
  readonly panels: SurfacePanels;
  /// La cartella, la selezione o il foglio sono cambiati.
  refresh(): void;
  destroy(): void;
}

interface Mounted {
  readonly id: string;
  readonly host: HTMLElement;
  /// Vero mentre si vede: nascosto non legge.
  shown: boolean;
  /// Da rileggere quando torna a vista.
  stale: boolean;
  /// Cresce a ogni cambio: la risposta di una versione passata non si disegna.
  version: number;
  /// Una lettura è in volo; `again` ne chiede un'altra quando finisce.
  reading: boolean;
  again: boolean;
  /// Chi è nel riquadro «Cella» ha chiesto il commento della cella: la prima
  /// lettura buona lo porta lì.
  reveal: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  seen: IntersectionObserver | null;
}

export function createGridSidePanels(engine: GridEngine, documentId: string | (() => string)): GridSidePanels {
  ensureGridSideIcons();
  const mounted = new Set<Mounted>();
  const listeners = new Set<() => void>();
  let destroyed = false;

  const go = (sheetId: string | null, range: string): void => {
    // Su un foglio nascosto non si va: il perché, invece di niente.
    const hidden = sheetId === null ? undefined : engine.hiddenSheets().find((sheet) => sheet.id === sheetId);
    if (hidden) {
      notify(gridSideText("hiddenSheet", { name: hidden.name }));
      return;
    }
    const sheet = sheetId === null ? null : engine.sheets().find((each) => each.id === sheetId);
    // Il foglio non c'è più: andarci sceglierebbe le celle di quello aperto.
    if (sheet === undefined) return;
    const params = sheet === null ? { range } : { sheet: sheet.name, range };
    if (engine.command("selection.set", JSON.stringify(params))) engine.focus();
  };

  const showComment = (panel: Mounted): void => {
    panel.reveal = false;
    const card = panel.host.querySelector<HTMLElement>('[aria-current="true"]');
    card?.scrollIntoView({ block: "nearest" });
    card?.focus();
  };

  /// Porta alla scheda del commento della cella. I commenti fuori vista non
  /// si sono letti, o sono di prima: si leggono adesso.
  const revealComment = (): void => {
    for (const panel of mounted) {
      if (panel.id !== GRID_SIDE_COMMENTS) continue;
      if (!panel.stale && !panel.reading && panel.timer === null) {
        showComment(panel);
        continue;
      }
      rest(panel);
      panel.stale = false;
      panel.reveal = true;
      void read(panel);
    }
  };

  /// Elimina un commento; un rifiuto si dice.
  const dropComment = async (cell: string): Promise<void> => {
    const run = await engine.run("review.deleteComment", JSON.stringify({ cell }));
    if (!run.ok && run.error && !destroyed) notify(t("grid.workbook.command_failed", { error: perche(run) ?? run.error }));
  };

  const draw = async (panel: Mounted): Promise<void> => {
    const version = panel.version;
    const current = () => !destroyed && mounted.has(panel) && panel.version === version;
    if (panel.id === GRID_SIDE_CELL) {
      const json = parse(await engine.query("fub.cellSide"));
      if (!current() || !json) return;
      renderCellPanel(panel.host, cellSideData(json), {
        onGo: (link) => go(link.sheetId, link.range),
        onOpenComment: revealComment,
      });
    } else if (panel.id === GRID_SIDE_COMMENTS) {
      const json = parse(await engine.query("fub.comments"));
      if (!current() || !json) return;
      const canDelete = !engine.readOnly() && engine.offers("review.deleteComment");
      // Chi era su una scheda non perde il fuoco quando l'elenco si ridisegna.
      const at = [...panel.host.querySelectorAll(".note-card")].findIndex((card) => card.contains(document.activeElement));
      renderCommentsPanel(panel.host, {
        items: sheetComments(json, engine.activeSheetId()),
        activeCell: engine.selectionRefs().active,
        readOnly: !canDelete,
        onSelect: (item) => go(null, item.cell),
        onDelete: (item) => void dropComment(item.cell),
      });
      if (panel.reveal) showComment(panel);
      else if (at >= 0) {
        const cards = panel.host.querySelectorAll<HTMLElement>(".note-card");
        if (cards.length > 0) cards[Math.min(at, cards.length - 1)]!.focus({ preventScroll: true });
        else engine.focus();
      }
    } else {
      const json = parse(await engine.query("fub.bookFacts"));
      if (!current() || !json) return;
      renderPropertiesPanel(panel.host, {
        sheets: Array.isArray(json.sheets) ? json.sheets.map(str) : [],
        activeSheet: str(json.activeSheet),
        usedArea: str(json.usedArea),
        filledCells: num(json.filled),
        formulas: num(json.formulas),
        comments: num(json.comments),
        tables: num(json.tables),
        folder: folderOf(typeof documentId === "function" ? documentId() : documentId),
      });
    }
  };

  const read = async (panel: Mounted): Promise<void> => {
    if (panel.reading) {
      panel.again = true;
      return;
    }
    panel.reading = true;
    try {
      do {
        panel.again = false;
        await draw(panel);
      } while (panel.again && (panel.shown || panel.reveal) && mounted.has(panel));
    } finally {
      panel.reading = false;
    }
    // Nascosto mentre ne aspettava un'altra: la si fa quando torna a vista.
    if (panel.again) panel.stale = true;
    panel.again = false;
  };

  const rest = (panel: Mounted): void => {
    if (panel.timer !== null) clearTimeout(panel.timer);
    panel.timer = null;
  };

  /// Legge dopo la quiete, mai durante un trascinamento.
  const wait = (panel: Mounted): void => {
    rest(panel);
    panel.timer = setTimeout(() => {
      panel.timer = null;
      if (engine.dragging()) wait(panel);
      else void read(panel);
    }, panel.id === GRID_SIDE_PROPERTIES ? FACTS_QUIET_MS : QUIET_MS);
  };

  const refresh = (): void => {
    if (destroyed) return;
    for (const panel of mounted) {
      panel.version += 1;
      // La cella è un'altra: il commento chiesto non si cerca più.
      panel.reveal = false;
      if (!panel.shown) {
        panel.stale = true;
        continue;
      }
      wait(panel);
    }
  };

  const show = (panel: Mounted, shown: boolean): void => {
    if (panel.shown === shown) return;
    panel.shown = shown;
    if (!shown) {
      if (panel.timer !== null) panel.stale = true;
      rest(panel);
    } else if (panel.stale) {
      panel.stale = false;
      void read(panel);
    }
  };

  const panel = (id: string, title: () => string, glyph: string): SurfacePanel => ({
    id,
    title,
    icon: glyph,
    mount(host) {
      const body = host.ownerDocument.createElement("div");
      body.className = "xl-side";
      host.append(body);
      const entry: Mounted = {
        id, host: body, shown: false, stale: true, version: 0, reading: false, again: false, reveal: false, timer: null, seen: null,
      };
      mounted.add(entry);
      // L'osservatore risponde sempre una prima volta: la prima lettura parte
      // da lì, e solo se il riquadro si vede.
      if (typeof IntersectionObserver === "function") {
        entry.seen = new IntersectionObserver((entries) => {
          const last = entries[entries.length - 1];
          if (last) show(entry, last.isIntersecting);
        });
        entry.seen.observe(body);
      } else {
        show(entry, true);
      }
      return () => {
        rest(entry);
        entry.seen?.disconnect();
        mounted.delete(entry);
        body.remove();
      };
    },
  });

  const all: readonly SurfacePanel[] = [
    panel(GRID_SIDE_CELL, () => gridSideText("cellTitle"), "fx"),
    panel(GRID_SIDE_COMMENTS, () => gridSideText("commentsTitle"), "comment"),
    panel(GRID_SIDE_PROPERTIES, () => gridSideText("propertiesTitle"), "properties"),
  ];

  return {
    panels: {
      list: () => (destroyed ? [] : all),
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      onShow: () => () => {},
    },
    refresh,
    destroy() {
      destroyed = true;
      for (const panel of mounted) {
        rest(panel);
        panel.seen?.disconnect();
      }
      mounted.clear();
      for (const listener of listeners) listener();
      listeners.clear();
    },
  };
}
