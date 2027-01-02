import type { SyntaxNode, Tree } from "@lezer/common";
import { inlineDelimiters, scanTags, textSpans, wikilink, type FoundWikilink, type SyntaxForm } from "../../../../rules/syntax";
import { markdownGrammar } from "./grammar";
import { decodeDestination, decodeEntities, normalizeLabel } from "./link-syntax";
import type { MarkdownRenderContext } from "./render-types";
import { COMMENTS_SYNTAX, commentLevels, containerThreads, mayHaveComments, rangeIndex, threadCuts, type CommentThread, type RangeIndex } from "./comments/syntax";
import { hiddenInRuns, hiddenInString, mayHide, withoutHidden } from "./comments/hidden";
import { CALLOUT_HEAD } from "./callout-head";
import { CONTENT_COLORS } from "../../../../ui/sanitize";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ESCAPES[character]!);
}
export function sourceAttributes(from: number, to: number): string {
  return ` data-md-from="${from}" data-md-to="${to}"`;
}
export { normalizeLabel };

const INLINE_TAGS: Record<string, string> = {
  Emphasis: "em", StrongEmphasis: "strong", Strikethrough: "del", Subscript: "sub", Superscript: "sup",
};
const INLINE_MARKS: Record<string, true> = {
  EmphasisMark: true, StrikethroughMark: true, SubscriptMark: true, SuperscriptMark: true,
};
/// I tag HTML in riga che la resa lascia passare: quelli di testo che il
/// sanitizzatore ammette, nudi, senza attributi. `Premi <kbd>Ctrl</kbd>` mostra
/// un tasto e non i segni del tag (L01); ogni altro tag resta testo, e il
/// sanitizzatore decide comunque l'ultima parola sul DOM.
const INLINE_HTML = /^<(\/?)(em|strong|del|ins|mark|sub|sup|small|abbr|kbd|samp|var|code|span|u)>$|^<br\s*\/?>$/i;
/// `<span>` e `<mark>` con le sole classi dei colori (K1): l'unico attributo
/// che passa, come in `render.rs`.
const COLORED_HTML = /^<(span|mark)\s+class\s*=\s*(?:"([^"]*)"|'([^']*)')\s*>$/i;
const TEXT_COLOR = new RegExp(`^fub-color-(?:${CONTENT_COLORS.join("|")})$`);
const FILL_COLOR = new RegExp(`^fub-bg-(?:${CONTENT_COLORS.join("|")})$`);

/// Le classi dei colori di un tag, al più una per il testo e una per il fondo,
/// in quest'ordine; `null` se c'è altro.
export function colorClasses(value: string): string | null {
  let text: string | null = null;
  let fill: string | null = null;
  for (const token of value.split(/\s+/).filter(Boolean)) {
    if (TEXT_COLOR.test(token) && text === null) text = token;
    else if (FILL_COLOR.test(token) && fill === null) fill = token;
    else return null;
  }
  const classes = [text, fill].filter((each): each is string => each !== null);
  return classes.length ? classes.join(" ") : null;
}

type InlineTag = { name: string; closing: boolean; classes: string | null };

/// Un tag in riga del vocabolario: `"br"`, un elemento, o `null`.
function inlineTag(raw: string): InlineTag | "br" | null {
  const colored = COLORED_HTML.exec(raw);
  if (colored) {
    const classes = colorClasses(colored[2] ?? colored[3] ?? "");
    return classes ? { name: colored[1]!.toLowerCase(), closing: false, classes } : null;
  }
  const tag = INLINE_HTML.exec(raw);
  if (!tag) return null;
  if (!tag[2]) return "br";
  return { name: tag[2].toLowerCase(), closing: tag[1] === "/", classes: null };
}

/// Il tag ha il suo compagno fra i fratelli dello stesso contenitore? Un `<em>`
/// lasciato aperto il parser HTML lo riaprirebbe nei paragrafi seguenti.
function pairedTag(source: string, node: SyntaxNode, name: string, closing: boolean): boolean {
  let depth = 0;
  for (let other = closing ? node.prevSibling : node.nextSibling; other; other = closing ? other.prevSibling : other.nextSibling) {
    if (other.name !== "HTMLTag") continue;
    const tag = inlineTag(source.slice(other.from, other.to));
    if (tag === null || tag === "br" || tag.name !== name) continue;
    if (tag.closing === closing) depth++;
    else if (depth-- === 0) return true;
  }
  return false;
}

/// Il tag che chiude un tag in riga ammesso (D6): il nome, le classi dei
/// colori e il nodo di chiusura, con la stessa regola dell'accoppiamento della
/// Lettura. `null` per un tag non ammesso, una chiusura, un `<br>` o un tag
/// senza compagno.
export function inlineHtmlPartner(
  slice: (from: number, to: number) => string,
  node: SyntaxNode,
): { name: string; classes: string | null; close: SyntaxNode } | null {
  const tag = inlineTag(slice(node.from, node.to));
  if (tag === null || tag === "br" || tag.closing) return null;
  let depth = 0;
  for (let other = node.nextSibling; other; other = other.nextSibling) {
    if (other.name !== "HTMLTag") continue;
    const found = inlineTag(slice(other.from, other.to));
    if (found === null || found === "br" || found.name !== tag.name) continue;
    if (!found.closing) depth++;
    else if (depth-- === 0) return { name: tag.name, classes: tag.classes, close: other };
  }
  return null;
}

const LITERAL_NODES: Record<string, true> = {
  InlineCode: true, Autolink: true, HTMLTag: true, Comment: true, ProcessingInstruction: true, Escape: true,
};

function text(context: MarkdownRenderContext, from: number, to: number): string {
  return from < to ? `<span${sourceAttributes(from, to)}>${escapeHtml(context.source.slice(from, to))}</span>` : "";
}

function attribute(value: string): string {
  // Entities remain entities in HTML attributes; literal quotes never become delimiters.
  return value.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])|&(?:#[0-9]+|#x[0-9a-f]+|[a-z][a-z0-9]+);|[&<>"']/gi,
    (match, escaped: string | undefined) => escaped !== undefined ? escapeHtml(escaped)
      : match.startsWith("&") && match.endsWith(";") ? match : escapeHtml(match));
}

function imagePresentation(label: string): { alt: string; dimensions: string } {
  const match = /^(.*)\|([1-9]\d{0,4})(?:x([1-9]\d{0,4}))?$/u.exec(label);
  if (!match) return { alt: label, dimensions: "" };
  const width = Number(match[2]);
  const height = match[3] === undefined ? null : Number(match[3]);
  if (width > 10_000 || (height !== null && height > 10_000)) {
    return { alt: label, dimensions: "" };
  }
  return {
    alt: match[1]!,
    dimensions: ` width="${width}"${height === null ? "" : ` height="${height}"`}`,
  };
}

/// Un'immagine Markdown come la scrive la resa. Live la riusa per le immagini
/// in mezzo al testo: stesse dimensioni (`alt|120`), stesso testo alternativo.
export function imageHtml(label: string, href: string, caption?: string, attrs = ""): string {
  const presentation = imagePresentation(label);
  const titleAttr = caption === undefined ? "" : ` title="${attribute(caption)}"`;
  return `<img src="${attribute(href)}" alt="${attribute(presentation.alt)}"${titleAttr}${presentation.dimensions}${attrs}>`;
}

/// Un'immagine da sola nel suo paragrafo (K10): la didascalia è il testo
/// alternativo, senza la dimensione. Senza testo alternativo resta l'immagine.
export function figureHtml(image: string, label: string, attrs = ""): string | null {
  const alt = imagePresentation(label).alt.trim();
  return alt ? `<figure${attrs}>${image}<figcaption>${escapeHtml(alt)}</figcaption></figure>` : null;
}

/// `120` o `200x100` dopo la barra di un embed: una dimensione, non un'etichetta.
export function embedSizeOf(alias: string | null): string | null {
  return alias !== null && /^\s*\d{1,5}(?:x\d{1,5})?\s*$/.test(alias) ? alias.trim() : null;
}

/// Un embed `![[…]]` come lo scrive la resa: chi lo idrata (nota trasclusa o
/// media del vault) legge i `data-embed-*`.
/// `hides`: i commenti `%%…%%` dell'etichetta non si dicono.
export function embedHtml(link: Pick<FoundWikilink, "page" | "heading" | "block" | "alias" | "target">, attrs = "", hides = false): string {
  const data = ` data-embed-page="${escapeHtml(link.page)}"`
    + (link.heading ? ` data-embed-heading="${escapeHtml(link.heading)}"` : "")
    + (link.block ? ` data-embed-block="${escapeHtml(link.block)}"` : "");
  // `![[foto.png|120]]` e `![[foto.png|200x100]]`: il dopo-barra è una
  // dimensione per chi incorpora, non un'etichetta da mostrare.
  const size = embedSizeOf(link.alias);
  const shown = size !== null ? link.target : link.alias ?? link.target;
  const label = hides && mayHide(shown) ? withoutHidden(shown).trim() : shown;
  const sized = size !== null ? ` data-embed-size="${escapeHtml(size)}"` : "";
  return `<span class="embed"${data}${sized}${attrs}>${escapeHtml(label)}</span>`;
}

interface Piece { from: number; to: number; priority?: number; hides?: boolean; html: () => string }

function escaped(value: string, at: number): boolean {
  let slashes = 0;
  for (let index = at - 1; index >= 0 && value[index] === "\\"; index--) slashes++;
  return slashes % 2 === 1;
}

/// Una formula fra dollari: `from`/`to` coprono anche i dollari, `tex` è il
/// sorgente come lo porta il modello del provider.
export interface DollarMath {
  readonly from: number;
  readonly to: number;
  /// `$$…$$`: in mezzo al testo resta in riga, da sola nel paragrafo è un blocco.
  readonly display: boolean;
  readonly tex: string;
}

interface Range { readonly from: number; readonly to: number }

/// Gli spazi e le cifre di comrak sono quelli ASCII: un NBSP non è uno spazio.
function blank(character: string | undefined): boolean {
  return character === " " || character === "\t" || character === "\n" || character === "\v"
    || character === "\f" || character === "\r";
}

function digit(character: string | undefined): boolean {
  return character !== undefined && character >= "0" && character <= "9";
}

/// Dove chiude la formula aperta da `fence` dollari prima di `from`: l'indice
/// del primo dollaro di chiusura, o -1. `$$…$$` chiude sul primo `$$`. Per
/// `$…$`, `failed.at` ricorda il dollaro su cui una ricerca precedente si è
/// fermata senza chiudere: ogni dollaro prima di lui l'aveva saltato, quindi
/// chi parte prima di lui finisce lì anche lui, e la lettura resta lineare.
function closing(value: string, from: number, fence: number, failed: { at: number }): number {
  if (fence === 2) return value.indexOf("$$", from);
  if (blank(value[from]) || from <= failed.at) return -1;
  for (let at = from; ; at++) {
    at = value.indexOf("$", at);
    if (at < 0) {
      failed.at = value.length;
      return -1;
    }
    if (value[at - 1] === "\\") continue;
    if (blank(value[at - 1]) || digit(value[at + 1])) {
      failed.at = at;
      return -1;
    }
    return at;
  }
}

/// Il TeX che il provider legge fra i dollari. Le righe dopo la prima perdono
/// il rientro, come nel paragrafo di comrak; in riga gli a capo diventano
/// spazi, a display il testo resta com'è scritto.
function texOf(content: string, display: boolean): string {
  const lines = content.split("\n");
  for (let index = 1; index < lines.length; index++) lines[index] = lines[index]!.replace(/^[ \t]+/, "");
  return lines.join(display ? "\n" : " ");
}

/// **La regola delle formule fra dollari**, la stessa di `math_dollars` di
/// comrak che il provider accende (`parse.rs`): Lettura, anteprima dal vivo e
/// azioni leggono le formule soltanto da qui, e la famiglia `math` del corpus
/// comune la confronta col modello del provider.
///
/// `value` è il testo di **un** contenitore di inline (paragrafo, titolo,
/// cella), che una formula può attraversare da una riga all'altra. Apre un
/// dollaro non protetto da backslash e fuori dagli intervalli `opaque`, in
/// ordine (codice, HTML, destinazioni: lì comrak non legge dollari); tre o più
/// dollari di fila sono testo. `$…$` non comincia con uno spazio e chiude sul
/// primo dollaro che non segue un backslash, se non segue uno spazio e non
/// precede una cifra (`$5 e $6` non è una formula); `$$…$$` chiude sul primo
/// `$$`. La ricerca della chiusura non guarda `opaque`: comrak legge i dollari
/// prima del codice. Una formula che ingoia un backtick lascia il contenitore
/// senza formule, come `code_beats_dollars` del provider. Fra un wikilink e una
/// formula vince chi apre prima: un dollaro dentro uno dei `wikilinks` che
/// apre dopo l'ultima formula (`[[a$]] b$`) non apre niente.
export function scanDollarMath(value: string, opaque: readonly Range[] = [], wikilinks: readonly Range[] = []): DollarMath[] {
  const found: DollarMath[] = [];
  const failed = { at: -1 };
  let next = 0;
  const hidden = (at: number) => {
    while (next < opaque.length && opaque[next]!.to <= at) next++;
    return next < opaque.length && opaque[next]!.from <= at;
  };
  let after = 0;
  const linked = (at: number) => wikilinks.some((link) => after <= link.from && link.from < at && at < link.to);
  let at = value.indexOf("$");
  while (at >= 0) {
    if (escaped(value, at) || hidden(at) || linked(at)) {
      at = value.indexOf("$", at + 1);
      continue;
    }
    let fence = 1;
    while (value[at + fence] === "$") fence++;
    const close = fence > 2 ? -1 : closing(value, at + fence, fence, failed);
    if (close < 0) {
      at = value.indexOf("$", at + fence);
      continue;
    }
    const tex = texOf(value.slice(at + fence, close), fence === 2);
    if (tex.includes("`")) return [];
    found.push({ from: at, to: close + fence, display: fence === 2, tex });
    after = close + fence;
    at = value.indexOf("$", after);
  }
  return found;
}

/// I blocchi che il provider legge come un solo testo di inline: una formula
/// sta tutta in uno di loro.
const MATH_CONTAINERS: Record<string, true> = {
  Paragraph: true, Task: true, TableCell: true, SetextHeading1: true, SetextHeading2: true,
  ATXHeading1: true, ATXHeading2: true, ATXHeading3: true, ATXHeading4: true, ATXHeading5: true, ATXHeading6: true,
};
/// Marcatori di blocco dentro un contenitore: comrak li toglie prima di
/// leggere gli inline, qui valgono come spazi (gli offset restano quelli).
/// Quelli di un titolo non toccano mai un dollaro, e non servono. La casella
/// comrak la toglie soltanto dal primo blocco della voce: negli altri
/// paragrafi che Lezer legge come `Task` resta testo.
function blockMark(child: SyntaxNode, container: SyntaxNode): boolean {
  if (child.name === "QuoteMark") return true;
  if (child.name !== "TaskMarker") return false;
  let before = container.prevSibling;
  while (before?.name === "ListMark") before = before.prevSibling;
  return before === null;
}

export function isMathContainer(name: string): boolean {
  return MATH_CONTAINERS[name] === true;
}

/// Le formule di un contenitore, in posizioni assolute, col suo testo come lo
/// legge comrak: i marcatori di blocco diventano spazi.
export interface ContainerMath {
  readonly from: number;
  readonly text: string;
  readonly formulas: readonly DollarMath[];
}

/// Le formule del contenitore `container`, il cui testo è `text`.
export function containerMath(text: string, container: SyntaxNode): ContainerMath {
  const base = container.from;
  if (!text.includes("$")) return { from: base, text, formulas: [] };
  const opaque: Range[] = [];
  const marks: Range[] = [];
  const walk = (node: SyntaxNode) => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      const range = { from: child.from - base, to: child.to - base };
      if (blockMark(child, container)) marks.push(range);
      // Un URL nudo resta testo anche per comrak; quello di un link no.
      else if (LITERAL_NODES[child.name] || child.name === "LinkTitle"
        || (child.name === "URL" && (node.name === "Link" || node.name === "Image"))) opaque.push(range);
      else walk(child);
    }
  };
  walk(container);
  let value = "";
  let position = 0;
  for (const mark of marks) {
    value += text.slice(position, mark.from) + " ".repeat(mark.to - mark.from);
    position = mark.to;
  }
  value += text.slice(position);
  // In una cella `\|` è una pipe già prima degli inline (GFM).
  const cell = container.name === "TableCell";
  const links = wikilink(value).filter((link) => opaque.every((range) => link.to <= range.from || range.to <= link.from));
  const formulas = scanDollarMath(value, opaque, links).map((formula) => ({
    from: base + formula.from,
    to: base + formula.to,
    display: formula.display,
    tex: cell ? formula.tex.replace(/\\\|/g, "|") : formula.tex,
  }));
  return { from: base, text: value, formulas };
}

/// Il TeX del blocco che fa un contenitore composto, fino a `to`, soltanto da
/// una formula `$$…$$` e da spazi: `display_math` della resa del provider.
export function mathBlock(math: ContainerMath, to = math.from + math.text.length): string | null {
  const only = math.formulas[0];
  if (only === undefined || !only.display || only.to > to) return null;
  const outside = math.text.slice(0, only.from - math.from) + math.text.slice(only.to - math.from, to - math.from);
  return /\S/.test(outside) ? null : only.tex.trim();
}

const mathCache = new WeakMap<MarkdownRenderContext, Map<string, ContainerMath>>();

/// `containerMath` per la resa, calcolato una volta per contenitore.
export function mathOf(context: MarkdownRenderContext, container: SyntaxNode): ContainerMath {
  let byContainer = mathCache.get(context);
  if (!byContainer) mathCache.set(context, byContainer = new Map());
  const key = `${container.name}:${container.from}:${container.to}`;
  let found = byContainer.get(key);
  if (!found) {
    found = containerMath(context.source.slice(container.from, container.to), container);
    byContainer.set(key, found);
  }
  return found;
}

/// Le formule che toccano `[from, to)` sotto `node`: quelle del contenitore
/// che lo racchiude, o di quelli che contiene.
function formulasAround(context: MarkdownRenderContext, node: SyntaxNode, from: number, to: number): readonly DollarMath[] {
  for (let up: SyntaxNode | null = node; up; up = up.parent) {
    if (MATH_CONTAINERS[up.name]) return mathOf(context, up).formulas;
  }
  const found: DollarMath[] = [];
  const down = (current: SyntaxNode) => {
    for (let child = current.firstChild; child; child = child.nextSibling) {
      if (child.to <= from || child.from >= to) continue;
      if (MATH_CONTAINERS[child.name]) found.push(...mathOf(context, child).formulas);
      else down(child);
    }
  };
  down(node);
  return found;
}

/// Un nodo che tocca una formula senza contenerla: per il provider vince la
/// formula, e il nodo non c'è.
function crossesFormula(formulas: readonly Range[], node: Range): boolean {
  return formulas.some((formula) => formula.from < node.to && node.from < formula.to
    && (formula.from < node.from || node.to < formula.to));
}

/// Un inline che il modello del provider ha come nodo, e che spezza quindi il
/// testo in cui cade. `content` è ciò che vi resta testo, il contenuto di
/// un'enfasi o l'etichetta di un link; manca se non c'è.
export interface NativeInline extends Range {
  readonly content?: Range;
}

const NATIVE_MARKS: Record<string, string> = {
  Emphasis: "EmphasisMark", StrongEmphasis: "EmphasisMark", Strikethrough: "StrikethroughMark",
  Subscript: "SubscriptMark", Superscript: "SuperscriptMark",
};
const NATIVE_ATOMS: Record<string, true> = {
  InlineCode: true, Autolink: true, HTMLTag: true, Comment: true, ProcessingInstruction: true, HardBreak: true,
};
/// Un rimando a una nota come lo legge comrak: anche senza definizione il
/// provider lo stacca dal testo che lo circonda.
export const FOOTNOTE_REFERENCE = /^\[\^[^\] \t\r\n]+\]$/;

/// Gli inline nativi sotto `node` che toccano [from, to), annidati compresi.
/// `link` dice se un link o un'immagine lo è anche per il provider: senza
/// destinazione `[x]` è testo, e se ne leggono i figli. Escape, entità e URL
/// nudi sono testo; un nodo che attraversa una formula pure.
export function nativeInlines(
  node: SyntaxNode,
  from: number,
  to: number,
  link: (node: SyntaxNode) => NativeInline | null,
  formulas: readonly Range[],
): NativeInline[] {
  const found: NativeInline[] = [];
  const walk = (current: SyntaxNode) => {
    for (let child = current.firstChild; child; child = child.nextSibling) {
      if (child.to <= from || child.from >= to) continue;
      let native: NativeInline | null = null;
      if (!crossesFormula(formulas, child)) {
        const marks = NATIVE_MARKS[child.name] ? child.getChildren(NATIVE_MARKS[child.name]!) : [];
        if (marks.length >= 2) {
          native = { from: child.from, to: child.to, content: { from: marks[0]!.to, to: marks[marks.length - 1]!.from } };
        } else if (NATIVE_ATOMS[child.name]) native = { from: child.from, to: child.to };
        else if (child.name === "Link" || child.name === "Image") native = link(child);
      }
      if (native) found.push(native);
      if (!native || native.content) walk(child);
    }
  };
  walk(node);
  return found;
}

/// Ciò che di un inline nativo non è testo: tutto, o soltanto i marcatori
/// attorno al suo contenuto.
export function nativeCuts(natives: readonly NativeInline[]): Range[] {
  return natives.flatMap((native) => native.content
    ? [{ from: native.from, to: native.content.from }, { from: native.content.to, to: native.to }]
    : [native]);
}

/// Una nota in riga c'è se apre e chiude nello stesso testo del modello: nessun
/// inline nativo la attraversa, e il suo `[` non apre un link. Ciò che contiene
/// è suo, e il provider lo legge come etichetta.
export function footnoteStands(note: Range, natives: readonly NativeInline[]): boolean {
  return natives.every((native) => native.to <= note.from || note.to <= native.from
    || (native.content !== undefined && native.content.from <= note.from && note.to <= native.content.to)
    || (note.from <= native.from && native.to <= note.to && native.from !== note.from + 1));
}

interface InlineFootnote {
  readonly from: number;
  readonly to: number;
  readonly contentFrom: number;
  readonly contentTo: number;
}

export function scanInlineFootnotes(value: string): InlineFootnote[] {
  const found: InlineFootnote[] = [];
  for (let from = 0; from + 3 < value.length; from++) {
    if (value[from] !== "^" || value[from + 1] !== "[" || escaped(value, from)) continue;
    let depth = 1;
    for (let index = from + 2; index < value.length; index++) {
      if (escaped(value, index)) continue;
      if (value[index] === "[") depth++;
      if (value[index] === "]" && --depth === 0) {
        if (index > from + 2) {
          found.push({ from, to: index + 1, contentFrom: from + 2, contentTo: index });
          from = index;
        }
        break;
      }
    }
  }
  return found;
}

// ── I commenti CriticMarkup di un contenitore ───────────────────────────────

/// I commenti si leggono con la sintassi `fub:comments` accesa, come nel
/// provider: la stessa dei commenti `%%…%%`.
export function commentsDeclared(forms?: readonly SyntaxForm[]): boolean {
  return inlineDelimiters(forms).some((delimiter) => delimiter.name === COMMENTS_SYNTAX);
}

/// Un testo che il modello porta come stringa, come lo vede chi legge.
export function shownText(written: string, forms?: readonly SyntaxForm[]): string {
  return mayHide(written) && commentsDeclared(forms) ? withoutHidden(written) : written;
}

/// Il tipo di un riquadro, dalla parola scritta in `[!…]`.
export function calloutKind(written: string, forms?: readonly SyntaxForm[]): string {
  return shownText(written, forms).trim().toLowerCase();
}

/// Un link che lo è anche per il provider, senza le definizioni dei
/// riferimenti: un rimando a una nota, o un link con la destinazione scritta.
/// È la regola della Live, per chi legge un buffer.
export function writtenLink(text: (from: number, to: number) => string, link: SyntaxNode): NativeInline | null {
  if (link.name === "Link" && FOOTNOTE_REFERENCE.test(text(link.from, link.to))) return { from: link.from, to: link.to };
  const marks = link.getChildren("LinkMark");
  const closer = marks.find((mark) => text(mark.from, mark.from + 1) === "]");
  if (!marks.length || !closer || !link.getChild("URL")) return null;
  if (link.name === "Image") return { from: link.from, to: link.to };
  return { from: link.from, to: link.to, content: { from: marks[0]!.to, to: closer.from } };
}

/// I commenti del contenitore `container`, il cui testo è `text`, coi suoi
/// inline nativi e le sue formule. Per comrak un segno sta in un nodo di
/// testo: fuori dagli inline nativi, dalle formule, dai wikilink, dalle note
/// in riga e dai segni di blocco (`>` di una citazione, `#` di un titolo, la
/// casella di un compito).
export function containerComments(
  text: string,
  container: SyntaxNode,
  natives: readonly NativeInline[],
  formulas: readonly Range[],
): CommentThread[] {
  if (!mayHaveComments(text)) return [];
  const { atoms, notes } = textAtoms(text, container, natives, formulas);
  return containerThreads(text, container.from, natives, [...atoms, ...notes]);
}

/// Ciò che in un contenitore non è testo, oltre agli inline nativi: le formule,
/// i segni di blocco, i wikilink, e le note in riga a parte.
function textAtoms(
  text: string,
  container: SyntaxNode,
  natives: readonly NativeInline[],
  formulas: readonly Range[],
): { readonly atoms: Range[]; readonly notes: InlineFootnote[] } {
  const base = container.from;
  const atoms: Range[] = [...formulas];
  for (let child = container.firstChild; child; child = child.nextSibling) {
    if (child.name === "HeaderMark" || blockMark(child, container)) atoms.push({ from: child.from, to: child.to });
  }
  const solid = rangeIndex(natives.filter((native) => !native.content));
  const maths = rangeIndex(formulas);
  const around = rangeIndex(natives);
  for (const link of wikilink(text)) {
    const from = base + link.from, to = base + link.to;
    if (solid(from, to).length > 0 || maths(from, from + 1).length > 0) continue;
    atoms.push({ from, to });
  }
  const notes = scanInlineFootnotes(text)
    .map((note) => ({ from: base + note.from, to: base + note.to, contentFrom: base + note.contentFrom, contentTo: base + note.contentTo }))
    .filter((note) => footnoteStands(note, around(note.from, note.to)));
  return { atoms, notes };
}

/// I commenti `%%…%%` del contenitore `container` (`comments/hidden.ts`), in
/// ordine e disgiunti: è la sola regola che li cerca, per la Lettura, la Live e
/// chi legge il testo di un titolo. Il titolo di un riquadro e le note in riga
/// sono testi a sé, come nel modello.
export function containerHidden(
  text: string,
  container: SyntaxNode,
  natives: readonly NativeInline[],
  formulas: readonly Range[],
): Range[] {
  if (!mayHide(text)) return [];
  const base = container.from;
  const { atoms, notes } = textAtoms(text, container, natives, formulas);
  for (const thread of containerComments(text, container, natives, formulas)) atoms.push(...threadCuts(thread));
  let bodyFrom = 0;
  const found: Range[] = [];
  if (container.name === "Paragraph" && container.parent?.name === "Blockquote") {
    const end = text.indexOf("\n");
    const row = end < 0 ? text : text.slice(0, end);
    const head = CALLOUT_HEAD.exec(row);
    if (head) {
      const title = row.length - head[3]!.length;
      found.push(...hiddenInString(head[3]!, base + title));
      bodyFrom = end < 0 ? text.length : end + 1;
    }
  }
  const from = base + bodyFrom, to = base + text.length;
  if (from < to) {
    const body = natives.filter((native) => native.from >= from);
    for (const runs of commentLevels(from, to, body, [...atoms, ...notes])) found.push(...hiddenInRuns(text, base, runs));
    for (const note of notes) {
      if (note.from >= from) found.push(...hiddenInString(text.slice(note.contentFrom - base, note.contentTo - base), note.contentFrom));
    }
  }
  found.sort((a, b) => a.from - b.from || b.to - a.to);
  let covered = -1;
  return found.filter((range) => range.from >= covered && (covered = range.to) > 0);
}

/// I segni e i messaggi dei commenti, e i `%%…%%`, di un testo letto da solo col suo albero,
/// coi suoi inline nativi. Per chi cerca gli elementi in riga fuori dalla resa
/// (`format-toggle.ts`): `{==passo==}` non è un evidenziato, e un messaggio non
/// porta elementi della nota.
/// `offset` è la posizione di `text` nel testo dell'albero.
export function commentCutsOf(text: string, tree: Tree, natives: readonly NativeInline[], offset = 0): Range[] {
  if (!mayHaveComments(text) && !mayHide(text)) return [];
  const cuts: Range[] = [];
  tree.iterate({
    from: offset,
    to: offset + text.length,
    enter(node) {
      if (!isMathContainer(node.name) || node.from < offset) return;
      const own = text.slice(node.from - offset, node.to - offset);
      if (mayHaveComments(own) || mayHide(own)) {
        const inside = natives.filter((native) => node.from <= native.from && native.to <= node.to);
        const formulas = containerMath(own, node.node).formulas;
        for (const thread of containerComments(own, node.node, inside, formulas)) cuts.push(...threadCuts(thread));
        cuts.push(...containerHidden(own, node.node, inside, formulas));
      }
      return false;
    },
  });
  return cuts;
}

/// I commenti di un contenitore: quelli sul testo, e i `%%…%%`.
interface ContainerNotes {
  readonly threads: readonly CommentThread[];
  readonly hidden: RangeIndex<Range>;
}
const NO_COMMENTS: ContainerNotes = { threads: [], hidden: () => [] };
const commentCache = new WeakMap<MarkdownRenderContext, Map<string, ContainerNotes>>();

/// I commenti di un contenitore per la resa, letti una volta.
function commentsOf(context: MarkdownRenderContext, container: SyntaxNode): ContainerNotes {
  let byContainer = commentCache.get(context);
  if (!byContainer) commentCache.set(context, byContainer = new Map());
  const key = `${container.name}:${container.from}:${container.to}`;
  let found = byContainer.get(key);
  if (!found) {
    const text = context.source.slice(container.from, container.to);
    if (!mayHaveComments(text) && !mayHide(text)) found = NO_COMMENTS;
    else {
      const formulas = mathOf(context, container).formulas;
      const natives = nativeInlines(container, container.from, container.to, (link) => linkNative(context, link), formulas);
      found = {
        threads: containerComments(text, container, natives, formulas),
        hidden: rangeIndex(containerHidden(text, container, natives, formulas)),
      };
    }
    byContainer.set(key, found);
  }
  return found;
}

/// I commenti in `[from, to)` sotto `node`: quelli del contenitore che lo
/// racchiude, o dei contenitori che contiene. Una discussione ci sta intera; di
/// un `%%…%%`, che può andare a capo in una citazione resa riga per riga, conta
/// la parte che ci cade: qui può non restarne nessun segno.
function commentsAround(context: MarkdownRenderContext, node: SyntaxNode, from: number, to: number): { threads: CommentThread[]; hidden: Range[] } {
  const found: { threads: CommentThread[]; hidden: Range[] } = { threads: [], hidden: [] };
  if (!commentsDeclared(context.forms)) return found;
  const add = (container: SyntaxNode) => {
    const { threads, hidden } = commentsOf(context, container);
    found.threads.push(...threads.filter((thread) => from <= thread.from && thread.to <= to));
    for (const range of hidden(from, to)) {
      found.hidden.push({ from: Math.max(from, range.from), to: Math.min(to, range.to) });
    }
  };
  for (let up: SyntaxNode | null = node; up; up = up.parent) {
    if (MATH_CONTAINERS[up.name]) {
      add(up);
      return found;
    }
  }
  const down = (current: SyntaxNode) => {
    for (let child = current.firstChild; child; child = child.nextSibling) {
      if (child.to <= from || child.from >= to) continue;
      if (MATH_CONTAINERS[child.name]) add(child);
      else down(child);
    }
  };
  down(node);
  return found;
}

/// I nodi inline che non si vedono: marcatori, destinazioni e HTML.
const HIDDEN_INLINE: Record<string, true> = {
  HeaderMark: true, EmphasisMark: true, CodeMark: true, LinkMark: true, URL: true, LinkTitle: true,
  LinkLabel: true, StrikethroughMark: true, SubscriptMark: true, SuperscriptMark: true, HTMLTag: true,
  Comment: true, ProcessingInstruction: true, QuoteMark: true,
};

/// Il testo che un nodo inline mostra, come il testo degli inline del core
/// (`parse.rs`): l'etichetta di un link e non la sua destinazione, il
/// contenuto del codice, gli escape e le entità risolti, l'alias di un
/// wikilink o il suo bersaglio. Ne nascono lo slug di un titolo, che prima
/// veniva dalla sintassi e dava a `# [Guida](https://x)` un'ancora che nessun
/// `#guida` trovava (D03), e l'`alt` di un'immagine, che teneva `**` (D17).
///
/// Lo slug tiene il testo dei `%%…%%`: è l'indirizzo dei link già scritti. Chi
/// il testo lo mostra passa `shown`, e i commenti non ci sono.
export function visibleText(
  text: string | { sliceString(from: number, to: number): string },
  container: SyntaxNode,
  shown = false,
): string {
  const slice = (from: number, to: number) => (typeof text === "string" ? text.slice(from, to) : text.sliceString(from, to));
  // I segni e i messaggi dei commenti non sono testo: ci stanno come un link
  // senza parole, e un wikilink dentro un messaggio non c'è.
  const cuts = visibleCommentCuts(slice, container, shown);
  const codes: Range[] = [];
  const collect = (node: SyntaxNode) => {
    if (node.name === "InlineCode") codes.push({ from: node.from, to: node.to });
    else for (let child = node.firstChild; child; child = child.nextSibling) collect(child);
  };
  collect(container);
  const links = wikilink(slice(container.from, container.to))
    .map((found) => {
      const label = found.alias ?? found.target;
      return { from: container.from + found.from, to: container.from + found.to, text: shown ? withoutHidden(label) : label };
    })
    .filter((found) => cuts.every((cut) => found.to <= cut.from || cut.to <= found.from))
    // Un `[[…]]` che tocca il codice è testo, come quando si disegna.
    .filter((found) => codes.every((code) => found.to <= code.from || code.to <= found.from))
    .concat(cuts.map((cut) => ({ ...cut, text: "" })))
    .sort((a, b) => a.from - b.from);
  const pieces: { at: number; text: string }[] = links.map((found) => ({ at: found.from, text: found.text }));
  const inLink = (at: number) => links.some((found) => found.from <= at && at < found.to);
  const plain = (from: number, to: number) => {
    let start = from;
    for (const found of links) {
      if (found.to <= start || found.from >= to) continue;
      if (found.from > start) pieces.push({ at: start, text: slice(start, found.from) });
      start = Math.max(start, found.to);
    }
    if (start < to) pieces.push({ at: start, text: slice(start, to) });
  };
  const walk = (node: SyntaxNode) => {
    let pos = node.from;
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.from > pos) plain(pos, child.from);
      pos = Math.max(pos, child.to);
      if (HIDDEN_INLINE[child.name]) continue;
      if (child.name === "InlineCode") {
        const marks = child.getChildren("CodeMark");
        let value = slice(marks[0]?.to ?? child.from, marks[marks.length - 1]?.from ?? child.to).replace(/\n/g, " ");
        if (value.startsWith(" ") && value.endsWith(" ") && /[^ ]/.test(value)) value = value.slice(1, -1);
        if (!inLink(child.from)) pieces.push({ at: child.from, text: value });
      } else if (child.name === "Escape") {
        if (!inLink(child.from)) pieces.push({ at: child.from, text: slice(child.from + 1, child.to) });
      } else if (child.name === "Entity") {
        if (!inLink(child.from)) pieces.push({ at: child.from, text: decodeEntities(slice(child.from, child.to)) });
      } else if (child.name === "Link" && /^\[\^[^\]\r\n]+\]$/.test(slice(child.from, child.to))) {
        // Il richiamo di una nota non è testo.
      } else {
        walk(child);
      }
    }
    if (pos < node.to) plain(pos, node.to);
  };
  walk(container);
  return pieces.sort((a, b) => a.at - b.at).map((piece) => piece.text).join("").trim();
}

/// I segni e i messaggi dei commenti sotto `container`, per `visibleText`: un
/// titolo o un testo alternativo non li dicono, come nel modello. Con `hide`
/// anche i `%%…%%`.
function visibleCommentCuts(slice: (from: number, to: number) => string, container: SyntaxNode, hide: boolean): Range[] {
  const own = slice(container.from, container.to);
  hide &&= mayHide(own);
  if (!hide && !mayHaveComments(own)) return [];
  const cuts: Range[] = [];
  const visit = (node: SyntaxNode) => {
    if (MATH_CONTAINERS[node.name]) {
      const text = slice(node.from, node.to);
      const formulas = containerMath(text, node).formulas;
      const natives = nativeInlines(node, node.from, node.to, (link) => writtenLink(slice, link), formulas);
      for (const thread of containerComments(text, node, natives, formulas)) cuts.push(...threadCuts(thread));
      if (hide) cuts.push(...containerHidden(text, node, natives, formulas));
      return;
    }
    for (let child = node.firstChild; child; child = child.nextSibling) visit(child);
  };
  // Un testo alternativo il modello lo porta come stringa.
  const labels = (node: SyntaxNode) => {
    if (node.name === "Image") {
      const marks = node.getChildren("LinkMark");
      const from = marks[0]?.to ?? node.from;
      const to = marks.find((mark) => slice(mark.from, mark.from + 1) === "]")?.from ?? node.to;
      cuts.push(...hiddenInString(slice(from, to), from));
    } else for (let child = node.firstChild; child; child = child.nextSibling) labels(child);
  };
  if (hide) labels(container);
  let up: SyntaxNode | null = container;
  while (up && !MATH_CONTAINERS[up.name]) up = up.parent;
  visit(up ?? container);
  return cuts.filter((cut) => container.from <= cut.from && cut.to <= container.to);
}

/// I richiami di nota sotto `top` che chi legge vede: uno dentro un commento non
/// richiama niente, e la sua definizione resta nella sorgente.
export function shownCalls<T extends { readonly at: number }>(source: string, top: SyntaxNode, calls: readonly T[], forms?: readonly SyntaxForm[]): readonly T[] {
  if (calls.length === 0 || !commentsDeclared(forms)) return calls;
  const hidden = rangeIndex(visibleCommentCuts((from, to) => source.slice(from, to), top, true));
  return calls.filter((call) => hidden(top.from + call.at, top.from + call.at + 1).length === 0);
}

/// Dove porta un link o un'immagine: la destinazione scritta o quella della
/// sua definizione. Senza nessuna delle due `[x]` è testo, anche per comrak.
/// `[x]()` ha una destinazione, vuota: Lezer non le dà un nodo `URL`, ma la
/// `(` dopo l'etichetta dice che il link è inline, e una definizione omonima
/// non lo riguarda (D22).
function linkTarget(
  context: MarkdownRenderContext,
  node: SyntaxNode,
): { labelFrom: number; labelTo: number; href: string; caption: string | undefined } | null {
  const source = context.source;
  const marks = node.getChildren("LinkMark");
  const opener = marks[0];
  const closer = marks.find((mark) => source[mark.from] === "]");
  if (!opener || !closer) return null;
  const label = source.slice(opener.to, closer.from);
  const url = node.getChild("URL");
  const title = node.getChild("LinkTitle");
  const reference = node.getChild("LinkLabel");
  const inline = marks.some((mark) => mark.from > closer.from && source[mark.from] === "(");
  const definition = inline ? undefined : context.references.get(normalizeLabel(reference
    ? source.slice(reference.from + 1, reference.to - 1) || label : label));
  const href = inline
    ? url ? decodeDestination(source.slice(url.from, url.to)) : ""
    : definition?.href;
  if (href === undefined) return null;
  const written = title ? source.slice(title.from + 1, title.to - 1) : definition?.title;
  const caption = written === undefined ? undefined : shownText(written, context.forms);
  return { labelFrom: opener.to, labelTo: closer.from, href, caption };
}

/// Il nodo nativo di un link della Lettura: un rimando a una nota sempre, un
/// link o un'immagine se portano da qualche parte.
function linkNative(context: MarkdownRenderContext, node: SyntaxNode): NativeInline | null {
  if (node.name === "Link" && FOOTNOTE_REFERENCE.test(context.source.slice(node.from, node.to))) {
    return { from: node.from, to: node.to };
  }
  const target = linkTarget(context, node);
  if (!target) return null;
  if (node.name === "Image") return { from: node.from, to: node.to };
  return { from: node.from, to: node.to, content: { from: target.labelFrom, to: target.labelTo } };
}

function renderNode(context: MarkdownRenderContext, node: SyntaxNode): string {
  const source = context.source;
  const raw = source.slice(node.from, node.to);
  const attrs = sourceAttributes(node.from, node.to);
  const tag = INLINE_TAGS[node.name];
  if (node.name === "QuoteMark") return "";
  if (tag) {
    let first: SyntaxNode | null = null, last: SyntaxNode | null = null;
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (INLINE_MARKS[child.name]) {
        first ??= child;
        last = child;
      }
    }
    return `<${tag}${attrs}>${renderInline(context, first?.to ?? node.from, last?.from ?? node.to, node)}</${tag}>`;
  }
  if (node.name === "InlineCode") {
    const marks = node.getChildren("CodeMark");
    let from = marks[0]?.to ?? node.from;
    let to = marks[marks.length - 1]?.from ?? node.to;
    let value = source.slice(from, to).replace(/\n/g, " ");
    // Si toglie uno spazio ASCII per lato se il contenuto non è fatto solo di
    // spazi ASCII: un NBSP è contenuto, non spazio (D19).
    if (value.startsWith(" ") && value.endsWith(" ") && /[^ ]/.test(value)) {
      from++;
      to--;
      value = value.slice(1, -1);
    }
    return `<code${sourceAttributes(from, to)}>${escapeHtml(value)}</code>`;
  }
  if (node.name === "HTMLTag") {
    const tag = inlineTag(raw);
    if (tag === "br") return "<br>";
    if (tag && pairedTag(source, node, tag.name, tag.closing)) {
      return `<${tag.closing ? "/" : ""}${tag.name}${tag.classes ? ` class="${tag.classes}"` : ""}>`;
    }
  }
  if (node.name === "Escape") return text(context, node.from + 1, node.to);
  if (node.name === "Entity") return `<span${attrs}>${raw}</span>`;
  if (node.name === "HardBreak") return `<br${attrs}>`;
  if (node.name === "Autolink") {
    const label = raw.startsWith("<") ? raw.slice(1, -1) : raw;
    const href = label.includes("@") && !/^[a-z][\w+.-]*:/i.test(label) ? `mailto:${label}` : label;
    return `<a href="${attribute(href)}"${attrs}>${escapeHtml(label)}</a>`;
  }
  if (node.name === "Link" || node.name === "Image") {
    const noteLabel = /^\[\^([^\]]+)\]$/.exec(raw);
    if (noteLabel && node.name === "Link") {
      const note = context.footnotes.get(normalizeLabel(noteLabel[1]!));
      const occurrence = note?.references.get(node.from);
      if (note && occurrence !== undefined) {
        return `<sup${attrs}><a class="footnote-ref" id="fnref-${note.number}-${occurrence}" href="#fn-${note.number}" data-md-anchor="fn-${note.number}">${note.number}</a></sup>`;
      }
    }
    const target = linkTarget(context, node);
    if (!target) return text(context, node.from, node.to);
    const { labelFrom, labelTo, href, caption } = target;
    const titleAttr = caption === undefined ? "" : ` title="${attribute(caption)}"`;
    if (node.name === "Image") return imageHtml(visibleText(source, node, commentsDeclared(context.forms)), href, caption, attrs);
    const internal = href !== "" && !href.startsWith("#") && !/^[a-z][\w+.-]*:/i.test(href);
    const anchor = href.startsWith("#") ? ` data-md-anchor="${attribute(href.slice(1))}"` : "";
    return `<a href="${attribute(href)}"${internal ? ` class="internal-path" data-path="${attribute(href)}"` : ""}${anchor}${titleAttr}${attrs}>${renderInline(context, labelFrom, labelTo, node)}</a>`;
  }
  if (LITERAL_NODES[node.name]) return text(context, node.from, node.to);
  return renderInline(context, node.from, node.to, node);
}

/** One source-mapped renderer for both block widgets and the reading surface. */
export function renderInline(context: MarkdownRenderContext, from: number, to: number, node?: SyntaxNode, plain = false): string {
  if (from >= to) return "";
  const root = node ?? markdownGrammar.parser.parse(context.source).topNode;
  const pieces: Piece[] = [];
  const formulas = formulasAround(context, root, from, to);
  const protectedRanges: Array<{ from: number; to: number }> = [];
  function protect(current: SyntaxNode): void {
    if (current.to <= from || current.from >= to) return;
    if (LITERAL_NODES[current.name] || current.name === "URL" || current.name === "LinkTitle") {
      protectedRanges.push(current);
      return;
    }
    for (let child = current.firstChild; child; child = child.nextSibling) protect(child);
  }
  // Lezer non conosce le formule: un suo nodo che ne tocca una senza
  // contenerla (`*a $b* c$`) non è un'enfasi per il provider, e se ne leggono
  // i figli.
  function collectPieces(current: SyntaxNode): void {
    for (let child = current.firstChild; child; child = child.nextSibling) {
      if (child.to <= from || child.from >= to) continue;
      if (child.from >= from && child.to <= to && child.to > child.from && !crossesFormula(formulas, child)) {
        const captured = child;
        pieces.push({ from: child.from, to: child.to, html: () => renderNode(context, captured) });
      } else {
        collectPieces(child);
      }
    }
  }
  collectPieces(root);
  protect(root);
  for (const { from: start, to: end, tex } of formulas) {
    pieces.push({
      from: start,
      to: end,
      html: () => `<span class="math-inline" data-tex="${escapeHtml(tex)}"${sourceAttributes(start, end)}>${escapeHtml(tex)}</span>`,
    });
  }
  const inFormula = (at: number) => formulas.some((formula) => formula.from <= at && at < formula.to);
  // I `%%…%%` li dà `commentsAround`, anche a cavallo di un inline.
  const delimiters = inlineDelimiters(context.forms).filter((delimiter) => delimiter.name !== COMMENTS_SYNTAX);
  // Gli inline che il modello del provider ha come nodi: una nota in riga non
  // li attraversa, e un evidenziato o un commento sta tutto in un testo fra due
  // di loro.
  const natives = plain ? [] : [...nativeInlines(root, from, to, (link) => linkNative(context, link), formulas), ...formulas];
  const cuts = nativeCuts(natives);
  // I commenti (`comments/syntax.ts`): il passo si legge col fondo del
  // commento, i segni e i messaggi non ci sono. Sono tagli per le regole che
  // vengono dopo, e dentro un messaggio nessun wikilink o tag.
  const { threads, hidden } = plain ? { threads: [], hidden: [] } : commentsAround(context, root, from, to);
  const hiddenAt = rangeIndex(hidden);
  for (const range of hidden) {
    cuts.push(range);
    protectedRanges.push(range);
    pieces.push({ ...range, priority: 6, hides: true, html: () => "" });
  }
  for (const thread of threads) {
    cuts.push(...threadCuts(thread));
    // Un `%%…%%` che ne prende un capo lo spezza: i messaggi non sono comunque
    // testo della nota.
    if (hiddenAt(thread.from, thread.to).length > 0) {
      for (const cut of threadCuts(thread)) pieces.push({ ...cut, html: () => "" });
    }
    protectedRanges.push(...thread.messages);
    const passage = thread.passage;
    pieces.push({
      from: thread.from,
      to: thread.to,
      priority: 5,
      html: () => passage
        ? `<mark class="comment-range"${sourceAttributes(passage.contentFrom, passage.contentTo)}>${renderInline(context, passage.contentFrom, passage.contentTo, root)}</mark>`
        : "",
    });
  }
  // Il contenuto di un evidenziato (`plain`) è per il provider il testo di un
  // nodo suo, dove nessun'altra regola entra.
  // Una nota in riga si cerca nel contenitore intero, non riga per riga: può
  // aprire su una riga e chiudere sulla seguente, come per comrak (D27).
  const notes: InlineFootnote[] = [];
  if (!plain) {
    const around = rangeIndex(natives);
    for (const note of scanInlineFootnotes(context.source.slice(from, to))) {
      const start = from + note.from, end = from + note.to;
      if (!footnoteStands({ from: start, to: end }, around(start, end))) continue;
      notes.push({ from: start, to: end, contentFrom: from + note.contentFrom, contentTo: from + note.contentTo });
      pieces.push({
        from: start,
        to: end,
        priority: 3,
        // Una nota fatta di solo commento non dice niente.
        html: () => hiddenAt(start, end).some((range) => range.from <= start + 2 && end - 1 <= range.to) ? "" : `<sup class="footnote-inline"${sourceAttributes(start, end)}>${renderInline(context, from + note.contentFrom, from + note.contentTo, root)}</sup>`,
      });
    }
  }
  const protectedAt = rangeIndex(protectedRanges);
  const free = (start: number, end: number) => protectedAt(start, end).length === 0;
  // Un commento tutto dentro un wikilink è della sua etichetta: il link resta.
  const comments = new Set<Range>(hidden);
  const linkStands = (start: number, end: number) => protectedAt(start, end)
    .every((range) => start < range.from && range.to < end && comments.has(range));
  const cutsAt = rangeIndex<Range>([...cuts, ...notes]);
  let lineFrom = plain ? to : from;
  while (lineFrom < to) {
    const newline = context.source.indexOf("\n", lineFrom);
    const lineTo = newline < 0 ? to : Math.min(to, newline);
    const row = context.source.slice(lineFrom, lineTo);
    const base = lineFrom;
    const rowCuts = cutsAt(lineFrom, lineTo)
      .map((cut) => ({ from: Math.max(0, cut.from - base), to: Math.min(row.length, cut.to - base) }));
    const wikiRanges: Array<{ from: number; to: number }> = [];
    for (const link of wikilink(row)) {
      const start = base + link.from, end = base + link.to;
      if (!linkStands(start, end) || inFormula(start)) continue;
      // Anche un wikilink che non nomina niente è un nodo del provider.
      rowCuts.push(link);
      if (!link.page && !link.heading && !link.block) continue;
      wikiRanges.push({ from: start, to: end });
      pieces.push({ from: start, to: end, priority: 1, html: () => {
        if (link.embed) return embedHtml(link, sourceAttributes(start, end), commentsDeclared(context.forms));
        const label = link.alias ?? link.target;
        const shown = mayHide(label) ? shownText(label, context.forms).trim() : label;
        const data = ` data-wikilink-page="${escapeHtml(link.page)}"`
          + (link.heading ? ` data-wikilink-heading="${escapeHtml(link.heading)}"` : "")
          + (link.block ? ` data-wikilink-block="${escapeHtml(link.block)}"` : "");
        let labelFrom = link.alias !== null ? row.indexOf("|", link.innerFrom) + 1 : link.innerFrom;
        if (link.alias !== null) while (labelFrom < link.innerA && /\s/.test(row[labelFrom]!)) labelFrom++;
        const visibleFrom = base + labelFrom;
        return `<a class="wikilink" href="#"${data}${sourceAttributes(start, end)}><span${sourceAttributes(visibleFrom, visibleFrom + label.length)}>${escapeHtml(shown)}</span></a>`;
      }});
    }
    for (const tag of scanTags(row)) {
      const start = base + tag.from, end = base + tag.to;
      if (!free(start, end) || wikiRanges.some((range) => start < range.to && end > range.from)) continue;
      rowCuts.push(tag);
      pieces.push({ from: start, to: end, html: () => `<span class="tag" data-tag="${escapeHtml(tag.name)}"${sourceAttributes(start, end)}>${escapeHtml(context.source.slice(start, end))}</span>` });
    }
    for (const span of textSpans(row, rowCuts, delimiters)) {
      const start = base + span.from, end = base + span.to;
      pieces.push({ from: start, to: end, html: () => `<mark class="inline-highlight"${sourceAttributes(start, end)}>${renderInline(context, base + span.contentFrom, base + span.contentTo, root, true)}</mark>` });
    }
    lineFrom = lineTo + 1;
  }
  pieces.sort((left, right) => left.from - right.from || right.to - left.to || (right.priority ?? 0) - (left.priority ?? 0));
  let position = from;
  let html = "";
  for (const piece of pieces) {
    if (piece.from < position || piece.to > to) {
      // Un commento che comincia dentro ciò che è già reso nasconde il resto.
      if (piece.hides && piece.from < position) position = Math.max(position, piece.to);
      continue;
    }
    html += text(context, position, piece.from) + piece.html();
    position = piece.to;
  }
  return html + text(context, position, to);
}
