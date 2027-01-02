// Il tratto di una nota Markdown che un'àncora nomina: la sezione di un
// titolo (`#Titolo`) o il blocco di un id (`#^id`), letti sul testo di adesso.
//
// È la lettura del client, senza IPC: serve alla superficie su un tratto
// (`range-surface.ts`), che deve ritrovare il suo pezzo a ogni battuta di
// un'altra superficie. Le regole sono quelle del kernel (`section_of` e
// `block_of` in `fub-kernel/src/workspace.rs`, `heading_matches` e
// `canonical_anchor` in `fub-abi/src/model.rs`): la sezione va dal titolo
// fino al prossimo titolo di livello pari o superiore; il blocco è quello che
// porta l'id, in coda alla sua ultima riga o su una riga sua dopo una vuota.
// Il testo è in `\n` (`lineFeeds`): gli offset sono quelli delle operazioni.

/// Un'àncora dentro una nota: il titolo di una sezione o l'id di un blocco.
export type SectionAnchor =
  | { readonly kind: "heading"; readonly heading: string }
  | { readonly kind: "block"; readonly id: string };

/// Un intervallo `[from, to)` di unità UTF-16 del testo in `\n`.
export interface TextSpan {
  readonly from: number;
  readonly to: number;
}

/// Un carattere di un id di blocco, come `valid_anchor` in
/// `fub-abi/src/model.rs`: lettere e cifre di ogni scrittura, `-` e `_`. Lo
/// scrivono con questo tutte le espressioni che cercano un `^id` (flag `u`).
export const ANCHOR_CHAR = "[\\p{Alphabetic}\\p{N}_-]";
/// L'id in coda a una riga di testo, o da solo su una riga rientrata: il
/// gruppo è l'id, il tratto trovato comincia dallo spazio che lo stacca.
export const ID_AT_END = new RegExp(`(?:^|[ \\t])\\^(${ANCHOR_CHAR}+)[ \\t]*$`, "u");
/// Una riga che è soltanto un id, dal primo carattere.
export const LONE_ID_LINE = new RegExp(`^\\^(${ANCHOR_CHAR}+)[ \\t]*$`, "u");

/// Il frontmatter come lo stacca il modello (`split_off_front_matter` di
/// comrak): `---` precise, dopo un BOM facoltativo, con qualunque cosa in
/// mezzo. Ciò che ci sta dentro non ha titoli né id.
const METADATA = /^\uFEFF?---\r?\n[\s\S]*?\n---(?:\r?\n|$)/;

/// Dove finisce il frontmatter del modello, a capo compreso; 0 se non c'è.
export function metadataEnd(text: string): number {
  return METADATA.exec(text)?.[0].length ?? 0;
}

const BLOCK_ID = new RegExp(`^${ANCHOR_CHAR}+$`, "u");
const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
/// Un recinto di apici non ha altri apici sulla riga: con quelli è codice nel testo.
const FENCE = /^ {0,3}(`{3,}(?![^\n]*`)|~{3,})/;
/// Un filetto, che coi segni staccati (`* * *`) somiglia a una voce d'elenco.
const RULE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const LIST_ITEM = /^[ \t]*(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
const TRAILING_ID = new RegExp(`[ \\t]\\^(${ANCHOR_CHAR}+)[ \\t]*$`, "u");
const LONE_ID = new RegExp(`^[ \\t]*\\^(${ANCHOR_CHAR}+)[ \\t]*$`, "u");

/// Legge un'àncora come la scrive un link: `#Titolo`, `#^id`, o le stesse
/// senza il `#`. `null` per un'àncora vuota o un id che non è un id (lettere,
/// cifre, `-` e `_`, come `valid_anchor`).
export function parseSectionAnchor(fragment: string): SectionAnchor | null {
  const bare = fragment.trim().replace(/^#/, "").trim();
  if (bare.startsWith("^")) {
    const id = bare.slice(1).trim();
    return BLOCK_ID.test(id) ? { kind: "block", id } : null;
  }
  return bare === "" ? null : { kind: "heading", heading: bare };
}

/// L'àncora scritta come in un link, con il `#`.
export function formatSectionAnchor(anchor: SectionAnchor): string {
  return anchor.kind === "block" ? `#^${anchor.id}` : `#${anchor.heading}`;
}

interface Line {
  readonly from: number;
  readonly to: number;
  readonly text: string;
  /// Dentro un blocco di codice recintato o nel frontmatter.
  readonly code: boolean;
  /// La prima riga del suo recinto; assente fuori dal codice e nel frontmatter.
  readonly fence?: number;
}

interface Heading {
  /// La prima riga del titolo (per un setext, la prima del suo paragrafo).
  readonly line: number;
  /// L'ultima: per un setext, la sottolineatura.
  readonly last: number;
  readonly level: number;
  readonly text: string;
}

function linesOf(text: string): Line[] {
  const out: Line[] = [];
  let from = 0;
  for (;;) {
    const end = text.indexOf("\n", from);
    const to = end < 0 ? text.length : end;
    out.push({ from, to, text: text.slice(from, to), code: false });
    if (end < 0) break;
    from = end + 1;
  }
  // Il terminatore finale del file non apre una riga: resta fuori da ogni
  // tratto, e scrivere in fondo alla nota non lo tocca.
  if (out.length > 1 && out[out.length - 1]!.from === text.length) out.pop();
  return markCode(out, metadataEnd(text));
}

function markCode(lines: Line[], metadata: number): Line[] {
  const out = [...lines];
  let start = 0;
  for (; start < out.length && out[start]!.from < metadata; start++) out[start] = { ...out[start]!, code: true };
  let fence: string | null = null;
  let opened = 0;
  for (let n = start; n < out.length; n++) {
    const line = out[n]!;
    const opening = FENCE.exec(line.text);
    if (fence !== null) {
      out[n] = { ...line, code: true, fence: opened };
      if (opening && opening[1]![0] === fence[0] && opening[1]!.length >= fence.length && line.text.trim() === opening[1]) {
        fence = null;
      }
    } else if (opening) {
      out[n] = { ...line, code: true, fence: n };
      fence = opening[1]!;
      opened = n;
    }
  }
  return out;
}

function blank(line: Line | undefined): boolean {
  return line === undefined || line.text.trim() === "";
}

function atx(line: Line): { level: number; text: string } | null {
  if (line.code) return null;
  const match = ATX.exec(line.text);
  return match ? { level: match[1]!.length, text: match[2] ?? "" } : null;
}

/// Una riga che può stare in un paragrafo, quindi sopra una sottolineatura
/// setext: non vuota, non un titolo, non codice, non una citazione o una voce.
function paragraphLine(line: Line | undefined): boolean {
  return line !== undefined && !line.code && !blank(line) && atx(line) === null
    && !/^ {0,3}>/.test(line.text) && !listItem(line) && !RULE.test(line.text);
}

function listItem(line: Line): boolean {
  return LIST_ITEM.test(line.text) && !RULE.test(line.text);
}

/// Quante colonne occupa `text` a inizio riga: una tabulazione arriva alla
/// prossima colonna multipla di quattro.
function columns(text: string): number {
  let at = 0;
  for (const c of text) at += c === "\t" ? 4 - (at % 4) : 1;
  return at;
}

/// La colonna del testo di una voce d'elenco.
function itemColumn(line: Line): number {
  return columns(/^\s*(?:[-+*]|\d{1,9}[.)])\s*/.exec(line.text)![0]);
}

function indentOf(line: Line): number {
  return columns(line.text.slice(0, line.text.length - line.text.trimStart().length));
}

/// Il paragrafo che comincia a `first` sta in una voce d'elenco o in una
/// citazione: ne è la riga di seguito, o un paragrafo rientrato sotto la voce.
/// I trattini sotto di lui, fuori dal contenitore, sono un filetto.
function insideContainer(lines: readonly Line[], first: number, floor: number): boolean {
  const above = lines[first - 1];
  if (first - 1 <= floor || !above) return false;
  if (!above.code && (/^ {0,3}>/.test(above.text) || listItem(above))) return true;
  const indent = indentOf(lines[first]!);
  if (indent < 2) return false;
  for (let n = first - 1; n > floor; n--) {
    const line = lines[n]!;
    if (blank(line)) continue;
    if (line.code) {
      // Il codice si salta intero: una riga sua non è una voce.
      if (line.fence === undefined || indentOf(lines[line.fence]!) < indent) return false;
      n = line.fence;
      continue;
    }
    if (listItem(line) && indent >= itemColumn(line)) return true;
    if (indentOf(line) >= indent) continue;
    // Una riga meno rientrata chiude l'elenco che ci fosse sopra, se non è il
    // seguito della riga prima.
    const before = n - 1 > floor ? lines[n - 1]! : undefined;
    if (!paragraphLine(line) || before === undefined || !(paragraphLine(before) || !before.code && listItem(before))) return false;
  }
  return false;
}

function headingsOf(lines: readonly Line[]): Heading[] {
  const out: Heading[] = [];
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n]!;
    const hash = atx(line);
    if (hash) {
      out.push({ line: n, last: n, level: hash.level, text: hash.text });
      continue;
    }
    // Una riga che ha già chiuso un titolo non fa parte di quello dopo.
    const closed = out[out.length - 1]?.last ?? -1;
    if (line.code || n - 1 <= closed || !SETEXT.test(line.text) || !paragraphLine(lines[n - 1])) continue;
    let first = n - 1;
    while (first - 1 > closed && paragraphLine(lines[first - 1])) first--;
    if (insideContainer(lines, first, closed)) continue;
    const text = lines.slice(first, n).map((l) => l.text.trim()).join(" ");
    out.push({ line: first, last: n, level: line.text.trim().startsWith("=") ? 1 : 2, text });
  }
  return out;
}

/// Il testo di un titolo senza i segni più comuni: enfasi, codice, link.
export function plainHeading(text: string): string {
  return text
    .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, "$2")
    .replace(/\[\[([^\]]*)\]\]/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~=]+/g, "")
    .trim();
}

/// `heading_slug` del contratto: minuscolo, lettere e cifre, uno spazio o un
/// trattino diventano un trattino solo, il resto della punteggiatura sparisce.
function headingSlug(text: string): string {
  let slug = "";
  let lastDash = false;
  for (const char of text.normalize("NFC")) {
    if (/[\p{Alphabetic}\p{N}]/u.test(char)) {
      slug += char.toLowerCase();
      lastDash = false;
    } else if ((/\s/u.test(char) || char === "-" || char === "_") && !lastDash && slug !== "") {
      slug += "-";
      lastDash = true;
    }
  }
  return slug.replace(/-+$/, "");
}

/// `resolution_key` del contratto: trim, NFC, minuscolo.
function resolutionKey(text: string): string {
  return text.trim().normalize("NFC").toLowerCase();
}

/// Gli slug di tutti i titoli, coi doppioni numerati come `HeadingSlugs`.
function slugsOf(headings: readonly Heading[]): string[] {
  const taken = new Set<string>();
  return headings.map((heading) => {
    const base = headingSlug(plainHeading(heading.text));
    if (!taken.has(base)) {
      taken.add(base);
      return base;
    }
    for (let n = 1; ; n++) {
      const candidate = base === "" ? String(n) : `${base}-${n}`;
      if (!taken.has(candidate)) {
        taken.add(candidate);
        return candidate;
      }
    }
  });
}

function sections(lines: readonly Line[], wanted: string): TextSpan[] {
  const headings = headingsOf(lines);
  const slugs = slugsOf(headings);
  const slug = headingSlug(wanted);
  const key = resolutionKey(wanted);
  const out: TextSpan[] = [];
  headings.forEach((heading, index) => {
    if (slugs[index] !== slug && resolutionKey(plainHeading(heading.text)) !== key && resolutionKey(heading.text) !== key) return;
    const next = headings.slice(index + 1).find((h) => h.level <= heading.level);
    let last = next === undefined ? lines.length - 1 : next.line - 1;
    // Le righe vuote prima del titolo dopo separano le sezioni: restano fuori,
    // e ciò che si scrive in fondo al tratto non si attacca al titolo dopo.
    while (last > heading.line && blank(lines[last])) last--;
    out.push({ from: lines[heading.line]!.from, to: lines[Math.max(last, heading.line)]!.to });
  });
  return out;
}

/// La prima riga del blocco che finisce alla riga `last`: si risale finché le
/// righe sono piene, senza passare un titolo. Con `whole` è il blocco che chiude
/// un elenco, una citazione o una tabella sopra un id su una riga sua; senza, ci
/// si ferma all'inizio di una voce d'elenco. Un titolo o un recinto è intero.
function blockStart(lines: readonly Line[], headings: ReadonlyMap<number, Heading>, last: number, whole: boolean): number {
  const heading = headings.get(last);
  if (heading) return heading.line;
  const fence = lines[last]!.fence;
  if (fence !== undefined) return fence;
  let first = last;
  while (
    first > 0 &&
    (whole || !LIST_ITEM.test(lines[first]!.text)) &&
    !blank(lines[first - 1]) &&
    !lines[first - 1]!.code &&
    !headings.has(first - 1)
  ) {
    first--;
  }
  return first;
}

/// L'ultima riga di ciò che sta sotto la voce d'elenco che comincia a `first`,
/// partendo dalla riga `last` che porta il suo id: le voci figlie, i paragrafi e
/// il codice rientrati. La resa di `#^id` mostra la voce con loro (`blocks_at`
/// del kernel), e l'editor deve scrivere ciò che si vedeva. Fuori da una voce
/// resta `last`.
function itemEnd(lines: readonly Line[], first: number, last: number): number {
  if (!listItem(lines[first]!)) return last;
  const column = itemColumn(lines[first]!);
  for (let n = last + 1; n < lines.length; n++) {
    const line = lines[n]!;
    if (blank(line)) continue;
    if (indentOf(line.fence === undefined ? line : lines[line.fence]!) < column) break;
    last = n;
  }
  return last;
}

function blocks(lines: readonly Line[], wanted: string): TextSpan[] {
  const key = resolutionKey(wanted);
  const out: TextSpan[] = [];
  // I titoli, per la loro ultima riga.
  const headings = new Map(headingsOf(lines).map((heading) => [heading.last, heading]));
  lines.forEach((line, n) => {
    if (line.code) return;
    const lone = LONE_ID.exec(line.text);
    if (lone) {
      if (resolutionKey(lone[1]!) !== key) return;
      let last = n - 1;
      while (last >= 0 && blank(lines[last])) last--;
      // In cima alla nota o sotto il frontmatter non c'è un blocco a cui
      // appartenere: l'id sta da solo.
      const alone = last < 0 || (lines[last]!.code && lines[last]!.fence === undefined);
      const first = alone ? n : blockStart(lines, headings, last, last < n - 1);
      out.push({ from: lines[first]!.from, to: line.to });
      return;
    }
    const tail = TRAILING_ID.exec(line.text);
    if (!tail || resolutionKey(tail[1]!) !== key) return;
    // In un titolo sottolineato l'id sta sopra la sottolineatura, che è sua.
    const last = (headings.get(n + 1)?.line ?? n + 1) <= n ? n + 1 : n;
    const first = blockStart(lines, headings, last, false);
    out.push({ from: lines[first]!.from, to: lines[itemEnd(lines, first, last)]!.to });
  });
  return out;
}

/// Il tratto che l'àncora nomina nel testo `text` (in `\n`), o `null` se non
/// c'è più. Fra più tratti con la stessa àncora vince quello che comincia più
/// vicino a `near`; senza `near`, il primo, come il kernel.
export function resolveSectionAnchor(text: string, anchor: SectionAnchor, near?: number): TextSpan | null {
  const lines = linesOf(text);
  const found = anchor.kind === "heading" ? sections(lines, anchor.heading) : blocks(lines, anchor.id);
  if (found.length === 0) return null;
  if (near === undefined) return found[0]!;
  let best = found[0]!;
  for (const span of found) {
    if (Math.abs(span.from - near) < Math.abs(best.from - near)) best = span;
  }
  return best;
}
