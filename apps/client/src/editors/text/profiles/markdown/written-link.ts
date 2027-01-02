// Un link Markdown com'è scritto in un punto della nota: il suo nodo e dove
// porta. Il clic (`open-link.ts`) e il menu (`menu.ts`) leggono da qui, o
// direbbero due cose diverse dello stesso link.
import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { decodeDestination, normalizeLabel } from "./link-syntax";
import { linkReferences } from "./render";

// L'indirizzo nudo non ha un nodo nell'albero: lo si cerca sulla riga.
const BARE_URL = /(?:https?:\/\/|mailto:)[^\s<>[\]]+/gi;
const FOOTNOTE_REFERENCE = /^\[\^[^\]\r\n]+\]$/;

/// Fin dove `text` è un indirizzo: le parentesi che apre e chiude sono sue
/// (`Roma_(nome)`), una chiusa che non ha aperto è della frase.
function balanced(text: string): string {
  let open = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "(") open++;
    else if (text[i] === ")" && --open < 0) return text.slice(0, i);
  }
  return text;
}

/// L'indirizzo nudo della riga che contiene `column`. La punteggiatura in coda
/// è della frase, non del link.
export function bareUrlAt(text: string, column: number): { readonly url: string; readonly from: number; readonly to: number } | null {
  const search = new RegExp(BARE_URL);
  for (let found = search.exec(text); found; found = search.exec(text)) {
    const from = found.index;
    const whole = balanced(found[0]);
    // Dopo una `)` della frase può cominciare un altro indirizzo.
    search.lastIndex = from + whole.length;
    if (column < from || column > from + whole.length) continue;
    const url = whole.replace(/[.,;:!?'"(]+$/u, "");
    return { url, from, to: from + url.length };
  }
  return null;
}

/// Il nodo del link che contiene `pos`, estremi compresi.
export function enclosingLink(state: EditorState, pos: number): SyntaxNode | null {
  const tree = syntaxTree(state);
  for (const side of [1, -1] as const) {
    for (let node: SyntaxNode | null = tree.resolveInner(pos, side); node; node = node.parent) {
      if (node.name === "Link" || node.name === "Image" || node.name === "Autolink") return node;
    }
  }
  return null;
}

/// Dove porta il nodo di un link: la destinazione scritta, quella della sua
/// definizione, o l'indirizzo di un autolink. `null` se non porta da nessuna parte.
export function hrefOf(state: EditorState, node: SyntaxNode): string | null {
  const source = (from: number, to: number) => state.doc.sliceString(from, to);
  const url = node.getChild("URL");
  if (node.name === "Autolink") {
    const label = source(url?.from ?? node.from, url?.to ?? node.to).replace(/^<|>$/g, "");
    return label.includes("@") && !/^[a-z][\w+.-]*:/i.test(label) ? `mailto:${label}` : label;
  }
  if (FOOTNOTE_REFERENCE.test(source(node.from, node.to))) return null;
  const marks = node.getChildren("LinkMark");
  const opener = marks[0];
  const closer = marks.find((mark) => source(mark.from, mark.from + 1) === "]");
  if (!opener || !closer) return null;
  if (marks.some((mark) => mark.from > closer.from && source(mark.from, mark.from + 1) === "(")) {
    return url ? decodeDestination(source(url.from, url.to)) || null : null;
  }
  const reference = node.getChild("LinkLabel");
  const label = reference ? source(reference.from + 1, reference.to - 1) || source(opener.to, closer.from) : source(opener.to, closer.from);
  return linkReferences(state).get(normalizeLabel(label))?.href || null;
}
