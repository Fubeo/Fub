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
// scrivere. Se quel testo è già avvolto da un tag di colore, cambia la sua
// classe invece di avvolgerlo di nuovo; «Predefinito» toglie la classe, e con
// l'ultima il tag.
import { EditorSelection, type ChangeSpec, type EditorState, type StateCommand, type StateEffect } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import { CONTENT_COLORS } from "../../../../ui/sanitize";
import { blockGesture } from "./block-gesture";
import { textEnd } from "./block-id";
import { openedPair } from "./empty-pair";
import { closedAt, textParts } from "./format-toggle";
import { isStrictlyInsideCode } from "./parser";
import { liveStrings } from "./strings";
import { calloutMark, fixedLine } from "./text-parts";
import { colorClasses } from "./render-inline";

export type ContentColor = (typeof CONTENT_COLORS)[number];
/// Il testo o il fondo.
export type ColorKind = "text" | "fill";

export { CONTENT_COLORS };

const PREFIX = { text: "fub-color-", fill: "fub-bg-" } as const;
const ELEMENT = { text: "span", fill: "mark" } as const;

/// I segni di blocco all'inizio di una riga: rientro, citazione, titolo, voce
/// di lista, casella del compito. Il colore del blocco comincia dopo.
const BLOCK_MARKS = /^(?:\s*>\s?)*\s*(?:#{1,6}\s+|(?:[-*+]|\d{1,9}[.)])\s+(?:\[[^\]\r\n]\]\s+)?)?/u;

/// Il tratto su cui lavora «Colore»: la selezione principale, o il testo della
/// riga del cursore dopo i segni del blocco.
export function colorRange(state: EditorState): { from: number; to: number } | null {
  const main = state.selection.main;
  if (!main.empty) {
    // Di una scelta con più blocchi parla il primo (`per-block.ts`).
    const [first] = main.to <= state.doc.lineAt(main.from).to ? [main] : textParts(state, main.from, main.to, true);
    return (first && colorPieces(state, first.from, first.to)[0]) ?? null;
  }
  return lineText(state, main.head, main.head);
}

/// Un'immagine o un incorporamento da soli nella riga: dentro un tag non
/// sarebbero più un blocco, e non c'è testo da colorare.
const LONE_MEDIA = /^!(?:\[\[[^\]\n]*\]\]|\[[^\]\n]*\]\([^)\n]*\))$/;

/// Il testo delle righe da `from` a `to`, dopo i segni del blocco della prima e
/// quello del richiamo (`[!note]`). Di una tabella è la cella di `from`; dove
/// un tag guasterebbe la riga (proprietà, codice, formule, HTML) è niente.
export function lineText(state: EditorState, from: number, to: number): { from: number; to: number } | null {
  const line = state.doc.lineAt(from);
  if (literalAt(state, from)) return null;
  const fixed = fixedLine(state.doc, line, syntaxTree(state));
  if (fixed) {
    const cell = fixed.cells.find((each) => each.from <= from && from <= each.to);
    return cell ? inside(state, cell.from, cell.to) : null;
  }
  const start = line.from + Math.max(BLOCK_MARKS.exec(line.text)?.[0].length ?? 0, calloutMark(line));
  const end = textEnd(state.doc.lineAt(Math.max(from, to)));
  if (start >= end || LONE_MEDIA.test(state.doc.sliceString(start, end).trim())) return null;
  return inside(state, start, end);
}

/// In `pos` non si scrive testo ma proprietà, codice o un segno del blocco: un
/// tag lì si leggerebbe.
function literalAt(state: EditorState, pos: number): boolean {
  return closedAt(state, pos) || isStrictlyInsideCode(state, pos);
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
  // Una scelta da dentro un tratto colorato a dentro un altro prende i loro
  // tag, o il colore nuovo comincerebbe in uno e finirebbe nell'altro.
  const open = OPEN_BEFORE.exec(state.doc.sliceString(Math.max(0, start - 120), start));
  const close = /^<\/(span|mark)>/i.exec(state.doc.sliceString(end, end + 7));
  if (open && close && !paired(state.doc.sliceString(start, end), open[1]!)) return { from: start - open[0].length, to: end + close[0].length };
  return { from: start, to: end };
}

/// I tratti di `start`–`end` che un colore può avvolgere. Una scelta che
/// comincia o finisce dentro un tratto già colorato ne prende un tag solo:
/// lì si divide, o i tag si incrocerebbero (`<a>…<b>…</a>…</b>`). Nessuno, se
/// fra i tag ci sono soltanto spazi. In una riga sola una scelta prende
/// interi i collegamenti che taglia, e di una tabella le celle (`textParts`);
/// di più righe i tratti sono già quelli.
export function colorPieces(state: EditorState, start: number, end: number): { from: number; to: number }[] {
  if (end > state.doc.lineAt(start).to) return piecesOf(state, start, end);
  const parts = [...textParts(state, start, end, true)];
  const blank = (from: number, to: number) => from >= to || !state.doc.sliceString(from, to).trim();
  // Gli spazi ai bordi della scelta si colorano con lei.
  if (parts.length === 1 && blank(start, parts[0]!.from) && blank(parts[0]!.to, end)) {
    return piecesOf(state, Math.min(start, parts[0]!.from), Math.max(end, parts[0]!.to));
  }
  return parts.flatMap((part) => piecesOf(state, part.from, part.to));
}

function piecesOf(state: EditorState, start: number, end: number): { from: number; to: number }[] {
  const whole = inside(state, start, end);
  const text = state.doc.sliceString(start, end);
  if (whole.from !== start || whole.to !== end || !/<\/?(?:span|mark)\b/i.test(text)) return [whole];
  const open: { name: string; from: number; to: number }[] = [];
  const alone: { from: number; to: number }[] = [];
  for (const tag of text.matchAll(/<(\/?)(span|mark)\b[^>]*>/gi)) {
    const at = { name: tag[2]!.toLowerCase(), from: start + tag.index, to: start + tag.index + tag[0].length };
    if (isStrictlyInsideCode(state, at.from)) continue;
    const pair = tag[1] ? open.map((each) => each.name).lastIndexOf(at.name) : -1;
    if (!tag[1]) open.push(at);
    else if (pair < 0) alone.push(at);
    // Quelli aperti dopo e rimasti senza chiusura sono soli anche loro.
    else alone.push(...open.splice(pair).slice(1));
  }
  const cuts = [...alone, ...open].sort((a, b) => a.from - b.from);
  return [...cuts, { from: end, to: end }].flatMap((cut, i) => {
    const from = i === 0 ? start : cuts[i - 1]!.to;
    return state.doc.sliceString(from, cut.from).trim() ? [inside(state, from, cut.from)] : [];
  });
}

/// In `text` ogni tag `name` che si chiude vi si era aperto, e viceversa.
function paired(text: string, name: string): boolean {
  let depth = 0;
  for (const [tag] of text.matchAll(new RegExp(`</?${name}\\b[^>]*>`, "gi"))) {
    depth += tag[1] === "/" ? -1 : 1;
    if (depth < 0) return false;
  }
  return depth === 0;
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
  // L'apertura di un tratto e la chiusura di un altro non sono un tag solo.
  if (!paired(state.doc.sliceString(from, to), name)) return null;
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

/// Una riga che aspetta il suo testo: vuota, o coi soli segni del blocco.
function waitsForText(state: EditorState, pos: number): boolean {
  const line = state.doc.lineAt(pos);
  return !literalAt(state, pos) && fixedLine(state.doc, line, syntaxTree(state)) === null
    && pos >= line.from + calloutMark(line) && !LONE_MEDIA.test(line.text.replace(BLOCK_MARKS, "").trim());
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
  // Una riga ancora vuota: c'è da fare solo se c'è un colore da dare. In una
  // scelta senza testo, niente.
  if (!range) return color && state.selection.main.empty && waitsForText(state, state.selection.main.head) ? { k: "empty" } : null;
  const wrapper = wrapperOf(state, range.from, range.to);
  const kept = (wrapper?.classes.split(" ") ?? []).filter((each) => !each.startsWith(PREFIX[kind]));
  const classes = colorClasses([...kept, ...(color ? [`${PREFIX[kind]}${color}`] : [])].join(" "));
  if (wrapper ? wrapper.classes === (classes ?? "") : !classes) return null;
  return { k: "change", range, wrapper, classes };
}

/// Se `setContentColor` agirebbe qui, senza costruire la transazione.
export function colorApplies(kind: ColorKind, color: ContentColor | null): (state: EditorState) => boolean {
  // Di più blocchi basta che uno abbia un colore da togliere: lo dice il comando.
  return (state) => {
    const { from, to, empty } = state.selection.main;
    if (color === null && to > state.doc.lineAt(from).to) return true;
    if (empty || to > state.doc.lineAt(from).to) return colorPlan(state, kind, color) !== null;
    return colorPieces(state, from, to).some((piece) => colorPlan(state, kind, color, piece) !== null);
  };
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
    // Il cursore resta sulla sua lettera; prima del testo ci entra, dopo le
    // chiusure resta dopo di loro.
    const set = state.changes(changes);
    const selection = at ? undefined : main.empty
      ? EditorSelection.cursor(main.head <= range.from ? range.from + shift : set.mapPos(main.head, -1))
      : EditorSelection.range(range.from + shift, range.to + shift);
    const lead = { from: state.doc.lineAt(range.from).from, to: range.to };
    const annotations = blockGesture.of({ kind: "color", lead, ...(color ? {} : { say: liveStrings.t("blocks.colored.none") }) });
    dispatch(state.update({ changes: set, selection, effects, userEvent: "input.format", scrollIntoView: true, annotations }));
    return true;
  };
}
