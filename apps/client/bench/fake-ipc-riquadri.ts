// `?riquadri=si`, con `?workbook=1`: il finto risponde alle tre letture dei
// riquadri del foglio nella barra destra (`fub.cellSide`, `fub.comments`,
// `fub.bookFacts`) con le celle della cartella delle scene (`xlsx-grid.json`),
// come le darebbe il provider: le scene della barra destra dei fogli le
// fotografano. Per il vassoio risponde anche all'elenco delle funzioni del suo
// riquadro e alle celle della riga Trova; col filtro (`?filtro=si`) dà lo
// stato di un filtro. I colori delle linguette del piede
// (`fub.sheetTabs`) li dà sempre, con la cartella delle scene: il piede li legge
// a ogni apertura e non deve prendere un esito dalla coda della scena. Il resto
// passa al finto di sempre.
import XLSX_GRID from "../src/__fixtures__/xlsx-grid.json";
import type { GridBytesWindow, GridCommandOutcome, GridCommandRequest } from "../src/host/contract";
import { BENCH_SESSION, WORKBOOK } from "./fake-ipc-griglia";
import { params } from "./fake-ipc-casi";

export const SIDE_ANSWER = WORKBOOK === "1" && params.get("riquadri") === "si";
const SIDE_READS: ReadonlySet<string> = new Set(["fub.cellSide", "fub.comments", "fub.bookFacts"]);
/// Per il vassoio il finto dà anche l'elenco delle funzioni del suo riquadro
/// (`vassoio/pop-funzioni.ts`) e le celle della sua riga Trova
/// (`vassoio/trova.ts`).
const TRAY_ANSWER = WORKBOOK === "1";
/// Con `?filtro=si` (la scena `foglio-filtro`) il finto dà un filtro.
const FILTER_ANSWER = TRAY_ANSWER && params.get("filtro") === "si";
const EVALUATE = "formulas.evaluate";
const TRAY_READS: ReadonlySet<string> = new Set(["formulas.functions", "edit.find"]);

/// Poche funzioni scritte a mano, come le dà `formulas.functions`.
const FUNCTIONS = [
  { name: "SUM", category: "MathTrig", signature: "SUM(number1, [number2], ...)", description: "Adds its arguments" },
  { name: "SUMIF", category: "MathTrig", signature: "SUMIF(range, criteria, [sum_range])", description: "Adds the cells specified by a given criteria" },
  { name: "SUBSTITUTE", category: "Text", signature: "SUBSTITUTE(text, old_text, new_text, [instance_num])", description: "Substitutes new text for old text in a text string" },
  { name: "ROUND", category: "MathTrig", signature: "ROUND(number, num_digits)", description: "Rounds a number to a specified number of digits" },
  { name: "AVERAGE", category: "Statistical", signature: "AVERAGE(number1, [number2], ...)", description: "Returns the average of its arguments" },
  { name: "COUNT", category: "Statistical", signature: "COUNT(value1, [value2], ...)", description: "Counts how many numbers are in the list of arguments" },
  { name: "MAX", category: "Statistical", signature: "MAX(number1, [number2], ...)", description: "Returns the maximum value in a list of arguments" },
  { name: "IF", category: "Logical", signature: "IF(logical_test, value_if_true, [value_if_false])", description: "Specifies a logical test to perform" },
  { name: "CONCAT", category: "Text", signature: "CONCAT(text1, [text2], ...)", description: "Combines the text from multiple ranges and/or strings" },
  { name: "TODAY", category: "DateTime", signature: "TODAY()", description: "Returns the serial number of today's date" },
];
const SHEET_TABS = "fub.sheetTabs";
/// I colori delle linguette della cartella delle scene, quelli dei primi due
/// fogli del simulatore («Preventivo» verde, «Prestiti» blu); gli altri senza.
const TAB_COLORS: Readonly<Record<string, string>> = { s1: "#2f8f46", s2: "#2563c9" };

type Cell = (typeof XLSX_GRID.windows)[number]["cells"][number];
const CELLS = new Map<string, Cell>();
for (const window of XLSX_GRID.windows) {
  for (const cell of window.cells) if (cell.key.sheet === "s1") CELLS.set(`${cell.key.row.slice(1)}:${cell.key.column.slice(1)}`, cell);
}

const col = (c: number): string => String.fromCharCode(65 + c);
const a1 = (r: number, c: number): string => `${col(c)}${r + 1}`;
function parseA1(ref: string): [number, number] {
  const m = /^([A-Z]+)(\d+)$/.exec(ref.replace(/\$/g, ""));
  if (!m) return [0, 0];
  return [Number(m[2]) - 1, m[1]!.charCodeAt(0) - 65];
}
const at = (r: number, c: number): Cell | undefined => CELLS.get(`${r}:${c}`);
const shown = (r: number, c: number): string | null => at(r, c)?.display || null;

/// Chi legge da chi nella cartella delle scene, scritto a mano: sono tre formule.
const READS: Record<string, { label: string; range: string; cells: number; text: string | null }[]> = {
  B4: [{ label: "B2:B3", range: "B2:B3", cells: 2, text: null }],
  C3: [
    { label: "B3", range: "B3", cells: 1, text: "-120" },
    { label: "B4", range: "B4", cells: 1, text: "680" },
  ],
};
const USERS: Record<string, string[]> = { B2: ["B4"], B3: ["B4", "C3"], B4: ["C3"] };

const COMMENT = {
  sheet: "s1",
  cell: "B4",
  display: "680",
  author: "Anna",
  text: "Il totale non conta ancora la bolletta di agosto.",
  replies: [{ author: "Luca", text: "La aggiungo appena arriva.", when: "2026-08-19T08:10:00+02:00" }],
  resolved: false,
  when: "2026-08-18T17:40:00+02:00",
};

function cellSide(command: GridCommandRequest["command"]): unknown {
  const sheet = BENCH_SESSION.sheets.find((s) => s.id === command.sheet)?.name ?? "Conti";
  const parts = command.selection.split(":");
  if (parts.length === 2 && parts[0] !== parts[1]) {
    const [r1, c1] = parseA1(parts[0]!);
    const [r2, c2] = parseA1(parts[1]!);
    let filled = 0;
    const numbers: number[] = [];
    for (let r = r1; r <= r2; r += 1) for (let c = c1; c <= c2; c += 1) {
      const cell = at(r, c);
      if (!cell || cell.display === "") continue;
      filled += 1;
      if (cell.value.kind === "number") numbers.push(Number((cell.value as { value: number }).value));
    }
    const sum = numbers.reduce((a, b) => a + b, 0);
    return {
      kind: "range",
      label: { kind: "range", range: command.selection, from: [r1, c1], to: [r2, c2] },
      filled,
      stats: numbers.length === 0 ? null : { sum, average: sum / numbers.length, min: Math.min(...numbers), max: Math.max(...numbers), numbers: numbers.length, formatted: null },
      partial: false,
    };
  }
  const [r, c] = parseA1(command.active);
  const ref = a1(r, c);
  const cell = at(r, c);
  const formula = cell?.input.startsWith("=") ? cell.input : null;
  const reads = READS[ref] ?? [];
  const users = (USERS[ref] ?? []).map((u) => {
    const [ur, uc] = parseA1(u);
    return { sheet: null, label: u, range: u, cells: 1, text: shown(ur, uc) };
  });
  const value = !cell || cell.value.kind === "blank" ? "empty" : cell.value.kind === "error" ? "error" : cell.value.kind;
  return {
    kind: "single",
    sheetName: sheet,
    cell: ref,
    display: cell?.display ?? "",
    value,
    format: ref === "E2" ? "date" : c === 2 && r > 0 ? "percent" : "general",
    formula,
    stale: false,
    comment: ref === COMMENT.cell ? { author: COMMENT.author, replies: COMMENT.replies.length } : null,
    precedents: reads.map((q) => ({ sheet: null, ...q })),
    precedentsTotal: reads.length,
    dependents: users,
    dependentsTotal: users.length,
    dependentsPartial: false,
  };
}

const FILTER_STATE = "fub.filterState";
const LETTERS = "ABCDEF";

/// `fub.filterState`: con `?filtro=si` (la scena `foglio-filtro`) un filtro
/// su A1:F6 con la colonna B filtrata e due suoi
/// valori nascosti; senza, nessun filtro.
function filterState(command: GridCommandRequest["command"]): unknown {
  if (!FILTER_ANSWER) return { range: null, active: [], rows: null };
  const base = { range: "A1:F6", active: ["B"], rows: { shown: 3, total: 5 } };
  const { column } = JSON.parse(command.params || "{}") as { column?: string };
  const index = column ? LETTERS.indexOf(column) : -1;
  if (index < 0) return base;
  const counts = new Map<string, number>();
  let blanks = 0;
  let numeric = true;
  for (let row = 1; row <= 5; row += 1) {
    const cell = at(row, index);
    if (!cell || cell.display === "") {
      blanks += 1;
      continue;
    }
    if (cell.value.kind !== "number") numeric = false;
    counts.set(cell.display, (counts.get(cell.display) ?? 0) + 1);
  }
  const hidden = column === "B" ? new Set([...counts.keys()].slice(-2)) : new Set<string>();
  return {
    ...base,
    column: {
      header: at(0, index)?.display ?? "",
      numeric: numeric && counts.size > 0,
      values: [...counts].map(([text, count]) => ({ text, shown: !hidden.has(text), count })),
      ...(blanks > 0 ? { blanks: { shown: true, count: blanks } } : {}),
    },
  };
}

function answer(request: GridCommandRequest): unknown {
  switch (request.command.id) {
    case "formulas.functions": {
      const category = (JSON.parse(request.command.params || "{}") as { category?: string }).category;
      return category ? FUNCTIONS.filter((each) => each.category === category) : FUNCTIONS;
    }
    case EVALUATE: {
      const { formula } = JSON.parse(request.command.params) as { formula: string };
      // Come il motore: un operatore senza il suo termine non si legge.
      if (/[-+*/^&=]$/.test(formula)) throw { kind: "bad_args", message: "Formula parse error" };
      return { text: "0" };
    }
    case "edit.find": {
      const { what = "" } = JSON.parse(request.command.params || "{}") as { what?: string };
      const word = what.toLowerCase();
      const found = [...CELLS].filter(([, cell]) => cell.display.toLowerCase().includes(word));
      const places = found.map(([key]) => key.split(":").map(Number) as [number, number]);
      places.sort(([r1, c1], [r2, c2]) => r1 - r2 || c1 - c2);
      return { results: places.map(([r, c]) => ({ cell: a1(r, c) })) };
    }
    case SHEET_TABS:
      return { sheets: BENCH_SESSION.sheets.map((s) => ({ id: s.id, color: TAB_COLORS[s.id] ?? null })) };
    case "fub.cellSide":
      return cellSide(request.command);
    case "fub.comments":
      return { comments: [COMMENT] };
    case FILTER_STATE:
      return filterState(request.command);
    default:
      return {
        sheets: BENCH_SESSION.sheets.map((s) => s.name),
        activeSheet: "Conti",
        usedArea: "A1:F6",
        filled: CELLS.size - 1,
        formulas: 3,
        comments: 1,
        tables: 0,
      };
  }
}

/// La porta `gridBytesCommand` con le letture composte davanti: i colori delle
/// linguette sempre, le tre dei riquadri con `?riquadri=si` (rifiutate altrove
/// senza toccare la coda degli esiti). `held` è il freno del banco sulla porta:
/// tiene in volo anche la prova di una formula.
export function withSideReads(
  behind: (surface: string, instance: string, request: GridCommandRequest) => Promise<GridCommandOutcome>,
  held: () => Promise<void> | null,
): (surface: string, instance: string, request: GridCommandRequest) => Promise<GridCommandOutcome> {
  return async (surface, instance, request) => {
    if (TRAY_ANSWER && TRAY_READS.has(request.command.id)) return reply(request);
    // La prova di una formula si serve sempre, come fa il motore: la griglia
    // la chiede prima di confermare ogni formula, e il finto la rifiuterebbe
    // come una formula che non si legge.
    if (request.command.id === EVALUATE) {
      await held();
      return reply(request);
    }
    // Lo stato del filtro si serve sempre: chiesto all'apertura di ogni
    // cartella, non deve prendere l'esito che la scena tiene per il suo
    // comando.
    if (request.command.id === FILTER_STATE) return reply(request);
    const tabs = WORKBOOK === "1" && request.command.id === SHEET_TABS;
    if (!tabs && !SIDE_READS.has(request.command.id)) return behind(surface, instance, request);
    // Fuori da `?riquadri=si` le letture dei riquadri non prendono un esito
    // dalla coda della scena: la consumerebbero al posto del comando che la
    // scena prova (le statistiche di `?result=stats`, per esempio).
    if (!tabs && !SIDE_ANSWER) {
      throw { kind: "bad_args", message: `banco: la lettura \`${request.command.id}\` non è servita fuori da ?riquadri=si` };
    }
    return reply(request);
  };
}

/// `?nota=si`: la cella del commento lo porta anche nella finestra della
/// griglia, con la risposta, e la griglia ne apre il cartellino.
export function withNote(window: GridBytesWindow): GridBytesWindow {
  if (!SIDE_ANSWER || params.get("nota") !== "si") return window;
  const comment = {
    author: COMMENT.author,
    text: COMMENT.text,
    threaded: true,
    resolved: COMMENT.resolved,
    replies: COMMENT.replies.map(({ author, text }) => ({ author, text })),
  };
  const [row, column] = parseA1(COMMENT.cell);
  return {
    ...window,
    cells: window.cells.map((cell) =>
      cell.key.sheet === COMMENT.sheet && cell.key.row === `r${row}` && cell.key.column === `c${column}` ? { ...cell, comment } : cell),
  };
}

/// Una lettura servita: la cartella com'è, il risultato in `result`.
function reply(request: GridCommandRequest): GridCommandOutcome {
  return {
    commit: { revision: request.revision, edit: { from: 0, to: 0, deleted: "", inserted: "" }, invalidation: { kind: "cells", cells: [] } },
    sheets: BENCH_SESSION.sheets,
    hidden: BENCH_SESSION.hidden,
    selection: { sheet: request.command.sheet, selection: request.command.selection, active: request.command.active },
    result: JSON.stringify(answer(request)),
    dialog: null,
    commands: BENCH_SESSION.commands,
    book: BENCH_SESSION.book,
  } as unknown as GridCommandOutcome;
}
