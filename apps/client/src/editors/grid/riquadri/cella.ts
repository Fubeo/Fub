// Riquadro «Cella» del margine (Piano 7 T46, portato da `xlBoxBody` in `PLAN-ui/src/xlsx-side.js` 16–38).
// Mostra i dettagli della cella singola (valore, tipo, formato, formula coi riferimenti colorati,
// commento, Legge da, Usata da) oppure le statistiche dell'intervallo selezionato.

import { iconEl } from "../../../ui/icons";
import { gridSideText } from "./strings";

export interface FormulaRefSpan {
  readonly start: number;
  readonly end: number;
  readonly colorIndex: number;
}

export interface CellTraceLink {
  readonly sheetId: string;
  readonly label: string;
  readonly range: string;
  readonly preview: string;
}

export interface SingleCellSideData {
  readonly kind: "single";
  readonly sheetName: string;
  readonly cellRef: string;
  readonly display: string;
  readonly valueKind: "empty" | "text" | "number" | "date" | "bool" | "error";
  readonly formatLabel: string;
  readonly formula?: string;
  readonly formulaRefs?: readonly FormulaRefSpan[];
  readonly stale?: boolean;
  readonly comment?: { readonly author: string; readonly repliesCount: number };
  readonly precedents?: readonly CellTraceLink[];
  readonly dependents?: readonly CellTraceLink[];
}

export interface RangeSideData {
  readonly kind: "range";
  readonly rangeLabel: string;
  readonly filledCount: number;
  readonly stats?: {
    readonly sum: string;
    readonly average: string;
    readonly min: string;
    readonly max: string;
  };
}

export type CellSideData = SingleCellSideData | RangeSideData;

export interface CellPanelCallbacks {
  readonly onGo: (link: CellTraceLink) => void;
  readonly onOpenComment?: () => void;
}

const MAX_TRACE_ROWS = 12;
const REF_COLOR_COUNT = 6;

export function createKvRow(doc: Document, key: string, value: string): HTMLDivElement {
  const row = doc.createElement("div");
  row.className = "tree-row xl-kv";
  const name = doc.createElement("span");
  name.className = "row-name";
  name.textContent = key;
  const count = doc.createElement("span");
  count.className = "row-count";
  count.textContent = value;
  row.append(name, count);
  return row;
}

function createSubHead(doc: Document, title: string, total: number): HTMLDivElement {
  const head = doc.createElement("div");
  head.className = "sub-head";
  const label = doc.createElement("span");
  label.textContent = title;
  const count = doc.createElement("span");
  count.className = "row-count";
  count.textContent = String(total);
  head.append(label, count);
  return head;
}

function kindLabel(valueKind: SingleCellSideData["valueKind"], hasFormula: boolean): string {
  const base =
    valueKind === "empty"
      ? gridSideText("kindEmpty")
      : valueKind === "text"
        ? gridSideText("kindText")
        : valueKind === "number"
          ? gridSideText("kindNumber")
          : valueKind === "date"
            ? gridSideText("kindDate")
            : valueKind === "bool"
              ? gridSideText("kindBool")
              : gridSideText("kindError");
  return hasFormula ? gridSideText("fromFormula", { kind: base }) : base;
}

function renderFormulaBox(
  doc: Document,
  formula: string,
  refs: readonly FormulaRefSpan[] | undefined,
  stale: boolean | undefined,
): HTMLDivElement {
  const box = doc.createElement("div");
  box.className = "xl-sf";
  const code = doc.createElement("code");
  const normalized = formula.startsWith("=") ? formula : `=${formula}`;
  const body = normalized.slice(1);
  code.append(doc.createTextNode("="));

  if (!refs || refs.length === 0) {
    code.append(doc.createTextNode(body));
  } else {
    const sorted = [...refs].sort((a, b) => a.start - b.start);
    let cursor = 0;
    for (const ref of sorted) {
      if (ref.start < cursor || ref.end > body.length) continue;
      if (ref.start > cursor) {
        code.append(doc.createTextNode(body.slice(cursor, ref.start)));
      }
      const span = doc.createElement("span");
      span.className = `xl-r${((ref.colorIndex % REF_COLOR_COUNT) + REF_COLOR_COUNT) % REF_COLOR_COUNT}`;
      span.textContent = body.slice(ref.start, ref.end);
      code.append(span);
      cursor = ref.end;
    }
    if (cursor < body.length) {
      code.append(doc.createTextNode(body.slice(cursor)));
    }
  }

  box.append(code);
  if (stale) {
    const small = doc.createElement("small");
    small.textContent = gridSideText("staleNote");
    box.append(small);
  }
  return box;
}

function renderTraceRow(
  doc: Document,
  link: CellTraceLink,
  onGo: (link: CellTraceLink) => void,
): HTMLDivElement {
  const row = doc.createElement("div");
  row.className = "tree-row xl-go";
  row.setAttribute("role", "link");
  row.tabIndex = 0;
  const arrow = iconEl("arrow-right");
  if (arrow) row.append(arrow);
  const name = doc.createElement("span");
  name.className = "row-name";
  name.textContent = link.label;
  row.append(name);
  if (link.preview !== "") {
    const preview = doc.createElement("span");
    preview.className = "row-count";
    preview.textContent = link.preview;
    row.append(preview);
  }
  const trigger = () => onGo(link);
  row.addEventListener("click", trigger);
  row.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      trigger();
    }
  });
  return row;
}

export function renderCellPanel(
  container: HTMLElement,
  data: CellSideData,
  callbacks: CellPanelCallbacks,
): void {
  const doc = container.ownerDocument;
  container.textContent = "";

  if (data.kind === "range") {
    container.append(
      createKvRow(doc, gridSideText("range"), data.rangeLabel),
      createKvRow(doc, gridSideText("filledCells"), String(data.filledCount)),
    );
    if (data.stats) {
      container.append(
        createKvRow(doc, gridSideText("sum"), data.stats.sum),
        createKvRow(doc, gridSideText("average"), data.stats.average),
        createKvRow(doc, gridSideText("min"), data.stats.min),
        createKvRow(doc, gridSideText("max"), data.stats.max),
      );
    }
    return;
  }

  const hasFormula = data.formula !== undefined && data.formula !== "";
  container.append(
    createKvRow(doc, gridSideText("cell"), `${data.sheetName} · ${data.cellRef}`),
    createKvRow(doc, gridSideText("value"), data.display || "—"),
    createKvRow(doc, gridSideText("type"), kindLabel(data.valueKind, hasFormula)),
    createKvRow(doc, gridSideText("format"), data.formatLabel),
  );

  if (hasFormula) {
    container.append(renderFormulaBox(doc, data.formula!, data.formulaRefs, data.stale));
  }

  if (data.comment) {
    const row = doc.createElement("div");
    row.className = "tree-row xl-go";
    row.setAttribute("role", "link");
    row.tabIndex = 0;
    const ic = iconEl("comment");
    if (ic) row.append(ic);
    const name = doc.createElement("span");
    name.className = "row-name";
    name.textContent = gridSideText("commentBy", { author: data.comment.author });
    row.append(name);
    if (data.comment.repliesCount > 0) {
      const count = doc.createElement("span");
      count.className = "row-count";
      count.textContent =
        data.comment.repliesCount === 1
          ? gridSideText("replyOne")
          : gridSideText("replyOther", { n: data.comment.repliesCount });
      row.append(count);
    }
    if (callbacks.onOpenComment) {
      const open = callbacks.onOpenComment;
      row.addEventListener("click", open);
      row.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          open();
        }
      });
    }
    container.append(row);
  }

  if (data.precedents && data.precedents.length > 0) {
    container.append(createSubHead(doc, gridSideText("readsFrom"), data.precedents.length));
    for (const item of data.precedents.slice(0, MAX_TRACE_ROWS)) {
      container.append(renderTraceRow(doc, item, callbacks.onGo));
    }
  }

  if (data.dependents && data.dependents.length > 0) {
    container.append(createSubHead(doc, gridSideText("usedBy"), data.dependents.length));
    for (const item of data.dependents.slice(0, MAX_TRACE_ROWS)) {
      container.append(renderTraceRow(doc, item, callbacks.onGo));
    }
  }
}
