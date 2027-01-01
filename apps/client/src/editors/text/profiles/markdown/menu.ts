// Cosa sta sotto il puntatore in una nota Markdown, per il menu del tasto
// destro: un link, un tag, una casella, una voce di lista, un titolo, un
// blocco di codice, una riga di tabella. Letture pure dello stato: le voci le
// compone la superficie.
import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { scanTags } from "../../../../rules/mirrored";
import { listItem, wikilink } from "../../../../rules/syntax";
import { codeBodyText, codeFenceAt } from "./code-fence";
import { isStrictlyInsideCode } from "./parser";
import { containerMath, isMathContainer, mathBlock } from "./render-inline";
import { bareUrlAt, enclosingLink, hrefOf } from "./written-link";

/// Un link sotto il puntatore, con il suo posto nel documento (UTF-16 del
/// testo normalizzato).
export type MarkdownLinkAt =
  | {
      readonly kind: "wikilink";
      readonly embed: boolean;
      readonly page: string;
      readonly heading: string | null;
      readonly block: string | null;
      /// Ciò che si legge del link: l'alias, o il nome della pagina.
      readonly text: string;
      readonly from: number;
      readonly to: number;
    }
  | {
      readonly kind: "link";
      readonly embed: boolean;
      /// Com'è scritto, quando non è `[testo](indirizzo)`: `[testo][rif]`
      /// prende l'indirizzo dalla sua definizione, e un indirizzo nudo o fra
      /// `<…>` non ha un testo suo.
      readonly form?: "reference" | "address";
      readonly url: string;
      readonly text: string;
      readonly from: number;
      readonly to: number;
    };

/// Il link che contiene `pos`, se ce n'è uno lì: gli stessi che segue il clic,
/// e nessuno dentro il codice.
export function linkAt(state: EditorState, pos: number): MarkdownLinkAt | null {
  if (isStrictlyInsideCode(state, pos)) return null;
  const line = state.doc.lineAt(pos);
  const column = pos - line.from;
  for (const found of wikilink(line.text)) {
    if (column < found.from || column > found.to) continue;
    return {
      kind: "wikilink",
      embed: found.embed,
      page: found.page,
      heading: found.heading,
      block: found.block,
      text: found.alias || found.page || (found.block ? `^${found.block}` : found.heading ?? ""),
      from: line.from + found.from,
      to: line.from + found.to,
    };
  }
  const node = enclosingLink(state, pos);
  if (node) {
    const url = hrefOf(state, node);
    if (url === null) return null;
    const { from, to } = node;
    if (node.name === "Autolink") return { kind: "link", embed: false, form: "address", url, text: url.replace(/^mailto:/i, ""), from, to };
    const marks = node.getChildren("LinkMark");
    const closer = marks.find((mark) => state.doc.sliceString(mark.from, mark.from + 1) === "]")!;
    return {
      kind: "link",
      embed: node.name === "Image",
      ...(node.getChild("URL") ? {} : { form: "reference" as const }),
      url,
      text: state.doc.sliceString(marks[0]!.to, closer.from),
      from,
      to,
    };
  }
  const bare = bareUrlAt(line.text, column);
  return bare && { kind: "link", embed: false, form: "address", url: bare.url, text: bare.url, from: line.from + bare.from, to: line.from + bare.to };
}

const LIST = /^\s*(?:[-*+]|\d+[.)])\s/;

/// La casella della voce di lista sulla riga di `pos`: dove sta il suo
/// simbolo e se è segnata. La regola è quella della sintassi (`listItem`): in
/// `- [A](https://…)` non c'è una casella, e la `A` è del collegamento. Un
/// compito in una citazione o in un riquadro è un compito come gli altri.
export function taskAt(state: EditorState, pos: number): { readonly symbol: number; readonly checked: boolean } | null {
  const line = state.doc.lineAt(pos);
  const item = listItem(line.text);
  if (!item || item.symbol === null) return null;
  return { symbol: line.from + item.boxFrom + 1, checked: item.symbol !== " " };
}

/// La riga di `pos` è una voce di lista.
export function listAt(state: EditorState, pos: number): boolean {
  return LIST.test(state.doc.lineAt(pos).text);
}

const LIST_ITEM = /^(\s*)(?:([-*+])|\d+[.)])\s+(\[[^\]\r\n]\]\s)?/;

/// La voce di lista sulla riga di `pos`: di che tipo è e se il rientro si può
/// cambiare. Si aumenta soltanto sotto una voce che sta almeno allo stesso
/// livello (la prima voce non ha dove entrare), si riduce da un livello in su.
export function listItemAt(state: EditorState, pos: number): {
  readonly kind: "bullet" | "ordered" | "task";
  readonly indent: boolean;
  readonly dedent: boolean;
} | null {
  const line = state.doc.lineAt(pos);
  const match = LIST_ITEM.exec(line.text);
  if (!match) return null;
  const depth = match[1]!.replace(/\t/g, "    ").length;
  let above: RegExpExecArray | null = null;
  for (let n = line.number - 1; n >= 1; n--) {
    const text = state.doc.line(n).text;
    if (text.trim() === "") continue;
    above = LIST_ITEM.exec(text);
    break;
  }
  return {
    kind: match[3] ? "task" : match[2] ? "bullet" : "ordered",
    indent: above !== null && above[1]!.replace(/\t/g, "    ").length >= depth,
    dedent: depth > 0,
  };
}

/// Il livello del titolo sulla riga di `pos`, o `null`.
export function headingLevelAt(state: EditorState, pos: number): number | null {
  const match = /^(#{1,6})\s/.exec(state.doc.lineAt(pos).text);
  return match ? match[1]!.length : null;
}

/// La riga di `pos` è un titolo.
export function headingAt(state: EditorState, pos: number): boolean {
  return headingLevelAt(state, pos) !== null;
}

/// Il testo del titolo sulla riga di `pos`, senza i cancelletti.
export function headingText(state: EditorState, pos: number): string {
  return state.doc.lineAt(pos).text.replace(/^#{1,6}\s+/, "").replace(/\s+#+\s*$/, "").trim();
}

/// La sezione del titolo sulla riga di `pos`: dal titolo fino al prossimo
/// dello stesso livello o di uno più alto, fuori dai blocchi di codice.
export function sectionAt(state: EditorState, pos: number): { readonly from: number; readonly to: number } | null {
  const level = headingLevelAt(state, pos);
  if (level === null) return null;
  const start = state.doc.lineAt(pos);
  let to = state.doc.length;
  for (let n = start.number + 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    const next = /^(#{1,6})\s/.exec(line.text);
    if (next && next[1]!.length <= level && codeBlockAt(state, line.from) === null) {
      to = line.from;
      break;
    }
  }
  while (to > start.to && /\s/.test(state.doc.sliceString(to - 1, to))) to--;
  return { from: start.from, to };
}

/// Il `#tag` che contiene `pos`, col suo posto (UTF-16 del testo normalizzato).
export function tagAt(state: EditorState, pos: number): { readonly name: string; readonly from: number; readonly to: number } | null {
  const line = state.doc.lineAt(pos);
  if (codeBlockAt(state, pos) !== null || isStrictlyInsideCode(state, pos)) return null;
  for (const tag of scanTags(line.text)) {
    if (pos >= line.from + tag.from && pos <= line.from + tag.to) {
      return { name: tag.name, from: line.from + tag.from, to: line.from + tag.to };
    }
  }
  return null;
}

/// La riga di `pos` è una riga di tabella (nel sorgente).
export function tableRowAt(state: EditorState, pos: number): boolean {
  return /^\s*\|/.test(state.doc.lineAt(pos).text);
}

/// Il blocco di codice recintato che contiene `pos`: il suo linguaggio e il
/// suo contenuto, senza i recinti, e dove stanno il blocco e il linguaggio.
export function codeBlockAt(state: EditorState, pos: number): {
  readonly language: string;
  readonly code: string;
  readonly from: number;
  readonly to: number;
  /// Dove sta scritto il linguaggio, la prima parola dopo il recinto (vuoto
  /// se non c'è).
  readonly info: { readonly from: number; readonly to: number };
} | null {
  const fence = codeFenceAt(state, pos);
  if (!fence) return null;
  const at = fence.info?.from ?? fence.mark.to;
  const word = fence.info ? /^\S*/.exec(state.doc.sliceString(at, fence.info.to))![0] : "";
  return {
    language: word,
    code: codeBodyText(state, fence),
    from: fence.from,
    to: fence.to,
    info: { from: at, to: at + word.length },
  };
}

/// Una formula fra dollari sotto il puntatore, come la legge la resa
/// (`containerMath`): dove sta coi suoi dollari, il TeX, e se è un blocco
/// (`$$…$$` da solo nel suo paragrafo).
export interface FormulaAt {
  readonly from: number;
  readonly to: number;
  readonly tex: string;
  /// Quanti dollari la aprono e la chiudono.
  readonly dollars: 1 | 2;
  /// Un blocco `$$`: da solo nel suo paragrafo.
  readonly block: boolean;
  /// Il contenitore della formula.
  readonly container: { readonly from: number; readonly to: number };
  /// Il contenitore è un paragrafo della nota, fuori da citazioni, elenchi e
  /// tabelle: la formula può passare da riga a blocco e indietro.
  readonly plain: boolean;
}

/// La formula che contiene `pos` (dollari compresi), o `null`.
export function formulaAt(state: EditorState, pos: number): FormulaAt | null {
  const tree = syntaxTree(state);
  for (const side of [1, -1] as const) {
    for (let node: SyntaxNode | null = tree.resolveInner(pos, side); node; node = node.parent) {
      if (!isMathContainer(node.name)) continue;
      const math = containerMath(state.doc.sliceString(node.from, node.to), node);
      const found = math.formulas.find((formula) => formula.from <= pos && pos <= formula.to);
      if (!found) break;
      const block = found.display && mathBlock(math) !== null;
      return {
        from: found.from,
        to: found.to,
        tex: block ? found.tex.trim() : found.tex,
        dollars: found.display ? 2 : 1,
        block,
        container: { from: node.from, to: node.to },
        plain: node.name === "Paragraph" && node.parent?.name === "Document",
      };
    }
  }
  return null;
}
