// Riquadro «Cella» della barra destra, come `xlBoxBody` del simulatore
// (`xlsx-side.js`): la cella scelta (valore, tipo, formato, formula coi
// riferimenti colorati, commento, «Legge da», «Usata da») o le misure
// dell'intervallo scelto. Disegna soltanto: i dati li legge `pannelli.ts`.

import { iconEl } from "../../../ui/icons";
import { gridSideText } from "./strings";

/// Un riferimento nella formula: posizione nel testo dopo «=» e colore, da 0.
export interface FormulaRefSpan {
  readonly start: number;
  readonly end: number;
  readonly colorIndex: number;
}

/// Una riga di «Legge da» o «Usata da»: dove porta e che cosa mostra.
export interface CellTraceLink {
  /// L'id del foglio, o `null` se il provider non lo conosce.
  readonly sheetId: string | null;
  readonly label: string;
  readonly range: string;
  readonly preview: string;
}

export type CellValueKind = "empty" | "text" | "number" | "date" | "bool" | "checkbox" | "error";

export interface SingleCellSideData {
  readonly kind: "single";
  readonly sheetName: string;
  readonly cellRef: string;
  readonly display: string;
  readonly valueKind: CellValueKind;
  readonly formatLabel: string;
  readonly formula?: string;
  readonly formulaRefs?: readonly FormulaRefSpan[];
  readonly stale?: boolean;
  readonly comment?: { readonly author: string; readonly repliesCount: number };
  readonly precedents?: readonly CellTraceLink[];
  /// Quanti sono in tutto: la lista ne mostra al più `MAX_TRACE_ROWS`.
  readonly precedentsTotal?: number;
  readonly dependents?: readonly CellTraceLink[];
  readonly dependentsTotal?: number;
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
    readonly numbers: number;
  };
  /// Vero se il conto si è fermato prima della fine.
  readonly partial?: boolean;
}

export type CellSideData = SingleCellSideData | RangeSideData;

export interface CellPanelCallbacks {
  readonly onGo: (link: CellTraceLink) => void;
  readonly onOpenComment?: () => void;
}

export const MAX_TRACE_ROWS = 12;
const REF_COLOR_COUNT = 6;

/// Una riga nome e valore che non si preme (`qrow` del simulatore).
export function createKvRow(doc: Document, key: string, value: string): HTMLDivElement {
  const row = doc.createElement("div");
  row.className = "tree-row quiet xl-kv";
  const name = doc.createElement("span");
  name.className = "row-name";
  name.textContent = key;
  row.append(name);
  if (value !== "") {
    const count = doc.createElement("span");
    count.className = "row-count";
    count.textContent = value;
    row.append(count);
  }
  return row;
}

/// Il titolo piccolo di una parte, col numero accanto (`subHead`).
function createSubHead(doc: Document, title: string, total: number): HTMLDivElement {
  const head = doc.createElement("div");
  head.className = "sub";
  const count = doc.createElement("span");
  count.textContent = String(total);
  head.append(doc.createTextNode(`${title} `), count);
  return head;
}

const KIND_KEYS = {
  empty: "kindEmpty",
  text: "kindText",
  number: "kindNumber",
  date: "kindDate",
  bool: "kindBool",
  checkbox: "kindCheckbox",
  error: "kindError",
} as const;

function kindLabel(valueKind: CellValueKind, hasFormula: boolean): string {
  const base = gridSideText(KIND_KEYS[valueKind]);
  return hasFormula ? gridSideText("fromFormula", { kind: base }) : base;
}

/// L'icona di una riga, nel contenitore delle righe dell'albero.
function rowIcon(doc: Document, name: string): HTMLSpanElement {
  const box = doc.createElement("span");
  box.className = "row-icon";
  const glyph = iconEl(name);
  if (glyph) box.append(glyph);
  return box;
}

/// Una riga che si preme con Invio, Spazio o il clic.
function pressable(row: HTMLElement, press: () => void): void {
  row.setAttribute("role", "link");
  row.tabIndex = 0;
  row.addEventListener("click", press);
  row.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    press();
  });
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
  const body = formula.startsWith("=") ? formula.slice(1) : formula;
  code.append(doc.createTextNode("="));
  let cursor = 0;
  for (const ref of [...(refs ?? [])].sort((a, b) => a.start - b.start)) {
    if (ref.start < cursor || ref.end > body.length || ref.end <= ref.start) continue;
    if (ref.start > cursor) code.append(doc.createTextNode(body.slice(cursor, ref.start)));
    const span = doc.createElement("span");
    span.className = `xl-r${((ref.colorIndex % REF_COLOR_COUNT) + REF_COLOR_COUNT) % REF_COLOR_COUNT}`;
    span.textContent = body.slice(ref.start, ref.end);
    code.append(span);
    cursor = ref.end;
  }
  if (cursor < body.length) code.append(doc.createTextNode(body.slice(cursor)));
  box.append(code);
  if (stale) {
    const small = doc.createElement("small");
    small.textContent = gridSideText("staleNote");
    box.append(small);
  }
  return box;
}

function renderTraceRow(doc: Document, link: CellTraceLink, onGo: (link: CellTraceLink) => void): HTMLDivElement {
  const row = doc.createElement("div");
  row.className = "tree-row xl-go";
  row.append(rowIcon(doc, "arrow-right"));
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
  pressable(row, () => onGo(link));
  return row;
}

function renderTrace(
  container: HTMLElement,
  title: string,
  links: readonly CellTraceLink[] | undefined,
  total: number | undefined,
  onGo: (link: CellTraceLink) => void,
): void {
  if (!links || links.length === 0) return;
  const doc = container.ownerDocument;
  container.append(createSubHead(doc, title, Math.max(total ?? 0, links.length)));
  for (const link of links.slice(0, MAX_TRACE_ROWS)) container.append(renderTraceRow(doc, link, onGo));
}

export function renderCellPanel(container: HTMLElement, data: CellSideData, callbacks: CellPanelCallbacks): void {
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
        createKvRow(doc, gridSideText("numbers"), String(data.stats.numbers)),
      );
    }
    if (data.partial) {
      const note = doc.createElement("div");
      note.className = "vuoto";
      note.textContent = gridSideText("partial");
      container.append(note);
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

  if (hasFormula) container.append(renderFormulaBox(doc, data.formula!, data.formulaRefs, data.stale));

  if (data.comment) {
    const row = doc.createElement("div");
    row.className = "tree-row xl-go";
    row.append(rowIcon(doc, "comment"));
    const name = doc.createElement("span");
    name.className = "row-name";
    name.textContent = gridSideText("commentBy", { author: data.comment.author });
    const count = doc.createElement("span");
    count.className = "row-count";
    const replies = data.comment.repliesCount;
    count.textContent = replies === 0 ? "" : replies === 1 ? gridSideText("replyOne") : gridSideText("replyOther", { n: replies });
    row.append(name, count);
    const open = callbacks.onOpenComment;
    if (open) pressable(row, open);
    container.append(row);
  }

  renderTrace(container, gridSideText("readsFrom"), data.precedents, data.precedentsTotal, callbacks.onGo);
  renderTrace(container, gridSideText("usedBy"), data.dependents, data.dependentsTotal, callbacks.onGo);
}
