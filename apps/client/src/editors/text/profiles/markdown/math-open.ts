// La formula aperta nel campo visuale, chiesta con un gesto suo.
//
// «Si può aprire» e «si apre toccandola» sono due domande diverse. Con `mai` il
// LaTeX non si vede e toccare la formula è l'unico modo di scriverla; coi segni
// al cursore il clic mostra il LaTeX, e il campo visuale si chiede: il pulsante
// «Modifica» sulla resa, il tasto destro, il comando, «Formula» del «/» e di
// Inserisci. Qui sta quale formula è aperta così: finché lo è si vede disegnata
// anche col cursore addosso, ed è il campo a scriverla.
import { type EditorState, type StateCommand, StateEffect, StateField } from "@codemirror/state";
import { liveReveal, mathClassic } from "../../live-reveal";
import { formulaAt } from "./menu";
import { revealHeld } from "./reveal-hold";

/// Una formula si può aprire nel campo visuale: ovunque si scriva in Scrittura,
/// tranne coi tasti di Vim, che hanno il loro riquadro.
export function mathOpenable(state: EditorState): boolean {
  return !state.facet(mathClassic) && !state.readOnly;
}

/// Una formula si apre toccandola (un clic, le frecce): soltanto con `mai`.
export function mathTouchable(state: EditorState): boolean {
  return state.facet(liveReveal) === "mai" && mathOpenable(state);
}

/// La formula aperta: `from` è l'inizio della riga per un blocco `$$`, il primo
/// dollaro per una formula in riga.
export interface OpenFormula {
  readonly from: number;
  readonly to: number;
  readonly block: boolean;
}

/// Apre una formula, o con `null` la chiude. Chi lo manda ripete la selezione:
/// la Live rifà soltanto ciò che la selezione tocca.
export const setOpenFormula = StateEffect.define<OpenFormula | null>();

const field = StateField.define<OpenFormula | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) if (effect.is(setOpenFormula)) return effect.value;
    if (value === null) return null;
    // Il cursore mosso da chi scrive la chiude. Col tasto del mouse premuto no:
    // il LaTeX tornerebbe a vista sotto il puntatore, e il clic cadrebbe
    // altrove (`reveal-hold.ts`). La chiude il rilascio.
    const held = revealHeld(transaction.state);
    if (!held && (transaction.selection || revealHeld(transaction.startState))) return null;
    if (!transaction.docChanged) return value;
    // Una formula in riga svuotata e riscritta resta la stessa: ciò che entra
    // ai suoi bordi è suo. Prima di un blocco, ciò che entra è un'altra riga.
    return {
      from: transaction.changes.mapPos(value.from, value.block ? 1 : -1),
      to: transaction.changes.mapPos(value.to, 1),
      block: value.block,
    };
  },
});

export const openFormulaField = field;

/// La formula aperta adesso, o `null`.
export function openFormula(state: EditorState): OpenFormula | null {
  return state.field(field, false) ?? null;
}

/// La formula in riga fra `from` e `to` è aperta: si vede disegnata.
export function inlineFormulaOpen(state: EditorState, from: number, to: number): boolean {
  const open = openFormula(state);
  return open !== null && !open.block && open.from <= from && to <= open.to;
}

/// Il blocco `$$` la cui riga comincia in `from` è aperto.
export function blockFormulaOpen(state: EditorState, from: number): boolean {
  const open = openFormula(state);
  return open !== null && open.block && open.from === from;
}

/// Dove sta il TeX di un blocco `$$` che comincia in `from`: fra i dollari,
/// senza gli spazi e gli a capo che lo circondano. Un blocco vuoto
/// (`$$\n\n$$`) ha il TeX sulla riga dopo i dollari d'apertura.
export function blockTexRange(state: EditorState, from: number): { from: number; to: number } | null {
  const text = state.doc.sliceString(from, Math.min(state.doc.length, from + 200_000));
  // Prima dei dollari soltanto il rientro: in una citazione o in un elenco
  // ogni riga ha i suoi segni, e il blocco resta sorgente.
  const open = /^[ \t]*\$\$/.exec(text);
  if (!open) return null;
  const close = text.indexOf("$$", open[0].length);
  if (close < 0) return null;
  const inner = text.slice(open[0].length, close);
  const lead = inner.length - inner.trimStart().length;
  const trail = inner.length - inner.trimEnd().length;
  let start = open[0].length + lead;
  let end = close - trail;
  if (end < start) {
    // Tutto spazi: il TeX va dopo il primo a capo, se c'è.
    const newline = inner.indexOf("\n");
    start = end = open[0].length + (newline < 0 ? 0 : newline + 1);
  }
  return { from: from + start, to: from + end };
}

/// La formula in `pos` che il campo visuale sa aprire, o `null`. Un blocco in
/// una citazione o in un elenco no: ogni sua riga ha i segni di chi lo tiene.
export function openableFormula(state: EditorState, pos: number): OpenFormula | null {
  if (!mathOpenable(state) || state.field(field, false) === undefined) return null;
  const formula = formulaAt(state, pos);
  if (!formula) return null;
  if (!formula.block) return { from: formula.from, to: formula.to, block: false };
  const from = state.doc.lineAt(formula.container.from).from;
  return blockTexRange(state, from) ? { from, to: formula.container.to, block: true } : null;
}

/// «Modifica la formula» dalla tavolozza e dalla barra.
export const EDIT_FORMULA_ACTION = "markdown.math.edit";
/// La `x` delle formule. Libera nell'app e nei sistemi che conosciamo
/// (`RESERVED`, `ui/commands.ts`); sulla tastiera italiana AltGr+X non scrive
/// niente, mentre AltGr+E, la prima idea, è l'euro.
export const EDIT_FORMULA_CHORD = "Mod-Alt-x";

/// Chiede al plugin della vista di aprire la formula in `pos`: un comando
/// dell'editor ha lo stato, non la vista.
export const requestFormula = StateEffect.define<number>();

export const editFormulaCommand: StateCommand = ({ state, dispatch }) => {
  const { head } = state.selection.main;
  if (!openableFormula(state, head)) return false;
  dispatch(state.update({ effects: requestFormula.of(head) }));
  return true;
};

export const formulaAtCursor = (state: EditorState): boolean => openableFormula(state, state.selection.main.head) !== null;
