// Il titolo di un diagramma Mermaid: lettura e riscrittura nel frontmatter.

import { frontmatterEnd, type SourceEdit } from "../theme/diagram-style";

/// La riga `title:` del frontmatter: dove comincia, dove finisce (senza l'a
/// capo, con le righe che la continuano) e il valore scritto. `null` se non
/// c'è un frontmatter o non ha un titolo.
interface TitleLine {
  readonly from: number;
  readonly to: number;
  readonly written: string;
  readonly continuation: readonly string[];
}

const TITLE_KEY = /^(\s*)title\s*:(.*)$/;
/// Intestazione di uno scalare a blocco YAML (`|` o `>`, con eventuale `+`/`-`
/// e cifra in qualsiasi ordine, poi soli spazi o un commento).
const BLOCK_SCALAR = /^[|>](?:[+-][1-9]?|[1-9][+-]?)?(?:[ \t]+(?:#.*)?)?$/;

function titleLine(source: string, end: number): TitleLine | null {
  let from = source.indexOf("\n") + 1;
  let rootIndent: number | null = null;
  while (from < end) {
    const stop = source.indexOf("\n", from);
    const lineEnd = stop < 0 || stop >= end ? end : stop;
    const line = source.slice(from, lineEnd).replace(/\r$/, "");
    const trimmed = line.trim();
    if (trimmed === "---") break;
    if (trimmed && !trimmed.startsWith("#")) {
      const indent = /^\s*/.exec(line)![0].length;
      if (rootIndent === null) rootIndent = indent;
      const match = indent === rootIndent ? TITLE_KEY.exec(line) : null;
      if (match) {
        // Le righe più rientrate della chiave la continuano (`title: |`, o un
        // valore che va a capo). In uno scalare a blocco le righe vuote interne
        // restano parte del valore solo se segue una riga più rientrata.
        const written = match[2]!.trim();
        const block = BLOCK_SCALAR.test(written);
        const continuation: string[] = [];
        let pendingEmpty = 0;
        let to = lineEnd;
        let next = lineEnd + 1;
        while (next < end) {
          const nextStop = source.indexOf("\n", next);
          const nextEnd = nextStop < 0 || nextStop >= end ? end : nextStop;
          const text = source.slice(next, nextEnd).replace(/\r$/, "");
          const inner = text.trim();
          if (inner === "---") break;
          if (!inner) {
            if (!block) break;
            pendingEmpty++;
            next = nextEnd + 1;
            continue;
          }
          if (/^\s*/.exec(text)![0].length <= indent) break;
          while (pendingEmpty > 0) {
            continuation.push("");
            pendingEmpty--;
          }
          continuation.push(inner);
          to = nextEnd;
          next = nextEnd + 1;
        }
        return { from, to: source[to - 1] === "\r" ? to - 1 : to, written, continuation };
      }
    }
    from = lineEnd + 1;
  }
  return null;
}

/// Il valore di uno scalare YAML su una riga: tolte le virgolette, coi loro
/// escape, o il commento di uno scalare semplice.
function yamlValue(written: string, continuation: readonly string[]): string {
  if (BLOCK_SCALAR.test(written)) return continuation.join(written.startsWith("|") ? "\n" : " ");
  if (written.startsWith("\"")) {
    const closed = /^"((?:[^"\\]|\\.)*)"/.exec(written);
    if (closed) {
      try {
        return JSON.parse(`"${closed[1]!}"`) as string;
      } catch {
        return closed[1]!.replace(/\\(.)/g, "$1");
      }
    }
  }
  if (written.startsWith("'")) {
    const closed = /^'((?:[^']|'')*)'/.exec(written);
    if (closed) return closed[1]!.replace(/''/g, "'");
  }
  return [written.replace(/\s+#.*$/, ""), ...continuation].join(" ");
}

/// Il `title` del frontmatter di Mermaid, senza virgolette; `null` se non c'è.
export function diagramTitle(source: string): string | null {
  const end = frontmatterEnd(source);
  if (end === 0) return null;
  const line = titleLine(source, end);
  if (!line) return null;
  const value = yamlValue(line.written, line.continuation).replace(/\s+/g, " ").trim();
  return value || null;
}

/// Un titolo come scalare YAML: semplice se si legge uguale, altrimenti fra
/// virgolette doppie. Mermaid legge il frontmatter con lo schema JSON: un
/// titolo che sembra un numero, un booleano o che ha `: ` e ` #` va fra
/// virgolette.
function yamlScalar(value: string): string {
  const plain = /^[^\s\-?:,[\]{}#&*!|>'"%@`]/.test(value)
    && !/:(\s|$)|\s#|[\\"]/.test(value)
    && !/^(true|false|null|yes|no|on|off|~)$/i.test(value)
    && !/^[-+]?(\.?\d|0x|\.inf|\.nan)/i.test(value);
  return plain ? value : JSON.stringify(value);
}

/// La modifica che dà al diagramma il titolo `title` (la didascalia, E26):
/// riscrive la riga `title:` del frontmatter, la aggiunge, o la toglie con un
/// titolo vuoto, e con lei il frontmatter se resta vuoto. `null` se il titolo
/// è già quello.
export function titleEdit(source: string, title: string): SourceEdit | null {
  const clean = title.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
  if ((diagramTitle(source) ?? "") === clean) return null;
  const written = clean ? `title: ${yamlScalar(clean)}` : null;
  const end = frontmatterEnd(source);
  if (end === 0) return written ? { from: 0, to: 0, insert: `---\n${written}\n---\n` } : null;
  const line = titleLine(source, end);
  if (line && written) return { from: line.from, to: line.to, insert: written };
  if (!line) {
    if (!written) return null;
    const at = source.indexOf("\n") + 1;
    return { from: at, to: at, insert: `${written}\n` };
  }
  // Via il titolo: con lui il frontmatter, se non resta altro.
  const opener = source.indexOf("\n") + 1;
  const closer = source.lastIndexOf("\n", end - 2) + 1;
  const rest = source.slice(opener, line.from) + source.slice(Math.min(line.to + 1, end), closer);
  if (!rest.trim()) return { from: 0, to: end, insert: "" };
  const stop = source.indexOf("\n", line.to);
  return { from: line.from, to: stop < 0 ? line.to : stop + 1, insert: "" };
}

/// Il sorgente senza il titolo: la didascalia lo mostra sotto il disegno, e
/// Mermaid non lo ridisegna dentro.
export function withoutTitle(source: string): string {
  const edit = titleEdit(source, "");
  return edit ? source.slice(0, edit.from) + edit.insert + source.slice(edit.to) : source;
}
