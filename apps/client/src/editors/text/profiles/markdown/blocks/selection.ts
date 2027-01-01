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
  type ChangeSet,
  EditorSelection,
  EditorState,
  type Extension,
  Facet,
  Prec,
  StateEffect,
  StateField,
  type Text,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, keymap, type KeyBinding, ViewPlugin } from "@codemirror/view";
import { getCM } from "@replit/codemirror-vim";
import { isolateHistory } from "@codemirror/commands";
import { offerUndo, undoOffers } from "../undo-offer";
import { liveStrings } from "../strings";
import { blockGesture } from "../block-gesture";
import { chosenPieces, copiedText } from "../comments/copy";
import { copyWithoutIds } from "../block-id";
import { fileText, withLineBreaks } from "../../../line-breaks";
import { concentrating } from "../../../../../state/concentration";
import { armTabExit } from "../../../tab-exit";
import { blockModel, blockStartingAt, innermostAt, kindName, type Block } from "./model";
import { pinnedHeadCount } from "./header-guard";
import { breaks, closerOf, type Gone } from "./pieces";
import { type BlockRun, gapBetween, goneRanges, runParts, runText, siblingsOf } from "./move";
import { sealed } from "./seams";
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

/// `spanOf` di una tratta tenuta da prima: `null` se il testo è cambiato e i
/// suoi blocchi non ci sono più.
export function heldSpan(blocks: readonly Block[], run: BlockRun): { from: number; to: number } | null {
  return blocks[run.first] && blocks[run.last] ? spanOf(blocks, run) : null;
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

/// Le righe vuote che vanno via con la tratta: quelle dopo, o quelle prima se
/// è l'ultima dei fratelli o se sono meno. Resta la più larga delle due, come
/// quando la tratta si sposta: eliminare l'ultima voce di un elenco non attacca
/// all'elenco il testo dopo. Accanto al testo di nessuno
/// (`pieces.ts`) decide `goneRanges`.
function removalRange(state: EditorState, blocks: readonly Block[], run: BlockRun): { from: number; to: number } {
  const sibs = siblingsOf(blocks, run.first);
  const a = sibs.indexOf(run.first);
  const b = sibs.indexOf(run.last);
  const span = spanOf(blocks, run);
  const above = a > 0 ? blocks[sibs[a - 1]!]!.to : -1;
  const below = b + 1 < sibs.length ? blocks[sibs[b + 1]!]!.from : -1;
  const wider = above >= 0 && below >= 0 && breaks(state.doc.sliceString(span.to, below)) > breaks(state.doc.sliceString(above, span.from));
  if (below >= 0 && !wider) return { from: span.from, to: below };
  if (above >= 0) return { from: above, to: span.to };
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

/// Un tratto che comincia in fondo alle proprietà, un a capo più in là: il testo
/// che resta è lo stesso, e la loro riga di chiusura, che nessun gesto può
/// toccare (`properties.ts`), non c'entra.
function belowProperties(state: EditorState, blocks: readonly Block[], gone: Gone): Gone {
  if (blocks[0]?.kind !== "frontmatter" || gone.from !== blocks[0].to || gone.to === gone.from) return gone;
  const next = gone.insert === "" && gone.to < state.doc.length ? 1 : 0;
  return { from: gone.from + 1, to: gone.to + next, insert: "" };
}

/// Le modifiche che tolgono la tratta, il testo tolto e dove va il cursore.
/// I vicini che si ritrovano attaccati restano quelli di prima (`seams.ts`).
function removal(state: EditorState, blocks: readonly Block[], run: BlockRun): { changes: ChangeSet; at: number; text: string } {
  const gone = goneRanges(state, blocks, run, removalRange(state, blocks, run)).map((each) => belowProperties(state, blocks, each));
  const plain = state.changes(gone.map(({ from, to, insert }) => ({ from, to, insert: withLineBreaks(state, insert) })));
  const { changes, put } = sealed(state, plain, "delete.block");
  return {
    changes,
    at: put(gone[0]!.from),
    text: gone.map(({ from, to }) => fileText(state, from, to)).join(""),
  };
}

/// Toglie la tratta con le sue righe vuote, in una transazione e in un passo
/// d'annullamento suo. L'avviso «Eliminato» ha «Annulla», come nel prototipo
/// (`undo-offer.ts`): l'avviso dice anche la frase alla regione viva, che il
/// moto dei blocchi allora non ripete.
export function deleteRun(state: EditorState, blocks: readonly Block[], run: BlockRun): TransactionSpec {
  const { changes, at, text } = removal(state, blocks, run);
  const message = deletedPhrase(blocks, run);
  return {
    changes,
    selection: EditorSelection.cursor(at),
    effects: [setBlockSelection.of(null), offerUndo.of({ message, hint: liveStrings.t("blocks.deleted.undo"), at, text })],
    annotations: [blockGesture.of({ kind: "gone", say: "" }), isolateHistory.of("full")],
    userEvent: "delete.block",
    scrollIntoView: true,
  };
}

/// Il taglio di una tratta: la toglie come `deleteRun`, senza l'avviso (ciò
/// che è andato via sta negli appunti); il moto dice la frase.
export function cutRun(state: EditorState, blocks: readonly Block[], run: BlockRun): TransactionSpec {
  const { changes, at } = removal(state, blocks, run);
  return {
    changes,
    selection: EditorSelection.cursor(at),
    effects: setBlockSelection.of(null),
    annotations: [blockGesture.of({ kind: "gone", say: deletedPhrase(blocks, run) }), isolateHistory.of("full")],
    userEvent: "delete.cut",
    scrollIntoView: true,
  };
}

/// La copia della tratta, senza gli indirizzi e senza il testo di nessuno in
/// mezzo; `place` porta una posizione della tratta nella copia.
export function copyRun(state: EditorState, blocks: readonly Block[], run: BlockRun): { text: string; place(pos: number): number } {
  const whole = runText(state, blocks, run);
  let text = "";
  let last = 0;
  const parts = whole.parts.map(({ at, from, to }) => {
    text += whole.text.slice(last, at);
    last = at + (to - from);
    const copy = copyWithoutIds(state, from, to);
    const start = text.length;
    text += copy.text;
    return { from, to, start, place: copy.place };
  });
  return {
    text,
    place(pos) {
      const part = parts.find((each) => pos <= each.to) ?? parts[parts.length - 1]!;
      return part.start + part.place(Math.max(part.from, Math.min(part.to, pos)));
    },
  };
}

/// Mette una copia della tratta subito dopo, con le stesse righe vuote che la
/// separano dal fratello vicino, e seleziona la copia. Due testi attaccati si
/// leggerebbero insieme: fra loro c'è sempre una riga vuota.
export function duplicateRun(state: EditorState, blocks: readonly Block[], run: BlockRun): TransactionSpec {
  const sibs = siblingsOf(blocks, run.first);
  const a = sibs.indexOf(run.first);
  const b = sibs.indexOf(run.last);
  const span = spanOf(blocks, run);
  // Con "\n", come `sliceString`: le lunghezze sono posizioni del documento.
  const doc = state.doc;
  const near = [
    b + 1 < sibs.length ? doc.sliceString(span.to, blocks[sibs[b + 1]!]!.from) : null,
    a > 0 ? doc.sliceString(blocks[sibs[a - 1]!]!.to, span.from) : null,
  ].find((gap) => gap !== null && gap.trim() === "") ?? (blocks[run.first]!.parent >= 0 ? "\n" : "\n\n");
  const gap = gapBetween(blocks[run.last]!, blocks[run.first]!, near);
  const { text, place } = copyRun(state, blocks, run);
  // Un blocco lasciato aperto in fondo alla nota si chiude, o la copia sarebbe sua.
  const closer = closerOf(state, blocks[run.last]!);
  const before = (closer && `\n${closer}`) + gap;
  const plain = state.changes({ from: span.to, insert: withLineBreaks(state, before + text) });
  const { changes, put } = sealed(state, plain, "input.duplicate");
  const from = put(span.to + before.length);
  const to = put(span.to + before.length + text.length);
  const value: BlockSelection = { anchor: from, head: put(span.to + before.length + place(blocks[run.last]!.from)), depth: blocks[run.first]!.depth };
  return {
    changes,
    selection: EditorSelection.single(from, to),
    effects: setBlockSelection.of(value),
    annotations: blockGesture.of({ kind: "born", lead: { from, to } }),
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

/// Il blocco vicino. La testata (il frontmatter e l'H1 ripiegato nel titolo)
/// non si sceglie: un Canc dopo porterebbe via le proprietà.
function step(dir: -1 | 1, extend: boolean): Command {
  return whenSelected((view, blocks, selected) => {
    const sibs = siblingsOf(blocks, selected.head);
    const at = sibs.indexOf(selected.head) + dir;
    if (at < 0 || at >= sibs.length || (dir < 0 && at < pinnedHeadCount(view.state, blocks, sibs))) return true;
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
  const out = [];
  for (const { from, to } of runParts(state, blocks, run)) {
    for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n++) {
      out.push(selectedLine.range(state.doc.line(n).from));
    }
  }
  return Decoration.set(out);
});

/// I blocchi scelti, o `null` senza una selezione di blocchi.
function chosenRun(state: EditorState): { blocks: readonly Block[]; run: BlockRun } | null {
  const value = state.field(blockSelection, false);
  const blocks = value ? modelOf(state) : [];
  const run = value ? runOfSelection(blocks, value) : null;
  return run && { blocks, run };
}

/// Copiare e tagliare prendono i soli blocchi scelti, senza il testo di
/// nessuno in mezzo: gli appunti e il menu li leggono da qui.
const pieces = chosenPieces.of((state) => {
  const chosen = chosenRun(state);
  return chosen && { ranges: runParts(state, chosen.blocks, chosen.run), cut: () => cutRun(state, chosen.blocks, chosen.run) };
});

/// Tagliare toglie anche le righe vuote che restavano; copiare scrive il
/// Markdown dei blocchi, che è già la selezione sotto se in mezzo non c'è il
/// testo di nessuno.
const clipboard = EditorView.domEventHandlers({
  copy(event, view) {
    const chosen = event.clipboardData ? chosenRun(view.state) : null;
    if (!chosen || runParts(view.state, chosen.blocks, chosen.run).length < 2) return false;
    event.preventDefault();
    event.clipboardData!.setData("text/plain", copiedText(view.state));
    return true;
  },
  cut(event, view) {
    if (view.state.readOnly || !event.clipboardData) return false;
    const chosen = chosenRun(view.state);
    if (!chosen) return false;
    event.preventDefault();
    const { state } = view;
    view.dispatch(cutRun(state, chosen.blocks, chosen.run));
    // Se un filtro rifiuta di toglierli, i blocchi non sono tagliati.
    if (!view.state.doc.eq(state.doc)) event.clipboardData.setData("text/plain", copiedText(state));
    return true;
  },
});

/// Il testo di `part` fuori dai tratti `gone`, in ordine.
function outside(state: EditorState, part: { from: number; to: number }, gone: readonly { from: number; to: number }[]): string {
  let text = "";
  let at = part.from;
  for (const { from, to } of gone) {
    text += state.doc.sliceString(at, Math.max(at, Math.min(from, part.to)));
    at = Math.min(part.to, Math.max(at, to));
  }
  return text + state.doc.sliceString(at, part.to);
}

/// Ogni comando che cancella la selezione (una parola, la riga, un tasto del
/// telefono, una voce di menu) toglie i blocchi scelti e nient'altro: la
/// selezione sotto copre anche il testo di nessuno in mezzo. Un comando che
/// toglie altro, o al loro posto scrive (la × di una scheda, una nota a piè di
/// pagina coi suoi rimandi, un rientro), resta com'è.
const deletesBlocks = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !tr.isUserEvent("delete") || tr.annotation(blockGesture)) return tr;
  const state = tr.startState;
  const chosen = chosenRun(state);
  if (!chosen) return tr;
  const span = spanOf(chosen.blocks, chosen.run);
  const gone: { from: number; to: number }[] = [];
  let mine = true;
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    mine &&= inserted.length === 0 && from >= span.from - 1 && to <= span.to + 1;
    gone.push({ from, to });
  });
  if (!mine || runParts(state, chosen.blocks, chosen.run).some((part) => outside(state, part, gone).trim() !== "")) return tr;
  return (tr.isUserEvent("delete.cut") ? cutRun : deleteRun)(state, chosen.blocks, chosen.run);
});

/// Incollare sopra una tratta con del testo di nessuno in mezzo: la selezione
/// sotto copre anche lui, e se ne andrebbe con i blocchi. Il testo incollato
/// prende il posto del primo tratto, gli altri se ne vanno da soli.
const pasteKeepsRest = EditorState.transactionFilter.of((tr) => {
  const state = tr.startState;
  const value = tr.docChanged && tr.isUserEvent("input") ? state.field(blockSelection, false) : null;
  if (!value) return tr;
  const blocks = modelOf(state);
  const run = runOfSelection(blocks, value);
  const parts = run ? runParts(state, blocks, run) : [];
  if (!run || parts.length < 2) return tr;
  const span = spanOf(blocks, run);
  const inserts: Text[] = [];
  let others = false;
  tr.changes.iterChanges((from, to, _fromB, _toB, text) => {
    if (from === span.from && to === span.to) inserts.push(text);
    else others = true;
  });
  const insert = inserts[0];
  if (!insert || others) return tr;
  // Un comando che avvolge la scelta (un callout, le colonne) scrive già lui il
  // testo in mezzo.
  const between = parts.slice(1).flatMap((part, k) => state.doc.sliceString(parts[k]!.to, part.from).split("\n")).map((line) => line.trim());
  const wrapped = insert.toString();
  if (!tr.isUserEvent("input.paste") && between.every((line) => wrapped.includes(line))) return tr;
  const rest = goneRanges(state, blocks, run, span).slice(1);
  return {
    changes: [{ ...parts[0]!, insert }, ...rest.map(({ from, to, insert: gap }) => ({ from, to, insert: withLineBreaks(state, gap) }))],
    selection: EditorSelection.cursor(parts[0]!.from + insert.length),
    effects: tr.effects,
    userEvent: tr.annotation(Transaction.userEvent),
    scrollIntoView: true,
  };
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
  pieces,
  // Prima degli altri filtri, che leggono la cancellazione già giusta.
  Prec.lowest(deletesBlocks),
  pasteKeepsRest,
  Prec.high(noTyping),
  Prec.high(keymap.of(blockSelectionKeys)),
];
