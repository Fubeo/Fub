import postcss, { type AtRule, type ChildNode, type Declaration, type Root, type Rule } from "postcss";
import { t } from "../i18n/strings";
import {
  CSS_NAME_START,
  decodeCssEscapes,
  decodeEscape,
  identifier,
  nestingSelector,
  outsideParentheses,
  quotedRange,
  selectorTokens,
  skipAttribute,
  skipComment,
  skipQuoted,
  skipTrivia,
  splitTopLevel,
  type NameAttribute,
} from "./css-text";

export { decodeCssEscapes };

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

/// Le classi di un composto fuori dalle parentesi: `.look-tema` dentro un
/// `:not()` non dice che il tema veste il contenuto.
function ownClasses(compound: string): string[] {
  return selectorTokens(outsideParentheses(compound)).hooks.map((hook) => hook.text);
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

/// Una classe di contenuto cercata a pezzi (`[class*="rich-pa"]`), o con le
/// maiuscole che vuole (`i`).
function gatedAttribute(attributes: readonly NameAttribute[], hooks: ReadonlySet<string>): { hook: string; index: number } | null {
  for (const { name, exact, names, index } of attributes) {
    if (name !== "class") continue;
    for (const written of names.map((piece) => piece.toLowerCase())) {
      for (const hook of hooks) {
        if (exact ? hook.toLowerCase() === written : hook.toLowerCase().includes(written)) return { hook, index };
      }
    }
  }
  return null;
}

/// Un composto che sceglie elementi senza nominarne uno: un tipo, `*`,
/// `[class]` (o `[class*=" "]`), una pseudo-classe da sola, `:not(…)`. Dentro
/// una cornice del contenuto prende anche le celle.
function nameless(compound: string, tokens: ReturnType<typeof selectorTokens>): boolean {
  if (tokens.types.length > 0 || universal(compound)) return true;
  if (ownClasses(compound).length > 0) return false;
  if (tokens.attributes.some(({ name, exact, names }) => name === "class" && !exact && names.length === 0)) return true;
  const start = compound.slice(skipTrivia(compound, 0, compound.length));
  if (/^:not\(/i.test(start)) return true;
  return /^:(?!:)/.test(start) && tokens.hooks.length === 0 && !start.includes("[");
}

/// Dove sta ciò che un selettore sceglie, per le regole annidate dentro.
interface ContentPlace {
  /// Un antenato è `.look-tema`.
  readonly above: boolean;
  /// Lo è un antenato o l'elemento stesso: vale per chi gli sta dentro.
  readonly under: boolean;
  readonly scope: string | null;
}

function contentLookViolations(source: string, root: Root, gate: ContentGate): IndexedViolation[] {
  const hooks = new Set(gate.hooks);
  const scopes = new Set(gate.scopes);
  const out: IndexedViolation[] = [];
  const places = new Map<Rule, ContentPlace>();
  root.walkRules((rule: Rule) => {
    let outer: ContentPlace | null = null;
    let parent: ChildNode | Root | undefined = rule.parent as ChildNode | Root | undefined;
    while (parent) {
      if (parent.type === "atrule" && /keyframes$/i.test(decodeCssEscapes(parent.name))) return;
      if (parent.type === "rule") outer ??= places.get(parent) ?? null;
      parent = parent.parent as ChildNode | Root | undefined;
    }
    const start = nodeIndex(source, rule);
    const reached: ContentPlace[] = [];
    for (const selector of splitTopLevel(rule.selector, (ch) => ch === ",")) {
      // Un selettore annidato senza `&` sta dentro ciò che sceglie la regola
      // di fuori, o accanto se comincia con `+` o `~`.
      const nested = outer !== null && !nestingSelector(selector.text);
      let above = nested && outer!.above;
      let own = nested && outer!.under;
      let scope = nested ? outer!.scope : null;
      let end = 0;
      for (const compound of splitTopLevel(selector.text, (ch) => /[\s>+~]/.test(ch))) {
        if (outsideParentheses(compound.text) === "" && !compound.text.includes("(")) continue; // solo un commento
        const between = selector.text.slice(end, compound.index).replace(/\/\*[\s\S]*?\*\//g, "");
        end = compound.index + compound.text.length;
        // `.look-tema ~ .x`: un fratello non sta dentro.
        if (!/[+~]/.test(between)) above ||= own;
        own = false;
        const nesting = outer ? nestingSelector(compound.text) : null;
        if (outer && nesting) {
          scope ??= outer.scope;
          if (nesting === "own") {
            above ||= outer.above;
            own = outer.under;
          }
        }
        const tokens = selectorTokens(compound.text);
        const at = start + selector.index + compound.index;
        const named = tokens.hooks.find((hook) => hooks.has(hook.text));
        const gated = named ? { hook: named.text, index: named.index } : gatedAttribute(tokens.attributes, hooks);
        if (!above && gated) {
          out.push(violation(source, at + gated.index, "content-look",
            `.${gated.hook} è contenuto con l'aspetto del file: vale soltanto sotto .look-tema (.look-tema .${gated.hook})`));
          own = false;
          break;
        }
        if (!above && scope && nameless(compound.text, tokens)) {
          out.push(violation(source, at, "content-look",
            `${compound.text.trim()} dentro .${scope} è contenuto con l'aspetto del file: vale soltanto sotto .look-tema`));
          own = false;
          break;
        }
        own ||= ownClasses(compound.text).includes(LOOK_TEMA);
        scope ??= tokens.hooks.find((hook) => scopes.has(hook.text))?.text ?? gatedAttribute(tokens.attributes, scopes)?.hook ?? null;
      }
      reached.push({ above, under: above || own, scope });
    }
    places.set(rule, {
      above: reached.every((place) => place.above),
      under: reached.every((place) => place.under),
      scope: reached.find((place) => place.scope !== null)?.scope ?? null,
    });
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

interface ScannedUrl extends IndexedUrl {
  readonly next: number;
}

function urlToken(input: string, index: number, nameNext: number, end = input.length): ScannedUrl | null {
  const open = skipTrivia(input, nameNext, end);
  if (input[open] !== "(") return null;
  // Come il browser, un indirizzo senza virgolette non ha commenti (`/*` ne fa
  // parte). Con la parentesi staccata dal nome non è un indirizzo: si guarda lo
  // stesso, e si guarda anche ciò che contiene.
  const detached = open !== nameNext;
  let cursor = open + 1;
  while (cursor < end && /\s/.test(input[cursor]!)) cursor += 1;
  if (input[cursor] === '"' || input[cursor] === "'") {
    const quoted = quotedRange(input, cursor, end);
    if (!quoted) return null;
    cursor = skipTrivia(input, quoted.next, end);
    if (input[cursor] === ")") cursor += 1;
    return { value: quoted.value, index, start: quoted.start, end: quoted.end, next: detached ? open + 1 : cursor };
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
    next: detached ? open + 1 : cursor,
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
      const argument = identifier(value, skipTrivia(value, open + 1, value.length));
      if (!argument || !customPropertyName(decodeCssEscapes(argument.value))) {
        return "custom property non canonica in var()";
      }
    }
    const url = name === "url" ? urlToken(value, i, token.next) : null;
    i = url ? url.next : open + 1;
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
        const invalid = valueViolation(writtenValue(decl), vocabulary);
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
      const invalid = valueViolation(writtenValue(decl), vocabulary);
      if (invalid) out.push(violation(source, index, "disallowed-value", `${property}: ${invalid}`, property));
      return;
    }
    if (!ALLOWED_PROPERTIES.has(property) && !vocabulary.properties.has(property)) {
      out.push(violation(source, index, "disallowed-property", `proprietà ${property} non ammessa`, property));
      return;
    }
    const invalid = valueViolation(writtenValue(decl), vocabulary) ?? drawnOnlyViolation(property, writtenValue(decl));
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

/// Il valore di `decl` com'è scritto, `!important` compreso. `decl.value` ha già
/// perso i commenti: ciò che ci sta dentro, e il posto degli indirizzi, si legge
/// solo da qui.
function writtenValue(decl: Declaration): string {
  const value = decl.raws.value?.raw ?? decl.value;
  return decl.important ? value + (decl.raws.important ?? "!important") : value;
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
  root.walkDecls((decl: Declaration) => {
    const prop = source.indexOf(decl.prop, nodeIndex(source, decl));
    add(writtenValue(decl), prop + decl.prop.length + (decl.raws.between ?? ":").length);
  });
  root.walkAtRules((rule: AtRule) => {
    const params = rule.raws.params?.raw ?? rule.params;
    add(params, nodeIndex(source, rule) + 1 + rule.name.length + (rule.raws.afterName ?? "").length);
  });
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

/** Le condizioni (`@media`, `@supports`…) attorno a `decl`, da fuori a dentro. */
function conditionsOf(decl: Declaration): string[] {
  const conditions: string[] = [];
  for (let up = decl.parent as ChildNode | Root | undefined; up && up.type !== "root"; up = up.parent as ChildNode | Root | undefined) {
    if (up.type !== "atrule") continue;
    const name = decodeCssEscapes(up.name).toLowerCase();
    if (name !== "layer") conditions.unshift(`@${name} ${withoutComments(up.params)}`);
  }
  return conditions;
}

function withoutComments(value: string): string {
  return value.replace(/\/\*[\s\S]*?\*\//g, "").trim();
}

/** I ruoli che il foglio dichiara sempre: uno scritto solo dentro una
 * condizione manca a chi non la soddisfa. */
function declaredRoles(root: Root): Set<string> {
  const declared = new Set<string>();
  root.walkDecls((decl: Declaration) => {
    const property = decodeCssEscapes(decl.prop);
    if (property.startsWith("--") && property.length > 2 && conditionsOf(decl).length === 0) declared.add(property.slice(2));
  });
  return declared;
}

/** Vero se `condition` vale soltanto coi colori forzati dal sistema: li
 * chiedono tutte le sue alternative, e nessuna li nega. */
function onlyForcedColors(condition: string): boolean {
  if (!condition.startsWith("@media ")) return false;
  return condition.slice("@media ".length).split(",").every((branch) =>
    /\(\s*forced-colors\s*:\s*active\s*\)/i.test(branch) && !/\b(?:not|or)\b/i.test(branch));
}

/** Quanto pesa `:root` nella regola di `decl` (`:root:root` pesa due); zero se
 * la regola sceglie altro, o `:root` soltanto in certi stati. */
function rootWeight(decl: Declaration): number {
  let weight = 0;
  let rules = 0;
  for (let up = decl.parent as ChildNode | Root | undefined; up && up.type !== "root"; up = up.parent as ChildNode | Root | undefined) {
    if (up.type !== "rule") continue;
    if (++rules > 1) return 0;
    for (const selector of withoutComments(up.selector).split(",")) {
      if (/^\s*(?::root)+\s*$/i.test(selector)) weight = Math.max(weight, selector.trim().length / ":root".length);
    }
  }
  return weight;
}

interface RoleDeclaration {
  readonly role: string;
  readonly value: string;
  readonly important: boolean;
  readonly conditions: readonly string[];
  /** Il peso di `:root`; zero per ogni altro selettore. */
  readonly weight: number;
}

/**
 * I valori dei ruoli, come li vede il browser: prima il foglio da solo, poi
 * uno per ogni condizione (`@media`, `@supports`…) che ne cambia qualcuno, con
 * sotto le condizioni che la contengono e il resto del foglio. Fra due valori
 * vince quello che vince nel browser: `!important`, poi il selettore più
 * specifico, poi l'ultimo scritto. Se un ruolo cambia anche fuori da `:root`
 * la condizione si guarda due volte, senza e con quei valori. Dove i colori li
 * forza il sistema il foglio non decide, e la condizione non si conta. Un
 * foglio che non si legge non ha ruoli: lo rifiuta già `themeCssViolations`.
 */
export function themeRoleValues(css: string): Map<string, string>[] {
  const declarations: RoleDeclaration[] = [];
  try {
    parse(css).walkDecls((decl: Declaration) => {
      const property = decodeCssEscapes(decl.prop);
      if (!property.startsWith("--") || property.length <= 2) return;
      const conditions = conditionsOf(decl);
      if (conditions.some(onlyForcedColors)) return;
      declarations.push({
        role: property.slice(2),
        value: withoutComments(decl.value),
        important: decl.important === true,
        conditions,
        weight: rootWeight(decl),
      });
    });
  } catch {
    return [];
  }
  const chains = new Map<string, readonly string[]>([["[]", []]]);
  for (const { conditions } of declarations) chains.set(JSON.stringify(conditions), conditions);
  return [...chains.values()].flatMap((chain) => {
    const active = declarations.filter(({ conditions }) =>
      conditions.length <= chain.length && conditions.every((condition, i) => condition === chain[i]));
    const always = active.filter(({ weight }) => weight > 0);
    return always.length === active.length ? [cascade(active)] : [cascade(always), cascade(active)];
  });
}

/** Il valore che vince per ogni ruolo; `declarations` è in ordine di foglio. */
function cascade(declarations: readonly RoleDeclaration[]): Map<string, string> {
  const winners = new Map<string, RoleDeclaration>();
  // Un selettore che non è `:root` cambia il valore dove sceglie: sta sopra.
  const weight = (declaration: RoleDeclaration): number => (declaration.weight === 0 ? Infinity : declaration.weight);
  for (const next of declarations) {
    const before = winners.get(next.role);
    if (before !== undefined) {
      if (before.important && !next.important) continue;
      if (before.important === next.important && weight(before) > weight(next)) continue;
    }
    winners.set(next.role, next);
  }
  return new Map([...winners].map(([role, { value }]) => [role, value]));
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
