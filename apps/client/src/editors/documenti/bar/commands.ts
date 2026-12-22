// Le azioni del documento per la shell (`SurfaceEditorActions`, dato con
// `ctx.offer.actions`) e le scorciatoie del vassoio col fuoco nel documento.
//
// Gli id sono quelli delle azioni della shell (`editors/core/editor-actions.ts`,
// `chords.ts`) dove il significato è lo stesso: così la palette, la barra
// del formato e i menu della shell trovano il grassetto del documento come
// quello di una nota. Ogni id dà un comando del motore; un comando che quegli
// id non hanno (le note, la nota di chiusura) resta nel vassoio, con la sua
// scorciatoia qui.
import type { DxDecide } from "../context";
import type { EditorActionState, SelectionBox, SurfaceEditorActions } from "../../core/editor-actions";
import { keyboardPlatform, matchesBinding } from "../../../ui/commands";
import { RICH_CHORDS } from "./chords";
import { CELL_MOVES, CELL_SPLITS, DX_SIZES, splitParams, type BarState } from "./spec";

type Params = Readonly<Record<string, unknown>>;

/** Un'azione: il comando del motore, i suoi parametri e quando è «premuta». */
export interface DocAction {
  readonly command: string;
  readonly params?: (s: BarState) => Params;
  /** `null`: l'azione inserisce e non commuta niente. */
  readonly active: (s: BarState) => boolean | null;
  /** Quando si può, oltre a ciò che dice il motore (`disabled`). */
  readonly can?: (s: BarState) => boolean;
}

const format = (key: string) => (s: BarState): boolean => s.cmd?.format[key] === true;
const aligned = (value: string): DocAction => ({
  command: "para.align",
  params: () => ({ value }),
  active: (s) => s.cmd?.para?.align === value,
});
const spaced = (value: number): DocAction => ({
  command: "para.lineSpacing",
  params: () => ({ value }),
  active: (s) => s.cmd?.para?.lineSpacing === value,
});
const listed = (command: string, kind: "bullet" | "number"): DocAction => ({
  command,
  params: (s) => (s.cmd?.para?.list === kind ? { off: true } : {}),
  active: (s) => s.cmd?.para?.list === kind,
});
const inserts = (command: string, params?: Params): DocAction => ({
  command,
  ...(params ? { params: () => params } : {}),
  active: () => null,
});

const inTable = (command: string): DocAction => ({ command, active: () => null, can: (s) => s.cmd?.table === true });
const moves = (way: "up" | "down" | "left" | "right"): DocAction => {
  const { command, by } = CELL_MOVES.find((m) => m.way === way)!;
  return { command, params: () => ({ by }), active: () => null, can: (s) => s.cmd?.cells?.[way] === true };
};

/**
 * I passi della misura: l'elenco del vassoio, da 6 a 96 (`dxSizeStep` del
 * simulatore). Il passo lo fa il motore dalla misura vera di ogni pezzo;
 * oltre i due capi una misura resta com'è, mai nel verso sbagliato.
 */
const SIZE_STEPS: Params = { sizes: [6, ...DX_SIZES, 96] };

/** Gli id della shell che il documento sa fare, col loro comando del motore. */
export const DOC_ACTIONS: Readonly<Record<string, DocAction>> = {
  "markdown.bold": { command: "format.bold", active: format("bold") },
  "markdown.italic": { command: "format.italic", active: format("italic") },
  "markdown.strikethrough": { command: "format.strikethrough", active: format("strike") },
  "rich.underline": { command: "format.underline", active: format("underline") },
  "rich.superscript": { command: "format.superscript", active: format("superscript") },
  "rich.subscript": { command: "format.subscript", active: format("subscript") },
  "rich.font.grow": inserts("format.growFont", SIZE_STEPS),
  "rich.font.shrink": inserts("format.shrinkFont", SIZE_STEPS),
  "markdown.clear": inserts("format.clear"),
  "markdown.list.bullet": listed("para.bullets", "bullet"),
  "markdown.list.ordered": listed("para.numbering", "number"),
  "rich.indent.increase": inserts("para.indent"),
  "rich.indent.decrease": inserts("para.outdent"),
  "rich.align.left": aligned("left"),
  "rich.align.center": aligned("center"),
  "rich.align.right": aligned("right"),
  "rich.align.justify": aligned("justify"),
  "rich.line.1": spaced(1),
  "rich.line.1.15": spaced(1.15),
  "rich.line.1.5": spaced(1.5),
  "rich.line.2": spaced(2),
  "rich.line.2.5": spaced(2.5),
  "rich.line.3": spaced(3),
  "rich.break.page": inserts("insert.pageBreak"),
  "rich.break.column": inserts("text.columnBreak"),
  "markdown.table.row.before": inTable("table.insertRowAbove"),
  "markdown.table.row.after": inTable("table.insertRowBelow"),
  "markdown.table.row.up": moves("up"),
  "markdown.table.row.down": moves("down"),
  "markdown.table.row.delete": inTable("table.deleteRow"),
  "markdown.table.column.before": inTable("table.insertColumnLeft"),
  "markdown.table.column.after": inTable("table.insertColumnRight"),
  "markdown.table.column.left": moves("left"),
  "markdown.table.column.right": moves("right"),
  "markdown.table.column.delete": inTable("table.deleteColumn"),
  "rich.table.merge": { command: "table.merge", active: () => null, can: (s) => s.cmd?.cells?.merge === true },
  "rich.table.split": { command: "table.split", params: () => splitParams(CELL_SPLITS[0]!), active: () => null, can: (s) => s.cmd?.cells?.split === true },
};

/** Le quadre dal loro posto sulla tastiera americana, dove un'altra le scrive altrove (come `e.code` nel simulatore). */
const BY_PLACE: Readonly<Record<string, string>> = { BracketRight: "rich.font.grow", BracketLeft: "rich.font.shrink" };

/** Le scorciatoie del vassoio che non sono azioni della shell (`dxKey` del simulatore). */
export const BAR_KEYS: Readonly<Record<string, DocAction>> = {
  "Mod-Alt-f": inserts("references.footnote", {}),
  "Mod-Alt-d": inserts("references.endnote", {}),
};

export interface DocActionDeps {
  state(): BarState;
  /** Lo stato può essere di prima dei tasti appena dati: si decide al turno del comando. */
  late(): boolean;
  /** Si scrive adesso: non in sola lettura, non in Lettura, e il file si è aperto. */
  editable(): boolean;
  send(command: string, params?: Params, extra?: { readonly decide: DxDecide }): void;
  undo(step: -1 | 1): void;
  /** Apre un commento nuovo; assente dove i commenti non hanno un pannello. */
  readonly comment?: () => void;
  /** Il modulo del link, sul testo. */
  link(): void;
  /** Il riquadro del testo scelto, sullo schermo; `null` senza una selezione. */
  readonly selectionBox?: () => SelectionBox | null;
  subscribe(listener: () => void): () => void;
}

/** Dà un'azione: coi parametri di adesso, o se lo stato può essere vecchio con quelli del suo turno. */
function give(action: DocAction, deps: DocActionDeps): void {
  if (!deps.late()) return deps.send(action.command, action.params?.(deps.state()));
  deps.send(action.command, undefined, {
    decide: async (turn) => {
      const now = { ...deps.state(), cmd: await turn.state([action.command]) };
      if (now.cmd.disabled.includes(action.command) || action.can?.(now) === false) return null;
      return action.params?.(now);
    },
  });
}

/** Le azioni per la shell: lo stesso stato e gli stessi comandi del vassoio. */
export function docEditorActions(deps: DocActionDeps): SurfaceEditorActions {
  const special = new Set(["text.undo", "text.redo", "rich.link", ...(deps.comment ? ["rich.comment"] : [])]);
  const known = (id: string): boolean => id in DOC_ACTIONS || special.has(id);
  const stateOf = (id: string): EditorActionState => {
    const s = deps.state();
    if (id === "text.undo" || id === "text.redo") {
      return { enabled: deps.editable() && (id === "text.undo" ? s.cmd?.undo : s.cmd?.redo) === true, active: null };
    }
    if (id === "rich.comment") return { enabled: deps.editable() && s.cmd?.selection === true, active: null };
    if (id === "rich.link") {
      return { enabled: deps.editable() && !!s.cmd && !s.cmd.disabled.includes("insert.link"), active: !!s.cmd?.link };
    }
    const action = DOC_ACTIONS[id];
    if (!action) return { enabled: false, active: null };
    return { enabled: deps.editable() && !!s.cmd && !s.cmd.disabled.includes(action.command) && (action.can?.(s) ?? true), active: action.active(s) };
  };
  return {
    has: known,
    editable: () => deps.editable(),
    state: stateOf,
    run(id) {
      // Con lo stato vecchio il tasto si prende comunque: se non si può, lo dirà il turno.
      if (!known(id) || !(deps.late() ? deps.editable() : stateOf(id).enabled)) return false;
      if (id === "text.undo" || id === "text.redo") deps.undo(id === "text.undo" ? -1 : 1);
      else if (id === "rich.comment") deps.comment?.();
      else if (id === "rich.link") deps.link();
      else give(DOC_ACTIONS[id]!, deps);
      return true;
    },
    chord: (id) => (known(id) ? RICH_CHORDS[id] ?? null : null),
    subscribe: (listener) => deps.subscribe(listener),
    ...(deps.selectionBox ? { selectionBox: deps.selectionBox } : {}),
  };
}

/** Il riquadro che tiene i rettangoli della selezione già dipinti nel piano del contenuto. */
export function selectionBoxOf(content: HTMLElement): SelectionBox | null {
  const rects = [...(content.querySelector(".dx-sels")?.children ?? [])].map((el) => el.getBoundingClientRect());
  if (rects.length === 0) return null;
  return {
    left: Math.min(...rects.map((r) => r.left)),
    top: Math.min(...rects.map((r) => r.top)),
    right: Math.max(...rects.map((r) => r.right)),
    bottom: Math.max(...rects.map((r) => r.bottom)),
  };
}

/**
 * Il tasto premuto col fuoco nel documento, se è una scorciatoia del
 * documento: lo esegue e dice `true`. Annulla e ripeti li prende già il
 * campo del testo; qui restano per il fuoco sul resto del riquadro.
 */
export function runDocKey(event: KeyboardEvent, actions: SurfaceEditorActions, deps: DocActionDeps): boolean {
  if (!deps.editable()) return false;
  const platform = keyboardPlatform(globalThis.navigator?.platform ?? "");
  for (const [id, chord] of Object.entries(RICH_CHORDS)) {
    if (!actions.has(id) || !matchesBinding(event, chord, platform)) continue;
    return actions.run(id);
  }
  for (const [chord, action] of Object.entries(BAR_KEYS)) {
    if (!matchesBinding(event, chord, platform)) continue;
    const s = deps.state();
    if (!deps.late() && (!s.cmd || s.cmd.disabled.includes(action.command))) return false;
    give(action, deps);
    return true;
  }
  // Per ultimo: il segno che il tasto scrive (il «+» italiano sta sulla quadra chiusa) vince sul posto.
  const placed = BY_PLACE[event.code];
  const mod = platform === "mac" ? event.metaKey : event.ctrlKey;
  return placed !== undefined && mod && !event.altKey && !event.shiftKey ? actions.run(placed) : false;
}
