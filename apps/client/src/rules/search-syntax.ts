// La sintassi della barra di ricerca: la gemella di
// `fub_abi::rules::search_syntax`, legata dalla fixture di `rules_mirror`.
// La prosa del linguaggio sta di là; qui c'è la stessa regola, riga per riga,
// perché la shell la applica a ogni battuta senza un giro sull'IPC.
import type {
  QueryClause,
  QueryExpr,
  QueryLiteral,
  QueryPredicate,
  TextField,
  TextMode,
  TextQuery,
  TextScope,
} from "../host/contract";
import { trimmed } from "./mirrored";

export const MAX_CLAUSES = 32;
export const MAX_LITERALS = 32;
export const MAX_DEPTH = 32;
/// Il predicato di `comment:` (`COMMENT_PREDICATE_NS` di là).
export const COMMENT_PREDICATE_NS = "fub:comment";

export type SearchFaultKind =
  | "unclosed-quote"
  | "unclosed-regex"
  | "unclosed-property"
  | "unclosed-group"
  | "unexpected-close"
  | "dangling-or"
  | "empty-value"
  | "bad-value"
  | "negated-group"
  | "too-complex";

/// `at` è un indice UTF-16 nella riga (il Rust lo porta in byte).
export interface SearchFault {
  kind: SearchFaultKind;
  at: number;
}

export type SearchParse = { ok: QueryExpr } | { fault: SearchFault };

class Fault extends Error {
  constructor(readonly fault: SearchFault) {
    super(fault.kind);
  }
}

const fail = (kind: SearchFaultKind, at: number): never => {
  throw new Fault({ kind, at });
};

/// `char::is_whitespace` di Rust: `\s` senza U+FEFF, più U+0085.
function isWs(c: string | undefined): boolean {
  return c !== undefined && c !== "﻿" && (c === "\u0085" || /\s/u.test(c));
}

type Item =
  | { kind: "word"; word: string }
  | { kind: "literal"; literal: QueryLiteral }
  | { kind: "group"; alternatives: Item[][] };

/// I predicati che dicono «senza distinguere le maiuscole» **per sé**
/// (`ignore-case:`): l'opzione «maiuscole» della barra non li tocca. Una
/// identità e non un campo del predicato, perché il contratto Rust non ha dove
/// metterla: lì l'opzione globale non esiste.
const CASE_IGNORED = new WeakSet<object>();

export function ignoresCase(predicate: object): boolean {
  return CASE_IGNORED.has(predicate);
}

function textPredicate(text: string, mode: TextMode, fields: TextField[], caseSensitive: boolean): QueryPredicate {
  return {
    kind: "text",
    text,
    mode,
    fields,
    tolerance: "exact",
    partial_last_term: false,
    case_sensitive: caseSensitive,
  };
}

const literal = (negated: boolean, predicate: QueryPredicate): QueryLiteral => ({ negated, predicate });

export function parseSearch(input: string, typing = false): SearchParse {
  try {
    return { ok: parse(input, typing) };
  } catch (error) {
    if (error instanceof Fault) return { fault: error.fault };
    throw error;
  }
}

function parse(input: string, typing: boolean): QueryExpr {
  const parser = new Parser(input);
  const alternatives = parser.alternatives(0);
  if (parser.pos < input.length) fail("unexpected-close", parser.pos);
  const partial = typing && !isWs(lastChar(input));
  let clauses: QueryClause[] = [];
  for (const alternative of alternatives) clauses.push(...distribute(alternative, input.length));
  if (clauses.length > MAX_CLAUSES) fail("too-complex", input.length);
  if (partial) markPartial(clauses);
  clauses = clauses.filter((clause) => clause.all.length > 0);
  return { any: clauses };
}

function lastChar(input: string): string | undefined {
  const chars = Array.from(input);
  return chars[chars.length - 1];
}

function markPartial(clauses: QueryClause[]): void {
  for (const clause of clauses) {
    const last = clause.all[clause.all.length - 1];
    if (!last || last.negated || last.predicate.kind !== "text") continue;
    const text = last.predicate;
    if (text.mode === "terms" && text.fields.length === 0 && !text.case_sensitive) text.partial_last_term = true;
  }
}

function cloneLiteral(lit: QueryLiteral): QueryLiteral {
  const copy = JSON.parse(JSON.stringify(lit)) as QueryLiteral;
  // La copia è un altro oggetto: il marchio di `ignore-case:` va rimesso.
  if (CASE_IGNORED.has(lit.predicate)) CASE_IGNORED.add(copy.predicate);
  return copy;
}

function distribute(items: Item[], end: number): QueryClause[] {
  let clauses: QueryClause[] = [{ all: [] }];
  const words: string[] = [];
  const flush = () => {
    if (words.length === 0) return;
    const text = words.join(" ");
    words.length = 0;
    for (const clause of clauses) clause.all.push(literal(false, textPredicate(text, "terms", [], false)));
  };
  for (const item of items) {
    if (item.kind === "word") {
      words.push(item.word);
    } else if (item.kind === "literal") {
      flush();
      for (const clause of clauses) clause.all.push(cloneLiteral(item.literal));
    } else {
      flush();
      const inner: QueryClause[] = [];
      for (const alternative of item.alternatives) inner.push(...distribute(alternative, end));
      const next: QueryClause[] = [];
      for (const clause of clauses) {
        for (const extra of inner) next.push({ all: [...clause.all.map(cloneLiteral), ...extra.all.map(cloneLiteral)] });
        if (inner.length === 0) next.push({ all: clause.all.map(cloneLiteral) });
      }
      if (next.length > MAX_CLAUSES) fail("too-complex", end);
      clauses = next;
    }
  }
  flush();
  if (clauses.some((clause) => clause.all.length > MAX_LITERALS)) fail("too-complex", end);
  return clauses;
}

class Parser {
  pos = 0;
  constructor(readonly src: string) {}

  peek(): string | undefined {
    const code = this.src.codePointAt(this.pos);
    return code === undefined ? undefined : String.fromCodePoint(code);
  }

  skipWs(): void {
    for (let c = this.peek(); c !== undefined && isWs(c); c = this.peek()) this.pos += c.length;
  }

  alternatives(depth: number): Item[][] {
    const alternatives: Item[][] = [];
    let current: Item[] = [];
    let pendingOr: number | null = null;
    for (;;) {
      this.skipWs();
      const c = this.peek();
      if (c === undefined) {
        if (depth > 0) fail("unclosed-group", this.src.length);
        break;
      }
      if (c === ")") {
        if (depth === 0) fail("unexpected-close", this.pos);
        this.pos += 1;
        break;
      }
      if (this.atOr()) {
        if (current.length === 0) fail("dangling-or", this.pos);
        pendingOr = this.pos;
        this.pos += 2;
        alternatives.push(current);
        current = [];
        continue;
      }
      pendingOr = null;
      current.push(this.item(depth));
    }
    if (pendingOr !== null) fail("dangling-or", pendingOr);
    alternatives.push(current);
    return alternatives;
  }

  atOr(): boolean {
    if (!this.src.startsWith("OR", this.pos)) return false;
    const code = this.src.codePointAt(this.pos + 2);
    if (code === undefined) return true;
    const next = String.fromCodePoint(code);
    return isWs(next) || next === "(" || next === ")";
  }

  item(depth: number): Item {
    const start = this.pos;
    const afterDash = this.src.codePointAt(this.pos + 1);
    const nextChar = afterDash === undefined ? undefined : String.fromCodePoint(afterDash);
    const negated = this.peek() === "-" && nextChar !== undefined && !isWs(nextChar) && nextChar !== ")";
    if (negated) this.pos += 1;
    switch (this.peek()) {
      case "(":
        if (negated) fail("negated-group", start);
        if (depth >= MAX_DEPTH) fail("too-complex", start);
        this.pos += 1;
        return { kind: "group", alternatives: this.alternatives(depth + 1) };
      case '"':
        return { kind: "literal", literal: literal(negated, textPredicate(this.quoted(), "phrase", [], false)) };
      case "/":
        return { kind: "literal", literal: literal(negated, { kind: "regex", pattern: this.regex(), fields: [] }) };
      case "[":
        return { kind: "literal", literal: literal(negated, this.property()) };
      default:
        return this.wordOrOperator(negated);
    }
  }

  quoted(): string {
    const open = this.pos;
    let i = this.pos + 1;
    let out = "";
    while (i < this.src.length) {
      const c = this.src[i]!;
      if (c === "\\") {
        const code = this.src.codePointAt(i + 1);
        if (code !== undefined) {
          const next = String.fromCodePoint(code);
          out += next;
          i += 1 + next.length;
        } else {
          i += 1;
        }
        continue;
      }
      if (c === '"') {
        this.pos = i + 1;
        return out;
      }
      out += c;
      i += 1;
    }
    return fail("unclosed-quote", open);
  }

  /// `(…)` dopo un operatore d'ambito: le parole fino alla `)`.
  words(): string {
    const open = this.pos;
    const close = this.src.indexOf(")", open + 1);
    if (close < 0) fail("unclosed-group", open);
    this.pos = close + 1;
    return trimmed(this.src.slice(open + 1, close));
  }

  regex(): string {
    const open = this.pos;
    let escaped = false;
    for (let i = this.pos + 1; i < this.src.length; i++) {
      const c = this.src[i]!;
      if (escaped) {
        escaped = false;
        continue;
      }
      if (c === "\\") escaped = true;
      else if (c === "/") {
        const pattern = this.src.slice(open + 1, i).split("\\/").join("/");
        if (pattern === "") fail("empty-value", open);
        this.pos = i + 1;
        return pattern;
      }
    }
    return fail("unclosed-regex", open);
  }

  property(): QueryPredicate {
    const open = this.pos;
    const close = this.src.indexOf("]", this.pos + 1);
    if (close < 0) fail("unclosed-property", open);
    const inside = this.src.slice(this.pos + 1, close);
    this.pos = close + 1;
    const colon = inside.indexOf(":");
    const key = trimmed(colon < 0 ? inside : inside.slice(0, colon));
    const value = colon < 0 ? null : trimmed(inside.slice(colon + 1));
    if (key === "") fail("empty-value", open);
    let test: unknown;
    if (value === null) {
      test = { op: "exists" };
    } else if (value === "") {
      return fail("empty-value", open);
    } else if (value.startsWith(">")) {
      test = { op: "greater_than", ...comparable(trimmed(value.slice(1)), open) };
    } else if (value.startsWith("<")) {
      test = { op: "less_than", ...comparable(trimmed(value.slice(1)), open) };
    } else {
      test = { op: "contains", ...scalar(unquote(value)) };
    }
    return { kind: "property", filter: { key, test } };
  }

  wordOrOperator(negated: boolean): Item {
    const start = this.pos;
    let end = this.pos;
    while (end < this.src.length) {
      const code = this.src.codePointAt(end)!;
      const c = String.fromCodePoint(code);
      if (isWs(c) || c === "(" || c === ")") break;
      end += c.length;
    }
    const word = this.src.slice(this.pos, end);
    const colon = word.indexOf(":");
    if (colon >= 0) {
      const name = word.slice(0, colon);
      // Soltanto i nomi dichiarati: `constructor:` non è un operatore.
      const op = Object.prototype.hasOwnProperty.call(OPERATORS, name) ? OPERATORS[name] : undefined;
      if (op) {
        this.pos += name.length + 1;
        let value: string;
        let quoted = false;
        if (this.peek() === '"') {
          value = this.quoted();
          quoted = true;
        } else if (Object.prototype.hasOwnProperty.call(SCOPES, name) && this.peek() === "(") {
          value = this.words();
        } else {
          value = word.slice(colon + 1);
          this.pos += value.length;
        }
        if (value === "") fail("empty-value", start);
        const predicate = op(value, quoted);
        if (!predicate) return fail("bad-value", start);
        return { kind: "literal", literal: literal(negated, predicate) };
      }
    }
    this.pos = end;
    if (negated) return { kind: "literal", literal: literal(true, textPredicate(word, "terms", [], false)) };
    return { kind: "word", word };
  }
}

/// Un valore scritto fra virgolette come lo rilegge `quoted`: le virgolette e
/// le barre rovesce che contiene si proteggono, non si tolgono (una cartella
/// può chiamarsi `Casa "al mare"`).
export function quotedValue(value: string): string {
  return `"${value.replace(/["\\]/g, "\\$&")}"`;
}

const hasWs = (value: string) => Array.from(value).some((c) => isWs(c));

const SCOPES: Record<string, TextScope> = { line: "line", block: "block", section: "section" };

/// `char::is_alphanumeric` di Rust: alfabetico o numerico.
const hasWord = (value: string) => /[\p{Alphabetic}\p{N}]/u.test(value);

function scoped(scope: TextScope): (value: string, quoted: boolean) => QueryPredicate | null {
  return (value, quoted) => {
    if (!hasWord(value)) return null;
    const { kind: _, ...text } = textPredicate(value, quoted ? "phrase" : "terms", [], false) as { kind: "text" } & TextQuery;
    return { kind: "scoped", scope, text };
  };
}

const OPERATORS: Record<string, (value: string, quoted: boolean) => QueryPredicate | null> = {
  line: scoped("line"),
  block: scoped("block"),
  section: scoped("section"),
  tag: (value) => {
    const name = value.replace(/^#+/, "");
    return name === "" || hasWs(name) ? null : { kind: "tag", name, descendants: true };
  },
  path: (value) => ({ kind: "path", glob: /[*?]/.test(value) ? value : `**${value}**` }),
  folder: (value) => {
    // `fub_abi::rules::folders::normalized`: senza slash su entrambi i lati.
    const path = value.replace(/^\/+|\/+$/g, "");
    return path === "" ? null : { kind: "folder", path, descendants: true };
  },
  file: (value, quoted) => textPredicate(value, quoted ? "phrase" : "terms", ["name"], false),
  content: (value, quoted) => textPredicate(value, quoted ? "phrase" : "terms", ["body"], false),
  heading: (value, quoted) => textPredicate(value, quoted ? "phrase" : "terms", ["heading"], false),
  // Nei messaggi dei commenti: un `custom` perché il campo non è nella WIT
  // (`fub_abi::rules::search_syntax::COMMENT_PREDICATE_NS`).
  comment: (value, quoted) => {
    const { kind: _, ...text } = textPredicate(value, quoted ? "phrase" : "terms", [], false) as { kind: "text" } & TextQuery;
    return { kind: "custom", ns: COMMENT_PREDICATE_NS, predicate: text };
  },
  "match-case": (value, quoted) => textPredicate(value, quoted ? "phrase" : "terms", [], true),
  "ignore-case": (value, quoted) => {
    const predicate = textPredicate(value, quoted ? "phrase" : "terms", [], false);
    CASE_IGNORED.add(predicate);
    return predicate;
  },
  ext: (value) => {
    const extension = value.replace(/^\.+/, "");
    return extension === "" || /[/\\.]/.test(extension) ? null : { kind: "file", extension };
  },
  due: (value) => {
    const op = ["<=", ">=", "<", ">"].find((each) => value.startsWith(each)) ?? "=";
    const date = op === "=" ? value : value.slice(op.length);
    if (!isoDate(date)) return null;
    const bound = (inclusive: boolean) => ({ date, inclusive });
    const [min, max] =
      op === "<" ? [null, bound(false)]
        : op === "<=" ? [null, bound(true)]
          : op === ">" ? [bound(false), null]
            : op === ">=" ? [bound(true), null]
              : [bound(true), bound(true)];
    return { kind: "task_due", min, max };
  },
  task: (value) =>
    value === "todo" || value === "open"
      ? { kind: "task", status: "open" }
      : value === "done"
        ? { kind: "task", status: "done" }
        : null,
};

function unquote(value: string): string {
  return value.length >= 2 && value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1) : value;
}

function comparable(value: string, at: number): { kind: string; value: unknown } {
  if (value === "") fail("empty-value", at);
  return scalar(unquote(value));
}

/// Numero, booleano, data ISO o testo — nella forma serde di `PropertyScalar`.
function scalar(value: string): { kind: string; value: unknown } {
  const date = isoDate(value);
  if (date) return { kind: "date", value: date };
  if (value === "true") return { kind: "bool", value: true };
  if (value === "false") return { kind: "bool", value: false };
  if (value !== "" && /^[0-9.+-]+$/.test(value) && /[0-9]/.test(value)) {
    const number = rustFloat(value);
    if (number !== null) return { kind: "number", value: number };
  }
  return { kind: "text", value };
}

/// `str::parse::<f64>` sui soli caratteri ammessi: segno opzionale, cifre,
/// un punto al massimo.
function rustFloat(value: string): number | null {
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(value)) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function isoDate(value: string): { year: number; month: number; day: number; time: null } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day, time: null };
}
