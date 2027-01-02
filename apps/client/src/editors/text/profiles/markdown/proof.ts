// Il correttore nel profilo Markdown: cosa è prosa in un buffer Markdown, e
// come un rilievo del motore torna a un punto del documento.
//
// Il client (`editors/core/proof.ts`) non sa niente del formato: riceve
// segmenti di testo e risponde con rilievi nel segmento. Qui si estrae un
// segmento per blocco di prosa (paragrafo, titolo, cella di tabella, nota) e
// se ne tiene la mappa a pezzi verso il buffer:
//
// - un pezzo **verbatim** è testo del buffer copiato com'è, e un rilievo che
//   ci sta dentro per intero torna a un intervallo esatto, correggibile;
// - un **segnaposto** (`PLACEHOLDER`) sta per ciò che non è prosa — codice in
//   linea, wikilink, tag, URL, HTML, formule — e il motore non lo segna;
// - un segno di markup (`**`, `> `, `#`) sparisce: la parola che racchiude
//   resta intera, e un rilievo che lo attraversa si mostra ma non si corregge.
//
// I segni sono diagnostiche di `@codemirror/lint`: tooltip, pannello e
// tastiera (`lintKeymap`, già nel motore) sono quelli di CodeMirror. Una
// correzione è una battuta dell'utente (`userEvent: "input.proof"`): entra
// nella cronologia della superficie e nella coda di salvataggio come le altre.
import { syntaxTree } from "@codemirror/language";
import { setDiagnostics, type Action, type Diagnostic } from "@codemirror/lint";
import type { EditorState, Extension } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import {
  PLACEHOLDER,
  ProofClient,
  ignoreKey,
  locate,
  type ProofIssue,
  type ProofPorts,
  type ProseLocation,
  type ProsePiece,
  type ProseSegment,
} from "../../../core/proof";
import { inlineDelimiters, scanTags, spans, wikilink, type SyntaxForm } from "../../../../rules/syntax";
import { t } from "../../../../i18n/strings";
import { errorText } from "../../../../host/errors";
import { FOOTNOTE_DEFINITION } from "./grammar";
import { declaredLanguage, frontmatterRange } from "./render";
import {
  commentsDeclared,
  containerComments,
  containerHidden,
  containerMath,
  footnoteStands,
  nativeInlines,
  scanInlineFootnotes,
  writtenLink,
} from "./render-inline";
import { COMMENTS_SYNTAX, mayHaveComments, threadCuts } from "./comments/syntax";
import { mayHide } from "./comments/hidden";
import { CALLOUT_HEAD } from "./callout-head";
import { BOX } from "./card-rows";
import { ANCHOR_CHAR } from "../../../core/section-anchor";

export { locate, type ProseLocation, type ProsePiece, type ProseSegment };

/// I blocchi che contengono prosa. Una voce di lista con casella è un
/// `Task`, non un paragrafo.
const PROSE_BLOCKS = new Set([
  "Paragraph",
  "ATXHeading1", "ATXHeading2", "ATXHeading3", "ATXHeading4", "ATXHeading5", "ATXHeading6",
  "SetextHeading1", "SetextHeading2",
  "TableCell",
  "Task",
  "FootnoteDefinition",
]);
/// I blocchi che non ne contengono, e dentro cui non si scende.
const LITERAL_BLOCKS = new Set([
  "FencedCode", "CodeBlock", "HTMLBlock", "CommentBlock", "ProcessingInstructionBlock",
  "LinkReference", "HorizontalRule", "TableDelimiter",
]);
/// Il markup che sparisce dal segmento senza lasciare niente.
const MARKS = new Set([
  "HeaderMark", "EmphasisMark", "StrikethroughMark", "QuoteMark", "ListMark", "TaskMarker",
  "LinkMark", "LinkTitle", "LinkLabel", "SubscriptMark", "SuperscriptMark",
]);
/// I segni a inizio riga, che portano via anche lo spazio che li segue.
const LINE_MARKS = new Set(["HeaderMark", "QuoteMark", "ListMark", "TaskMarker"]);
/// Ciò che nel segmento diventa un segnaposto.
const OBJECTS = new Set([
  "InlineCode", "Autolink", "HTMLTag", "Comment", "Entity", "Image", "ProcessingInstruction",
]);
/// Le sintassi dichiarate il cui contenuto è prosa: cadono soltanto i
/// delimitatori. Il contenuto di ogni altra (una sintassi di terzi di cui non
/// si sa niente) è un segnaposto.
const PROSE_INLINE = new Set(["fub:highlight"]);
/// Il rimando a una nota, `[^1]`.
const FOOTNOTE_REF = /\[\^[^\]\s]+\]/g;
/// L'id di un blocco a fine riga, ` ^id`.
const BLOCK_ID = new RegExp(`[ \\t]\\^${ANCHOR_CHAR}+[ \\t]*$`, "gmu");
/// Gli spazi di rientro dopo un a capo e quelli prima: non sono doppi spazi
/// della prosa.
const LINE_EDGES = /[ \t]+(?=\n)|(?<=\n)[ \t]+/g;
/// L'URL nudo, quando l'estensione GFM non l'ha già fatto nodo.
const BARE_URL = /\b(?:https?:\/\/|www\.)[^\s<>()]+/g;

type Cut =
  | { readonly from: number; readonly to: number; readonly kind: "drop" }
  | { readonly from: number; readonly to: number; readonly kind: "object" }
  | { readonly from: number; readonly to: number; readonly kind: "text"; readonly text: string };

/// I tagli che vengono dall'albero dentro `[from, to)`.
function treeCuts(state: EditorState, from: number, to: number): Cut[] {
  const cuts: Cut[] = [];
  syntaxTree(state).iterate({
    from,
    to,
    enter(node) {
      if (node.from < from || node.to > to) return;
      if (node.from === from && node.to === to) return;
      const name = node.name;
      if (MARKS.has(name)) {
        let end = node.to;
        if (LINE_MARKS.has(name)) {
          while (end < to && /[ \t]/.test(state.doc.sliceString(end, end + 1))) end += 1;
        }
        cuts.push({ from: node.from, to: end, kind: "drop" });
        return false;
      }
      if (name === "Link") {
        // Di un link si legge il testo fra `[` e `]`: da `]` in poi (indirizzo,
        // titolo, etichetta) non è prosa.
        const marks = node.node.getChildren("LinkMark");
        if (marks.length >= 2) cuts.push({ from: marks[1].from, to: node.to, kind: "drop" });
        return undefined;
      }
      if (name === "URL") {
        // L'indirizzo di un link non si legge; un URL nudo sta al posto di una parola.
        const parent = node.node.parent?.name;
        cuts.push({ from: node.from, to: node.to, kind: parent === "Link" ? "drop" : "object" });
        return false;
      }
      if (OBJECTS.has(name)) {
        cuts.push({ from: node.from, to: node.to, kind: "object" });
        return false;
      }
      if (name === "Escape") {
        cuts.push({ from: node.from, to: node.to, kind: "text", text: state.doc.sliceString(node.from + 1, node.to) });
        return false;
      }
      if (name === "HardBreak") {
        cuts.push({ from: node.from, to: node.to, kind: "text", text: "\n" });
        return false;
      }
      return undefined;
    },
  });
  return cuts;
}

/// I tagli che si leggono sul blocco intero, e vincono su tutti gli altri: una
/// formula e un commento possono attraversare un'enfasi, un escape e un a capo.
/// Le regole sono quelle della resa (`render-inline.ts`), non una copia.
function blockCuts(state: EditorState, block: SyntaxNode, forms?: readonly SyntaxForm[]): Cut[] {
  const text = state.doc.sliceString(block.from, block.to);
  const cuts: Cut[] = [];
  const head = headCut(text, block);
  if (head) cuts.push(head);
  const formulas = containerMath(text, block).formulas;
  for (const { from, to } of formulas) cuts.push({ from, to, kind: "object" });
  const comments = (mayHide(text) || mayHaveComments(text)) && commentsDeclared(forms);
  if (!comments && !text.includes("^[")) return cuts;
  const slice = (from: number, to: number) => state.doc.sliceString(from, to);
  const natives = nativeInlines(block, block.from, block.to, (link) => writtenLink(slice, link), formulas);
  if (comments) {
    for (const { from, to } of containerHidden(text, block, natives, formulas)) cuts.push({ from, to, kind: "object" });
    // Di una discussione resta il passo: un segnaposto al posto del messaggio
    // toglierebbe il controllo alla parola commentata.
    for (const thread of containerComments(text, block, natives, formulas)) {
      for (const { from, to } of threadCuts(thread)) cuts.push({ from, to, kind: "drop" });
    }
  }
  // Una nota in riga si legge come una parentesi, non attaccata alla parola.
  for (const note of scanInlineFootnotes(text)) {
    const from = block.from + note.from;
    const to = block.from + note.to;
    if (!footnoteStands({ from, to }, natives) || cuts.some((cut) => overlaps(cut, { from, to: from + 2 }))) continue;
    cuts.push({ from, to: from + 2, kind: "text", text: /\S/.test(text[note.from - 1] ?? " ") ? " (" : "(" });
    cuts.push({ from: to - 1, to, kind: "text", text: ")" });
  }
  return cuts;
}

/// La testata `[!tipo]` di un riquadro, o la casella di un compito con uno
/// stato che Lezer non conosce (`[/]`), in testa al blocco.
function headCut(text: string, block: SyntaxNode): Cut | null {
  if (block.name !== "Paragraph" || !text.startsWith("[")) return null;
  const parent = block.parent?.name;
  let before = block.prevSibling;
  while (before?.name === "QuoteMark" || before?.name === "ListMark") before = before.prevSibling;
  if (before !== null) return null;
  const row = text.split("\n", 1)[0];
  if (parent === "Blockquote") {
    const head = CALLOUT_HEAD.exec(row);
    if (!head) return null;
    // Senza titolo cade la riga intera.
    const end = head[3] === "" ? Math.min(row.length + 1, text.length) : row.length - head[3].length;
    return { from: block.from, to: block.from + end, kind: "drop" };
  }
  const box = parent === "ListItem" ? BOX.exec(row) : null;
  if (!box) return null;
  const rest = row.slice(box[0].length);
  return { from: block.from, to: block.from + row.length - rest.trimStart().length, kind: "drop" };
}

/// I tagli che l'albero non vede, dentro un tratto di testo semplice che
/// comincia a `offset` nel buffer.
function textCuts(text: string, offset: number, declared: ReturnType<typeof inlineDelimiters>): Cut[] {
  const cuts: Cut[] = [];
  const add = (from: number, to: number, kind: "drop" | "object") => {
    cuts.push({ from: offset + from, to: offset + to, kind });
  };
  BARE_URL.lastIndex = 0;
  for (let m; (m = BARE_URL.exec(text)); ) add(m.index, m.index + m[0].length, "object");
  for (const pattern of [BLOCK_ID, LINE_EDGES]) {
    pattern.lastIndex = 0;
    for (let m; (m = pattern.exec(text)); ) add(m.index, m.index + m[0].length, "drop");
  }
  let lineStart = 0;
  for (const row of text.split("\n")) {
    for (const span of spans(row, declared)) {
      // I commenti li ha già letti `blockCuts`, sul blocco intero.
      if (span.name === COMMENTS_SYNTAX) continue;
      if (PROSE_INLINE.has(span.name)) {
        add(lineStart + span.from, lineStart + span.contentFrom, "drop");
        add(lineStart + span.contentTo, lineStart + span.to, "drop");
      } else {
        add(lineStart + span.from, lineStart + span.to, "object");
      }
    }
    for (const tag of scanTags(row)) add(lineStart + tag.from, lineStart + tag.to, "object");
    lineStart += row.length + 1;
  }
  return cuts;
}

/// I tagli che vincono sull'albero: Lezer legge `[[Nota]]` e `[^1]` come
/// link, e la loro parte fra parentesi non è prosa.
function bracketCuts(text: string, offset: number): Cut[] {
  const cuts: Cut[] = [];
  let lineStart = 0;
  for (const row of text.split("\n")) {
    for (const found of wikilink(row)) {
      cuts.push({ from: offset + lineStart + found.from, to: offset + lineStart + found.to, kind: "object" });
    }
    FOOTNOTE_REF.lastIndex = 0;
    for (let m; (m = FOOTNOTE_REF.exec(row)); ) {
      cuts.push({ from: offset + lineStart + m.index, to: offset + lineStart + m.index + m[0].length, kind: "object" });
    }
    lineStart += row.length + 1;
  }
  return cuts;
}

function overlaps(a: { from: number; to: number }, b: { from: number; to: number }): boolean {
  return a.from < b.to && b.from < a.to;
}

/// I tagli senza sovrapposizioni: vince il primo, e un oggetto vince su ciò
/// che comincia dentro di lui.
function disjoint(cuts: Cut[]): Cut[] {
  cuts.sort((a, b) => a.from - b.from || b.to - a.to);
  const out: Cut[] = [];
  let end = -1;
  for (const cut of cuts) {
    if (cut.from < end) continue;
    out.push(cut);
    end = cut.to;
  }
  return out;
}

function segmentOf(
  state: EditorState,
  block: SyntaxNode,
  from: number,
  declared: ReturnType<typeof inlineDelimiters>,
  forms?: readonly SyntaxForm[],
): ProseSegment | null {
  const doc = state.doc;
  const to = block.to;
  const whole = blockCuts(state, block, forms);
  const free = (cut: Cut) => !whole.some((own) => overlaps(own, cut));
  const tree = treeCuts(state, from, to).filter(free);
  // Una parentesi scritta dentro il codice è codice, e una che ne prende solo
  // un pezzo non è un collegamento: restano gli oggetti che ha dentro interi.
  const brackets = bracketCuts(doc.sliceString(from, to), from)
    .filter(free)
    .filter((bracket) => !tree.some((cut) => cut.kind === "object" && overlaps(cut, bracket) && !(bracket.from < cut.from && cut.to < bracket.to)));
  const base = [
    ...whole,
    ...brackets,
    ...tree.filter((cut) => !brackets.some((bracket) => overlaps(cut, bracket))),
  ];
  base.sort((a, b) => a.from - b.from);
  // Il testo semplice fra un taglio dell'albero e l'altro.
  const cuts = [...base];
  let at = from;
  for (const cut of [...base, { from: to, to, kind: "drop" } as Cut]) {
    if (at < cut.from) cuts.push(...textCuts(doc.sliceString(at, cut.from), at, declared));
    at = Math.max(at, cut.to);
  }
  const pieces: ProsePiece[] = [];
  let text = "";
  const push = (piece: string, docFrom: number, docTo: number, verbatim: boolean) => {
    if (piece === "") return;
    pieces.push({ start: text.length, end: text.length + piece.length, docFrom, docTo, verbatim });
    text += piece;
  };
  at = from;
  for (const cut of disjoint(cuts)) {
    if (at < cut.from) push(doc.sliceString(at, cut.from), at, cut.from, true);
    if (cut.kind === "object") push(PLACEHOLDER, cut.from, cut.to, false);
    else if (cut.kind === "text") push(cut.text, cut.from, cut.to, false);
    at = Math.max(at, cut.to);
  }
  if (at < to) push(doc.sliceString(at, to), at, to, true);
  if (!/[\p{L}]/u.test(text)) return null;
  return { text, from, to, pieces };
}

/// I blocchi di prosa che toccano `ranges`, in ordine di documento.
export function extractProse(
  state: EditorState,
  ranges: readonly { from: number; to: number }[],
  forms?: readonly SyntaxForm[],
): ProseSegment[] {
  const declared = inlineDelimiters(forms);
  const front = frontmatterRange(state.doc);
  const blocks: SyntaxNode[] = [];
  const seen = new Set<number>();
  for (const range of ranges) {
    syntaxTree(state).iterate({
      from: range.from,
      to: range.to,
      enter(node) {
        if (LITERAL_BLOCKS.has(node.name)) return false;
        if (!PROSE_BLOCKS.has(node.name)) return undefined;
        if (!seen.has(node.from)) {
          seen.add(node.from);
          blocks.push(node.node);
        }
        return false;
      },
    });
  }
  blocks.sort((a, b) => a.from - b.from);
  const out: ProseSegment[] = [];
  for (const block of blocks) {
    if (front && block.from < front.to) continue;
    // L'etichetta di una nota (`[^a]: `), che il blocco sia il nodo della
    // nota o un paragrafo che la porta in testa.
    const label = FOOTNOTE_DEFINITION.exec(state.doc.sliceString(block.from, block.to));
    const from = block.from + (label ? label[0].length : 0);
    const segment = segmentOf(state, block, from, declared, forms);
    // Una voce d'elenco: il suo paragrafo, o il compito, sta nel `ListItem`;
    // un paragrafo in una citazione dentro la voce no.
    if (segment) out.push(block.parent?.name === "ListItem" ? { ...segment, listItem: true } : segment);
  }
  return out;
}

/// La lingua dichiarata dal frontmatter (`lang: it-IT`), se c'è. La regola
/// sta accanto a `frontmatterRange`, perché la legge anche la somma nella
/// banda, senza caricare il correttore.
export function frontmatterLanguage(state: EditorState): string | null {
  return declaredLanguage(state.doc);
}

/// Quanto si aspetta dopo l'ultima battuta prima di chiedere.
const QUIET_MS = 400;
/// Quanto testo oltre la parte visibile si controlla, sopra e sotto.
const MARGIN = 4000;
/// Quanti suggerimenti diventano azioni.
const SUGGESTED_ACTIONS = 4;

export interface MarkdownProofOptions {
  readonly client: ProofClient;
  /// Le sintassi dichiarate del documento, per sapere cosa non è prosa.
  readonly forms?: () => readonly SyntaxForm[] | undefined;
  /// L'avviso di un comando del correttore (la parola aggiunta).
  readonly notify?: (message: string) => void;
}

/// Sostituisce `from..to` se contiene ancora `expected`: un'azione rimasta
/// aperta su un testo nel frattempo cambiato non scrive niente.
export function replaceChecked(view: EditorView, from: number, to: number, expected: string, insert: string): boolean {
  if (view.state.readOnly || view.state.doc.sliceString(from, to) !== expected) return false;
  view.dispatch({ changes: { from, to, insert }, userEvent: "input.proof", scrollIntoView: true });
  return true;
}

/// I segni del correttore per i blocchi di prosa visibili.
export function markdownProof(options: MarkdownProofOptions): Extension {
  const ignored = new Set<string>();
  return ViewPlugin.fromClass(
    class {
      private timer: ReturnType<typeof setTimeout> | undefined;
      private generation = 0;
      private destroyed = false;
      private marked = false;
      private readonly stopClient: () => void;

      constructor(private readonly view: EditorView) {
        this.stopClient = options.client.onChange(() => this.schedule(0));
        this.schedule(0);
      }

      update(update: ViewUpdate): void {
        // Anche quando il parser avanza: sotto carico l'albero all'apertura
        // copre solo l'inizio, e la prosa che arriva dopo va controllata
        // senza aspettare una battuta.
        const parsed = syntaxTree(update.state) !== syntaxTree(update.startState);
        if (update.docChanged || update.viewportChanged || parsed) this.schedule(QUIET_MS);
      }

      destroy(): void {
        this.destroyed = true;
        clearTimeout(this.timer);
        this.stopClient();
      }

      private schedule(delay: number): void {
        if (this.destroyed) return;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.run(), delay);
      }

      private async run(): Promise<void> {
        const view = this.view;
        const state = view.state;
        const generation = ++this.generation;
        const ranges = view.visibleRanges.map((range) => ({
          from: Math.max(0, range.from - MARGIN),
          to: Math.min(state.doc.length, range.to + MARGIN),
        }));
        const segments = extractProse(state, ranges, options.forms?.());
        let result;
        try {
          result = await options.client.check(
            segments.map((segment) => segment.text),
            frontmatterLanguage(state),
            segments.map((segment) => segment.listItem === true),
          );
        } catch {
          // Un guasto del canale non deve rompere la scrittura: si riprova
          // alla prossima battuta.
          return;
        }
        // Il buffer è cambiato durante l'attesa: la prossima battuta
        // riprogramma il controllo, e questo risultato non vale più.
        if (this.destroyed || generation !== this.generation || view.state.doc !== state.doc) return;
        const diagnostics = result ? this.diagnostics(state, segments, result.segments) : [];
        if (diagnostics.length === 0 && !this.marked) return;
        this.marked = diagnostics.length > 0;
        view.dispatch(setDiagnostics(view.state, diagnostics));
      }

      private diagnostics(
        state: EditorState,
        segments: readonly ProseSegment[],
        issues: readonly (readonly ProofIssue[])[],
      ): Diagnostic[] {
        const out: Diagnostic[] = [];
        segments.forEach((segment, i) => {
          for (const issue of issues[i] ?? []) {
            const where = locate(segment, issue.start, issue.end);
            if (!where) continue;
            const text = state.doc.sliceString(where.from, where.to);
            const key = ignoreKey(issue, text);
            if (ignored.has(key)) continue;
            out.push({
              from: where.from,
              to: where.to,
              severity: issue.kind === "spelling" ? "error" : "warning",
              markClass: `cm-fub-proof cm-fub-proof-${issue.kind}`,
              source: t("proof.source"),
              message: issue.message,
              actions: this.actions(state, issue, where, text, key),
            });
          }
        });
        return out;
      }

      private actions(state: EditorState, issue: ProofIssue, where: ProseLocation, text: string, key: string): Action[] {
        const actions: Action[] = [];
        if (where.exact && !state.readOnly) {
          for (const suggestion of issue.suggestions.slice(0, SUGGESTED_ACTIONS)) {
            actions.push({
              name: suggestion,
              apply: (view, from, to) => {
                replaceChecked(view, from, to, text, suggestion);
              },
            });
          }
        }
        if (issue.kind === "spelling") {
          actions.push({
            name: t("proof.add_word"),
            apply: () => {
              ignored.add(key);
              this.schedule(0);
              options.client.addWord(text).then(
                (message) => {
                  if (message) options.notify?.(message);
                },
                (error: unknown) => {
                  // Nel dizionario non c'è: il segno torna.
                  ignored.delete(key);
                  this.schedule(0);
                  options.notify?.(t("proof.add_word_failed", { word: text, reason: errorText(error, "specie") }));
                },
              );
            },
          });
        }
        actions.push({
          name: t("proof.ignore"),
          apply: () => {
            ignored.add(key);
            this.schedule(0);
          },
        });
        return actions;
      }
    },
  );
}

/// La forma dei segni: un'ondina sotto la parola al posto della zigzag di
/// CodeMirror. L'ondina e il suo colore li dà la pelle
/// (`theme/scrittoio/skin/editors.css`), con i ruoli del tema.
export const proofTheme = EditorView.baseTheme({
  ".cm-lintRange.cm-fub-proof-spelling": {
    backgroundImage: "none",
    textUnderlineOffset: "3px",
  },
  ".cm-lintRange.cm-fub-proof-grammar": {
    backgroundImage: "none",
    textUnderlineOffset: "3px",
  },
});

/// Il correttore di una superficie Markdown: il client legato alle sue porte e
/// l'estensione da dare al profilo. `dispose` chiude il client.
export function mountMarkdownProof(
  ports: ProofPorts,
  options: Omit<MarkdownProofOptions, "client">,
): { readonly extension: Extension; dispose(): void } {
  const client = new ProofClient(ports);
  return {
    extension: [markdownProof({ ...options, client }), proofTheme],
    dispose: () => client.dispose(),
  };
}
