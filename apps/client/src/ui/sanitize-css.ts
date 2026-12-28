import postcss, { type AtRule, type ChildNode, type Declaration, type Root, type Rule } from "postcss";
import { t } from "../i18n/strings";

export type ThemeCssViolationCode =
  | "syntax-error"
  | "at-import"
  | "at-namespace"
  | "at-rule"
  | "remote-url"
  | "asset-namespace"
  | "selector-hook"
  | "selector-id"
  | "selector-token"
  | "structural-property"
  | "disallowed-property"
  | "disallowed-value"
  | "missing-role"
  | "content-look";

export interface ThemeCssViolation {
  readonly code: ThemeCssViolationCode;
  readonly detail: string;
  readonly line: number;
  readonly column: number;
  /// Ciò che la violazione nomina, com'è scritto nel foglio (un selettore,
  /// una proprietà, una regola @), quando ce n'è uno: è ciò che le parole per
  /// chi scrive un frammento (`describeCssViolations`) gli rimostrano.
  readonly subject?: string;
}

/**
 * Il vocabolario **in più** che un profilo di tema concede ai propri fogli e
 * alle proprie pelli.
 *
 * Senza, il vocabolario è quello di `theme-1` e dei frammenti dell'utente, che
 * restano com'erano: allargare l'elenco comune avrebbe cambiato in silenzio ciò
 * che un tema già installato può dire. Un profilo nomina le sue aggiunte una
 * per una; ciò che nessun profilo può concedere sta in `NEVER_PROPERTIES`.
 */
export interface ThemeCssVocabulary {
  /** Proprietà di sola resa, oltre a `ALLOWED_PROPERTIES`. */
  readonly properties?: readonly string[];
  /** Funzioni di valore, oltre a `ALLOWED_FUNCTIONS`. */
  readonly functions?: readonly string[];
  /** At-rule della pelle, oltre a `ALLOWED_AT_RULES.skin`. */
  readonly atRules?: readonly string[];
}

/**
 * Il gate del contenuto. Dove una superficie offre l'aspetto `file` o
 * `adattato`, il suo contenuto lo disegna la meccanica di `structure.css`, che
 * non si tematizza: una pelle, un tema o un frammento vestono quelle classi
 * soltanto sotto `.look-tema`, cioè dove il tema ha l'autorità sul contenuto.
 * Così anche un `!important` sul contenuto vale soltanto lì.
 */
export interface ContentGate {
  /** Le classi di contenuto. */
  readonly hooks: readonly string[];
  /** Le cornici che contengono quel contenuto: dentro, anche un selettore di
   * tipo (`mark`, `strong`, `*`) è contenuto. */
  readonly scopes: readonly string[];
}

export interface ThemeCssPolicy {
  readonly assetNamespace: string;
  readonly allowedHooks: readonly string[];
  /** Assente, nessuna classe è contenuto con un aspetto del file. */
  readonly gate?: ContentGate;
  readonly requiredRoles?: readonly string[];
  readonly kind?: "sheet" | "skin" | "snippet";
  /** Solo fogli e pelli di un profilo: un frammento dell'utente non lo riceve. */
  readonly vocabulary?: ThemeCssVocabulary;
}

// The allowlist is intentionally finite.  A theme may paint an existing surface,
// but it may not invent layout, loading, or browser behaviour.  `skin` keeps the
// structural declarations that the legacy shell skin already owns; sheets do not.
const ALLOWED_PROPERTIES = new Set([
  "accent-color",
  "animation",
  "animation-delay",
  "animation-direction",
  "animation-duration",
  "animation-fill-mode",
  "animation-iteration-count",
  "animation-name",
  "animation-play-state",
  "animation-timing-function",
  "appearance",
  "background",
  "background-attachment",
  "background-clip",
  "background-color",
  "background-image",
  "background-origin",
  "background-position",
  "background-repeat",
  "background-size",
  "border",
  "border-block",
  "border-block-color",
  "border-block-style",
  "border-block-width",
  "border-bottom",
  "border-bottom-color",
  "border-bottom-left-radius",
  "border-bottom-right-radius",
  "border-bottom-style",
  "border-bottom-width",
  "border-color",
  "border-left",
  "border-left-color",
  "border-left-style",
  "border-left-width",
  "border-radius",
  "border-right",
  "border-right-color",
  "border-right-style",
  "border-right-width",
  "border-style",
  "border-top",
  "border-top-color",
  "border-top-left-radius",
  "border-top-right-radius",
  "border-top-style",
  "border-top-width",
  "border-width",
  "border-collapse",
  "box-shadow",
  "caret-color",
  "color",
  "color-scheme",
  "content",
  "cursor",
  "fill",
  "filter",
  "font",
  "font-family",
  "font-feature-settings",
  "font-kerning",
  "font-size",
  "font-size-adjust",
  "font-stretch",
  "font-style",
  "font-variant",
  "font-variant-numeric",
  "font-weight",
  "hyphens",
  "letter-spacing",
  "line-height",
  "list-style",
  "opacity",
  "outline",
  "outline-color",
  "outline-offset",
  "outline-style",
  "outline-width",
  "pointer-events",
  "stroke",
  "stroke-width",
  "text-align",
  "text-decoration",
  "text-decoration-color",
  "text-decoration-line",
  "text-decoration-style",
  "text-indent",
  "text-overflow",
  "text-rendering",
  "text-shadow",
  "text-transform",
  "text-underline-offset",
  "transform",
  "transform-origin",
  "transition",
  "transition-behavior",
  "transition-delay",
  "transition-duration",
  "transition-property",
  "transition-timing-function",
  "user-select",
  "vector-effect",
  "text-anchor",
  "vertical-align",
  "visibility",
  "white-space",
  "-webkit-appearance",
  "-webkit-app-region",
]);

const STRUCTURAL_PROPERTIES: Record<string, true> = {
  all: true,
  display: true,
  position: true,
  top: true,
  right: true,
  bottom: true,
  left: true,
  inset: true,
  margin: true,
  padding: true,
  "aspect-ratio": true,
  width: true,
  height: true,
  "box-sizing": true,
  float: true,
  clear: true,
  resize: true,
  overflow: true,
  "z-index": true,
  order: true,
  flex: true,
  "flex-flow": true,
  grid: true,
  gap: true,
  columns: true,
  border: true,
  "border-width": true,
  "vertical-align": true,
  "border-style": true,
};
const STRUCTURAL_PREFIXES = [
  "margin-",
  "padding-",
  "min-width",
  "max-width",
  "min-height",
  "max-height",
  "inset-",
  "overflow-",
  "flex-",
  "grid-",
  "align-",
  "justify-",
  "place-",
  "column-",
] as const;

const ALLOWED_FUNCTIONS: Record<string, true> = {
  attr: true,
  blur: true,
  calc: true,
  circle: true,
  clamp: true,
  "cubic-bezier": true,
  ellipse: true,
  hsl: true,
  hsla: true,
  "linear-gradient": true,
  max: true,
  repeat: true,
  min: true,
  "radial-gradient": true,
  rgb: true,
  rgba: true,
  rotate: true,
  rotatex: true,
  rotatey: true,
  rotatez: true,
  scale: true,
  scalex: true,
  scaley: true,
  scalez: true,
  steps: true,
  translate: true,
  translate3d: true,
  translatex: true,
  translatey: true,
  translatez: true,
  url: true,
  var: true,
};

const ALLOWED_AT_RULES: Record<"sheet" | "skin", Record<string, true>> = {
  sheet: { media: true },
  skin: { keyframes: true, media: true, "-webkit-keyframes": true },
};

// Ciò che nessun vocabolario concede. `backdrop-filter` rilegge i pixel che ha
// sotto, e su WebKitGTK senza composizione è il modo più rapido di fermare una
// finestra; le altre sono porte verso codice o risorse che un tema non carica.
const NEVER_PROPERTIES: Record<string, true> = {
  "backdrop-filter": true,
  "-webkit-backdrop-filter": true,
  behavior: true,
  "-moz-binding": true,
};
const NEVER_AT_RULES: Record<string, true> = {
  import: true,
  namespace: true,
  "font-face": true,
  charset: true,
};
const NEVER_FUNCTIONS: Record<string, true> = {
  expression: true,
  element: true,
  paint: true,
  path: true,
  src: true,
};

// Forme e maschere si disegnano, non si caricano: una `url()` qui sarebbe un
// SVG esterno che decide la sagoma di una superficie della shell.
const DRAWN_ONLY_PROPERTIES: Record<string, true> = {
  "clip-path": true,
  mask: true,
  "mask-image": true,
  "-webkit-mask": true,
  "-webkit-mask-image": true,
};

/// Il vocabolario di una policy, già unito a quello comune.
interface Vocabulary {
  readonly extended: boolean;
  readonly properties: ReadonlySet<string>;
  readonly functions: ReadonlySet<string>;
  readonly atRules: ReadonlySet<string>;
}

const CORE_VOCABULARY: Vocabulary = {
  extended: false,
  properties: new Set(),
  functions: new Set(),
  atRules: new Set(),
};

function vocabularyOf(policy: ThemeCssPolicy): Vocabulary {
  const extra = policy.kind === "snippet" ? undefined : policy.vocabulary;
  if (!extra) return CORE_VOCABULARY;
  const lower = (values: readonly string[] | undefined, never: Record<string, true>): Set<string> =>
    new Set(
      (values ?? [])
        .map((value) => value.toLowerCase())
        .filter((value) => !Object.prototype.hasOwnProperty.call(never, value)),
    );
  return {
    extended: true,
    properties: lower(extra.properties, NEVER_PROPERTIES),
    functions: lower(extra.functions, NEVER_FUNCTIONS),
    atRules: lower(extra.atRules, NEVER_AT_RULES),
  };
}




interface IndexedViolation extends ThemeCssViolation {
  readonly index: number;
}

interface Token {
  readonly text: string;
  readonly index: number;
}

export interface ThemeAssetReference {
  /** Decoded URL accepted by the sanitizer. */
  readonly value: string;
  /** Absolute source range for the URL payload, excluding quote delimiters. */
  readonly start: number;
  readonly end: number;
  /** Absolute source position of the `url`/`image-set` candidate token. */
  readonly index: number;
}

interface IndexedUrl extends ThemeAssetReference {}

interface ImageSetAnalysis {
  readonly candidates: IndexedUrl[];
  readonly invalid: string | null;
}

interface QuotedRange {
  readonly value: string;
  readonly next: number;
  readonly start: number;
  readonly end: number;
}

export class ThemeCssError extends Error {
  readonly violations: readonly ThemeCssViolation[];

  constructor(violations: readonly ThemeCssViolation[]) {
    super(
      [
        "Foglio del tema rifiutato:",
        ...violations.map(
          ({ code, detail, line, column }) => `- ${code} (${line}:${column}): ${detail}`,
        ),
      ].join("\n"),
    );
    this.name = "ThemeCssError";
    this.violations = violations;
  }
}

/// Come la persona che ha scritto un frammento legge perché non è stato
/// preso: nelle parole dell'interfaccia, una colpa per punto del foglio.
///
/// Il messaggio di [`ThemeCssError`] resta quello per chi scrive un tema
/// (codice e dettaglio tecnico); questo è per la riga delle impostazioni, che
/// mescolava l'italiano del controllo comune e l'inglese di quello dei
/// frammenti, a qualunque lingua (IMP-023).
export function describeCssViolations(violations: readonly ThemeCssViolation[]): string {
  const said = new Set<string>();
  const out: string[] = [];
  for (const item of violations) {
    const family = VIOLATION_FAMILY[item.code];
    const seen = `${family}:${item.line}:${item.column}:${item.subject ?? ""}`;
    if (said.has(seen)) continue;
    said.add(seen);
    const where = { line: item.line, column: item.column };
    const subject = item.subject ?? "";
    out.push(
      family === "selector" ? t("css.violation.selector", { ...where, subject })
        : family === "property" ? t("css.violation.property", { ...where, subject })
          : family === "value" ? t("css.violation.value", { ...where, subject })
            : family === "at_rule" ? t("css.violation.at_rule", where)
              : family === "url" ? t("css.violation.url", where)
                : family === "syntax" ? t("css.violation.syntax", where)
                  : t("css.violation.other", where),
    );
  }
  return out.join("; ");
}

type ViolationFamily = "syntax" | "at_rule" | "url" | "selector" | "property" | "value" | "other";

const VIOLATION_FAMILY: Readonly<Record<ThemeCssViolationCode, ViolationFamily>> = {
  "syntax-error": "syntax",
  "at-import": "at_rule",
  "at-namespace": "at_rule",
  "at-rule": "at_rule",
  "remote-url": "url",
  "asset-namespace": "url",
  "selector-hook": "selector",
  "selector-id": "selector",
  "selector-token": "selector",
  "structural-property": "property",
  "disallowed-property": "property",
  "disallowed-value": "value",
  "missing-role": "other",
  "content-look": "other",
};

function uniqueInOrder(values: readonly string[]): string[] {
  const seen = new Set<string>();
  return values.filter((value) => {
    if (seen.has(value)) return false;
    seen.add(value);
    return true;
  });
}

/// Gli inizi di riga dell'ultimo sorgente guardato. `indexAt` è chiamata per
/// ogni regola e ogni dichiarazione: ricontare le righe da capo a ogni chiamata
/// costa righe × nodi, e su una pelle intera si misura in secondi.
let lineStartsMemo: { source: string; starts: number[] } | null = null;

function lineStarts(source: string): number[] {
  if (lineStartsMemo?.source === source) return lineStartsMemo.starts;
  const starts = [0];
  for (let next = source.indexOf("\n"); next >= 0; next = source.indexOf("\n", next + 1)) {
    starts.push(next + 1);
  }
  lineStartsMemo = { source, starts };
  return starts;
}

function indexAt(source: string, line: number, column: number): number {
  const starts = lineStarts(source);
  if (line > starts.length) return source.length;
  return Math.min(source.length, starts[Math.max(1, line) - 1]! + Math.max(0, column - 1));
}

function nodeIndex(source: string, node: ChildNode | Root): number {
  const start = node.source?.start;
  return start ? indexAt(source, start.line, start.column) : 0;
}

function location(source: string, index: number): Pick<ThemeCssViolation, "line" | "column"> {
  const at = Math.max(0, Math.min(index, source.length));
  const starts = lineStarts(source);
  // L'ultima riga che comincia prima di `at`, o proprio lì.
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle]! <= at) low = middle;
    else high = middle - 1;
  }
  return { line: low + 1, column: at - starts[low]! + 1 };
}

function violation(
  source: string,
  index: number,
  code: ThemeCssViolationCode,
  detail: string,
  subject?: string,
): IndexedViolation {
  return { code, detail, index, ...location(source, index), ...(subject ? { subject } : {}) };
}

function parse(source: string): Root {
  return postcss.parse(source, { from: undefined });
}

function syntaxViolation(source: string, error: unknown): IndexedViolation {
  const value = error as { line?: number; column?: number; reason?: string; message?: string };
  const line = Math.max(1, value.line ?? 1);
  const column = Math.max(1, value.column ?? 1);
  const index = indexAt(source, line, column);
  return violation(source, index, "syntax-error", value.reason ?? value.message ?? "CSS non valido");
}

function decodeEscape(input: string, start: number): { value: string; next: number } {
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
const IDENT_RUN = /[-_a-zA-Z0-9\u0080-\uffff]+/y;
const CSS_NAME_START = /^(?:-?[_a-z\u0080-\uffff]|--)/;

function identifier(input: string, start: number): { value: string; next: number } | null {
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

function skipQuoted(input: string, start: number): number {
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

function skipComment(input: string, start: number): number {
  const close = input.indexOf("*/", start + 2);
  return close < 0 ? input.length : close + 2;
}
function skipAttribute(input: string, start: number): number {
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

function selectorTokens(selector: string): {
  hooks: Token[];
  ids: Token[];
  types: Token[];
} {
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
      i = skipAttribute(selector, i);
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
  return { hooks, ids, types };
}

function selectorViolations(
  source: string,
  root: Root,
  allowedHooks: readonly string[],
  hooksOnly: boolean,
): IndexedViolation[] {
  const allowed = new Set(allowedHooks);
  const out: IndexedViolation[] = [];
  root.walkRules((rule: Rule) => {
    let parent: ChildNode | Root | undefined = rule.parent as ChildNode | Root | undefined;
    while (parent) {
      if (parent.type === "atrule" && /keyframes$/i.test(decodeCssEscapes(parent.name))) return;
      parent = parent.parent as ChildNode | Root | undefined;
    }
    const start = nodeIndex(source, rule);
    const tokens = selectorTokens(rule.selector);
    for (const hook of tokens.hooks) {
      if (!allowed.has(hook.text)) {
        out.push(violation(source, start + hook.index, "selector-hook", `hook .${hook.text} non dichiarato`, `.${hook.text}`));
      }
    }
    if (hooksOnly) return;
    for (const id of tokens.ids) {
      out.push(violation(source, start + id.index, "selector-id", `selettore #${id.text} fuori dal vocabolario`, `#${id.text}`));
    }
    for (const token of tokens.types) {
      out.push(violation(source, start + token.index, "selector-token", `selettore ${token.text} fuori dal vocabolario`, token.text));
    }
  });
  return out;
}

/// La classe dell'aspetto in cui il tema veste il contenuto.
const LOOK_TEMA = "look-tema";

/// Le parti di `selector` fra i separatori di primo livello (fuori da
/// parentesi, attributi, stringhe e commenti), ciascuna col suo indice.
function splitTopLevel(selector: string, separator: (ch: string) => boolean): { text: string; index: number }[] {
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

/// Le classi di un composto fuori dalle parentesi: `.look-tema` dentro un
/// `:not()` non dice che il tema veste il contenuto.
function ownClasses(compound: string): string[] {
  let flat = "";
  let depth = 0;
  for (const ch of compound) {
    if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    else if (depth === 0) flat += ch;
  }
  return selectorTokens(flat).hooks.map((hook) => hook.text);
}

/// Un `*` fuori da attributi, stringhe e commenti.
function universal(compound: string): boolean {
  let i = 0;
  while (i < compound.length) {
    if (compound.startsWith("/*", i)) {
      i = skipComment(compound, i);
      continue;
    }
    const ch = compound[i]!;
    if (ch === '"' || ch === "'") i = skipQuoted(compound, i);
    else if (ch === "[") i = skipAttribute(compound, i);
    else if (ch === "\\") i = decodeEscape(compound, i).next;
    else if (ch === "*") return true;
    else i += 1;
  }
  return false;
}

function contentLookViolations(source: string, root: Root, gate: ContentGate): IndexedViolation[] {
  const hooks = new Set(gate.hooks);
  const scopes = new Set(gate.scopes);
  const out: IndexedViolation[] = [];
  root.walkRules((rule: Rule) => {
    let parent: ChildNode | Root | undefined = rule.parent as ChildNode | Root | undefined;
    while (parent) {
      if (parent.type === "atrule" && /keyframes$/i.test(decodeCssEscapes(parent.name))) return;
      parent = parent.parent as ChildNode | Root | undefined;
    }
    const start = nodeIndex(source, rule);
    for (const selector of splitTopLevel(rule.selector, (ch) => ch === ",")) {
      let themed = false;
      let scope: string | null = null;
      for (const compound of splitTopLevel(selector.text, (ch) => /[\s>+~]/.test(ch))) {
        const tokens = selectorTokens(compound.text);
        const at = start + selector.index + compound.index;
        const gated = tokens.hooks.find((hook) => hooks.has(hook.text));
        if (!themed && gated) {
          out.push(violation(source, at + gated.index, "content-look",
            `.${gated.text} è contenuto con l'aspetto del file: vale soltanto sotto .look-tema (.look-tema .${gated.text})`));
          break;
        }
        if (!themed && scope && (tokens.types.length > 0 || universal(compound.text))) {
          out.push(violation(source, at, "content-look",
            `${compound.text.trim()} dentro .${scope} è contenuto con l'aspetto del file: vale soltanto sotto .look-tema`));
          break;
        }
        if (ownClasses(compound.text).includes(LOOK_TEMA)) themed = true;
        scope ??= tokens.hooks.find((hook) => scopes.has(hook.text))?.text ?? null;
      }
    }
  });
  return out;
}

function isStructuralProperty(property: string): boolean {
  return Object.prototype.hasOwnProperty.call(STRUCTURAL_PROPERTIES, property) ||
    STRUCTURAL_PREFIXES.some((prefix) => property.startsWith(prefix));
}

function customPropertyName(property: string): boolean {
  return /^--[a-z][a-z0-9-]*$/.test(property);
}
function isImageSetName(name: string): boolean {
  return name === "image-set" || name === "-webkit-image-set";
}

function functionClose(input: string, open: number): number | null {
  let depth = 1;
  for (let i = open + 1; i < input.length; ) {
    if (input.startsWith("/*", i)) {
      i = skipComment(input, i);
      continue;
    }
    if (input[i] === '"' || input[i] === "'") {
      const quote = input[i]!;
      let closed = false;
      i += 1;
      while (i < input.length) {
        if (input[i] === "\\") {
          i = decodeEscape(input, i).next;
        } else if (input[i] === quote) {
          i += 1;
          closed = true;
          break;
        } else {
          i += 1;
        }
      }
      if (!closed) return null;
      continue;
    }
    if (input[i] === "\\") {
      i = decodeEscape(input, i).next;
    } else if (input[i] === "(") {
      depth += 1;
      i += 1;
    } else if (input[i] === ")") {
      depth -= 1;
      if (depth === 0) return i;
      i += 1;
    } else {
      i += 1;
    }
  }
  return null;
}

function skipTrivia(input: string, start: number, end: number): number {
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

function quotedRange(input: string, start: number, end: number): QuotedRange | null {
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

interface ScannedUrl extends IndexedUrl {
  readonly next: number;
}

function urlToken(input: string, index: number, nameNext: number, end = input.length): ScannedUrl | null {
  let open = skipTrivia(input, nameNext, end);
  if (input[open] !== "(") return null;
  let cursor = skipTrivia(input, open + 1, end);
  if (input[cursor] === '"' || input[cursor] === "'") {
    const quoted = quotedRange(input, cursor, end);
    if (!quoted) return null;
    cursor = skipTrivia(input, quoted.next, end);
    if (input[cursor] === ")") cursor += 1;
    return { value: quoted.value, index, start: quoted.start, end: quoted.end, next: cursor };
  }

  const begin = cursor;
  while (cursor < end && input[cursor] !== ")") {
    if (input[cursor] === "\\") cursor = decodeEscape(input, cursor).next;
    else cursor += 1;
  }
  const close = cursor < end && input[cursor] === ")";
  const rawEnd = cursor;
  let valueStart = begin;
  let valueEnd = rawEnd;
  while (valueStart < valueEnd && /\s/.test(input[valueStart]!)) valueStart += 1;
  while (valueEnd > valueStart && /\s/.test(input[valueEnd - 1]!)) valueEnd -= 1;
  if (close) cursor += 1;
  return {
    value: decodeCssEscapes(input.slice(begin, rawEnd)).trim(),
    index,
    start: valueStart,
    end: valueEnd,
    next: cursor,
  };
}
function topLevelCommaRanges(input: string, start: number, end: number): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let depth = 0;
  let piece = start;
  for (let i = start; i < end; ) {
    if (input.startsWith("/*", i)) {
      i = skipComment(input, i);
      continue;
    }
    if (input[i] === '"' || input[i] === "'") {
      i = Math.min(end, skipQuoted(input, i));
      continue;
    }
    if (input[i] === "\\") {
      i = decodeEscape(input, i).next;
    } else if (input[i] === "(") {
      depth += 1;
      i += 1;
    } else if (input[i] === ")") {
      depth = Math.max(0, depth - 1);
      i += 1;
    } else if (input[i] === "," && depth === 0) {
      ranges.push([piece, i]);
      piece = i + 1;
      i += 1;
    } else {
      i += 1;
    }
  }
  ranges.push([piece, end]);
  return ranges;
}

function analyzeImageSet(input: string, open: number): ImageSetAnalysis {
  const candidates: IndexedUrl[] = [];
  const close = functionClose(input, open);
  if (close === null) return { candidates, invalid: "parentesi non bilanciate" };
  const ranges = topLevelCommaRanges(input, open + 1, close);
  for (const [start, end] of ranges) {
    let cursor = skipTrivia(input, start, end);
    if (cursor >= end) return { candidates, invalid: "candidate vuoto" };

    if (input[cursor] === '"' || input[cursor] === "'") {
      const quoted = quotedRange(input, cursor, end);
      if (!quoted) return { candidates, invalid: "candidate stringa non valido" };
      candidates.push({
        value: quoted.value,
        index: cursor,
        start: quoted.start,
        end: quoted.end,
      });
      cursor = quoted.next;
    } else {
      const image = identifier(input, cursor);
      if (!image || decodeCssEscapes(image.value).toLowerCase() !== "url") {
        return { candidates, invalid: "candidate non classificabile" };
      }
      const scanned = urlToken(input, cursor, image.next, end);
      if (!scanned || scanned.next > end || input[scanned.next - 1] !== ")") {
        return { candidates, invalid: "url() non valido" };
      }
      candidates.push(scanned);
      cursor = scanned.next;
    }

    let resolution = false;
    let type = false;
    while ((cursor = skipTrivia(input, cursor, end)) < end) {
      const descriptor = identifier(input, cursor);
      const descriptorName = descriptor && decodeCssEscapes(descriptor.value).toLowerCase();
      if (descriptorName === "type") {
        if (type) return { candidates, invalid: "descriptor type() duplicato" };
        const typeOpen = skipTrivia(input, descriptor!.next, end);
        if (input[typeOpen] !== "(") return { candidates, invalid: "type() non valido" };
        const typeClose = functionClose(input, typeOpen);
        if (typeClose === null || typeClose >= end) return { candidates, invalid: "type() non valido" };
        const typeArg = skipTrivia(input, typeOpen + 1, typeClose);
        const mime = quotedRange(input, typeArg, typeClose);
        if (!mime || skipTrivia(input, mime.next, typeClose) !== typeClose) {
          return { candidates, invalid: "type() non valido" };
        }
        type = true;
        cursor = typeClose + 1;
        continue;
      }
      const resolutionText = input.slice(cursor, end).match(/^(?:\d+(?:\.\d+)?|\.\d+)(?:x|dppx|dpi|dpcm)\b/i);
      if (!resolutionText || resolution) return { candidates, invalid: "descriptor non classificabile" };
      resolution = true;
      cursor += resolutionText[0].length;
    }
    if (!resolution && !type) return { candidates, invalid: "candidate senza descriptor" };
  }
  return { candidates, invalid: null };
}

/** Finds every function, including nested ones, without treating strings/comments as CSS. */
function valueViolation(value: string, vocabulary: Vocabulary = CORE_VOCABULARY): string | null {
  for (let i = 0; i < value.length; ) {
    if (value.startsWith("/*", i)) {
      i = skipComment(value, i);
      continue;
    }
    if (value[i] === '"' || value[i] === "'") {
      i = skipQuoted(value, i);
      continue;
    }
    const token = identifier(value, i);
    if (!token) {
      i += 1;
      continue;
    }
    let open = token.next;
    while (open < value.length && /\s/.test(value[open]!)) open += 1;
    if (value[open] !== "(") {
      i = token.next;
      continue;
    }
    const name = decodeCssEscapes(token.value).toLowerCase();
    // Un meno o un numero davanti alla parentesi è aritmetica (`calc(4px - (…))`),
    // non un nome: un identificatore CSS comincia con una lettera, `_`, un
    // carattere non ASCII o `-` seguito da uno di questi (o da un altro `-`).
    if (!CSS_NAME_START.test(name)) {
      i = token.next;
      continue;
    }
    if (isImageSetName(name)) {
      const analysis = analyzeImageSet(value, open);
      if (analysis.invalid) return `${name} non sicura: ${analysis.invalid}`;
    } else if (
      !Object.prototype.hasOwnProperty.call(ALLOWED_FUNCTIONS, name) && !vocabulary.functions.has(name)
    ) {
      return `funzione ${name} non ammessa`;
    } else if (name === "var") {
      let cursor = open + 1;
      while (cursor < value.length && /\s/.test(value[cursor]!)) cursor += 1;
      const argument = identifier(value, cursor);
      if (!argument || !customPropertyName(decodeCssEscapes(argument.value))) {
        return "custom property non canonica in var()";
      }
    }
    i = open + 1;
  }
  return null;
}

/// `media` e `container` hanno una grammatica loro: `and (…)` e il nome del
/// contenitore stanno davanti a una parentesi senza essere funzioni. Qui una
/// funzione è solo un nome **attaccato** alla parentesi, e il resto è una
/// condizione fatta di nomi, numeri e confronti.
function queryViolation(params: string, vocabulary: Vocabulary): string | null {
  if (!/^[\sA-Za-z0-9_\-():.,<>=%\/]*$/.test(params)) return "condizione non classificabile";
  for (const match of params.matchAll(/([A-Za-z_-][A-Za-z0-9_-]*)\(/g)) {
    const name = match[1]!.toLowerCase();
    if (name === "var" || name === "url" || name === "style") return `funzione ${name} non ammessa in una condizione`;
    if (!Object.prototype.hasOwnProperty.call(ALLOWED_FUNCTIONS, name) && !vocabulary.functions.has(name)) {
      return `funzione ${name} non ammessa`;
    }
  }
  return null;
}

function drawnOnlyViolation(property: string, value: string): string | null {
  if (!Object.prototype.hasOwnProperty.call(DRAWN_ONLY_PROPERTIES, property)) return null;
  return scanUrls(value).length > 0 ? "si disegna, non si carica: url() e image-set() vietati" : null;
}

function declarationViolations(
  source: string,
  root: Root,
  skin: boolean,
  vocabulary: Vocabulary = CORE_VOCABULARY,
): IndexedViolation[] {
  const out: IndexedViolation[] = [];
  root.walkDecls((decl: Declaration) => {
    const decodedProperty = decodeCssEscapes(decl.prop);
    const property = decodedProperty.toLowerCase();
    const index = nodeIndex(source, decl);
    if (decl.prop !== decodedProperty && !decl.prop.toLowerCase().startsWith("--")) {
      out.push(violation(source, index, "disallowed-property", `proprietà ${decl.prop} usa escape CSS`, decl.prop));
      return;
    }
    if (decodedProperty.startsWith("--")) {
      if (!customPropertyName(decodedProperty) || decl.prop !== decodedProperty) {
        out.push(violation(source, index, "disallowed-property", `custom property ${decl.prop} non canonica`, decl.prop));
      } else {
        const invalid = valueViolation(decl.value, vocabulary);
        if (invalid) out.push(violation(source, index, "disallowed-value", `${property}: ${invalid}`, property));
      }
      return;
    }
    if (Object.prototype.hasOwnProperty.call(NEVER_PROPERTIES, property)) {
      out.push(violation(source, index, "disallowed-property", `proprietà ${property} non ammessa`, property));
      return;
    }
    if (!property || (!skin && isStructuralProperty(property))) {
      if (isStructuralProperty(property)) {
        out.push(violation(source, index, "structural-property", `proprietà ${property} vietata`, property));
      } else {
        out.push(violation(source, index, "disallowed-property", `proprietà ${property} non ammessa`, property));
      }
      return;
    }
    if (skin && isStructuralProperty(property)) {
      const invalid = valueViolation(decl.value, vocabulary);
      if (invalid) out.push(violation(source, index, "disallowed-value", `${property}: ${invalid}`, property));
      return;
    }
    if (!ALLOWED_PROPERTIES.has(property) && !vocabulary.properties.has(property)) {
      out.push(violation(source, index, "disallowed-property", `proprietà ${property} non ammessa`, property));
      return;
    }
    const invalid = valueViolation(decl.value, vocabulary) ?? drawnOnlyViolation(property, decl.value);
    if (invalid) out.push(violation(source, index, "disallowed-value", `${property}: ${invalid}`, property));
  });
  return out;
}

function atRuleViolations(
  source: string,
  root: Root,
  kind: "sheet" | "skin",
  vocabulary: Vocabulary = CORE_VOCABULARY,
): IndexedViolation[] {
  const out: IndexedViolation[] = [];
  const allowed = ALLOWED_AT_RULES[kind];
  root.walkAtRules((rule: AtRule) => {
    const name = decodeCssEscapes(rule.name).toLowerCase();
    const index = nodeIndex(source, rule);
    if (name === "import") {
      out.push(violation(source, index, "at-import", "@import vietato", "@import"));
    } else if (name === "namespace") {
      out.push(violation(source, index, "at-namespace", "@namespace vietato", "@namespace"));
    } else if (
      !Object.prototype.hasOwnProperty.call(allowed, name) &&
      !(kind === "skin" && vocabulary.atRules.has(name))
    ) {
      out.push(violation(source, index, "at-rule", `@${name} non ammesso`, `@${name}`));
    } else {
      // Un profilo con vocabolario suo scrive condizioni composte; `theme-1`
      // conserva la lettura di sempre, anche dove era più stretta del dovuto.
      const query = vocabulary.extended && (name === "media" || name === "container");
      const invalid = query ? queryViolation(rule.params, vocabulary) : valueViolation(rule.params, vocabulary);
      if (invalid) out.push(violation(source, index, "disallowed-value", `@${name}: ${invalid}`, `@${name}`));
    }
  });
  return out;
}
function scanUrls(input: string): IndexedUrl[] {
  const out: IndexedUrl[] = [];
  for (let i = 0; i < input.length; ) {
    if (input.startsWith("/*", i)) {
      i = skipComment(input, i);
      continue;
    }
    if (input[i] === '"' || input[i] === "'") {
      i = skipQuoted(input, i);
      continue;
    }
    const token = identifier(input, i);
    if (!token) {
      i += 1;
      continue;
    }
    const name = decodeCssEscapes(token.value).toLowerCase();
    if (name === "url") {
      const scanned = urlToken(input, i, token.next);
      if (scanned) {
        out.push(scanned);
        i = Math.max(token.next, scanned.next);
      } else {
        i = token.next;
      }
      continue;
    }
    if (isImageSetName(name)) {
      const open = skipTrivia(input, token.next, input.length);
      if (input[open] === "(") {
        out.push(...analyzeImageSet(input, open).candidates);
        const close = functionClose(input, open);
        i = close === null ? token.next : close + 1;
        continue;
      }
    }
    i = token.next;
  }
  return out;
}

function valueStart(source: string, node: Declaration | AtRule, value: string): number {
  const start = nodeIndex(source, node);
  const rendered = node.toString();
  const relative = rendered.indexOf(value);
  return relative < 0 ? start : start + relative;
}

function allUrls(source: string, root: Root): IndexedUrl[] {
  const out: IndexedUrl[] = [];
  const add = (value: string, start: number): void => {
    for (const url of scanUrls(value)) {
      out.push({
        value: url.value,
        index: start + url.index,
        start: start + url.start,
        end: start + url.end,
      });
    }
  };
  root.walkDecls((decl: Declaration) => add(decl.value, valueStart(source, decl, decl.value)));
  root.walkAtRules((rule: AtRule) => add(rule.params, valueStart(source, rule, rule.params)));
  return out.sort((a, b) => a.index - b.index);
}



function urlViolations(source: string, root: Root, assetNamespace: string): IndexedViolation[] {
  const out: IndexedViolation[] = [];
  for (const { index, value } of allUrls(source, root)) {
    if (value.startsWith("#")) continue;
    if (/^(?:https?:|data:|blob:|file:|javascript:|\/\/)/i.test(value)) {
      out.push(violation(source, index, "remote-url", `URL remoto ${value} vietato`, value));
    } else if (!assetNamespace || !value.startsWith(assetNamespace)) {
      out.push(
        violation(source, index, "asset-namespace", `asset ${value || "<vuoto>"} fuori da ${assetNamespace || "<namespace vuoto>"}`),
      );
    }
  }
  return out;
}

function declaredRoles(root: Root): Set<string> {
  const declared = new Set<string>();
  root.walkDecls((decl: Declaration) => {
    const property = decodeCssEscapes(decl.prop);
    if (property.startsWith("--") && property.length > 2) declared.add(property.slice(2));
  });
  return declared;
}

/**
 * I valori dei ruoli, come li vede il browser: prima il foglio da solo, poi
 * uno per ogni condizione (`@media`, `@supports`…) che ne cambia qualcuno, col
 * resto del foglio sotto. Dove i colori li forza il sistema il foglio non
 * decide, e la condizione non si conta. Un foglio che non si legge non ha
 * ruoli: lo rifiuta già `themeCssViolations`.
 */
export function themeRoleValues(css: string): Map<string, string>[] {
  const groups = new Map<string, Map<string, { value: string; important: boolean }>>([["", new Map()]]);
  try {
    parse(css).walkDecls((decl: Declaration) => {
      const property = decodeCssEscapes(decl.prop);
      if (!property.startsWith("--") || property.length <= 2) return;
      const conditions: string[] = [];
      for (let up: ChildNode | Root | undefined = decl.parent as ChildNode | Root | undefined; up && up.type !== "root"; up = up.parent as ChildNode | Root | undefined) {
        if (up.type !== "atrule") continue;
        const name = decodeCssEscapes(up.name).toLowerCase();
        if (name !== "layer") conditions.unshift(`@${name} ${up.params}`);
      }
      if (conditions.some((condition) => /forced-colors\s*:\s*active/i.test(condition))) return;
      const key = conditions.join(" ");
      const roles = groups.get(key) ?? new Map<string, { value: string; important: boolean }>();
      groups.set(key, roles);
      const important = decl.important === true;
      const role = property.slice(2);
      if (roles.get(role)?.important && !important) return;
      roles.set(role, { value: decl.value.replace(/\/\*[\s\S]*?\*\//g, "").trim(), important });
    });
  } catch {
    return [];
  }
  const base = groups.get("")!;
  return [...groups.values()].map((roles) => {
    const seen = new Map([...base].map(([role, { value }]) => [role, value]));
    for (const [role, { value, important }] of roles) if (important || !base.get(role)?.important) seen.set(role, value);
    return seen;
  });
}

/** The exact source ranges used by both sanitization and theme materialization. */
export function themeAssetReferences(css: string): ThemeAssetReference[] {
  try {
    return allUrls(css, parse(css));
  } catch {
    return [];
  }
}

/** Asset non-frammento nominati dal CSS, nell'ordine in cui compaiono. */
export function themeAssetUrls(css: string): string[] {
  return uniqueInOrder(
    themeAssetReferences(css)
      .map(({ value }) => value)
      .filter((value) => !value.startsWith("#")),
  );
}

export function missingThemeRoles(css: string, requiredRoles: readonly string[]): string[] {
  const required = uniqueInOrder(requiredRoles);
  try {
    const declared = declaredRoles(parse(css));
    return required.filter((role) => !declared.has(role));
  } catch {
    return required;
  }
}

export function unknownThemeHooks(css: string, allowedHooks: readonly string[]): string[] {
  try {
    return uniqueInOrder(
      selectorViolations(css, parse(css), allowedHooks, true)
        .filter(({ code }) => code === "selector-hook")
        .map(({ detail }) => detail.match(/\.([^ ]+)/)?.[1] ?? detail),
    );
  } catch {
    return [];
  }
}

export function themeCssViolations(css: string, policy: ThemeCssPolicy): ThemeCssViolation[] {
  let root: Root;
  try {
    root = parse(css);
  } catch (error) {
    const { index: _index, ...item } = syntaxViolation(css, error);
    return [item];
  }

  const skin = policy.kind === "skin";
  const snippet = policy.kind === "snippet";
  const vocabulary = vocabularyOf(policy);
  const violations: IndexedViolation[] = [
    ...atRuleViolations(css, root, skin ? "skin" : "sheet", vocabulary),
    ...urlViolations(css, root, policy.assetNamespace),
    ...selectorViolations(css, root, policy.allowedHooks, skin),
    ...declarationViolations(css, root, skin, vocabulary),
    ...(policy.gate ? contentLookViolations(css, root, policy.gate) : []),
  ];
  if (snippet) {
    // Ciò che il controllo comune ha già nominato nello stesso punto non si
    // ridice: chi legge il rifiuto di un frammento vedeva la stessa colpa due
    // volte, con due parole diverse (IMP-023).
    const named = (code: ThemeCssViolationCode, from: number, to: number) =>
      violations.some((item) => item.index >= from && item.index <= to &&
        (item.code === code || (code === "selector-token" && item.code.startsWith("selector-"))));
    root.walkAtRules((rule) => {
      const index = nodeIndex(css, rule);
      if (named("at-rule", index, index) || named("at-import", index, index) || named("at-namespace", index, index)) return;
      violations.push(violation(css, index, "at-rule", "user CSS cannot declare at-rules", `@${rule.name}`));
    });
    for (const url of allUrls(css, root)) {
      if (named("remote-url", url.index, url.index) || named("asset-namespace", url.index, url.index)) continue;
      violations.push(violation(css, url.index, "remote-url", "user CSS cannot reference URLs", url.value));
    }
    const allowed = new Set(policy.allowedHooks);
    root.walkRules((rule) => {
      const start = nodeIndex(css, rule);
      if (named("selector-token", start, start + rule.selector.length)) return;
      for (const selector of rule.selector.split(",")) {
        const classes = selector.trim().match(/^\.([a-z][a-z0-9-]*)(?:\s*\.([a-z][a-z0-9-]*))?$/);
        if (!classes || !classes.slice(1).filter(Boolean).every((name) => allowed.has(name!))) {
          violations.push(violation(css, start, "selector-token",
            `user CSS selector ${selector.trim()} is outside the class hook allowlist`, selector.trim()));
        }
      }
    });
  }
  if (!skin) {
    const declared = declaredRoles(root);
    for (const role of uniqueInOrder(policy.requiredRoles ?? []).filter((role) => !declared.has(role))) {
      violations.push(violation(css, css.length, "missing-role", `ruolo --${role} mancante`));
    }
  }
  return violations
    .sort((left, right) => left.index - right.index || left.code.localeCompare(right.code) || left.detail.localeCompare(right.detail))
    .map(({ index: _index, ...item }) => item);
}

/// Il sanitizer non prova a riparare un foglio ostile: lo restituisce intatto o
/// lo rifiuta nominando tutte le violazioni, così una regola non cambia senso.
export function sanitizeThemeCss(css: string, policy: ThemeCssPolicy): string {
  const violations = themeCssViolations(css, policy);
  if (violations.length > 0) throw new ThemeCssError(violations);
  return css;
}

/** User CSS is a paint-only, local-only subset of the theme-1 sheet contract.
 * No @-rules, URLs, IDs, elements, attributes, pseudo selectors, or selector
 * combinators beyond one descendant class are available to snippets. */
export function sanitizeUserCss(css: string, allowedHooks: readonly string[], gate?: ContentGate): string {
  if (new TextEncoder().encode(css).length > 64 * 1024) {
    throw new Error(t("errors.css.too_large"));
  }
  return sanitizeThemeCss(css, {
    kind: "snippet",
    assetNamespace: "",
    allowedHooks,
    gate,
  });
}
