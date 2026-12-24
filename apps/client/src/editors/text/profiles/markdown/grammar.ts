import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { foldNodeProp, type Language, type LanguageSupport } from "@codemirror/language";
import { codeEnd } from "./comments/hidden";

/// La definizione di una nota a piè di pagina, con la regola di comrak:
/// `[^etichetta]:` in testa al blocco, un'etichetta senza spazi e gli spazi
/// che seguono i due punti.
export const FOOTNOTE_DEFINITION = /^\[\^([^\] \t\r\n]+)\]:[ \t]*/;

type MarkdownConfig = Exclude<
  NonNullable<NonNullable<Parameters<typeof markdown>[0]>["extensions"]>,
  readonly unknown[]
>;
type BlockParser = NonNullable<MarkdownConfig["parseBlock"]>[number];
type LeafBlock = Parameters<NonNullable<BlockParser["leaf"]>>[1];

/// La sottolineatura di un titolo setext fatta di `-`.
const DASHES = /^-+[ \t]*$/;

/// Si prende la foglia di una definizione di nota, che resta un paragrafo.
///
/// comrak legge la definizione come un blocco suo, con un paragrafo dentro.
/// Lezer non conosce le note: quando il contenuto è una parola sola
/// (`[^1]: $x$`) ne fa un riferimento di link, non ne legge gli inline e la
/// chiude a fine riga, così la riga seguente diventa un altro blocco. Con più
/// parole ne faceva già un paragrafo, ma una riga di `-` sotto ne faceva un
/// titolo e una di pipe una tabella. Il paragrafo è la forma che la shell
/// legge già come definizione.
class FootnoteDefinitionParser {
  nextLine(_cx: unknown, _line: unknown, leaf: LeafBlock): boolean {
    return this.own(leaf);
  }

  finish(_cx: unknown, leaf: LeafBlock): boolean {
    return this.own(leaf);
  }

  /// Toglie gli altri parser alla foglia. Questo è il primo, e Lezer li
  /// interroga in ordine sullo stesso array: chi viene dopo non la reclama.
  private own(leaf: LeafBlock): false {
    leaf.parsers.splice(0, leaf.parsers.length, this);
    return false;
  }
}

/// La riga chiude la foglia, e comincia un blocco suo, dove la chiude comrak.
function endsLeaf(text: string, leaf: LeafBlock): boolean {
  // Una definizione interrompe un paragrafo, una tabella, la riga pigra di una
  // citazione o di una voce, e la definizione che la precede.
  if (FOOTNOTE_DEFINITION.test(text)) return true;
  if (!leaf.parsers.some((parser) => parser instanceof FootnoteDefinitionParser)) return false;
  // Una riga di `-` sotto la definizione non sta dentro la nota: la chiude e
  // traccia una riga orizzontale.
  if (DASHES.test(text)) return true;
  // Una definizione senza corpo non ha un paragrafo che la riga continui: le
  // resta soltanto una riga rientrata, che Lezer non chiede qui.
  return FOOTNOTE_DEFINITION.exec(leaf.content)![0].length === leaf.content.length;
}

const footnoteDefinitions: MarkdownConfig = {
  parseBlock: [{
    name: "FootnoteDefinition",
    before: "LinkReference",
    leaf: (_cx, leaf) => FOOTNOTE_DEFINITION.test(leaf.content) ? new FootnoteDefinitionParser() : null,
    endLeaf: (_cx, line, leaf) => endsLeaf(line.text.slice(line.pos), leaf),
  }],
};

/// Un codice dentro o a cavallo di un apice o di un pedice: il codice vince,
/// come in CommonMark e per comrak. Lezer cerca la chiusura senza guardare gli
/// apici inversi, e di ``~`~x` `` faceva un pedice; qui il segno che si
/// chiuderebbe in un codice resta testo, e un codice intero è un codice. Senza
/// apici inversi il costrutto lo legge Lezer.
const codeBeatsScripts: MarkdownConfig = {
  parseInline: [{
    name: "CodeBeatsScripts",
    // Fra le estensioni di `markdownLanguage` sta prima anche di `Superscript`.
    before: "Subscript",
    parse(cx, next, pos) {
      if ((next !== 94 && next !== 126) || cx.char(pos + 1) === next) return -1;
      const name = next === 94 ? "Superscript" : "Subscript";
      const inner = [cx.elt(`${name}Mark`, pos, pos + 1)];
      let codes = false;
      for (let at = pos + 1; at < cx.end;) {
        const char = cx.char(at);
        if (char === next) {
          inner.push(cx.elt(`${name}Mark`, at, at + 1));
          return codes ? cx.addElement(cx.elt(name, pos, at + 1, inner)) : -1;
        }
        if (/\s/.test(String.fromCharCode(char))) return -1;
        if (char === 92) inner.push(cx.elt("Escape", at, at + 2));
        if (char !== 96) {
          at += char === 92 ? 2 : 1;
          continue;
        }
        const rest = cx.slice(at, cx.end);
        const run = /^`+/.exec(rest)![0].length;
        const end = codeEnd(rest, run, run);
        if (end !== null) {
          const stop = rest.slice(0, end).search(next === 94 ? /[\s^]/ : /[\s~]/);
          if (stop >= 0) return rest.charCodeAt(stop) === next ? pos + 1 : -1;
          inner.push(cx.elt("InlineCode", at, at + end, [cx.elt("CodeMark", at, at + run), cx.elt("CodeMark", at + end - run, at + end)]));
          codes = true;
        }
        at += end ?? run;
      }
      return -1;
    },
  }],
};

/// Le piegature dove servono: titoli (il servizio di `lang-markdown`), voci
/// di elenco, blocchi di codice e il frontmatter (`profile.ts`). CodeMirror
/// piega ogni blocco, e un segno accanto a ogni paragrafo era rumore nel
/// margine: paragrafi, citazioni, tabelle e blocchi HTML non si piegano.
const noFold = (): null => null;
const foldWhereUseful: MarkdownConfig = {
  props: [foldNodeProp.add({
    Paragraph: noFold,
    Blockquote: noFold,
    Table: noFold,
    HTMLBlock: noFold,
    CommentBlock: noFold,
    ProcessingInstructionBlock: noFold,
    LinkReference: noFold,
  })],
};

type CodeLanguages = NonNullable<Parameters<typeof markdown>[0]>["codeLanguages"];

/// Il Markdown della shell per un editor: la grammatica di CodeMirror con le
/// definizioni di nota e, se dati, i linguaggi dei blocchi di codice.
///
/// Si parte sempre da `markdownLanguage`, mai da `markdownGrammar`: ogni
/// `markdown()` avvolge il parser in un'analisi mista (HTML e codice), e
/// l'analisi mista ripercorre tutto l'albero a ogni ripresa. Partire da
/// `markdownGrammar` ne metteva due una sull'altra, cioè due giri dell'albero
/// a ogni tasto (su una nota di 7.000 righe 1,4 ms invece di 1,0 per tasto).
export function markdownSupport(codeLanguages?: CodeLanguages): LanguageSupport {
  return markdown({ base: markdownLanguage, extensions: [footnoteDefinitions, codeBeatsScripts, foldWhereUseful], codeLanguages });
}

/// La grammatica Markdown della shell, per chi analizza un testo fuori
/// dall'editor (Lettura, widget): lo stesso albero dell'editor, senza i
/// linguaggi dei blocchi di codice.
export const markdownGrammar: Language = markdownSupport().language;
