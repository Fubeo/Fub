// Invio in una formula a blocco (T65, E27): va a capo e allinea gli uguali, il
// modo di scrivere i passaggi di un conto. La prima volta la formula entra in
// un `aligned`, col primo `=` allineato (`&=`) e una riga nuova che comincia
// con `&= `; dopo, ogni Invio aggiunge una riga così. Ctrl Invio o Esc
// finiscono, e quelli li decide il riquadro (`editor.ts`). Senza DOM.
import type { MathState } from "./edit";

const BEGIN = "\\begin{aligned}";
const END = "\\end{aligned}";
/// Ciò che chiude una riga e apre la prossima, allineata sull'uguale.
export const NEW_ROW = " \\\\\n&= ";

/// Cammina in `tex` da `from` a `to` e chiama `visit` su ogni segno, con quanti
/// pezzi gli stanno attorno: graffe, `\left…\right` e ambienti. Ciò che una
/// `\` protegge e i commenti (`%`) non contano. `visit` ferma con `true`.
/// Ritorna la profondità dove si è fermato.
function walk(tex: string, from: number, to: number, visit: (at: number, token: string, level: number) => boolean): number {
  const TOKEN = /\\(?:begin|end)\{[^{}]*\}|\\[a-zA-Z]+|\\[\s\S]|%[^\n]*|[\s\S]/g;
  TOKEN.lastIndex = from;
  let level = 0;
  for (let match = TOKEN.exec(tex); match && match.index < to; match = TOKEN.exec(tex)) {
    const token = match[0];
    if (token === "}" || token === "\\right" || token.startsWith("\\end{")) level = Math.max(0, level - 1);
    if (visit(match.index, token, level)) break;
    if (token === "{" || token === "\\left" || token.startsWith("\\begin{")) level++;
  }
  return level;
}

/// Il primo `=` fuori da ogni pezzo, o -1: un `&` dentro una matrice o fra
/// `\left` e `\right` romperebbe la formula.
function firstEquals(tex: string): number {
  let found = -1;
  walk(tex, 0, tex.length, (at, token, level) => {
    if (token === "=" && level === 0) found = at;
    return found >= 0;
  });
  return found;
}

/// Dove sta l'`\end{aligned}` che chiude l'ambiente aperto prima di `from`.
function alignedEnd(tex: string, from: number): number {
  let found = -1;
  let inner = 0;
  walk(tex, from, tex.length, (at, token) => {
    if (token === BEGIN) inner++;
    else if (token === END && inner-- === 0) found = at;
    return found >= 0;
  });
  return found;
}

/// L'`aligned` in cui sta il cursore, o il primo che si chiude; `null` se non
/// ce n'è.
function alignedAt(tex: string, caret: number): { begin: number; end: number } | null {
  let first: { begin: number; end: number } | null = null;
  for (let begin = tex.indexOf(BEGIN); begin >= 0;) {
    const end = alignedEnd(tex, begin + BEGIN.length);
    if (end < 0) break;
    if (caret >= begin + BEGIN.length && caret <= end) return { begin, end };
    first ??= { begin, end };
    begin = tex.indexOf(BEGIN, end);
  }
  return first;
}

/// Dove finisce la riga dell'`aligned` che contiene `caret`: il prossimo `\\`
/// fuori da ogni pezzo, o la fine del corpo senza gli spazi in coda.
function rowEnd(tex: string, bodyFrom: number, caret: number, bodyTo: number): number {
  let end = bodyTo;
  walk(tex, bodyFrom, bodyTo, (at, token, level) => {
    if (at < caret || token !== "\\\\" || level > 0) return false;
    end = at;
    return true;
  });
  return trimEnd(tex, caret, end);
}

function trimEnd(tex: string, from: number, to: number): number {
  let end = to;
  while (end > from && /\s/.test(tex[end - 1]!)) end--;
  return end;
}

/// Il posto per una riga nuova vicino ad `at`, e ciò che la apre. Un commento
/// (`%`) arriva a fine riga e si prenderebbe il `\\`: la riga nuova va dopo il
/// commento intero, e comincia andando a capo.
function newRowAt(tex: string, from: number, at: number): { at: number; row: string } {
  let end = -1;
  walk(tex, from, at, (start, token) => {
    if (token[0] === "%") end = start + token.length;
    return false;
  });
  return end >= at ? { at: end, row: `\n${NEW_ROW.trimStart()}` } : { at, row: NEW_ROW };
}

/// Invio in una formula a blocco: la formula col suo `aligned` e una riga
/// nuova, il cursore in fondo alla riga nuova, dopo `&= `.
export function alignEnter(state: MathState): MathState {
  const { tex, caret } = state;
  const found = alignedAt(tex, caret);
  if (found) {
    const { begin, end } = found;
    const bodyFrom = begin + BEGIN.length;
    // Nel corpo, fuori da ogni pezzo, la riga si spezza dove sta il cursore;
    // dentro un pezzo (una frazione, una matrice, una parentesi alta) o fuori
    // dall'`aligned` la riga nuova va dopo quella del cursore, che resta intera.
    const inside = caret >= bodyFrom && caret <= end;
    const split = inside && walk(tex, bodyFrom, caret, () => false) === 0
      ? trimEnd(tex, bodyFrom, caret)
      : rowEnd(tex, bodyFrom, inside ? caret : bodyFrom, end);
    const { at, row } = newRowAt(tex, bodyFrom, split);
    // Il resto della riga spezzata va dopo `&= `, senza gli spazi di prima.
    let rest = at;
    while (rest < end && (tex[rest] === " " || tex[rest] === "\t")) rest++;
    const next = tex.slice(0, at) + row + tex.slice(rest);
    return { tex: next, caret: at + row.length };
  }
  const body = tex.trim();
  const equals = firstEquals(body);
  const aligned = equals < 0 ? body : `${body.slice(0, equals)}&${body.slice(equals)}`;
  const head = `${BEGIN}\n${aligned}${newRowAt(aligned, 0, aligned.length).row}`;
  return { tex: `${head}\n${END}`, caret: head.length };
}

