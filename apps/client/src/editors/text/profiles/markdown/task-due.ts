// La pastiglia della scadenza di un compito, in Live e in Lettura.
//
// La regola della `📅` è una sola, nel contratto (`fub_abi::rules::tasks`,
// gemelle `taskDue` e `dueUrgency` in `rules/mirrored.ts`), e vale sul **testo**
// del compito: il primo paragrafo, righe che lo continuano comprese, senza la
// sintassi — conta ciò che si legge. Il testo dentro `code`, l'etichetta di un
// link e l'interno di un wikilink senza alias contano; i segni, la destinazione
// di un link, un'immagine, un embed, una formula, un commento e una nota no. Qui sta solo come le due superfici
// ricavano quel testo — dall'albero Lezer la Live, dal DOM la Lettura — e come
// riportano il tratto trovato al loro posto. Il corpus (`corpus.test.ts`,
// famiglia «scadenza») le tiene d'accordo col modello.
import type { Tree } from "@lezer/common";
import { DUE_MARK, dueUrgency, REMINDER_MARK, taskDue, type TaskDue } from "../../../../rules/mirrored";
import { scanTags, textSpans, wikilink } from "../../../../rules/syntax";
import { commentCutsOf, containerMath, FOOTNOTE_REFERENCE, footnoteStands, isMathContainer, nativeCuts, nativeInlines, scanInlineFootnotes, writtenLink } from "./render-inline";

/// Come si mostra una scadenza: rossa se è passata e arancio se è vicina,
/// col compito aperto; sbagliata se la data non si legge; normale altrimenti.
/// Scaduta e vicina vogliono dire la stessa cosa nella vista dei compiti
/// (`due_urgency` del contratto).
export type DueLook = "overdue" | "near" | "bad" | "plain";

/// Il giorno di chi guarda, nel fuso della macchina, in forma `AAAA-MM-GG`.
export function localDay(now: Date = new Date()): string {
  const pad = (value: number, width: number) => String(value).padStart(width, "0");
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1, 2)}-${pad(now.getDate(), 2)}`;
}

/// L'aspetto della pastiglia di `due`.
export function dueLook(due: TaskDue, done: boolean, today: string): DueLook {
  if (due.date === null) return "bad";
  if (done) return "plain";
  const urgency = dueUrgency(due.date, today);
  return urgency === "later" ? "plain" : urgency;
}

/// Le classi della pastiglia in Lettura.
export const taskDueClass = (look: DueLook): string => (look === "plain" ? "task-due" : `task-due task-due-${look}`);

/// Un testo leggibile e, per ogni sua unità, la posizione da cui viene.
export interface Projection {
  text: string;
  at: number[];
  /// Gli elementi in riga del sorgente, segni compresi (solo la Live): chi
  /// toglie una data non ne lascia uno a metà (`task-mark-write.ts`).
  elements?: readonly InlineElement[];
}

/// Un elemento in riga. `keeps` se porta qualcosa che il testo non mostra (la
/// destinazione di un link, la nota di un alias): non si toglie con la data.
export interface InlineElement {
  readonly from: number;
  readonly to: number;
  readonly keeps: boolean;
}

/// La scadenza di una proiezione, riportata alle posizioni d'origine:
/// `[from, to)` copre il segno e la data nel testo da cui la proiezione viene.
export function projectedDue(projection: Projection): (TaskDue & { source: [number, number] }) | null {
  const due = taskDue(projection.text);
  if (!due || due.to <= due.from) return null;
  return { ...due, source: [projection.at[due.from]!, projection.at[due.to - 1]! + 1] };
}

/// I nodi Lezer che sono sintassi e non testo: i segni dell'enfasi, del codice,
/// del link e della citazione, la destinazione e il titolo di un link, e
/// un'immagine intera (si vede per ciò che mostra, non come testo).
const SYNTAX_NODES = new Set([
  "EmphasisMark",
  "CodeMark",
  "LinkMark",
  "URL",
  "LinkTitle",
  "LinkLabel",
  "StrikethroughMark",
  "SuperscriptMark",
  "SubscriptMark",
  "QuoteMark",
  "HTMLTag",
  "Comment",
  "Image",
]);

/// I nodi dentro cui un `[[…]]` non è un wikilink: il codice, un indirizzo,
/// il markup HTML, un carattere protetto. Sono le esclusioni della Live.
const OPAQUE_NODES = new Set(["InlineCode", "URL", "Autolink", "HTMLTag", "Comment", "Escape"]);

/// La fine del compito che comincia alla casella in `boxFrom`: il nodo `Task`
/// di Lezer copre il primo paragrafo della voce, righe che lo continuano
/// comprese. Senza il nodo (un albero ancora a metà), la riga stessa.
export function liveTaskEnd(tree: Tree, boxFrom: number, rowEnd: number): number {
  for (let node: ReturnType<Tree["resolveInner"]> | null = tree.resolveInner(boxFrom, 1); node; node = node.parent) {
    if (node.name === "Task") return Math.max(node.to, rowEnd);
    if (node.name === "ListItem") break;
  }
  return rowEnd;
}

/// Ciò che l'albero non dice del testo di un compito, letto come fa la Live:
/// le formule, i commenti e le note, che il modello non conta, e i segni degli
/// evidenziati. Con gli elementi in riga che `text` contiene.
function beyondTheTree(tree: Tree, text: string, offset: number, from: number, to: number): { skip: [number, number][]; elements: InlineElement[] } {
  const skip: [number, number][] = [];
  const elements: InlineElement[] = [];
  const read = (a: number, b: number) => text.slice(a - offset, b - offset);
  tree.iterate({
    from,
    to,
    enter(node) {
      if (!isMathContainer(node.name)) return undefined;
      const start = Math.max(node.from, offset), end = Math.min(node.to, offset + text.length);
      // Il testo dato non copre il contenitore: non se ne legge la sintassi.
      if (start !== node.from || end !== node.to) return false;
      const own = read(start, end);
      const { formulas } = containerMath(own, node.node);
      const natives = nativeInlines(node.node, start, end, (link) => writtenLink(read, link), formulas);
      for (const native of natives) {
        elements.push({ from: native.from, to: native.to, keeps: read(native.from, native.from + 1) === "[" });
        if (FOOTNOTE_REFERENCE.test(read(native.from, native.to))) skip.push([native.from, native.to]);
      }
      const cuts = [...nativeCuts(natives), ...formulas];
      const hidden = commentCutsOf(read(offset, end), tree, natives, offset)
        .filter((cut) => start <= cut.from && cut.to <= end);
      const notes = scanInlineFootnotes(own)
        .map((note) => ({ from: start + note.from, to: start + note.to }))
        .filter((note) => footnoteStands(note, natives));
      for (const cut of [...formulas, ...hidden, ...notes]) skip.push([cut.from, cut.to]);
      cuts.push(...hidden, ...notes);
      if (own.includes("==")) {
        for (const found of [...wikilink(own), ...scanTags(own)]) cuts.push({ from: start + found.from, to: start + found.to });
        // Un evidenziato non va a capo: ogni riga si legge da sé.
        for (let at = own.indexOf("\n"); at >= 0; at = own.indexOf("\n", at + 1)) cuts.push({ from: start + at, to: start + at + 1 });
        for (const span of textSpans(own, cuts.map((cut) => ({ from: cut.from - start, to: cut.to - start })))) {
          if (!span.name.endsWith(":highlight")) continue;
          skip.push([start + span.from, start + span.contentFrom], [start + span.contentTo, start + span.to]);
          elements.push({ from: start + span.from, to: start + span.to, keeps: false });
        }
      }
      return false;
    },
  });
  return { skip, elements };
}

/// Il testo di `[from, to)` senza la sintassi inline, come lo legge la regola.
/// L'albero dice quali tratti sono segni; i wikilink, che il parser non
/// conosce (vi vede un `[link]` fra due parentesi), li riconosce la regola
/// della shell (`wikilink`), come fa la Live per decorarli: di un wikilink si
/// legge ciò che mostra — l'interno, o l'alias se c'è — e di un embed niente.
/// `text` è il sorgente da `offset` in poi e le posizioni sono quelle del
/// documento. Una barra che protegge un carattere non si legge; un a capo è
/// uno spazio.
export function liveProjection(tree: Tree, text: string, offset: number, from: number, to: number): Projection {
  const marks: [number, number][] = [];
  const opaque: [number, number][] = [];
  tree.iterate({
    from,
    to,
    enter(node) {
      if (OPAQUE_NODES.has(node.name)) opaque.push([node.from, node.to]);
      if (SYNTAX_NODES.has(node.name)) {
        marks.push([node.from, node.to]);
        return false;
      }
      if (node.name === "Escape") marks.push([node.from, node.from + 1]);
      return undefined;
    },
  });
  // I wikilink fuori dal codice e dagli indirizzi: dentro il loro tratto
  // valgono i loro segni e non quelli di Lezer.
  const links: [number, number][] = [];
  // Senza una data né un promemoria nessuno chiede di più: la Live passa di
  // qui per ogni compito a vista.
  const { skip, elements } = text.includes(DUE_MARK) || text.includes(REMINDER_MARK)
    ? beyondTheTree(tree, text, offset, from, to)
    : { skip: [], elements: [] };
  for (const w of wikilink(text.slice(from - offset, to - offset))) {
    const linkFrom = from + w.from;
    const linkTo = from + w.to;
    if (opaque.some(([a, b]) => a < linkTo && linkFrom < b)) continue;
    links.push([linkFrom, linkTo]);
    elements.push({ from: linkFrom, to: linkTo, keeps: w.embed || w.alias !== null });
    if (w.embed) {
      skip.push([linkFrom, linkTo]);
      continue;
    }
    const innerA = from + w.innerA;
    let showFrom = from + w.innerFrom + (w.alias === null ? 0 : w.target.length + 1);
    while (showFrom < innerA && /[ \t]/.test(text[showFrom - offset] ?? "")) showFrom++;
    skip.push([linkFrom, showFrom], [innerA, linkTo]);
  }
  for (const mark of marks) {
    if (!links.some(([a, b]) => a < mark[1] && mark[0] < b)) skip.push(mark);
  }
  let read = "";
  const at: number[] = [];
  for (let pos = from; pos < to; pos++) {
    if (skip.some(([a, b]) => a <= pos && pos < b)) continue;
    const unit = text[pos - offset] ?? "";
    if (unit === "") break;
    read += unit === "\n" || unit === "\r" ? " " : unit;
    at.push(pos);
  }
  return { text: read, at, elements };
}

/// Gli elementi che in una voce resa sono un blocco: dove uno di loro comincia,
/// il primo paragrafo di una voce stretta (senza `<p>`) è finito.
const BLOCK_TAGS = new Set([
  "P", "UL", "OL", "PRE", "BLOCKQUOTE", "DIV", "TABLE", "FIGURE", "DETAILS", "HR",
  "H1", "H2", "H3", "H4", "H5", "H6", "DL", "SECTION", "ASIDE",
]);

/// Il primo paragrafo di una voce resa (`li.task`): i nodi che ne fanno parte.
/// Una voce larga lo ha in un `<p>`; una stretta lo ha nudo, dalla casella
/// fino al primo blocco — una sottolista, un codice, una citazione. Una voce
/// che comincia con un altro blocco non ha testo, come nel modello.
function firstParagraph(item: HTMLElement): Node[] {
  const inline: Node[] = [];
  for (const child of item.childNodes) {
    if (child instanceof HTMLElement && BLOCK_TAGS.has(child.tagName)) {
      if (inline.some((node) => (node.textContent ?? "").trim() !== "")) break;
      return child.tagName === "P" ? [child] : [];
    }
    inline.push(child);
  }
  return inline;
}

const UNREAD = ".math-inline, .math-block, .embed, .footnote-inline, sup:has(> .footnote-ref)";

/// Il testo del compito di una voce resa (`li.task`): i nodi di testo del suo
/// primo paragrafo, con la posizione di ognuno.
export function readingProjection(item: HTMLElement): { projection: Projection; nodes: { node: Text; start: number }[] } {
  const nodes: { node: Text; start: number }[] = [];
  let text = "";
  const at: number[] = [];
  const visit = (node: Node) => {
    if (node instanceof Text) {
      const start = text.length;
      nodes.push({ node, start });
      const value = node.data.replace(/[\r\n]/g, " ");
      text += value;
      for (let index = 0; index < value.length; index++) at.push(start + index);
      return;
    }
    // Una formula, un embed e una nota resi non sono testo del compito, come
    // nel modello; un elemento nascosto non si legge.
    if (!(node instanceof HTMLElement) || node.hidden || node.matches(UNREAD)) return;
    for (const child of node.childNodes) visit(child);
  };
  for (const node of firstParagraph(item)) visit(node);
  return { projection: { text, at }, nodes };
}
