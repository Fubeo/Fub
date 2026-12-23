// La selezione di blocchi (H7): Esc seleziona il blocco del cursore, Shift-↑/↓
// allarga ai fratelli, ↑/↓ passano al blocco vicino, Canc e Backspace
// eliminano, Invio ed Esc tornano al testo; Mod-d la duplica e Mod-a la fa di
// tutti i blocchi (`keys.ts`, sopra la mappa del profilo). Esiste soltanto coi
// blocchi accesi (`editor.blocks`): spegnerli toglie il campo, e ciò che era
// scelto resta una selezione di testo. È della superficie,
// come la selezione di testo: un altro riquadro sulla stessa nota non la vede.
// Sotto c'è una selezione di CodeMirror che copre i blocchi interi, così
// copiare, tagliare e incollare lavorano sul loro Markdown senza un ramo a
// parte; il campo dice soltanto che quella selezione è «di blocchi».
import {
  EditorSelection,
  type EditorState,
  type Extension,
  Facet,
  Prec,
  StateEffect,
  StateField,
  type Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, keymap, type KeyBinding, ViewPlugin } from "@codemirror/view";
import { getCM } from "@replit/codemirror-vim";
import { isolateHistory } from "@codemirror/commands";
import { offerUndo, undoOffers } from "../undo-offer";
import { liveStrings } from "../strings";
import { blockGesture } from "../block-gesture";
import { copyWithoutIds } from "../block-id";
import { fileText, withLineBreaks } from "../../../line-breaks";
import { concentrating } from "../../../../../state/concentration";
import { armTabExit } from "../../../tab-exit";
import { blockModel, blockStartingAt, innermostAt, kindName, type Block } from "./model";
import { type BlockRun, siblingsOf } from "./move";
import { modelOf } from "./transform";

/// I due capi della selezione, come inizio del blocco e profondità: si
/// spostano con le modifiche e si ritrovano nel modello nuovo.
export interface BlockSelection {
  readonly anchor: number;
  readonly head: number;
  readonly depth: number;
}

export const setBlockSelection = StateEffect.define<BlockSelection | null>();

/// La tratta di fratelli della selezione, in ordine di documento.
export function runOfSelection(blocks: readonly Block[], selection: BlockSelection): (BlockRun & { anchor: number; head: number }) | null {
  const anchor = blockStartingAt(blocks, selection.anchor, selection.depth);
  const head = blockStartingAt(blocks, selection.head, selection.depth);
  if (anchor < 0 || head < 0 || blocks[anchor]!.parent !== blocks[head]!.parent) return null;
  return { first: Math.min(anchor, head), last: Math.max(anchor, head), anchor, head };
}

/// I byte che la tratta copre.
export function spanOf(blocks: readonly Block[], run: BlockRun): { from: number; to: number } {
  return { from: blocks[run.first]!.from, to: blocks[run.last]!.to };
}

function stillCovers(state: EditorState, selection: BlockSelection): boolean {
  const blocks = state.field(blockModel).blocks;
  const run = runOfSelection(blocks, selection);
  if (!run) return false;
  const span = spanOf(blocks, run);
  const { ranges, main } = state.selection;
  return ranges.length === 1 && main.from === span.from && main.to === span.to;
}

export const blockSelection = StateField.define<BlockSelection | null>({
  create: () => null,
  update(value, tr: Transaction) {
    for (const effect of tr.effects) if (effect.is(setBlockSelection)) return effect.value;
    if (!value || (!tr.docChanged && !tr.selection)) return value;
    const mapped = {
      anchor: tr.changes.mapPos(value.anchor, 1),
      head: tr.changes.mapPos(value.head, 1),
      depth: value.depth,
    };
    // Resta finché la selezione sotto copre ancora quei blocchi: un clic o un
    // incolla la fanno tornare testo (le battute non scrivono: `noTyping`).
    return stillCovers(tr.state, mapped) ? mapped : null;
  },
});

/// La transazione che seleziona la tratta `[anchor, head]` di fratelli.
export function selectBlocks(_state: EditorState, blocks: readonly Block[], anchor: number, head: number): TransactionSpec {
  const run = { first: Math.min(anchor, head), last: Math.max(anchor, head) };
  const span = spanOf(blocks, run);
  const count = siblingsOf(blocks, anchor).filter((i) => i >= run.first && i <= run.last).length;
  const value: BlockSelection = { anchor: blocks[anchor]!.from, head: blocks[head]!.from, depth: blocks[anchor]!.depth };
  return {
    selection: EditorSelection.single(span.from, span.to),
    effects: [setBlockSelection.of(value), EditorView.announce.of(selectedText(count))],
    scrollIntoView: true,
  };
}

function selectedText(count: number): string {
  return count === 1 ? liveStrings.t("blocks.selected.one") : liveStrings.t("blocks.selected.many", { count: String(count) });
}

/// Il blocco più interno sotto il cursore principale.
export function cursorBlock(state: EditorState, blocks: readonly Block[]): number {
  return innermostAt(blocks, state.selection.main.head);
}

/// Le righe vuote che vanno via con la tratta: quelle dopo, o, se è
/// l'ultima dei fratelli, quelle prima.
function removalRange(state: EditorState, blocks: readonly Block[], run: BlockRun): { from: number; to: number } {
  const sibs = siblingsOf(blocks, run.first);
  const a = sibs.indexOf(run.first);
  const b = sibs.indexOf(run.last);
  const span = spanOf(blocks, run);
  if (b + 1 < sibs.length) return { from: span.from, to: blocks[sibs[b + 1]!]!.from };
  if (a > 0) return { from: blocks[sibs[a - 1]!]!.to, to: span.to };
  // L'unico figlio: via anche l'a capo che lo legava al genitore.
  if (blocks[run.first]!.parent >= 0) {
    const line = state.doc.lineAt(span.from);
    return { from: Math.max(0, line.from - 1), to: span.to };
  }
  return span;
}

/// La frase di una tratta tolta: «Eliminato: Testo.», «Eliminati 3 blocchi.».
function deletedPhrase(blocks: readonly Block[], run: BlockRun): string {
  const count = siblingsOf(blocks, run.first).filter((i) => i >= run.first && i <= run.last).length;
  return count === 1
    ? liveStrings.t("blocks.deleted.one", { kind: kindName(blocks[run.first]!) })
    : liveStrings.t("blocks.deleted.many", { count: String(count) });
}

/// Toglie la tratta con le sue righe vuote, in una transazione e in un passo
/// d'annullamento suo. L'avviso «Eliminato» ha «Annulla», come nel prototipo
/// (`undo-offer.ts`): l'avviso dice anche la frase alla regione viva, che il
/// moto dei blocchi allora non ripete.
export function deleteRun(state: EditorState, blocks: readonly Block[], run: BlockRun): TransactionSpec {
  const range = removalRange(state, blocks, run);
  const message = deletedPhrase(blocks, run);
  return {
    changes: range,
    selection: EditorSelection.cursor(range.from),
    effects: [
      setBlockSelection.of(null),
      offerUndo.of({ message, hint: liveStrings.t("blocks.deleted.undo"), at: range.from, text: fileText(state, range.from, range.to) }),
    ],
    annotations: [blockGesture.of({ kind: "gone", say: "" }), isolateHistory.of("full")],
    userEvent: "delete.block",
    scrollIntoView: true,
  };
}

/// Il taglio di una tratta: la toglie come `deleteRun`, senza l'avviso (ciò
/// che è andato via sta negli appunti); il moto dice la frase.
export function cutRun(state: EditorState, blocks: readonly Block[], run: BlockRun): TransactionSpec {
  const range = removalRange(state, blocks, run);
  return {
    changes: range,
    selection: EditorSelection.cursor(range.from),
    effects: setBlockSelection.of(null),
    annotations: [blockGesture.of({ kind: "gone", say: deletedPhrase(blocks, run) }), isolateHistory.of("full")],
    userEvent: "delete.cut",
    scrollIntoView: true,
  };
}

/// Mette una copia della tratta subito dopo, con le stesse righe vuote che la
/// separano dal fratello vicino, e seleziona la copia.
export function duplicateRun(state: EditorState, blocks: readonly Block[], run: BlockRun): TransactionSpec {
  const sibs = siblingsOf(blocks, run.first);
  const a = sibs.indexOf(run.first);
  const b = sibs.indexOf(run.last);
  const span = spanOf(blocks, run);
  // Con "\n", come `sliceString`: le lunghezze sono posizioni del documento.
  const doc = state.doc;
  const gap = b + 1 < sibs.length
    ? doc.sliceString(span.to, blocks[sibs[b + 1]!]!.from)
    : a > 0 ? doc.sliceString(blocks[sibs[a - 1]!]!.to, span.from) : blocks[run.first]!.parent >= 0 ? "\n" : "\n\n";
  const { text, place } = copyWithoutIds(state, span.from, span.to);
  const from = span.to + gap.length;
  const value: BlockSelection = { anchor: from, head: from + place(blocks[run.last]!.from), depth: blocks[run.first]!.depth };
  return {
    changes: { from: span.to, insert: withLineBreaks(state, gap + text) },
    selection: EditorSelection.single(from, from + text.length),
    effects: setBlockSelection.of(value),
    annotations: blockGesture.of({ kind: "born", lead: { from, to: from + text.length } }),
    userEvent: "input.duplicate",
    scrollIntoView: true,
  };
}

type Command = (view: EditorView) => boolean;

/// Un comando che vale soltanto con una selezione di blocchi.
function whenSelected(run: (view: EditorView, blocks: readonly Block[], selected: ReturnType<typeof runOfSelection> & object) => boolean): Command {
  return (view) => {
    const value = view.state.field(blockSelection, false);
    if (!value) return false;
    const blocks = modelOf(view.state);
    const selected = runOfSelection(blocks, value);
    if (!selected) return false;
    return run(view, blocks, selected);
  };
}

/// Esc: seleziona il blocco del cursore, e soltanto lui. Con Vim acceso Esc
/// è di Vim. Fuori da un blocco (una riga vuota) o nel frontmatter, che la
/// testata mostra come proprietà, non seleziona niente: un Canc dopo non
/// deve toccare le proprietà (IMP-6106).
export const selectCursorBlock: Command = (view) => {
  if (view.composing || view.state.field(blockSelection, false) || vimOn(view)) return false;
  const blocks = modelOf(view.state);
  const index = cursorBlock(view.state, blocks);
  if (index < 0 || blocks[index]!.kind === "frontmatter") return false;
  view.dispatch(selectBlocks(view.state, blocks, index, index));
  return true;
};

/// Vim acceso sull'editor, in qualunque modo. (La classe `cm-vimMode` non
/// basta: Vim la toglie nel modo inserimento.)
export function vimOn(view: EditorView): boolean {
  return getCM(view) != null;
}

/// Vim acceso e fuori dal modo inserimento: i tasti sono suoi.
export function vimNormal(view: EditorView): boolean {
  if (!vimOn(view)) return false;
  const vim = (getCM(view)?.state as { vim?: { insertMode?: boolean } } | undefined)?.vim;
  return !vim?.insertMode;
}

/// Torna al testo, col cursore in fondo al blocco della testa.
const leave = whenSelected((view, blocks, selected) => {
  view.dispatch({ selection: EditorSelection.cursor(blocks[selected.head]!.to), effects: setBlockSelection.of(null), scrollIntoView: true });
  return true;
});

function step(dir: -1 | 1, extend: boolean): Command {
  return whenSelected((view, blocks, selected) => {
    const sibs = siblingsOf(blocks, selected.head);
    const at = sibs.indexOf(selected.head) + dir;
    if (at < 0 || at >= sibs.length) return true;
    const head = sibs[at]!;
    view.dispatch(selectBlocks(view.state, blocks, extend ? selected.anchor : head, head));
    return true;
  });
}

const remove = whenSelected((view, blocks, selected) => {
  if (view.state.readOnly) return false;
  view.dispatch(deleteRun(view.state, blocks, selected));
  return true;
});

/// Esc è dell'ospite dell'editor (`BlocksOptions.escapeLeaves`, una scheda
/// della lavagna): sul testo non seleziona il blocco, così l'ospite lo riceve
/// libero ed esce; una selezione di blocchi già fatta Esc la chiude ancora.
export const escapeLeaves = Facet.define<boolean, boolean>({ combine: (values) => values.some(Boolean) });

/// In concentrazione Esc sul testo è della shell, che ne esce (T24); una
/// selezione di blocchi già fatta Esc la chiude prima, come un menu aperto.
/// L'Esc preso qui concede anche l'uscita col Tab (UX-205, `armTabExit`):
/// senza, nel testo di una nota non c'era un Esc libero che la desse.
export const blockSelectionKeys: readonly KeyBinding[] = [
  {
    key: "Escape",
    run: (view) => {
      const taken = leave(view) || (!view.state.facet(escapeLeaves) && !concentrating() && selectCursorBlock(view));
      if (taken) armTabExit(view);
      return taken;
    },
  },
  { key: "Enter", run: leave },
  { key: "ArrowUp", run: step(-1, false) },
  { key: "ArrowDown", run: step(1, false) },
  { key: "Shift-ArrowUp", run: step(-1, true) },
  { key: "Shift-ArrowDown", run: step(1, true) },
  { key: "Delete", run: remove },
  { key: "Backspace", run: remove },
];

const selectedLine = Decoration.line({ class: "cm-fub-block-selected" });

const selectionDecorations = EditorView.decorations.compute([blockSelection, "doc"], (state): DecorationSet => {
  const value = state.field(blockSelection);
  if (!value) return Decoration.none;
  const blocks = state.field(blockModel).blocks;
  const run = runOfSelection(blocks, value);
  if (!run) return Decoration.none;
  const span = spanOf(blocks, run);
  const out = [];
  for (let n = state.doc.lineAt(span.from).number; n <= state.doc.lineAt(span.to).number; n++) {
    out.push(selectedLine.range(state.doc.line(n).from));
  }
  return Decoration.set(out);
});

/// Tagliare toglie anche le righe vuote che restavano; copiare scrive il
/// Markdown dei blocchi interi, che è già la selezione sotto.
const clipboard = EditorView.domEventHandlers({
  cut(event, view) {
    const value = view.state.field(blockSelection, false);
    if (!value || view.state.readOnly || !event.clipboardData) return false;
    const blocks = modelOf(view.state);
    const selected = runOfSelection(blocks, value);
    if (!selected) return false;
    const span = spanOf(blocks, selected);
    event.preventDefault();
    event.clipboardData.setData("text/plain", fileText(view.state, span.from, span.to));
    view.dispatch(cutRun(view.state, blocks, selected));
    return true;
  },
});

/// Con dei blocchi scelti le lettere e lo Spazio non scrivono al loro posto:
/// la selezione è di blocchi, non di testo (gesti-editor D-32, prototipo
/// 4411: lì un tasto qualsiasi non tocca i blocchi). Invio o Esc tornano al
/// testo; incollare resta un gesto voluto e sostituisce.
const noTyping = EditorView.inputHandler.of((view) => !view.state.readOnly && Boolean(view.state.field(blockSelection, false)));

const attributes = EditorView.editorAttributes.compute([blockSelection], (state): Record<string, string> =>
  state.field(blockSelection) ? { class: "cm-fub-blocks-selecting" } : {});

/// Dove un clic non toglie la selezione di blocchi: i menu e i pannelli che
/// agiscono su di lei (il menu del blocco, i suggerimenti, una finestra).
const KEEPS_SELECTION = ".context-menu, #context-menu, .cm-tooltip, [role=menu], [role=dialog]";

/// Un clic fuori dai blocchi toglie la selezione, anche sulla barra in alto
/// del foglio, come nel prototipo (riga 4340: `win click` fuori da `.blocks`
/// e dai menu). È il `click`, che arriva dopo il gesto del pulsante: un
/// pulsante agisce ancora sui blocchi scelti, poi la selezione si chiude. Un
/// trascinamento cominciato nel testo e finito fuori non conta (`pointerdown`).
const clickOutside = ViewPlugin.define((view) => {
  const win = view.dom.ownerDocument.defaultView ?? window;
  let downOutside = false;
  const outside = (target: EventTarget | null) =>
    target instanceof Node && !view.dom.contains(target) && !(target instanceof Element && target.closest(KEEPS_SELECTION));
  const down = (event: PointerEvent) => {
    downOutside = outside(event.target);
  };
  const click = (event: MouseEvent) => {
    if (!downOutside || !outside(event.target)) return;
    downOutside = false;
    const value = view.state.field(blockSelection, false);
    if (!value) return;
    // Come Invio (`leave`): il cursore in fondo al blocco della testa.
    const blocks = modelOf(view.state);
    const run = runOfSelection(blocks, value);
    view.dispatch({ ...(run ? { selection: EditorSelection.cursor(blocks[run.head]!.to) } : {}), effects: setBlockSelection.of(null) });
  };
  win.addEventListener("pointerdown", down, true);
  win.addEventListener("click", click);
  return {
    destroy() {
      win.removeEventListener("pointerdown", down, true);
      win.removeEventListener("click", click);
    },
  };
});

export const blockSelectionExtension: Extension = [
  clickOutside,
  blockSelection,
  undoOffers,
  selectionDecorations,
  attributes,
  clipboard,
  Prec.high(noTyping),
  Prec.high(keymap.of(blockSelectionKeys)),
];
