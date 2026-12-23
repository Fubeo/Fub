// I colori del contenuto (K1): `<span class="fub-color-*">` per il testo,
// `<mark class="fub-bg-*">` per il fondo, i nove nomi di Notion. È HTML in
// riga che il provider conserva e la Lettura, la Live e l'export rendono
// (`colorClasses` in `render-inline.ts`, `content_classes` in `render.rs`); i
// colori veri li dà il tema.
//
// «Colore» lavora sulla selezione, o senza selezione sul testo della riga del
// cursore, dopo i segni del blocco; in una riga vuota apre la coppia vuota
// del colore, che aspetta la prima lettera e, come quella del grassetto
// (`empty-pair.ts`), se ne va se il cursore esce o si preme Esc senza
// scrivere. Se quel testo è già avvolto da un tag di colore, cambia la sua classe invece di avvolgerlo di nuovo; «Predefinito»
// toglie la classe, e con l'ultima il tag.
import { EditorSelection, type ChangeSpec, type EditorState, type StateCommand, type StateEffect } from "@codemirror/state";
import { CONTENT_COLORS } from "../../../../ui/sanitize";
import { blockGesture } from "./block-gesture";
import { textEnd } from "./block-id";
import { openedPair } from "./empty-pair";
import { textParts } from "./format-toggle";
import { liveStrings } from "./strings";
import { colorClasses } from "./render-inline";

export type ContentColor = (typeof CONTENT_COLORS)[number];
/// Il testo o il fondo.
export type ColorKind = "text" | "fill";

export { CONTENT_COLORS };

const PREFIX = { text: "fub-color-", fill: "fub-bg-" } as const;
const ELEMENT = { text: "span", fill: "mark" } as const;

/// I segni di blocco all'inizio di una riga: rientro, citazione, titolo, voce
/// di lista, casella del compito. Il colore del blocco comincia dopo.
const BLOCK_MARKS = /^(?:\s*>\s?)*\s*(?:#{1,6}\s+|(?:[-*+]|\d{1,9}[.)])\s+(?:\[[ xX]\]\s+)?)?/;

/// Il tratto su cui lavora «Colore»: la selezione principale, o il testo della
/// riga del cursore dopo i segni del blocco.
export function colorRange(state: EditorState): { from: number; to: number } | null {
  const main = state.selection.main;
  if (!main.empty) {
    // Di una scelta con più blocchi parla il primo (`per-block.ts`).
    const [first] = main.to <= state.doc.lineAt(main.from).to ? [main] : textParts(state, main.from, main.to, true);
    return first ? inside(state, first.from, first.to) : { from: main.from, to: main.to };
  }
  return lineText(state, main.head, main.head);
}

/// Il testo delle righe da `from` a `to`, dopo i segni del blocco della prima.
export function lineText(state: EditorState, from: number, to: number): { from: number; to: number } | null {
  const line = state.doc.lineAt(from);
  const start = line.from + (BLOCK_MARKS.exec(line.text)?.[0].length ?? 0);
  const end = textEnd(state.doc.lineAt(Math.max(from, to)));
  if (start >= end) return null;
  return inside(state, start, end);
}

/// Il tratto su cui lavorare in `start`–`end`.
function inside(state: EditorState, start: number, end: number): { from: number; to: number } {
  // Testo già avvolto per intero da un tag di colore (anche la coppia ancora
  // vuota di un «/Colore» di prima): il tratto è il suo interno, così il
  // colore nuovo cambia la classe del tag invece di avvolgerlo in un altro,
  // dove vincerebbe quello di dentro.
  const whole = WHOLE.exec(state.doc.sliceString(start, end));
  if (whole && colorClasses(whole[3] ?? whole[4] ?? "") && !whole[5]!.toLowerCase().includes(`</${whole[2]!.toLowerCase()}>`)) {
    return { from: start + whole[1]!.length, to: end - `</${whole[2]}>`.length };
  }
  return { from: start, to: end };
}

const WHOLE = /^(<(span|mark)\s+class\s*=\s*(?:"([^"]*)"|'([^']*)')\s*>)([\s\S]*)<\/\2>$/i;

/// Un tag di colore che avvolge esattamente `[from, to)`.
type Wrapper = { open: { from: number; to: number }; close: { from: number; to: number }; name: string; classes: string };

const OPEN_BEFORE = /<(span|mark)\s+class\s*=\s*(?:"([^"]*)"|'([^']*)')\s*>$/i;

function wrapperOf(state: EditorState, from: number, to: number): Wrapper | null {
  // Con "\n" fra le righe: la lunghezza del tag andato a capo è in posizioni
  // anche in una nota CRLF (#394).
  const before = state.doc.sliceString(Math.max(0, from - 120), from);
  const open = OPEN_BEFORE.exec(before);
  if (!open) return null;
  const classes = colorClasses(open[2] ?? open[3] ?? "");
  if (!classes) return null;
  const name = open[1]!.toLowerCase();
  const closing = `</${name}>`;
  if (state.doc.sliceString(to, to + closing.length).toLowerCase() !== closing) return null;
  return {
    open: { from: from - open[0].length, to: from },
    close: { from: to, to: to + closing.length },
    name,
    classes,
  };
}

/// I colori del tratto di «Colore»: quello del testo e quello del fondo.
export function colorsAt(state: EditorState): { text: ContentColor | null; fill: ContentColor | null } {
  const range = colorRange(state);
  const wrapper = range && wrapperOf(state, range.from, range.to);
  const pick = (kind: ColorKind): ContentColor | null => {
    const token = wrapper?.classes.split(" ").find((each) => each.startsWith(PREFIX[kind]));
    return (token?.slice(PREFIX[kind].length) as ContentColor | undefined) ?? null;
  };
  return { text: pick("text"), fill: pick("fill") };
}

/// Ciò che «Colore» farebbe sul tratto: niente (`null`), la coppia vuota in
/// una riga vuota, o il tag da cambiare, togliere o aggiungere con le sue
/// classi. È la decisione senza la transazione: la barra chiede per ogni
/// colore se il comando agirebbe, a ogni movimento del cursore e a ogni
/// cambio di scheda, e costruire una transazione per saperlo costava quanto
/// applicarla.
type ColorPlan =
  | { k: "empty" }
  | { k: "change"; range: { from: number; to: number }; wrapper: Wrapper | null; classes: string | null };

function colorPlan(state: EditorState, kind: ColorKind, color: ContentColor | null, at?: { from: number; to: number }): ColorPlan | null {
  if (state.readOnly) return null;
  const range = at ?? colorRange(state);
  // Una riga ancora vuota: c'è da fare solo se c'è un colore da dare.
  if (!range) return color ? { k: "empty" } : null;
  const wrapper = wrapperOf(state, range.from, range.to);
  const kept = (wrapper?.classes.split(" ") ?? []).filter((each) => !each.startsWith(PREFIX[kind]));
  const classes = colorClasses([...kept, ...(color ? [`${PREFIX[kind]}${color}`] : [])].join(" "));
  if (wrapper ? wrapper.classes === (classes ?? "") : !classes) return null;
  return { k: "change", range, wrapper, classes };
}

/// Se `setContentColor` agirebbe qui, senza costruire la transazione.
export function colorApplies(kind: ColorKind, color: ContentColor | null): (state: EditorState) => boolean {
  // Di più blocchi basta che uno abbia un colore da togliere: lo dice il comando.
  return (state) => (color === null && state.selection.main.to > state.doc.lineAt(state.selection.main.from).to) || colorPlan(state, kind, color) !== null;
}

/// Dà al tratto il colore `color` del testo o del fondo; `null` lo toglie.
/// `at` sceglie il tratto al posto della selezione (il menu del blocco).
export function setContentColor(kind: ColorKind, color: ContentColor | null, at?: { from: number; to: number }): StateCommand {
  return ({ state, dispatch }) => {
    const plan = colorPlan(state, kind, color, at);
    if (!plan) return false;
    if (plan.k === "empty") {
      // Una riga ancora vuota (il «/» appena scritto): la coppia vuota, col
      // cursore dentro, perché il colore valga per ciò che si scrive dopo.
      // È una coppia vuota come quella del grassetto: nella Live i tag non si
      // vedono, e se il cursore esce o Esc rinuncia prima della prima
      // lettera la coppia se ne va, senza lasciare un segno vuoto nel file.
      if (!color) return false;
      const head = state.selection.main.head;
      const open = `<${ELEMENT[kind]} class="${PREFIX[kind]}${color}">`;
      const close = `</${ELEMENT[kind]}>`;
      dispatch(state.update({
        changes: { from: head, insert: `${open}${close}` },
        selection: EditorSelection.cursor(head + open.length),
        effects: openedPair.of({ from: head, open: open.length, close: close.length }),
        userEvent: "input.format",
      }));
      return true;
    }
    const { range, wrapper, classes } = plan;
    let changes: ChangeSpec[];
    let shift: number;
    let effects: StateEffect<unknown>[] = [];
    if (wrapper) {
      if (classes) {
        const open = `<${wrapper.name} class="${classes}">`;
        changes = [{ from: wrapper.open.from, to: wrapper.open.to, insert: open }];
        shift = open.length - (wrapper.open.to - wrapper.open.from);
        // La coppia ancora vuota resta vuota: col colore nuovo aspetta
        // ancora la prima lettera, e se ne va come prima se non arriva.
        if (range.from === range.to) {
          effects = [openedPair.of({ from: wrapper.open.from, open: open.length, close: wrapper.close.to - wrapper.close.from })];
        }
      } else {
        changes = [{ from: wrapper.open.from, to: wrapper.open.to }, { from: wrapper.close.from, to: wrapper.close.to }];
        shift = -(wrapper.open.to - wrapper.open.from);
      }
    } else {
      if (!classes) return false;
      const name = ELEMENT[kind];
      const open = `<${name} class="${classes}">`;
      changes = [{ from: range.from, insert: open }, { from: range.to, insert: `</${name}>` }];
      shift = open.length;
    }
    const main = state.selection.main;
    const selection = at ? undefined : main.empty
      ? EditorSelection.cursor(Math.max(range.from + shift, main.head + shift))
      : EditorSelection.range(range.from + shift, range.to + shift);
    const lead = { from: state.doc.lineAt(range.from).from, to: range.to };
    const annotations = blockGesture.of({ kind: "color", lead, ...(color ? {} : { say: liveStrings.t("blocks.colored.none") }) });
    dispatch(state.update({ changes, selection, effects, userEvent: "input.format", scrollIntoView: true, annotations }));
    return true;
  };
}
