// I tre riquadri del foglio nella barra destra («Cella», «Commenti»,
// «Proprietà del file»), come `xlsx-side.js` del simulatore. Leggono il
// provider con le letture del catalogo (`fub.cellSide`, `fub.comments`,
// `fub.bookFacts`) soltanto mentre sono montati, e si ridisegnano al più una
// volta ogni `REFRESH_MS` dopo un cambio della cartella, della selezione o
// del foglio. Una risposta vecchia non scrive mai sopra una nuova.

import type { SurfacePanel, SurfacePanels } from "../../core/registry";
import type { GridEngine } from "../engine";
import { formulaReferences } from "../../text/profiles/formula";
import { columnLabel } from "../model";
import { icon, registerIcon } from "../../../ui/icons";
import { relativeTime } from "../../../ui/when";
import { resolvedLanguage } from "../../../i18n/strings";
import { renderCellPanel, type CellSideData, type CellTraceLink, type CellValueKind } from "./cella";
import { renderCommentsPanel, type GridCommentItem } from "./commenti";
import { renderPropertiesPanel } from "./proprieta";
import { gridSideText } from "./strings";

/// Gli id dei riquadri: le linguette del margine li nominano (`ui/margin/model.ts`).
export const GRID_SIDE_CELL = "grid.side.cell";
export const GRID_SIDE_COMMENTS = "grid.side.comments";
export const GRID_SIDE_PROPERTIES = "grid.side.properties";

const REFRESH_MS = 120;

/// Le icone del simulatore che la shell non ha ancora.
const ICONS: Record<string, readonly string[]> = {
  fx: ["M10.75 6.25c-1.9-.35-2.9.55-3.15 2.5l-1.1 9", "M5.25 11.5h4.75", "M12.75 11.75l5.25 6M18 11.75l-5.25 6"],
  "f-xlsx": [
    "M13 3.75H8.5a3 3 0 0 0-3 3v10.5a3 3 0 0 0 3 3h7a3 3 0 0 0 3-3V9.25",
    "M13 3.75v3.5a2 2 0 0 0 2 2h3.5",
    "M5.5 12.25h13M5.5 16.25h13M10.5 12.25v8",
  ],
  comment: ["M14 5H7.5a3 3 0 0 0-3 3v6a3 3 0 0 0 3 3h.75v3.25L12.5 17h4a3 3 0 0 0 3-3v-3.5"],
};

/// Le icone dei riquadri, una volta sola; la prova dei nomi dei temi le monta.
export function ensureGridSideIcons(): void {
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
    preview: str(item.text),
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
  token: number;
}

export function createGridSidePanels(engine: GridEngine, documentId: string): GridSidePanels {
  ensureGridSideIcons();
  const mounted = new Set<Mounted>();
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let destroyed = false;

  const go = (sheetId: string | null, range: string): void => {
    const name = sheetId === null ? null : engine.sheets().find((sheet) => sheet.id === sheetId)?.name ?? null;
    const params = name === null ? { range } : { sheet: name, range };
    if (engine.command("selection.set", JSON.stringify(params))) engine.focus();
  };

  const revealComment = (): void => {
    for (const panel of mounted) {
      if (panel.id !== GRID_SIDE_COMMENTS) continue;
      const card = panel.host.querySelector<HTMLElement>('[aria-current="true"]');
      card?.scrollIntoView({ block: "nearest" });
      card?.focus();
    }
  };

  const draw = async (panel: Mounted): Promise<void> => {
    const token = ++panel.token;
    const current = () => !destroyed && mounted.has(panel) && panel.token === token;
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
      renderCommentsPanel(panel.host, {
        items: sheetComments(json, engine.activeSheetId()),
        activeCell: engine.selectionRefs().active,
        readOnly: !canDelete,
        onSelect: (item) => go(null, item.cell),
        onDelete: (item) => void engine.run("review.deleteComment", JSON.stringify({ cell: item.cell })),
      });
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
        folder: folderOf(documentId),
      });
    }
  };

  const refresh = (): void => {
    if (destroyed || mounted.size === 0 || timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      for (const panel of mounted) void draw(panel);
    }, REFRESH_MS);
  };

  const panel = (id: string, title: () => string, glyph: string): SurfacePanel => ({
    id,
    title,
    icon: glyph,
    mount(host) {
      const body = host.ownerDocument.createElement("div");
      body.className = "xl-side";
      host.append(body);
      const entry: Mounted = { id, host: body, token: 0 };
      mounted.add(entry);
      void draw(entry);
      return () => {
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
      if (timer !== null) clearTimeout(timer);
      timer = null;
      mounted.clear();
      for (const listener of listeners) listener();
      listeners.clear();
    },
  };
}
