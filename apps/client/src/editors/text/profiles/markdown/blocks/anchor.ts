// «Copia il link al blocco» (H4): l'indirizzo con cui un'altra nota punta a
// questo blocco. Un titolo si indirizza col suo testo, se porta a lui; gli altri con un
// `^id`, che si riusa se c'è e altrimenti si scrive dove il kernel lo legge:
// in coda alla riga per un testo, un titolo e una voce, su una riga sua dopo
// una riga vuota per i blocchi che finiscono con un delimitatore (codice,
// tabella, citazione, callout, ripiegabile, riga, formula).
import { syntaxTree } from "@codemirror/language";
import { type ChangeSpec, type EditorState, type Line } from "@codemirror/state";
import { type SyntaxNode } from "@lezer/common";
import { withLineBreaks } from "../../../line-breaks";
import { type Block, type BlockKind } from "./model";
import { subtreeEnd } from "./model";
import { closerOf } from "./pieces";
import { headingAddress, withoutClosing } from "../heading-address";
import { ID_AT_END, LONE_ID_LINE } from "../../../../core/section-anchor";
import { vaultLink } from "../../../../media/vault-link";

const ATX = /^\s{0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;

/// Le specie che hanno una coda di testo dove scrivere l'id.
const INLINE: ReadonlySet<BlockKind> = new Set(["paragraph", "heading", "bullet", "ordered", "task"]);

/// Le voci di un elenco, che dopo il testo possono avere altri blocchi.
const ITEM: ReadonlySet<BlockKind> = new Set(["bullet", "ordered", "task"]);

export interface BlockAnchor {
  /// Ciò che segue `#` nel link: `^id`, o il testo del titolo.
  readonly fragment: string;
  /// La modifica che scrive l'id, se non c'era.
  readonly changes: ChangeSpec | null;
}

/// L'ultima riga scritta del contenuto proprio del blocco, figli esclusi: fra
/// il testo di una voce e le sue sottovoci ci possono stare righe vuote. Di un
/// titolo sottolineato è l'ultima del testo: un id sulla sottolineatura non
/// sarebbe un id, e il titolo non sarebbe più un titolo.
function ownLastLine(state: EditorState, blocks: readonly Block[], index: number) {
  const block = blocks[index]!;
  const end = subtreeEnd(blocks, index);
  const to = end > index + 1 ? Math.max(block.from, blocks[index + 1]!.from - 1) : block.to;
  let line = state.doc.lineAt(to);
  while (line.from > block.from && line.text.trim() === "") line = state.doc.line(line.number - 1);
  if (line.from > block.from && isUnderline(state, line.from + line.text.trimEnd().length)) line = state.doc.line(line.number - 1);
  return line;
}

/// I figli di una voce che non hanno una coda di testo: un id in fondo alla
/// loro ultima riga li romperebbe, o sarebbe codice.
const NO_TAIL: ReadonlySet<string> = new Set(["FencedCode", "CodeBlock", "Table", "HTMLBlock", "HorizontalRule"]);

/// Di una voce il cui contenuto proprio finisce con del codice, una tabella o
/// una formula: l'ultima riga del suo ultimo testo, o `null` se testo non ne ha.
/// `undefined` se la voce finisce col testo, e vale la sua ultima riga.
function textLineBefore(state: EditorState, block: Block, last: Line): Line | null | undefined {
  let item: SyntaxNode | null = syntaxTree(state).resolveInner(block.from + /^\s*/.exec(state.doc.lineAt(block.from).text)![0].length, 1);
  while (item && item.name !== "ListItem") item = item.parent;
  if (!item) return undefined;
  const noTail = (node: SyntaxNode) => NO_TAIL.has(node.name) || (node.name === "Paragraph" && state.doc.sliceString(node.from, node.from + 2) === "$$");
  let text: Line | null = null;
  for (let child = item.firstChild; child && child.from <= last.to; child = child.nextSibling) {
    if (noTail(child)) {
      if (state.doc.lineAt(child.to).number >= last.number) return text;
    } else if (child.name === "Paragraph" || child.name === "Task") text = state.doc.lineAt(child.to);
  }
  return undefined;
}

/// A `end` finisce la sottolineatura di un titolo?
function isUnderline(state: EditorState, end: number): boolean {
  for (let node = syntaxTree(state).resolveInner(end, -1); ; node = node.parent) {
    if (node.name.startsWith("SetextHeading")) return state.doc.lineAt(node.from).to < end;
    if (!node.parent) return false;
  }
}

/// Un id nuovo, che nella nota non c'è ancora.
function freshId(state: EditorState, random: () => number): string {
  const text = state.doc.toString();
  for (;;) {
    const id = Math.floor(random() * 36 ** 6).toString(36).padStart(6, "0");
    if (!text.includes(`^${id}`)) return id;
  }
}

export function blockAnchor(state: EditorState, blocks: readonly Block[], index: number, random: () => number = Math.random): BlockAnchor {
  const block = blocks[index]!;
  const own = ownLastLine(state, blocks, index);
  const before = ITEM.has(block.kind) ? textLineBefore(state, block, own) : undefined;
  if (INLINE.has(block.kind) && before !== null) {
    const last = before ?? own;
    const text = block.kind === "heading" && ATX.test(last.text) ? withoutClosing(last.text) : last.text;
    const found = ID_AT_END.exec(last.text);
    if (found) return { fragment: `^${found[1]}`, changes: null };
    if (block.kind === "heading") {
      const heading = ATX.exec(state.doc.lineAt(block.from).text);
      // Un titolo setext non ha una riga sola col testo: prende un id, come
      // uno che il suo testo non basta a ritrovare.
      const address = heading ? headingAddress(state, block.from, heading[1]!.trim()) : null;
      if (address !== null) return { fragment: address, changes: null };
    }
    const id = freshId(state, random);
    const insert = (/[ \t]$/.test(text) || text === "" ? "" : " ") + `^${id}`;
    return { fragment: `^${id}`, changes: { from: last.from + text.length, to: text === last.text ? undefined : last.to, insert } };
  }
  // Il `^id` su una riga sua, attaccato al blocco dal modello.
  const tail = state.doc.lineAt(block.to);
  // In un blocco lasciato aperto in fondo alla nota ogni riga è sua, anche una
  // che sembra un id: si chiude, e l'id va dopo.
  const closer = closerOf(state, block);
  const lone = closer === "" ? LONE_ID_LINE.exec(tail.text) : null;
  if (lone && tail.from > block.from) return { fragment: `^${lone[1]}`, changes: null };
  const id = freshId(state, random);
  if (before === null) {
    // Una voce senza testo: l'id sta dentro la voce, sotto il suo contenuto.
    const marker = /^\s*(?:[-*+]|\d+[.)])[ \t]+/.exec(state.doc.lineAt(block.from).text)?.[0] ?? "";
    const indent = marker.replace(/[^\t]/g, " ");
    return { fragment: `^${id}`, changes: { from: own.to, insert: withLineBreaks(state, `\n\n${indent}^${id}`) } };
  }
  // Attaccato alla riga dopo aprirebbe il suo paragrafo, e non sarebbe più un
  // indirizzo.
  const next = tail.number < state.doc.lines ? state.doc.line(tail.number + 1).text.trim() : "";
  return { fragment: `^${id}`, changes: { from: block.to, insert: withLineBreaks(state, `${closer && `\n${closer}`}\n\n^${id}${next === "" ? "" : "\n"}`) } };
}

/// Il link al blocco, nella nota `page` (vuota: questa nota). `doc` è il file
/// della nota: un nome che un wikilink non regge si scrive in Markdown.
export function blockLink(page: string | null, fragment: string, doc: string | null = null): string {
  return doc !== null && page !== null ? vaultLink(doc, { target: page, fragment }) : `[[${page ?? ""}#${fragment}]]`;
}
