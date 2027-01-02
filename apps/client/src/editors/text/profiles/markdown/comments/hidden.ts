// I commenti `%%…%%`, come li legge la shell: il testo che l'autore scrive per
// sé, e che nessuno che legge la nota vede.
//
// È la gemella di `crates/fub-format-markdown/src/hidden.rs`. Un commento va da
// un `%%` al seguente **dello stesso livello** di un contenitore (il paragrafo,
// un'enfasi, l'etichetta di un link) e nasconde ciò che sta in mezzo: tag,
// wikilink, enfasi, formule, a capo. Un segno nel codice o in una formula è
// testo, e uno senza compagno resta com'è scritto. Un `%` sotto escape o
// scritto con un'entità non fa mai parte di un segno: i casi comuni alle due
// letture stanno in `__fixtures__/hidden-comments.json`.
import type { Range } from "./syntax";

const MARK = "%%";

/// Un testo senza `%%` non nasconde niente.
export function mayHide(text: string): boolean {
  return text.includes(MARK);
}

function escapedAt(text: string, at: number): boolean {
  let backslashes = 0;
  for (let j = at - 1; j >= 0 && text.charCodeAt(j) === 92; j -= 1) backslashes += 1;
  return backslashes % 2 === 1;
}

/// Il commento che comincia così è un messaggio dell'archivio delle discussioni?
/// Lì un testo che finisce per `%` si chiude con `%\%%`.
function opensArchive(text: string, at: number): boolean {
  return text[at] === ">" || text.startsWith("fub:", at);
}

/// I commenti di un livello: `runs` sono i suoi tratti di testo, in posizioni
/// assolute, e `text` (che comincia a `base`) li copre. La coppia attraversa
/// ciò che sta fra un tratto e l'altro; `%%%%` non dice niente, e resta.
export function hiddenInRuns(text: string, base: number, runs: readonly Range[]): Range[] {
  const out: Range[] = [];
  let open = -1;
  for (const run of runs) {
    const from = run.from - base;
    const to = run.to - base;
    for (let at = text.indexOf(MARK, from); at >= 0 && at + MARK.length <= to;) {
      if (escapedAt(text, at)
        && !(open >= 0 && at - 2 >= from && text[at - 2] === "%" && opensArchive(text, open - base + MARK.length))) {
        at = text.indexOf(MARK, at + 1);
        continue;
      }
      const here = base + at;
      if (open < 0) open = here;
      else {
        if (here > open + MARK.length) out.push({ from: open, to: here + MARK.length });
        open = -1;
      }
      at = text.indexOf(MARK, at + MARK.length);
    }
  }
  return out;
}

/// I commenti di un testo che il modello porta come stringa (il titolo di un
/// riquadro, una nota in riga, un testo alternativo, il sommario di un
/// ripiegabile): lì contano il codice e gli escape. È `strip` di `hidden.rs`.
export function hiddenInString(text: string, base = 0): Range[] {
  if (!mayHide(text)) return [];
  const out: Range[] = [];
  let open = -1;
  for (let at = 0; at < text.length;) {
    if (text[at] === "\\") {
      const closes = open >= 0 && text[at - 1] === "%" && text.startsWith(MARK, at + 1) && opensArchive(text, open + MARK.length);
      at += closes ? 1 : 2;
    } else if (text[at] === "`") {
      let run = 1;
      while (text[at + run] === "`") run += 1;
      at = codeEnd(text, at + run, run) ?? at + run;
    } else if (text.startsWith(MARK, at)) {
      if (open < 0) open = at;
      else {
        if (at > open + MARK.length) out.push({ from: base + open, to: base + at + MARK.length });
        open = -1;
      }
      at += MARK.length;
    } else at += 1;
  }
  return out;
}

/// Dove finisce il codice aperto da `run` apici inversi, letto da `from`.
export function codeEnd(text: string, from: number, run: number): number | null {
  for (const ticks of text.slice(from).matchAll(/`+/g)) {
    if (ticks[0].length === run) return from + ticks.index + run;
  }
  return null;
}

/// Un testo portato come stringa, senza i suoi commenti.
export function withoutHidden(text: string): string {
  let shown = "";
  let at = 0;
  for (const range of hiddenInString(text)) {
    shown += text.slice(at, range.from);
    at = range.to;
  }
  return shown + text.slice(at);
}
