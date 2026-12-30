// «Copia il link al blocco» (H4): l'indirizzo con cui un'altra nota punta a
// questo blocco. Un titolo si indirizza col suo testo, se porta a lui; gli altri con un
// `^id`, che si riusa se c'è e altrimenti si scrive dove il kernel lo legge:
// in coda alla riga per un testo, un titolo e una voce, su una riga sua dopo
// una riga vuota per i blocchi che finiscono con un delimitatore (codice,
// tabella, citazione, callout, ripiegabile, riga, formula).
import { syntaxTree } from "@codemirror/language";
import { type ChangeSpec, type EditorState } from "@codemirror/state";
import { withLineBreaks } from "../../../line-breaks";
import { type Block, type BlockKind } from "./model";
import { subtreeEnd } from "./model";
import { headingAddress, withoutClosing } from "../heading-address";
import { ID_AT_END, LONE_ID_LINE } from "../../../../core/section-anchor";

const ATX = /^\s{0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;

/// Le specie che hanno una coda di testo dove scrivere l'id.
const INLINE: ReadonlySet<BlockKind> = new Set(["paragraph", "heading", "bullet", "ordered", "task"]);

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
  const last = ownLastLine(state, blocks, index);
  if (INLINE.has(block.kind)) {
    const own = block.kind === "heading" && ATX.test(last.text) ? withoutClosing(last.text) : last.text;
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
    const insert = (/[ \t]$/.test(own) || own === "" ? "" : " ") + `^${id}`;
    return { fragment: `^${id}`, changes: { from: last.from + own.length, to: own === last.text ? undefined : last.to, insert } };
  }
  // Il `^id` su una riga sua, attaccato al blocco dal modello.
  const tail = state.doc.lineAt(block.to);
  const lone = LONE_ID_LINE.exec(tail.text);
  if (lone && tail.from > block.from) return { fragment: `^${lone[1]}`, changes: null };
  const id = freshId(state, random);
  // Attaccato alla riga dopo aprirebbe il suo paragrafo, e non sarebbe più un
  // indirizzo.
  const next = tail.number < state.doc.lines ? state.doc.line(tail.number + 1).text.trim() : "";
  return { fragment: `^${id}`, changes: { from: block.to, insert: withLineBreaks(state, `\n\n^${id}${next === "" ? "" : "\n"}`) } };
}

/// Il link wiki al blocco, nella nota `page` (vuota: questa nota).
export function blockLink(page: string | null, fragment: string): string {
  return `[[${page ?? ""}#${fragment}]]`;
}
