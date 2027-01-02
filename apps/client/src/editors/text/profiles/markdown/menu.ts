// Cosa sta sotto il puntatore in una nota Markdown, per il menu del tasto
// destro: un link, un tag, una casella, una voce di lista, un
// blocco di codice, una riga di tabella. Letture pure dello stato: le voci le
// compone la superficie.
import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { scanTags } from "../../../../rules/mirrored";
import { listItem, wikilink } from "../../../../rules/syntax";
import { codeBodyText, codeFenceAt } from "./code-fence";
import { frontmatterRange } from "./frontmatter-range";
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
      /// Il testo che resta togliendo il link: l'alias, o il nome col titolo o
      /// il blocco che indica, come si leggono nella nota.
      readonly plain: string;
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
    const text = found.alias || found.page || (found.block ? `^${found.block}` : found.heading ?? "");
    return {
      kind: "wikilink",
      embed: found.embed,
      page: found.page,
      heading: found.heading,
      block: found.block,
      text,
      plain: found.alias || !found.page ? text : found.target,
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

/// La voce di lista sulla riga di `pos`: di che tipo è e se il rientro si può
/// cambiare. Che sia una voce lo dicono insieme la regola della sintassi
/// (`listItem`) e l'albero: `* * *` è un divisore, e un `- ` nelle proprietà o
/// in un codice rientrato è testo. Si aumenta soltanto sotto un'altra voce
/// (la prima non ha dove entrare), si riduce da un livello in su. Una voce in
/// una citazione non ha questo menu.
export function listItemAt(state: EditorState, pos: number): {
  readonly kind: "bullet" | "ordered" | "task";
  readonly indent: boolean;
  readonly dedent: boolean;
} | null {
  const line = state.doc.lineAt(pos);
  const item = listItem(line.text);
  if (!item || item.kind === "quote" || item.quote !== "") return null;
  if (line.from < (frontmatterRange(state.doc)?.to ?? 0)) return null;
  const marker = line.from + item.indent.length;
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(marker, 1);
  while (node && !(node.name === "ListItem" && node.from === marker)) node = node.parent;
  if (!node) return null;
  const above = node.prevSibling ?? node.parent?.prevSibling;
  return {
    kind: item.symbol !== null ? "task" : item.kind,
    indent: above != null && /^(?:ListItem|BulletList|OrderedList)$/.test(above.name),
    dedent: item.indent !== "",
  };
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

/// La tabella che contiene la riga di `pos`, come la leggono i suoi comandi:
/// anche senza `|` ai bordi o in una citazione. Un testo fra due `|` senza la
/// riga dei trattini non è una tabella.
export function tableAt(state: EditorState, pos: number): { readonly from: number; readonly to: number } | null {
  const line = state.doc.lineAt(pos);
  const start = line.from + /^[\s>]*/.exec(line.text)![0].length;
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(start, 1); node; node = node.parent) {
    if (node.name === "Table") return { from: node.from, to: node.to };
  }
  return null;
}

/// La selezione sta tutta in `place`: le voci di quel posto valgono anche per
/// lei. Una selezione che ne esce è una selezione come le altre.
export function selectionWithin(state: EditorState, place: { readonly from: number; readonly to: number }): boolean {
  return state.selection.ranges.every((range) => range.from >= place.from && range.to <= place.to);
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
  /// tabelle, e nessun grassetto, corsivo o link le sta intorno (dividerli in
  /// due li romperebbe): la formula può passare da riga a blocco e indietro.
  readonly plain: boolean;
}

/// Dentro `paragraph` un segno (grassetto, corsivo, link) comincia prima di
/// `from` e finisce dopo `to`.
function wrapped(paragraph: SyntaxNode, from: number, to: number): boolean {
  for (let child = paragraph.firstChild; child && child.from < from; child = child.nextSibling) {
    if (child.to > to) return true;
  }
  return false;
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
        plain: node.name === "Paragraph" && node.parent?.name === "Document" && !wrapped(node, found.from, found.to),
      };
    }
  }
  return null;
}
