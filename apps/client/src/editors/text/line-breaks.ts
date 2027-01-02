// Gli a capo del testo che l'editor scrive nella nota (#390, #394, #397).
//
// In una nota tutta CRLF l'editor ha il separatore `\r\n` (engine.ts), e
// CodeMirror divide il testo inserito solo lì: un "\n" nudo resterebbe dentro
// la riga, e il file uscirebbe con a capo misti.
//
// Chi compone un inserimento lo fa con "\n", come `doc.sliceString` senza
// separatore: ogni a capo conta una posizione, come nel documento, qualunque
// sia il separatore, e i conti dei posti (cursore, selezioni, blocchi
// spostati) tornano. Solo il testo che entra nella nota prende gli a capo
// dello stato, con `withLineBreaks`; le lunghezze si contano prima.
//
// La regola che vale per ogni inserimento, anche di chi non passa di qui (la
// modalità Vim, gli appunti, un comando nuovo), è `insertedLineBreaks`: un
// filtro sulle transazioni che porta gli a capo nudi al separatore della nota.
import { EditorState, Prec, StateEffect, StateField, Text, type ChangeSpec, type Extension } from "@codemirror/state";
import { normalizedToSourceIndex } from "../../rules/offsets";

/// `text`, con le righe divise da "\n", pronto da inserire in `state`.
export function withLineBreaks(state: EditorState, text: string): string {
  const nl = state.lineBreak;
  return nl === "\n" ? text : text.split("\n").join(nl);
}

/// Il testo della nota **com'è nel file**, coi suoi a capo: per gli appunti e
/// per i byte sul disco, dove un `\r\n` deve restare tale.
///
/// Non dà posizioni. In una nota CRLF ogni suo a capo sono due caratteri, e un
/// `indexOf` o una lunghezza presi da qui sbagliano di uno per riga. Chi cerca
/// un posto, o confronta con un testo scritto con "\n", legge con
/// `state.doc.sliceString(from, to)`. `check-line-breaks.mjs` rifiuta
/// `sliceDoc` in ogni altro posto.
export function fileText(state: EditorState, from?: number, to?: number): string {
  return state.sliceDoc(from, to);
}

const setSource = StateEffect.define<string | null>();

/// Il testo com'è arrivato, quando `fileText` non saprebbe ridarlo: un file con
/// a capo misti (CRLF e LF), che nel documento ha soltanto "\n". `null` se i
/// due testi sono uguali, e da quando la nota cambia: da lì in poi il testo
/// che si salva è quello di `fileText`.
const givenSource = StateField.define<string | null>({
  create: () => null,
  update(value, tr) {
    let next = tr.docChanged ? null : value;
    for (const effect of tr.effects) if (effect.is(setSource)) next = effect.value;
    return next;
  },
});

const kept = (source: string, rendered: string): string | null => (source === rendered ? null : source);

/// Lo stato ricorda `source`, il testo con cui la nota si apre.
export function openedFrom(source: string, lineBreak: string): Extension {
  const rendered = source.replace(/\r\n?|\n/g, lineBreak);
  return givenSource.init(() => kept(source, rendered));
}

/// L'effetto che ricorda `source` per un documento che, coi suoi a capo, è
/// `rendered`; `null` se lo stato lo ricorda già così.
export function sourceEffect(state: EditorState, source: string, rendered: string, changed: boolean): StateEffect<string | null> | null {
  const next = kept(source, rendered);
  const now = changed ? null : state.field(givenSource, false) ?? null;
  return next === now ? null : setSource.of(next);
}

/// Il testo della nota byte per byte com'è nel file, anche con a capo misti:
/// da qui si contano le posizioni che i comandi leggono sul disco. `from` e
/// `to` sono posizioni del documento.
export function sourceText(state: EditorState, from = 0, to = state.doc.length): string {
  const source = state.field(givenSource, false) ?? null;
  if (source === null) return fileText(state, from, to);
  if (from === 0 && to === state.doc.length) return source;
  return source.slice(normalizedToSourceIndex(source, from), normalizedToSourceIndex(source, to));
}

/// Dove cade la posizione `pos` del documento in `sourceText(state)`.
export function sourceOffset(state: EditorState, pos: number): number {
  const source = state.field(givenSource, false) ?? null;
  if (source !== null) return normalizedToSourceIndex(source, pos);
  return state.lineBreak === "\n" ? pos : pos + state.doc.lineAt(pos).number - 1;
}

/// Un testo venuto da fuori (gli appunti, il convertitore dell'HTML), con a
/// capo di qualunque forma, come righe vere di un documento: va bene in ogni
/// nota, e la sua lunghezza conta un a capo una posizione.
export function textLines(text: string): Text {
  return Text.of(text.split(/\r\n?|\n/));
}

const BARE_BREAK = /\r\n?|\n/g;

/// In una nota con un separatore diverso da "\n", ogni "\n" o "\r" nudo nel
/// testo che una transazione inserisce diventa un a capo vero della nota.
/// Un a capo nudo e un a capo vero contano entrambi una posizione, quindi la
/// selezione e gli effetti della transazione restano quelli; la correzione
/// viaggia nella stessa transazione (stesso passo di annullamento). Un
/// inserimento già fatto di righe vere, come quelli di `withLineBreaks`, non
/// ha niente da correggere.
///
/// Passa prima di ogni altro filtro, che così conta le righe della nota e non
/// caratteri dentro una riga, e di nuovo dopo tutti, per ciò che loro scrivono.
export function insertedLineBreaks(): Extension {
  return [Prec.lowest(lineBreakFilter()), Prec.highest(lineBreakFilter())];
}

function lineBreakFilter(): Extension {
  return EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged || tr.startState.lineBreak === "\n") return tr;
    const lineBreak = tr.startState.lineBreak;
    const fixes: ChangeSpec[] = [];
    tr.changes.iterChanges((_fromA, _toA, fromB, _toB, inserted) => {
      let at = fromB;
      for (const line of inserted.iterLines()) {
        // Dentro una riga il separatore non c'è: ogni a capo nudo è un
        // carattere solo, e diventa un a capo solo.
        for (const match of line.matchAll(BARE_BREAK)) {
          fixes.push({ from: at + match.index, to: at + match.index + match[0].length, insert: lineBreak });
        }
        at += line.length + 1;
      }
    });
    if (fixes.length === 0) return tr;
    return [tr, { changes: fixes, sequential: true }];
  });
}
