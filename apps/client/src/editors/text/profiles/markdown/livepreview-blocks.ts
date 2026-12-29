// Le righe di un blocco che la Live disegna senza un widget: i recinti di
// codice e il callout col cursore dentro.
import type { Text } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { calloutHead, opensQuoted } from "./callout-head";
import type { LiveDeco, Reveal } from "./livepreview-model";

/// I recinti (C1): con `riga` si vedono sempre, con `elemento` col cursore nel
/// blocco, con `mai` mai. Al loro posto la testata e una chiusura raccolta; a
/// vista tengono lo stesso spazio e i comandi della testata, e il codice non
/// si sposta entrando e uscendo.
export function decorateFence(node: SyntaxNode, doc: Text, reveal: Reveal, from: number, to: number, out: LiveDeco[]): void {
  if (node.name !== "FencedCode" || reveal.policy === "riga") return;
  const shown = reveal.policy === "elemento" && reveal.source(node.from, node.to, node.from);
  const marks = node.getChildren("CodeMark");
  const open = doc.lineAt(node.from);
  if (marks[0] && open.from >= from && open.from <= to) {
    const info = node.getChild("CodeInfo");
    const data = info ? doc.sliceString(info.from, info.to) : "";
    if (shown) out.push({ from: node.from, to: open.to, kind: "near" }, { from: open.to, to: open.to, kind: "code-tools", data });
    // Il rientro di un recinto dentro una voce sta sotto la testata: davanti a
    // lei la manderebbe a capo.
    else out.push({ from: /\S/.test(doc.sliceString(open.from, node.from)) ? node.from : open.from, to: open.to, kind: "code-header", data });
  }
  const last = marks.length > 1 ? marks[marks.length - 1]! : null;
  const close = last ? doc.lineAt(last.from) : null;
  if (close && close.number !== open.number && close.from >= from && close.from <= to) {
    if (shown) out.push({ from: close.from, to: close.from, kind: "fence-shown" }, { from: last!.from, to: last!.to, kind: "near" });
    else out.push({ from: close.from, to: close.to, kind: "fence-close" });
  }
  // Il codice di una citazione ha i suoi `>` fra le righe.
  for (const mark of node.getChildren("QuoteMark")) {
    if (mark.from < from || mark.from > to || (!shown && close && mark.from >= close.from)) continue;
    decorateQuoteMark(mark, doc, reveal, out);
  }
}

/// Il `>` di una citazione, con lo spazio che lo segue: nascosto, o nel rientro
/// a sinistra del testo quando il cursore è sulla riga.
export function decorateQuoteMark(mark: { from: number; to: number }, doc: Text, reveal: Reveal, out: LiveDeco[]): void {
  const end = doc.sliceString(mark.to, mark.to + 1) === " " ? mark.to + 1 : mark.to;
  out.push({ from: mark.from, to: end, kind: reveal.lead(mark.from) ? "quote-mark" : "hide" });
}

/// Un callout col cursore dentro resta lo stesso riquadro (D1): le righe hanno
/// la sua carta, l'icona del tipo e la freccia stanno al loro posto, il titolo
/// si scrive in riga. `false`: il nodo non è un callout. `rows` sono le righe
/// che un blocco di fuori ha già vestito.
export function decorateCallout(node: SyntaxNode, doc: Text, reveal: Reveal, from: number, to: number, rows: Set<number>, out: LiveDeco[]): boolean {
  const open = doc.lineAt(node.from);
  const head = node.parent?.name === "Document" && !opensQuoted(node) ? calloutHead(open.text) : null;
  if (!head) return false;
  const first = doc.lineAt(Math.max(node.from, from)).number;
  const last = doc.lineAt(Math.min(node.to, to)).number;
  for (let n = first; n <= last; n++) {
    if (rows.has(n)) continue;
    rows.add(n);
    out.push({ from: doc.line(n).from, to: doc.line(n).from, kind: "callout-line", data: n === open.number ? `${head.type} head` : head.type });
  }
  if (open.from < from || open.from > to) return true;
  const markFrom = open.from + head.mark.from;
  const titleFrom = open.from + head.title.from;
  // Le colonne (K3) non sono un tipo da cambiare: resta il loro nome.
  if (head.type !== "columns") out.push({ from: open.from, to: open.from, kind: "callout-type", data: `${head.type}${head.fold ?? ""}${reveal.near(node.from, node.to) ? "" : " still"}` });
  // Senza titolo si legge il nome del tipo, come a riposo.
  const titled = head.title.to > head.title.from;
  // Col cursore fra `[!` e `]` il tipo si sta scrivendo: resta sorgente finché
  // la `]` non lo chiude (IMP-6108).
  if (reveal.lead(open.from) || reveal.inside(markFrom, titleFrom)) out.push({ from: markFrom, to: open.from + head.mark.to, kind: "near" });
  else out.push({ from: markFrom, to: titleFrom, kind: "callout-name", data: titled ? "" : head.type });
  if (titled) out.push({ from: titleFrom, to: open.from + head.title.to, kind: "callout-title" });
  return true;
}
