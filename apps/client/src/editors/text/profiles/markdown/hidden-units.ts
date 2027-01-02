// Gli elementi di una riga coi segni che non si vedono adesso, per chi deve
// tagliare il testo senza toccarli (`keep-marks.ts`). Che cosa si vede lo dice
// la vista, dalle stesse decorazioni che disegna: qui si trova soltanto di quale
// elemento è un segno nascosto, e dove quell'elemento comincia e finisce.
//
// I commenti sul testo (`{==…==}{>>…<<}`) hanno la loro regola in
// `comments/mask.ts`, e il segno che apre una riga (`#`, `>`) in
// `block-prefix.ts`: qui non ci sono.
import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { wikilink } from "../../../../rules/syntax";
import type { ElementMarks } from "./cursor-elements";
import { elementsTouching, type FormatElement } from "./format-toggle";
import { inlineHtmlPartner } from "./render-inline";
import { ANCHOR_CHAR } from "../../../core/section-anchor";

export const FORMATS: readonly FormatElement[] = ["strong", "em", "strike", "underline", "sup", "sub", "highlight"];

/// Un tratto della sorgente.
export interface Span {
  readonly from: number;
  readonly to: number;
}

/// Un elemento coi suoi segni. Uno tutto nascosto (`%%…%%`) non ha testo:
/// l'apertura arriva fino in fondo.
export type Unit = ElementMarks;

/// Chi dice i tratti nascosti fra `from` e `to` in uno stato: lo dà la Live.
export type HiddenIn = (state: EditorState, from: number, to: number) => readonly Span[];

const BLOCK_ID = new RegExp(`[ \\t]*\\^${ANCHOR_CHAR}+[ \\t]*$`, "u");
const LEADING = new Set(["HeaderMark", "QuoteMark"]);

/// Il paragrafo di `pos`, o la sua riga se non è in un paragrafo: un elemento
/// può andare a capo, e i suoi due segni stare su righe diverse.
export function paragraphAt(state: EditorState, pos: number): Span {
  const line = state.doc.lineAt(pos);
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(line.to, -1); node; node = node.parent) {
    if (node.name === "Paragraph" && node.from <= line.to && line.from <= node.to) return { from: node.from, to: node.to };
  }
  return line;
}

const holds = (unit: Span, span: Span): boolean => unit.from <= span.from && span.to <= unit.to;

/// `span` sta nel testo dell'elemento: è il segno di un altro che ci sta
/// dentro (`[uno %%s%% due](…)`).
const inText = (unit: Unit, span: Span): boolean => unit.openTo <= span.from && span.to <= unit.closeFrom;

/// L'elemento dell'albero di cui `span` è un segno.
function fromTree(state: EditorState, span: Span): Unit | null {
  const slice = (from: number, to: number) => state.doc.sliceString(from, to);
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(span.from, 1); node; node = node.parent) {
    if (!holds(node, span)) continue;
    const unit = unitOf(slice, node);
    if (unit && !inText(unit, span)) return unit;
  }
  return null;
}

/// Un elemento dell'albero coi suoi segni, se `node` ne ha.
function unitOf(slice: (from: number, to: number) => string, node: SyntaxNode): Unit | null {
  if (node.name === "HTMLTag") {
    const pair = inlineHtmlPartner(slice, node);
    if (pair) return { from: node.from, openTo: node.to, closeFrom: pair.close.from, to: pair.close.to };
    for (let open = node.prevSibling; open; open = open.prevSibling) {
      if (open.name !== "HTMLTag") continue;
      const own = inlineHtmlPartner(slice, open);
      if (own?.close.from === node.from) return { from: open.from, openTo: open.to, closeFrom: node.from, to: node.to };
    }
  }
  if (node.name === "Escape") return { from: node.from, openTo: node.from + 1, closeFrom: node.to, to: node.to };
  if (node.name === "InlineCode") {
    const marks = node.getChildren("CodeMark");
    if (marks.length >= 2) return { from: node.from, openTo: marks[0]!.to, closeFrom: marks[marks.length - 1]!.from, to: node.to };
  }
  if (node.name === "Link") {
    const marks = node.getChildren("LinkMark");
    if (marks.length < 2) return null;
    if (node.getChild("URL")) return { from: node.from, openTo: marks[0]!.to, closeFrom: marks[1]!.from, to: node.to };
    if (slice(node.from, node.from + 2) === "[^") return { from: node.from, openTo: node.from + 2, closeFrom: node.to - 1, to: node.to };
  }
  return null;
}

/// Gli elementi coi segni nascosti in `hidden`. Un tratto nascosto che non è il
/// segno di niente (un commento `%%…%%`) è un elemento senza testo.
export function hiddenUnits(state: EditorState, hidden: readonly Span[]): Unit[] {
  const units: Unit[] = [];
  const add = (unit: Unit) => {
    if (!units.some((seen) => seen.from === unit.from && seen.openTo === unit.openTo)) units.push(unit);
  };
  const covered = (unit: Unit, span: Span) =>
    holds({ from: unit.from, to: unit.openTo }, span) || holds({ from: unit.closeFrom, to: unit.to }, span);
  for (const span of hidden) {
    const text = state.doc.sliceString(span.from, span.to);
    if (/^(?:\{==|==\}|\{>>)/.test(text)) continue;
    const line = state.doc.lineAt(span.from);
    if (LEADING.has(syntaxTree(state).resolveInner(span.from, 1).name)) continue;
    const format = FORMATS.flatMap((element) => elementsTouching(state, span.from, span.to, element)).find((marks) => covered(marks, span));
    if (format) { add(format); continue; }
    const link = wikilink(line.text).find((found) => holds({ from: line.from + found.from, to: line.from + found.to }, span));
    if (link) {
      const whole = { from: line.from + link.from, to: line.from + link.to };
      const signs = hidden.filter((other) => holds(whole, other));
      const last = signs[signs.length - 1]!;
      add({ from: whole.from, openTo: signs[0]!.to, closeFrom: last.from, to: whole.to });
      continue;
    }
    const id = BLOCK_ID.exec(line.text);
    if (id && span.from >= line.from + id.index && !text.startsWith("%%")) {
      // L'id sta col testo del suo paragrafo, e se ne va con lui.
      const at = line.from + id.index;
      const from = Math.min(paragraphAt(state, at).from, at);
      add({ from, openTo: from, closeFrom: at, to: line.to });
      continue;
    }
    add(fromTree(state, span) ?? { from: span.from, openTo: span.to, closeFrom: span.to, to: span.to });
  }
  return units;
}
