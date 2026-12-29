// La testata di un callout, `[!tipo]±titolo`: una sola espressione per la
// Lettura (`render.ts`) e la Live (`callout.ts`, `livepreview.ts`).
import type { SyntaxNode } from "@lezer/common";

/// La testata di un callout, sulla prima riga senza i `>`.
export const CALLOUT_HEAD = /^\[!([^\]]+)\]([+-])?[ \t]*(.*)$/;

/// La testata nella riga `text` (con i `>`): dove stanno tipo, ripiegatura e
/// titolo, in colonne della riga.
export interface CalloutHead {
  readonly type: string;
  /// `[!tipo]` e, se c'è, il segno di ripiegatura.
  readonly mark: { from: number; to: number };
  readonly typeText: { from: number; to: number };
  readonly fold: "+" | "-" | null;
  readonly title: { from: number; to: number };
}

export function calloutHead(text: string): CalloutHead | null {
  const prefix = /^\s*(?:>\s?)+/.exec(text);
  if (!prefix) return null;
  let at = prefix[0].length;
  while (text[at] === " " || text[at] === "\t") at++;
  const found = CALLOUT_HEAD.exec(text.slice(at));
  if (!found) return null;
  const fold = (found[2] ?? null) as "+" | "-" | null;
  const markTo = at + 2 + found[1]!.length + 1 + (fold ? 1 : 0);
  let titleFrom = markTo;
  while (text[titleFrom] === " " || text[titleFrom] === "\t") titleFrom++;
  return {
    type: found[1]!.trim().toLowerCase(),
    mark: { from: at, to: markTo },
    typeText: { from: at + 2, to: at + 2 + found[1]!.length },
    fold,
    title: { from: titleFrom, to: text.trimEnd().length },
  };
}

/// Ciò che la Live scrive riga per riga dentro un riquadro.
const TEXTUAL = /^(Paragraph|BulletList|OrderedList|ListItem|Task|FencedCode|CodeBlock|HorizontalRule|QuoteMark|ListMark|ATXHeading[1-6])$/;

/// Un nodo dentro un riquadro si legge riga per riga? Un'immagine, un
/// incorporato, una formula in blocco, un diagramma e una tabella chiedono la
/// resa.
function textual(node: SyntaxNode, source: string, declared: ReadonlySet<string>): boolean {
  if (!TEXTUAL.test(node.name)) return false;
  if (node.name === "Paragraph" || node.name === "Task") return !/!\[|\$\$/.test(source.slice(node.from, node.to));
  if (node.name === "FencedCode") {
    const info = node.getChild("CodeInfo");
    return !info || !declared.has(source.slice(info.from, info.to).trim().split(/\s+/)[0]!.toLowerCase());
  }
  if (!/List/.test(node.name) || node.name === "ListMark") return true;
  for (let child = node.firstChild; child; child = child.nextSibling) if (!textual(child, source, declared)) return false;
  return true;
}

/// `> > [!note]`: la citazione comincia con un'altra, e la testata è di quella
/// di dentro.
export const opensQuoted = (node: SyntaxNode): boolean => node.firstChild?.nextSibling?.name === "Blockquote";

/// Che blocco è una citazione: `callout-text` è il riquadro fatto di sole righe
/// di testo. La Scrittura lo lascia testo anche a riposo, come una citazione o
/// un elenco: è lo stesso riquadro col cursore dentro e fuori, e il clic cade
/// sulla lettera. Uno ripiegabile, le colonne e chi ha dentro altro restano
/// resi (`callout`).
export function quoteKind(node: SyntaxNode, source: string, declared: ReadonlySet<string>): "blockquote" | "callout" | "callout-text" {
  if (opensQuoted(node)) return "blockquote";
  const end = source.indexOf("\n", node.from);
  const head = calloutHead(source.slice(node.from, end === -1 || end > node.to ? node.to : end));
  if (!head) return "blockquote";
  if (head.fold || head.type === "columns") return "callout";
  for (let child = node.firstChild; child; child = child.nextSibling) if (!textual(child, source, declared)) return "callout";
  return "callout-text";
}
