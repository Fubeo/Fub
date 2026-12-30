// I tasti della Tabella, in due modi.
//
// - **Foglio** (il foglio e il Markdown): la tabella ha il fuoco e una cella
//   attiva; le frecce la muovono, Maiusc allarga, Ctrl va al bordo dei dati;
//   Invio e F2 aprono la cella, un carattere la riscrive; Tab va avanti e
//   dall'ultima cella aggiunge una riga; con più celle scelte Invio e Tab
//   girano dentro la selezione. Maiusc+Spazio sceglie la riga,
//   Ctrl+Spazio la colonna, tutti e due la tabella; Ctrl+D riempie in giù,
//   Ctrl+R a destra; Ctrl+«+» e Ctrl+«−» inseriscono e tolgono righe o
//   colonne; Maiusc+F8 aggiunge un intervallo agli altri; Alt con le frecce
//   sposta righe o colonne, Alt+= scrive la somma delle celle sopra, Ctrl+;
//   la data di oggi.
// - **Documento** (il docx): il cursore è nel testo della cella; le frecce
//   restano del testo, Tab e Maiusc+Tab vanno di cella in cella, e Maiusc con
//   una freccia che esce dalla cella comincia la selezione di celle.
//
// Qui c'è soltanto la decisione: un tasto diventa un'intenzione, e chi la
// esegue è la cornice o l'adattatore.

import { composingKey } from "../kit/ime";

/// Ciò che serve di un evento di tastiera.
export interface KeyLike {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  /// Il tasto fisico, quando l'evento lo dice: le scorciatoie dei fogli di
  /// calcolo lo leggono come Excel.
  readonly code?: string;
}

/// I tasti con nome che WebKitGTK può dare come `Unidentified`: Maiusc+Tab
/// arriva da GTK come `ISO_Left_Tab`, e la WebView lo passa con
/// `key === "Unidentified"` e `code === "Tab"` (IMP-029). Per questi il tasto
/// fisico dice quale è.
const NAMED_BY_CODE: Readonly<Record<string, string>> = {
  Tab: "Tab",
  Enter: "Enter",
  NumpadEnter: "Enter",
  Escape: "Escape",
};

/// Il nome del tasto di `event`, con `Unidentified` riletto dal tasto
/// fisico quando è uno di quelli con nome che la tabella usa.
export function namedKey(event: Pick<KeyLike, "key" | "code">): string {
  if (event.key !== "Unidentified" || !event.code) return event.key;
  return NAMED_BY_CODE[event.code] ?? event.key;
}

/// Che cosa fa una battuta su una cella scelta. Un tasto vero (`isTrusted`)
/// stampabile, morto o di composizione (`Process`, `composingKey`) apre la
/// cella e lascia che il browser ci scriva: così passano tasti morti e IME.
/// Un evento sintetico non scrive niente da sé, e la cella si apre col suo
/// carattere. Le scorciatoie (Ctrl, Cmd, Alt senza AltGr) non aprono.
export function typingOpens(event: KeyboardEvent): "browser" | "seed" | null {
  const altGraph = event.getModifierState?.("AltGraph") ?? false;
  if (event.ctrlKey && !altGraph) return null;
  if (event.metaKey || (event.altKey && !altGraph)) return null;
  const composing = composingKey(event) || event.key === "Process" || event.key === "Dead";
  if (event.isTrusted && (composing || event.key.length === 1)) return "browser";
  return !composing && event.key.length === 1 ? "seed" : null;
}

export type TableIntent =
  | { readonly kind: "move"; readonly rows: number; readonly columns: number; readonly extend: boolean }
  | { readonly kind: "edge"; readonly row: "first" | "last" | null; readonly column: "first" | "last" | null; readonly extend: boolean }
  /// Ctrl con una freccia: fino al bordo dei dati (`navigation.ts`, `dataEdge`).
  | { readonly kind: "jump"; readonly rows: -1 | 0 | 1; readonly columns: -1 | 0 | 1; readonly extend: boolean }
  | { readonly kind: "page"; readonly direction: -1 | 1; readonly extend: boolean }
  | { readonly kind: "tab"; readonly step: 1 | -1 }
  | { readonly kind: "enter"; readonly step: 1 | -1 }
  | { readonly kind: "edit" }
  | { readonly kind: "type"; readonly text: string }
  | { readonly kind: "clear" }
  | { readonly kind: "select-all" }
  | { readonly kind: "undo" }
  | { readonly kind: "redo" }
  | { readonly kind: "menu" }
  | { readonly kind: "leave" }
  | { readonly kind: "format"; readonly which: TableFormat }
  | { readonly kind: "whole"; readonly which: WholeTarget }
  | { readonly kind: "fill"; readonly direction: FillDirection }
  | { readonly kind: "structure"; readonly change: StructureChange }
  | { readonly kind: "add-ranges" }
  /// Alt con una freccia: sposta le righe (su, giù) o le colonne (a sinistra,
  /// a destra) scelte di un posto.
  | { readonly kind: "shift-lines"; readonly axis: "rows" | "columns"; readonly by: -1 | 1 }
  /// Alt+=: la somma delle celle sopra, scritta come valore.
  | { readonly kind: "sum" }
  /// Ctrl+;: la data di oggi.
  | { readonly kind: "today" };

/// Che cosa Maiusc+Spazio, Ctrl+Spazio e tutti e due scelgono per intero.
export type WholeTarget = "row" | "column" | "table";
/// Ctrl+D e Ctrl+R.
export type FillDirection = "down" | "right";
/// Ctrl+«+» e Ctrl+«−».
export type StructureChange = "insert" | "delete";

/// Maiusc+Spazio la riga, Ctrl (o Cmd)+Spazio la colonna, tutti e due la
/// tabella; `null` per ogni altro tasto.
export function wholeKey(event: KeyLike): WholeTarget | null {
  if (event.altKey) return null;
  if (event.key !== " " && event.code !== "Space") return null;
  const mod = event.ctrlKey || event.metaKey;
  if (mod && event.shiftKey) return "table";
  if (mod) return "column";
  return event.shiftKey ? "row" : null;
}

/// Ctrl+D riempie in giù, Ctrl+R a destra, dal tasto fisico come Excel; senza
/// il tasto fisico, dalla lettera.
export function fillKey(event: KeyLike): FillDirection | null {
  if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return null;
  const letter = event.code ? event.code : `Key${event.key.toUpperCase()}`;
  if (letter === "KeyD") return "down";
  if (letter === "KeyR") return "right";
  return null;
}

/// Ctrl+«+» inserisce, Ctrl+«−» toglie. Come Excel conta il tasto fisico
/// (Maiusc+«=» e il «+» del tastierino); conta anche il carattere, perché su
/// una tastiera italiana «+» ha un tasto suo.
export function structureKey(event: KeyLike): StructureChange | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  const code = event.code ?? "";
  if (code === "NumpadAdd" || (event.shiftKey && code === "Equal") || event.key === "+") return "insert";
  if (code === "NumpadSubtract" || (!event.shiftKey && code === "Minus") || (!event.shiftKey && event.key === "-")) return "delete";
  return null;
}

/// Maiusc+F8: gli intervalli scelti restano, e ci si sposta per sceglierne un
/// altro.
export function addRangesKey(event: KeyLike): boolean {
  return event.key === "F8" && event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey;
}

/// Alt con una freccia, senza altri modificatori: le righe o le colonne
/// scelte si spostano di un posto. `null` per ogni altro tasto.
export function shiftLinesKey(event: KeyLike): { readonly axis: "rows" | "columns"; readonly by: -1 | 1 } | null {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  switch (event.key) {
    case "ArrowUp": return { axis: "rows", by: -1 };
    case "ArrowDown": return { axis: "rows", by: 1 };
    case "ArrowLeft": return { axis: "columns", by: -1 };
    case "ArrowRight": return { axis: "columns", by: 1 };
    default: return null;
  }
}

/// Alt+=, la somma automatica dei fogli di calcolo. Conta il carattere, con
/// Maiusc o senza: su una tastiera italiana «=» è Maiusc+0, e il tasto che
/// sulla tastiera inglese fa «=» lì scrive «ì». Su macOS Opzione cambia il
/// carattere di quel tasto in «≠», che vale lo stesso.
export function sumKey(event: KeyLike): boolean {
  return event.altKey && !event.ctrlKey && !event.metaKey && (event.key === "=" || event.key === "≠");
}

/// Ctrl (o Cmd)+;, la data di oggi. Conta il carattere: su una tastiera
/// italiana «;» è Maiusc+«,».
export function todayKey(event: KeyLike): boolean {
  return (event.ctrlKey || event.metaKey) && !event.altKey && event.key === ";";
}

/// Le enfasi che i tasti chiedono: l'adattatore sa come il suo formato le
/// scrive.
export type TableFormat = "bold" | "italic" | "strike";

/// L'intenzione di un tasto con la tabella a fuoco e nessuna cella aperta;
/// `null` quando il tasto non è della Tabella.
export function sheetIntent(event: KeyLike): TableIntent | null {
  const mod = event.ctrlKey || event.metaKey;
  const key = namedKey(event);
  const extend = event.shiftKey;
  const lower = key.toLowerCase();
  const whole = wholeKey(event);
  if (whole) return { kind: "whole", which: whole };
  const fill = fillKey(event);
  if (fill) return { kind: "fill", direction: fill };
  const structure = structureKey(event);
  if (structure) return { kind: "structure", change: structure };
  if (addRangesKey(event)) return { kind: "add-ranges" };
  const shift = shiftLinesKey(event);
  if (shift) return { kind: "shift-lines", ...shift };
  if (sumKey(event)) return { kind: "sum" };
  if (todayKey(event)) return { kind: "today" };
  if (mod && !event.altKey) {
    if (lower === "z") return { kind: extend ? "redo" : "undo" };
    if (lower === "y") return { kind: "redo" };
    if (lower === "a") return { kind: "select-all" };
    if (!extend && lower === "b") return { kind: "format", which: "bold" };
    if (!extend && lower === "i") return { kind: "format", which: "italic" };
    if (extend && lower === "x") return { kind: "format", which: "strike" };
    if (key === "ArrowUp") return { kind: "jump", rows: -1, columns: 0, extend };
    if (key === "ArrowDown") return { kind: "jump", rows: 1, columns: 0, extend };
    if (key === "ArrowLeft") return { kind: "jump", rows: 0, columns: -1, extend };
    if (key === "ArrowRight") return { kind: "jump", rows: 0, columns: 1, extend };
    if (key === "Home") return { kind: "edge", row: "first", column: "first", extend };
    if (key === "End") return { kind: "edge", row: "last", column: "last", extend };
    // Ctrl+C, X e V diventano gli eventi degli appunti.
    return null;
  }
  if (mod || event.altKey) return null;
  switch (key) {
    case "ArrowUp": return { kind: "move", rows: -1, columns: 0, extend };
    case "ArrowDown": return { kind: "move", rows: 1, columns: 0, extend };
    case "ArrowLeft": return { kind: "move", rows: 0, columns: -1, extend };
    case "ArrowRight": return { kind: "move", rows: 0, columns: 1, extend };
    case "Tab": return { kind: "tab", step: extend ? -1 : 1 };
    case "Home": return { kind: "edge", row: null, column: "first", extend };
    case "End": return { kind: "edge", row: null, column: "last", extend };
    case "PageUp": return { kind: "page", direction: -1, extend };
    case "PageDown": return { kind: "page", direction: 1, extend };
    // Invio apre la cella scelta da sola; con più celle scelte gira dentro la
    // selezione. Lo decide chi conosce la selezione.
    case "Enter": return { kind: "enter", step: extend ? -1 : 1 };
    case "F2": return { kind: "edit" };
    case "Delete":
    case "Backspace": return { kind: "clear" };
    case "Escape": return { kind: "leave" };
    case "ContextMenu": return { kind: "menu" };
    case "F10": return extend ? { kind: "menu" } : null;
    default:
      if (key.length === 1) return { kind: "type", text: key };
      return null;
  }
}

/// Dentro una cella aperta: che cosa conclude la modifica e dove si va.
/// `replace` è la cella aperta da un carattere, dove anche le frecce laterali
/// concludono; `edit` è aperta con Invio, F2 o il doppio clic.
export type EditingIntent =
  | { readonly kind: "commit"; readonly rows: number; readonly columns: number }
  | { readonly kind: "commit-tab"; readonly step: 1 | -1 }
  | { readonly kind: "cancel" }
  | { readonly kind: "format"; readonly which: TableFormat }
  /// Ctrl+; nella cella aperta: la data di oggi dove sta il cursore.
  | { readonly kind: "today" };

/// Dentro la cella aperta Alt+Invio fa come Invio (conferma e scende): il
/// campo è di una riga sola, e l'a capo in una cella resta del testo
/// Markdown (`<br>`). Ogni altro tasto con Ctrl, Cmd o Alt resta del campo o
/// del sistema: Ctrl+freccia va di parola in parola, Alt+Tab cambia finestra.
export function editingIntent(event: KeyLike, mode: "replace" | "edit"): EditingIntent | null {
  const mod = event.ctrlKey || event.metaKey;
  const key = namedKey(event);
  const lower = key.toLowerCase();
  if (todayKey(event)) return { kind: "today" };
  if (mod && !event.altKey && !event.shiftKey && (lower === "b" || lower === "i")) return { kind: "format", which: lower === "b" ? "bold" : "italic" };
  if (mod && event.shiftKey && !event.altKey && lower === "x") return { kind: "format", which: "strike" };
  if ((mod || event.altKey) && key !== "Enter") return null;
  switch (key) {
    case "Enter": return { kind: "commit", rows: event.shiftKey ? -1 : 1, columns: 0 };
    case "Tab": return { kind: "commit-tab", step: event.shiftKey ? -1 : 1 };
    case "Escape": return { kind: "cancel" };
    case "ArrowUp": return { kind: "commit", rows: -1, columns: 0 };
    case "ArrowDown": return { kind: "commit", rows: 1, columns: 0 };
    case "ArrowLeft":
    case "ArrowRight":
      return mode === "replace" ? { kind: "commit", rows: 0, columns: key === "ArrowLeft" ? -1 : 1 } : null;
    default: return null;
  }
}

/// Che cosa sa il modo documento della tabella di adesso: se ci sono celle
/// scelte (`cells`) e se si stanno aggiungendo intervalli con Maiusc+F8
/// (`adding`).
export interface DocumentCells {
  readonly cells: boolean;
  readonly adding: boolean;
}

/// Nel modo documento: Tab e Maiusc+Tab di cella in cella, Maiusc con una
/// freccia verso fuori della cella per scegliere celle. `atEdge` dice se il
/// cursore è all'inizio (`start`) o alla fine (`end`) del testo della cella.
///
/// I gesti del foglio che nel testo non scrivono niente valgono sempre dentro
/// una tabella: Ctrl+Spazio la colonna, Ctrl+Maiusc+Spazio la tabella,
/// Maiusc+F8, Ctrl+; (la data di oggi). Quelli che nel testo hanno già un
/// senso valgono soltanto con celle scelte, perché il testo li tiene:
/// Maiusc+Spazio (uno spazio scritto tenendo Maiusc), Invio, Ctrl+D, Ctrl+R
/// (allinea a destra), Ctrl+«+» (apice), Ctrl+«−» e Alt con le frecce (su
/// macOS salta di parola e di paragrafo). Mentre si aggiungono intervalli le frecce muovono la cella.
/// Ctrl con una freccia resta del testo (salta di parola): nel documento non
/// va al bordo dei dati.
export function documentIntent(
  event: KeyLike,
  atEdge: { readonly start: boolean; readonly end: boolean },
  table: DocumentCells = { cells: false, adding: false },
): TableIntent | null {
  const whole = wholeKey(event);
  if (whole && (whole !== "row" || table.cells)) return { kind: "whole", which: whole };
  if (addRangesKey(event)) return { kind: "add-ranges" };
  if (todayKey(event)) return { kind: "today" };
  if (table.cells) {
    const fill = fillKey(event);
    if (fill) return { kind: "fill", direction: fill };
    const structure = structureKey(event);
    if (structure) return { kind: "structure", change: structure };
    const shift = shiftLinesKey(event);
    if (shift) return { kind: "shift-lines", ...shift };
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  const key = namedKey(event);
  if (key === "Escape") return { kind: "leave" };
  if (key === "Tab") return { kind: "tab", step: event.shiftKey ? -1 : 1 };
  if (key === "Enter" && table.cells) return { kind: "enter", step: event.shiftKey ? -1 : 1 };
  const step = ARROWS[key];
  if (!step) return null;
  if (table.adding && !event.shiftKey) return { kind: "move", rows: step[0], columns: step[1], extend: false };
  if (!event.shiftKey) return null;
  if ((key === "ArrowRight" || key === "ArrowDown") && atEdge.end) {
    return { kind: "move", rows: step[0], columns: step[1], extend: true };
  }
  if ((key === "ArrowLeft" || key === "ArrowUp") && atEdge.start) {
    return { kind: "move", rows: step[0], columns: step[1], extend: true };
  }
  return null;
}

const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};
