// Il blocco di codice fra recinti come sta scritto: dove comincia, la lingua,
// il codice senza i segni di ciò che lo contiene, e le modifiche che lo
// riguardano. Letture pure dello stato: la testata, il menu e la maniglia dei
// blocchi partono tutti da qui.
import { syntaxTree } from "@codemirror/language";
import type { EditorState, Line, TransactionSpec } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { fileText } from "../../line-breaks";

/// Un recinto di codice: la riga d'apertura, quella di chiusura se c'è, e il
/// corpo fra le due.
export interface CodeFence {
  readonly from: number;
  readonly to: number;
  readonly open: Line;
  readonly close: Line | null;
  /// Il segno d'apertura (```` ``` ```` o `~~~`) e l'info string.
  readonly mark: { from: number; to: number };
  readonly info: { from: number; to: number } | null;
  /// Il corpo, senza i recinti; `null` se non ha righe.
  readonly body: { from: number; to: number } | null;
  /// I pezzi del corpo che sono codice: in una citazione o in un elenco ogni
  /// riga ha il suo, senza il `> ` o il rientro del contenitore.
  readonly pieces: readonly { from: number; to: number }[];
}

function fenceOf(state: EditorState, node: SyntaxNode): CodeFence | null {
  const marks = node.getChildren("CodeMark");
  const opener = marks[0];
  if (!opener) return null;
  const doc = state.doc;
  const open = doc.lineAt(opener.from);
  const last = marks.length > 1 ? marks[marks.length - 1]! : null;
  const close = last && doc.lineAt(last.from).number !== open.number ? doc.lineAt(last.from) : null;
  const info = node.getChild("CodeInfo");
  const firstBody = open.number + 1;
  const lastBody = close ? close.number - 1 : doc.lineAt(node.to).number;
  const body = firstBody <= lastBody && firstBody <= doc.lines
    ? { from: doc.line(firstBody).from, to: doc.line(lastBody).to }
    : null;
  return {
    from: node.from, to: node.to, open, close, mark: { from: opener.from, to: opener.to },
    info: info ? { from: info.from, to: info.to } : null, body,
    pieces: node.getChildren("CodeText").map(({ from, to }) => ({ from, to })),
  };
}

/// Il recinto che contiene `pos`, o `null`.
export function codeFenceAt(state: EditorState, pos: number): CodeFence | null {
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1); node; node = node.parent) {
    if (node.name === "FencedCode") return fenceOf(state, node);
  }
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1); node; node = node.parent) {
    if (node.name === "FencedCode") return fenceOf(state, node);
  }
  return null;
}

/// Il codice, senza i recinti né i segni del contenitore: ciò che «Copia»
/// mette negli appunti.
export function codeBodyText(state: EditorState, fence: CodeFence): string {
  return fence.pieces.map(({ from, to }) => fileText(state, from, to)).join("");
}

/// La lingua nuova: si riscrive la prima parola dell'info string, e ciò che la
/// segue (`title="…"`, `{1,3}`) resta com'è. Tolta la lingua, quel che segue
/// diventerebbe la lingua: lì si scrive `text`.
export function setLanguage(state: EditorState, fence: CodeFence, language: string): TransactionSpec {
  const from = fence.info?.from ?? fence.mark.to;
  const info = fence.info ? state.doc.sliceString(from, fence.info.to) : "";
  const word = /^\S*/.exec(info)![0];
  const insert = language === "" && info.trim() !== word ? "text" : language;
  return { changes: { from, to: from + word.length, insert }, userEvent: "input" };
}

/// «Togli il blocco, tieni il testo»: se ne vanno i due recinti e le righe del
/// corpo restano dove sono, col `> ` o il rientro del loro contenitore.
export function unwrapFence(state: EditorState, fence: CodeFence): TransactionSpec {
  const { doc } = state;
  if (!fence.body) return { changes: { from: fence.from, to: fence.to }, userEvent: "input" };
  const first = doc.lineAt(fence.body.from);
  const start = Math.min(fence.pieces[0]?.from ?? first.to, first.to);
  const last = fence.close ? doc.line(fence.close.number - 1).to : fence.to;
  return {
    changes: [{ from: fence.from, to: start }, ...(last < fence.to ? [{ from: last, to: fence.to }] : [])],
    userEvent: "input",
  };
}
