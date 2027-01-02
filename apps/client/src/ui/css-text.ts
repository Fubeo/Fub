/// Leggere il testo di un foglio come lo legge il browser: escape, commenti,
/// stringhe, attributi, e i pezzi di un selettore. Cosa sia ammesso lo decide
/// `sanitize-css.ts`.

export interface Token {
  readonly text: string;
  readonly index: number;
}

export interface QuotedRange {
  readonly value: string;
  readonly next: number;
  readonly start: number;
  readonly end: number;
}

export function decodeEscape(input: string, start: number): { value: string; next: number } {
  let i = start + 1;
  if (i >= input.length) return { value: "", next: i };
  const hexStart = i;
  while (i < input.length && i - hexStart < 6 && /[0-9a-fA-F]/.test(input[i]!)) i += 1;
  if (i > hexStart) {
    const code = Number.parseInt(input.slice(hexStart, i), 16);
    if (i < input.length && /\s/.test(input[i]!)) i += 1;
    const safe = code === 0 || code > 0x10ffff ? 0xfffd : code;
    return { value: String.fromCodePoint(safe), next: i };
  }
  if (input[i] === "\n" || input[i] === "\r" || input[i] === "\f") {
    return { value: "", next: i + 1 };
  }
  return { value: input[i]!, next: i + 1 };
}

export function decodeCssEscapes(input: string): string {
  // A tratti: il testo fra due `\` si copia in un colpo (all'avvio il foglio
  // della pelle passa di qui intero, e carattere per carattere costava).
  let out = "";
  let i = 0;
  for (let slash = input.indexOf("\\"); slash >= 0; slash = input.indexOf("\\", i)) {
    out += input.slice(i, slash);
    const escaped = decodeEscape(input, slash);
    out += escaped.value;
    i = escaped.next;
  }
  return i === 0 ? input : out + input.slice(i);
}

/// Un tratto di caratteri d'identificatore senza escape: ASCII `-_a-zA-Z0-9`
/// e ogni unità UTF-16 da 0x80 in su (come `codePointAt(0) >= 0x80` su un
/// carattere solo, surrogati compresi).
export const IDENT_RUN = /[-_a-zA-Z0-9\u0080-\uffff]+/y;

export const CSS_NAME_START = /^(?:-?[_a-z\u0080-\uffff]|--)/;

export function identifier(input: string, start: number): { value: string; next: number } | null {
  let i = start;
  let value = "";
  while (i < input.length) {
    IDENT_RUN.lastIndex = i;
    const run = IDENT_RUN.exec(input);
    if (run) {
      value += run[0];
      i = IDENT_RUN.lastIndex;
      continue;
    }
    const ch = input[i]!;
    if (ch === "\\") {
      const escaped = decodeEscape(input, i);
      value += escaped.value;
      i = escaped.next;
      continue;
    }
    break;
  }
  return value === "" ? null : { value, next: i };
}

export function skipQuoted(input: string, start: number): number {
  const quote = input[start]!;
  let i = start + 1;
  while (i < input.length) {
    if (input[i] === "\\") {
      i = decodeEscape(input, i).next;
      continue;
    }
    if (input[i] === quote) return i + 1;
    i += 1;
  }
  return i;
}

export function skipComment(input: string, start: number): number {
  const close = input.indexOf("*/", start + 2);
  return close < 0 ? input.length : close + 2;
}

export function skipAttribute(input: string, start: number): number {
  let depth = 1;
  let i = start + 1;
  while (i < input.length && depth > 0) {
    if (input.startsWith("/*", i)) {
      i = skipComment(input, i);
      continue;
    }
    if (input[i] === '"' || input[i] === "'") {
      i = skipQuoted(input, i);
      continue;
    }
    if (input[i] === "[") depth += 1;
    else if (input[i] === "]") depth -= 1;
    i += 1;
  }
  return i;
}

export function skipTrivia(input: string, start: number, end: number): number {
  let i = start;
  while (i < end) {
    if (/\s/.test(input[i]!)) {
      i += 1;
    } else if (input.startsWith("/*", i)) {
      i = Math.min(end, skipComment(input, i));
    } else {
      break;
    }
  }
  return i;
}

export function quotedRange(input: string, start: number, end: number): QuotedRange | null {
  const quote = input[start];
  if (quote !== '"' && quote !== "'") return null;
  let i = start + 1;
  while (i < end) {
    if (input[i] === "\\") {
      i = decodeEscape(input, i).next;
    } else if (input[i] === quote) {
      let valueStart = start + 1;
      let valueEnd = i;
      while (valueStart < valueEnd && /\s/.test(input[valueStart]!)) valueStart += 1;
      while (valueEnd > valueStart && /\s/.test(input[valueEnd - 1]!)) valueEnd -= 1;
      return {
        value: decodeCssEscapes(input.slice(start + 1, i)).trim(),
        next: i + 1,
        start: valueStart,
        end: valueEnd,
      };
    } else {
      i += 1;
    }
  }
  return null;
}

/// Un attributo `class` o `id` di un selettore, coi valori che cerca.
export interface NameAttribute {
  readonly name: "class" | "id";
  /// `=` e `~=`: i nomi sono interi. Gli altri confronti ne prendono un pezzo.
  readonly exact: boolean;
  readonly names: readonly string[];
  readonly index: number;
}

/// `[class~="x"]` e `[id="x"]` scelgono come `.x` e `#x`: si leggono anche loro.
export function nameAttribute(selector: string, start: number, end: number): NameAttribute | null {
  let i = skipTrivia(selector, start + 1, end);
  // Lo spazio dei nomi davanti (`*|class`, `|class`) non cambia l'attributo.
  if (selector[i] === "*") i = skipTrivia(selector, i + 1, end);
  let token = identifier(selector, i);
  const bar = token ? skipTrivia(selector, token.next, end) : i;
  if (selector[bar] === "|" && selector[bar + 1] !== "=") token = identifier(selector, skipTrivia(selector, bar + 1, end));
  const name = token?.value.toLowerCase();
  if (!token || (name !== "class" && name !== "id")) return null;
  i = skipTrivia(selector, token.next, end);
  const operator = /^[~|^$*]?=/.exec(selector.slice(i, i + 2))?.[0];
  if (!operator) return { name, exact: false, names: [], index: start };
  i = skipTrivia(selector, i + operator.length, end);
  const value = quotedRange(selector, i, end)?.value ?? identifier(selector, i)?.value ?? "";
  return { name, exact: operator === "=" || operator === "~=", names: value.split(/\s+/).filter(Boolean), index: start };
}

export function selectorTokens(selector: string): {
  hooks: Token[];
  ids: Token[];
  types: Token[];
  attributes: NameAttribute[];
} {
  const attributes: NameAttribute[] = [];
  const hooks: Token[] = [];
  const ids: Token[] = [];
  const types: Token[] = [];
  let i = 0;
  while (i < selector.length) {
    if (selector.startsWith("/*", i)) {
      i = skipComment(selector, i);
      continue;
    }
    const ch = selector[i]!;
    if (ch === '"' || ch === "'") {
      i = skipQuoted(selector, i);
      continue;
    }
    if (ch === "[") {
      const next = skipAttribute(selector, i);
      const attribute = nameAttribute(selector, i, next);
      if (attribute) {
        attributes.push(attribute);
        if (attribute.name === "id") ids.push({ text: attribute.names.join(" "), index: i });
        else if (attribute.exact) hooks.push(...attribute.names.map((text) => ({ text, index: attribute.index })));
      }
      i = next;
      continue;
    }
    if (ch === "." || ch === "#") {
      const token = identifier(selector, i + 1);
      if (token) {
        (ch === "." ? hooks : ids).push({ text: token.value, index: i });
        i = token.next;
        continue;
      }
    }
    if (ch === ":") {
      i += selector[i + 1] === ":" ? 2 : 1;
      const pseudo = identifier(selector, i);
      if (pseudo) i = pseudo.next;
      continue;
    }
    const token = identifier(selector, i);
    if (token) {
      // `of` è grammatica di :nth-child(), non un selettore di tipo. Tutti gli
      // altri identificatori nudi sono type selector e il tema non li possiede.
      if (token.value.toLowerCase() !== "of") {
        types.push({ text: token.value, index: i });
      }
      i = token.next;
      continue;
    }
    i += 1;
  }
  return { hooks, ids, types, attributes };
}

/// Le parti di `selector` fra i separatori di primo livello (fuori da
/// parentesi, attributi, stringhe e commenti), ciascuna col suo indice.
export function splitTopLevel(selector: string, separator: (ch: string) => boolean): { text: string; index: number }[] {
  const out: { text: string; index: number }[] = [];
  let depth = 0;
  let from = 0;
  let i = 0;
  while (i < selector.length) {
    if (selector.startsWith("/*", i)) {
      i = skipComment(selector, i);
      continue;
    }
    const ch = selector[i]!;
    if (ch === '"' || ch === "'") {
      i = skipQuoted(selector, i);
      continue;
    }
    if (ch === "[") {
      i = skipAttribute(selector, i);
      continue;
    }
    if (ch === "\\") {
      i = decodeEscape(selector, i).next;
      continue;
    }
    if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    else if (depth === 0 && separator(ch)) {
      if (i > from) out.push({ text: selector.slice(from, i), index: from });
      from = i + 1;
    }
    i += 1;
  }
  if (selector.length > from) out.push({ text: selector.slice(from), index: from });
  return out.filter((part) => part.text.trim() !== "");
}

/// Ciò che di `compound` sta fuori dalle parentesi. Una parentesi scritta in un
/// commento, in una stringa, in un attributo o con un escape non ne apre né ne
/// chiude una; i commenti non restano.
export function outsideParentheses(compound: string): string {
  let flat = "";
  let depth = 0;
  for (let i = 0; i < compound.length; ) {
    const ch = compound[i]!;
    let next = i + 1;
    let kept = true;
    if (compound.startsWith("/*", i)) {
      next = skipComment(compound, i);
      kept = false;
    } else if (ch === '"' || ch === "'") next = skipQuoted(compound, i);
    else if (ch === "[") next = skipAttribute(compound, i);
    else if (ch === "\\") next = decodeEscape(compound, i).next;
    else if (ch === "(" || ch === ")") {
      depth += ch === "(" ? 1 : -1;
      kept = false;
    }
    if (kept && depth === 0) flat += compound.slice(i, next);
    i = next;
  }
  return flat;
}

/// Se in `text` c'è il `&` di una regola annidata, e se sta fuori dalle
/// parentesi (`own`). Quello di un commento, di una stringa, di un attributo o
/// di un escape è un carattere qualsiasi.
export function nestingSelector(text: string): "own" | "inside" | null {
  const plain = text.replace(/\/\*[\s\S]*?\*\/|\\[\s\S]|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\[(?:"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|[^\]"'])*\]/g, " ");
  if (!plain.includes("&")) return null;
  return outsideParentheses(plain).includes("&") ? "own" : "inside";
}
