// La proiezione modificabile dei documenti di videoscrittura, versioni da 1 a 4:
// il testo che il buffer della sessione porta per uno di quei documenti.
//
// La forma la possiede `fub-format-rich` (`crates/fub-format-rich/src/projection.rs`):
// qui c'è il suo specchio, senza ProseMirror, perché leggerla e riscriverla
// sono regole pure, provate da sole. Tre cose valgono per chi la modifica:
//
// - `k` (e `sect`) sono **opachi**: si portano com'erano, mai si fabbricano.
//   Il ritorno al documento li decodifica; uno che il documento non conosce
//   rompe il salvataggio, quindi la superficie non ne inventa;
// - `m` è l'enfasi **risolta**: cambiarla chiede al documento formattazione
//   diretta, non toccarla lascia il tratto com'era;
// - `f` di un tratto è l'aspetto **risolto** dove differisce da quello del
//   paragrafo: come `m`, cambiarlo chiede formattazione diretta;
// - `align` di un paragrafo è risolto, `p` è la disposizione risolta dove
//   differisce da quella dello stile, `s` lo stile di un paragrafo di corpo:
//   anche questi, cambiati, chiedono formattazione diretta o un altro stile;
// - `f` di un paragrafo e del documento, gli stili proposti, `label`, `w` e
//   `h` sono suggerimenti di resa che il ritorno ignora.
//
// La scrittura segue l'ordine e le omissioni di serde (campi assenti quando
// vuoti), così un blocco non toccato si riscrive com'era arrivato. Scrive
// solo testo Unicode valido: un surrogato rimasto solo diventa U+FFFD
// (vedi [`wellFormed`]), perché serde non leggerebbe la proiezione.
//
// La versione 2 dichiara lo schema dei dati opachi (`opaque_schema`), la 1
// (le bozze di prima) no. La 3 aggiunge i segni di ciò che il formato non
// riscriverebbe senza perdite: `locked` su un blocco del corpo, `body_only`
// sul documento. La shell ricopia versione e schema come li ha ricevuti e non
// li cambia mai: non può dichiarare uno schema per dati opachi scritti con un
// altro. Quale schema si legga lo decide il formato. La 4 aggiunge
// l'inchiostro e i disegni: gli oggetti `ink` e `drawing`, con i tratti
// (`ink`), l'SVG (`svg`) e il posto fuori dal testo (`float`).

export const PROJECTION_FORMAT = "fub-rich";

/// Un surrogato rimasto senza la sua metà: alto senza il basso dopo, o basso
/// senza l'alto prima.
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/// `text` con ogni surrogato rimasto solo sostituito da U+FFFD, il carattere
/// che sta per «qui c'era un carattere che non si legge».
///
/// Una stringa JavaScript può tenere mezza coppia surrogata (per esempio dopo
/// Invio con il cursore messo per programma fra le due metà di un'emoji);
/// `JSON.stringify` la scrive come `\ud83d` da solo, che serde rifiuta come
/// JSON malformato, e il salvataggio del documento falliva per intero (#492).
/// Il resto del testo resta com'è; un carattere così non si può scrivere in
/// nessun file.
export function wellFormed(text: string): string {
  LONE_SURROGATE.lastIndex = 0;
  return LONE_SURROGATE.test(text) ? text.replace(LONE_SURROGATE, "\ufffd") : text;
}

/// Una stringa in JSON come la scrive serde: sempre Unicode valido.
function jsonString(text: string): string {
  return JSON.stringify(wellFormed(text));
}

/// Le versioni che la shell legge, ciascuna con le sue chiavi.
export const PROJECTION_VERSIONS = [1, 2, 3, 4] as const;
export type ProjectionVersion = (typeof PROJECTION_VERSIONS)[number];

export type ReadOnlyReason = "revisions" | "track_changes" | "protected" | "projection" | "codec" | "import";
export const READ_ONLY_REASONS: readonly ReadOnlyReason[] = [
  "revisions",
  "track_changes",
  "protected",
  "projection",
  "codec",
  "import",
];

/// Che cosa manca a un documento in sola lettura, quando ha un posto: una
/// revisione di formato, le revisioni di una specie di parte, un blocco che
/// non torna identico, o qualcosa fuori dal corpo.
export type MissingWhat = "format" | "header" | "footer" | "note" | "comment" | "text_box" | "changed" | "outside";
export const MISSING_WHATS: readonly MissingWhat[] = ["format", "header", "footer", "note", "comment", "text_box", "changed", "outside"];

/// Una voce di «Che cosa manca?»: `block` è l'indice del blocco del corpo in
/// cui sta, quando sta in un blocco.
export interface Missing {
  readonly what: MissingWhat;
  readonly block?: number;
}

export type Role =
  | { readonly kind: "body" }
  | { readonly kind: "heading"; readonly level: number }
  | { readonly kind: "list"; readonly ordered: boolean; readonly level: number }
  | { readonly kind: "quote" };

export type Align = "left" | "center" | "right" | "justify";

/// L'enfasi, nell'ordine canonico della proiezione.
export const MARKS = ["b", "i", "u", "s", "h", "sup", "sub", "caps", "small_caps"] as const;
export type Mark = (typeof MARKS)[number];

/// L'aspetto di un carattere che non è un'enfasi: in un tratto ogni campo c'è
/// soltanto dove differisce da quello del paragrafo.
export interface Look {
  readonly font?: string;
  /// Punti.
  readonly size?: number;
  /// `#rrggbb` minuscolo, o `auto`.
  readonly color?: string;
  /// Il colore dell'evidenziatore quando non è il giallo.
  readonly hl?: string;
}

/// L'interlinea: un multiplo della riga singola, o almeno o esattamente tanti
/// punti.
export type Line =
  | { readonly multiple: number }
  | { readonly at_least: number }
  | { readonly exactly: number };

/// Rientri, spaziature e interlinea dove differiscono da quelli dello stile.
/// Punti; `first` è la prima riga rispetto al rientro sinistro, negativa se
/// sporge.
export interface Layout {
  readonly left?: number;
  readonly right?: number;
  readonly first?: number;
  readonly before?: number;
  readonly after?: number;
  readonly line?: Line;
}

export const LAYOUT_LENGTHS = ["left", "right", "first", "before", "after"] as const;
export type LayoutLength = (typeof LAYOUT_LENGTHS)[number];

/// Uno stile di paragrafo da proporre oltre ai ruoli.
export interface ParaStyle {
  readonly id: string;
  readonly name: string;
  readonly f?: Look;
  /// L'allineamento che dà al paragrafo; assente, a sinistra.
  readonly align?: Align;
}

/// Il giallo che un tratto evidenziato senza `hl` porta.
export const HIGHLIGHT_DEFAULT = "#ffff00";
export const COLOR_AUTO = "auto";

export const ATOM_KINDS = [
  "image",
  "graphic",
  "shape",
  "text_box",
  "group",
  "field",
  "note",
  "equation",
  "ruby",
  "opaque",
  "marker",
  "ink",
  "drawing",
] as const;
export type AtomKind = (typeof ATOM_KINDS)[number];

/// Un tratto d'inchiostro: colore `#rrggbb`, spessore in punti, i punti
/// `x, y` uno dopo l'altro e, se la penna la dà, la pressione di ognuno da 0
/// a 1. `hl`: un evidenziatore.
export interface InkLine {
  readonly color: string;
  readonly width: number;
  readonly hl?: boolean;
  readonly xy: readonly number[];
  readonly p?: readonly number[];
  /// La penna di Fub (`ink/pens.ts`), assente per quella di serie.
  readonly pen?: string;
}

/// I tratti di un inchiostro, in punti dall'angolo in alto a sinistra
/// dell'oggetto.
export interface InkShape {
  readonly strokes: readonly InkLine[];
}

export const PLACE_WRAPS = ["square", "front", "behind"] as const;
export type PlaceWrap = (typeof PLACE_WRAPS)[number];

/// Dove sta un oggetto fuori dal testo: come il testo gli gira attorno, e a
/// che distanza in punti dal margine sinistro della colonna e dall'inizio del
/// paragrafo in cui è ancorato.
export interface Place {
  readonly wrap: PlaceWrap;
  readonly x: number;
  readonly y: number;
}

/// Una revisione tracciata: chi l'ha fatta e quando. Due con gli stessi campi
/// sono la stessa revisione. `mv` è il nome dello spostamento di cui è un capo;
/// `utc` lo stesso istante di `at` in UTC, quando il file lo dà.
export interface Rev {
  readonly by?: string;
  readonly at?: string;
  readonly mv?: string;
  readonly utc?: string;
}

/// Inserito (`ins`) o eliminato (`del`) con le revisioni tracciate.
export interface Tracked {
  readonly ins?: Rev;
  readonly del?: Rev;
}

export interface TextInline extends Tracked {
  readonly t: "text";
  readonly x: string;
  readonly k?: string;
  readonly m?: readonly Mark[];
  readonly href?: string;
  readonly f?: Look;
}

/// Il segno di inizio (o di fine, `end`) dell'intervallo di un commento.
export interface Anchor {
  readonly id: number;
  readonly end?: boolean;
}

/// Un oggetto. Senza `k` è nuovo: un'immagine con i suoi byte (`data`, base64)
/// e la sua misura in punti, una nota con il suo testo (`note`), di chiusura
/// se `end`, o il segno di un commento (`marker` con `comment`). Il formato lo
/// scrive alla sua maniera. In un oggetto tenuto `comment` è un suggerimento;
/// in una nota tenuta `note` ed `end` si leggono soltanto, e in un'immagine
/// tenuta `data` si vede soltanto: il file la porta in PNG, JPEG o GIF.
/// Un inchiostro nuovo porta i suoi tratti (`ink`) e un disegno nuovo il suo
/// SVG (`svg`), entrambi con il PNG di ripiego in `data`; in uno tenuto si
/// leggono, e cambiarli vuol dire sostituirlo con uno nuovo. `float`, assente
/// in linea, sposta anche un oggetto tenuto.
export interface AtomInline extends Tracked {
  readonly t: "atom";
  readonly k?: string;
  readonly kind: AtomKind;
  readonly label?: string;
  readonly w?: number;
  readonly h?: number;
  readonly data?: string;
  readonly note?: string;
  readonly end?: boolean;
  /// Un sommario nuovo (`field`) dei titoli fino a quel livello.
  readonly toc?: number;
  readonly comment?: Anchor;
  readonly ink?: InkShape;
  readonly svg?: string;
  readonly float?: Place;
}

export type Inline = TextInline | AtomInline;

export interface Para {
  readonly t: "para";
  readonly role: Role;
  /// Il formato non riscriverebbe il blocco senza perdite: si mostra e non si
  /// cambia (versione 3). Lo porta soltanto un blocco del corpo.
  readonly locked?: boolean;
  readonly align?: Align;
  readonly k?: string;
  readonly sect?: string;
  /// La pagina della sezione che il paragrafo chiude.
  readonly page?: Page;
  /// L'intestazione e il piè di pagina della sezione che il paragrafo chiude.
  readonly header?: RunningText;
  readonly footer?: RunningText;
  readonly p?: Layout;
  /// Lo stile di un paragrafo di corpo, quando non è il predefinito.
  readonly s?: string;
  /// Suggerimento: il carattere e la dimensione del testo che non ne sceglie
  /// altri.
  readonly f?: Look;
  /// Il segno di fine paragrafo inserito o eliminato: accettarlo o rifiutarlo
  /// può unire il paragrafo al seguente.
  readonly ins?: Rev;
  readonly del?: Rev;
  readonly c?: readonly Inline[];
}

/// Tabella, riga e cella nuove non hanno `k`: il formato le scrive con le
/// sue proprietà predefinite.
export interface Cell {
  readonly k?: string;
  /// Le colonne che la cella copre quando sono più di una.
  readonly span?: number;
  readonly blocks: readonly Block[];
}

export interface Row {
  readonly k?: string;
  readonly cells: readonly Cell[];
}

export interface Table {
  readonly t: "table";
  /// Come `Para.locked`.
  readonly locked?: boolean;
  readonly k?: string;
  readonly rows: readonly Row[];
}

export type Block = Para | Table;

/// Un commento. Il testo di uno tenuto (`k`) è un suggerimento: si cambia
/// soltanto `done`, risolto. Uno nuovo è testo semplice, una riga per
/// paragrafo.
export interface CommentView {
  readonly id: number;
  readonly k?: string;
  readonly by?: string;
  readonly at?: string;
  /// Il commento a cui risponde.
  readonly parent?: number;
  readonly done?: boolean;
  readonly text?: string;
}

export interface Projection {
  readonly format: typeof PROJECTION_FORMAT;
  readonly version: ProjectionVersion;
  /// Lo schema dei dati opachi: c'è dalla versione 2, non nella 1.
  readonly opaque_schema?: number;
  readonly readonly?: ReadOnlyReason;
  /// Con `readonly`, dove sta ciò che manca (versione 3). Il ritorno lo
  /// ignora.
  readonly missing?: readonly Missing[];
  /// Il formato non riscriverebbe senza perdite qualcosa fuori dal corpo: si
  /// salvano soltanto i paragrafi e le tabelle del corpo (versione 3).
  readonly body_only?: boolean;
  /// Registra le modifiche: ciò che si scrive diventa una revisione tracciata.
  readonly track?: boolean;
  readonly lang?: string;
  /// Suggerimento: il carattere e la dimensione di un paragrafo senza stile.
  readonly f?: Look;
  readonly styles?: readonly ParaStyle[];
  /// Suggerimento: il carattere e la dimensione che ogni ruolo dà al testo,
  /// come li dà lo stile che il salvataggio gli scrive.
  readonly roles?: RoleLooks;
  /// La pagina dell'ultima sezione, quella che nessun paragrafo chiude.
  readonly page?: Page;
  readonly header?: RunningText;
  readonly footer?: RunningText;
  readonly comments?: readonly CommentView[];
  readonly blocks: readonly Block[];
}

/// L'aspetto del testo dei ruoli che non sono il corpo. `h` va dal livello 1;
/// un livello vuoto (`{}`), o oltre la fine, è uno che il codec non sa dire.
export interface RoleLooks {
  readonly h?: readonly Look[];
  readonly quote?: Look;
  readonly list?: Look;
  readonly align?: RoleAligns;
}

/// L'allineamento che lo stile di ogni ruolo dà al paragrafo, compreso il
/// corpo senza stile; assente (o `null` fra i titoli), a sinistra.
export interface RoleAligns {
  readonly body?: Align;
  readonly h?: readonly (Align | null)[];
  readonly quote?: Align;
  readonly list?: Align;
}

/// La pagina di una sezione, in punti: i lati (già scambiati se è
/// orizzontale), i margini e le colonne (una, se manca).
export interface Page {
  readonly w: number;
  readonly h: number;
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly cols?: number;
  /// Dove comincia la sezione; assente, a pagina nuova.
  readonly start?: SectionStart;
}

/// Dove comincia una sezione, come lo dice in Word la fine della sezione prima.
export type SectionStart = "next_page" | "continuous" | "even_page" | "odd_page" | "next_column";
export const SECTION_STARTS: readonly SectionStart[] = ["next_page", "continuous", "even_page", "odd_page", "next_column"];

const PAGE_LENGTHS = ["w", "h", "top", "bottom", "left", "right"] as const;

/// Un numero che Word calcola: la pagina o il numero delle pagine.
export type PageField = "page" | "pages";
export const PAGE_FIELDS: readonly PageField[] = ["page", "pages"];

/// Un pezzo di riga di un'intestazione: testo o un numero.
export type Piece = string | { readonly field: PageField };

/// L'intestazione o il piè di pagina di una sezione, una riga per
/// paragrafo. Uno `locked` si mostra ma non si cambia.
export interface RunningText {
  readonly lines: readonly (readonly Piece[])[];
  readonly locked?: boolean;
}

export const BODY: Role = { kind: "body" };

/// Perché un testo non è una proiezione che questa superficie sa leggere.
export class ProjectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProjectionError";
  }
}

type Json = Record<string, unknown>;

function record(value: unknown, where: string): Json {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ProjectionError(`${where}: atteso un oggetto`);
  }
  return value as Json;
}

function list(value: unknown, where: string): unknown[] {
  if (!Array.isArray(value)) throw new ProjectionError(`${where}: atteso un elenco`);
  return value;
}

function text(value: unknown, where: string): string {
  if (typeof value !== "string") throw new ProjectionError(`${where}: atteso un testo`);
  return value;
}

function optionalText(value: unknown, where: string): string | undefined {
  return value === undefined ? undefined : text(value, where);
}

function optionalNumber(value: unknown, where: string): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) throw new ProjectionError(`${where}: atteso un numero`);
  return value;
}

/// Nessun campo oltre a quelli noti: la forma è chiusa (`deny_unknown_fields`),
/// e uno sconosciuto vuol dire una versione che qui non si legge.
function closed(object: Json, fields: readonly string[], where: string): void {
  for (const key of Object.keys(object)) {
    if (!fields.includes(key)) throw new ProjectionError(`${where}: campo sconosciuto ${key}`);
  }
}

function level(value: unknown, max: number, where: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 255) {
    throw new ProjectionError(`${where}: livello non valido`);
  }
  return Math.min(value, max);
}

function readRole(value: unknown, where: string): Role {
  const role = record(value, where);
  switch (role.kind) {
    case "body":
      closed(role, ["kind"], where);
      return BODY;
    case "quote":
      closed(role, ["kind"], where);
      return { kind: "quote" };
    case "heading":
      closed(role, ["kind", "level"], where);
      return { kind: "heading", level: Math.max(1, level(role.level, 9, where)) };
    case "list":
      closed(role, ["kind", "ordered", "level"], where);
      if (typeof role.ordered !== "boolean") throw new ProjectionError(`${where}: ordered non valido`);
      return { kind: "list", ordered: role.ordered, level: level(role.level, 8, where) };
    default:
      throw new ProjectionError(`${where}: ruolo sconosciuto`);
  }
}

const COLOR = /^#[0-9a-f]{6}$/;

function readLook(value: unknown, where: string): Look | undefined {
  if (value === undefined) return undefined;
  const look = record(value, where);
  closed(look, ["font", "size", "color", "hl"], where);
  const font = optionalText(look.font, `${where}.font`);
  const size = optionalNumber(look.size, `${where}.size`);
  const color = optionalText(look.color, `${where}.color`);
  const hl = optionalText(look.hl, `${where}.hl`);
  if (color !== undefined && color !== COLOR_AUTO && !COLOR.test(color)) {
    throw new ProjectionError(`${where}: colore non valido`);
  }
  if (hl !== undefined && !COLOR.test(hl)) throw new ProjectionError(`${where}: evidenziatore non valido`);
  return plainLook({ font, size, color, hl });
}

/// L'aspetto senza i campi assenti; `undefined` se non ne resta nessuno.
export function plainLook(look: Look): Look | undefined {
  const out: { font?: string; size?: number; color?: string; hl?: string } = {};
  if (look.font !== undefined) out.font = look.font;
  if (look.size !== undefined) out.size = look.size;
  if (look.color !== undefined) out.color = look.color;
  if (look.hl !== undefined) out.hl = look.hl;
  return Object.keys(out).length > 0 ? out : undefined;
}

function readLine(value: unknown, where: string): Line {
  const line = record(value, where);
  const keys = Object.keys(line);
  const kind = keys[0];
  if (keys.length !== 1 || (kind !== "multiple" && kind !== "at_least" && kind !== "exactly")) {
    throw new ProjectionError(`${where}: interlinea sconosciuta`);
  }
  const n = optionalNumber(line[kind], `${where}.${kind}`) ?? 0;
  return { [kind]: n } as Line;
}

function readLayout(value: unknown, where: string): Layout | undefined {
  if (value === undefined) return undefined;
  const layout = record(value, where);
  closed(layout, [...LAYOUT_LENGTHS, "line"], where);
  const out: { -readonly [K in keyof Layout]: Layout[K] } = {};
  for (const key of LAYOUT_LENGTHS) {
    const n = optionalNumber(layout[key], `${where}.${key}`);
    if (n !== undefined) out[key] = n;
  }
  if (layout.line !== undefined) out.line = readLine(layout.line, `${where}.line`);
  return plainLayout(out);
}

/// La disposizione senza i campi assenti; `undefined` se non ne resta nessuno.
export function plainLayout(layout: Layout): Layout | undefined {
  const out: { -readonly [K in keyof Layout]: Layout[K] } = {};
  for (const key of LAYOUT_LENGTHS) if (layout[key] !== undefined) out[key] = layout[key];
  if (layout.line !== undefined) out.line = layout.line;
  return Object.keys(out).length > 0 ? out : undefined;
}

function readRev(value: unknown, where: string): Rev | undefined {
  if (value === undefined) return undefined;
  const rev = record(value, where);
  closed(rev, ["by", "at", "mv", "utc"], where);
  const by = optionalText(rev.by, `${where}.by`);
  const at = optionalText(rev.at, `${where}.at`);
  const mv = optionalText(rev.mv, `${where}.mv`);
  const utc = optionalText(rev.utc, `${where}.utc`);
  // Un campo vuoto è un campo assente, come lo scrive serde.
  return {
    ...(by ? { by } : {}),
    ...(at ? { at } : {}),
    ...(mv !== undefined ? { mv } : {}),
    ...(utc !== undefined ? { utc } : {}),
  };
}

function readTracked(value: Json, where: string): Tracked {
  const ins = readRev(value.ins, `${where}.ins`);
  const del = readRev(value.del, `${where}.del`);
  return { ...(ins ? { ins } : {}), ...(del ? { del } : {}) };
}

function readId(value: unknown, where: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 0xffff_ffff) {
    throw new ProjectionError(`${where}: atteso un id`);
  }
  return value;
}

function readAnchor(value: unknown, where: string): Anchor | undefined {
  if (value === undefined) return undefined;
  const anchor = record(value, where);
  closed(anchor, ["id", "end"], where);
  if (anchor.end !== undefined && typeof anchor.end !== "boolean") {
    throw new ProjectionError(`${where}.end: atteso un sì o un no`);
  }
  return { id: readId(anchor.id, `${where}.id`), ...(anchor.end === true ? { end: true } : {}) };
}

function readComment(value: unknown, where: string): CommentView {
  const comment = record(value, where);
  closed(comment, ["id", "k", "by", "at", "parent", "done", "text"], where);
  if (comment.done !== undefined && typeof comment.done !== "boolean") {
    throw new ProjectionError(`${where}.done: atteso un sì o un no`);
  }
  const k = optionalText(comment.k, `${where}.k`);
  const by = optionalText(comment.by, `${where}.by`);
  const at = optionalText(comment.at, `${where}.at`);
  const text = optionalText(comment.text, `${where}.text`);
  return {
    id: readId(comment.id, `${where}.id`),
    ...(k !== undefined ? { k } : {}),
    ...(by ? { by } : {}),
    ...(at ? { at } : {}),
    ...(comment.parent !== undefined ? { parent: readId(comment.parent, `${where}.parent`) } : {}),
    ...(comment.done === true ? { done: true } : {}),
    ...(text ? { text } : {}),
  };
}

function readStyle(value: unknown, where: string): ParaStyle {
  const style = record(value, where);
  closed(style, ["id", "name", "f", "align"], where);
  const align = readAlign(style.align, `${where}.align`);
  return {
    id: text(style.id, `${where}.id`),
    name: text(style.name, `${where}.name`),
    ...withLook(readLook(style.f, `${where}.f`)),
    ...(align ? { align } : {}),
  };
}

const ALIGNS: readonly Align[] = ["left", "center", "right", "justify"];

function readAlign(value: unknown, where: string): Align | undefined {
  if (value === undefined) return undefined;
  if (!(ALIGNS as readonly unknown[]).includes(value)) throw new ProjectionError(`${where}: allineamento sconosciuto`);
  return value as Align;
}

function readAligns(value: unknown, where: string): RoleAligns {
  const aligns = record(value, where);
  closed(aligns, ["body", "h", "quote", "list"], where);
  const body = readAlign(aligns.body, `${where}.body`);
  const quote = readAlign(aligns.quote, `${where}.quote`);
  const listed = readAlign(aligns.list, `${where}.list`);
  return {
    ...(body ? { body } : {}),
    ...(aligns.h !== undefined ? { h: list(aligns.h, `${where}.h`).map((h, i) => (h === null ? null : readAlign(h, `${where}.h[${i}]`)!)) } : {}),
    ...(quote ? { quote } : {}),
    ...(listed ? { list: listed } : {}),
  };
}

function readMissing(value: unknown, where: string): Missing {
  const missing = record(value, where);
  closed(missing, ["what", "block"], where);
  if (!(MISSING_WHATS as readonly unknown[]).includes(missing.what)) throw new ProjectionError(`${where}.what: sconosciuto`);
  const block = missing.block;
  if (block !== undefined && !(typeof block === "number" && Number.isSafeInteger(block) && block >= 0)) {
    throw new ProjectionError(`${where}.block: atteso un intero`);
  }
  return { what: missing.what as MissingWhat, ...(block !== undefined ? { block } : {}) };
}

function readRoles(value: unknown, where: string): RoleLooks {
  const roles = record(value, where);
  closed(roles, ["h", "quote", "list", "align"], where);
  const quote = readLook(roles.quote, `${where}.quote`);
  const listed = readLook(roles.list, `${where}.list`);
  return {
    ...(roles.h !== undefined ? { h: list(roles.h, `${where}.h`).map((h, i) => readLook(h, `${where}.h[${i}]`) ?? {}) } : {}),
    ...(quote ? { quote } : {}),
    ...(listed ? { list: listed } : {}),
    ...(roles.align !== undefined ? { align: readAligns(roles.align, `${where}.align`) } : {}),
  };
}

function readInline(value: unknown, where: string): Inline {
  const inline = record(value, where);
  if (inline.t === "text") {
    closed(inline, ["t", "x", "k", "m", "href", "f", "ins", "del"], where);
    const marks = inline.m === undefined ? undefined : list(inline.m, `${where}.m`).map((mark) => {
      if (!(MARKS as readonly unknown[]).includes(mark)) throw new ProjectionError(`${where}: enfasi sconosciuta`);
      return mark as Mark;
    });
    return {
      t: "text",
      x: text(inline.x, `${where}.x`),
      ...(inline.k !== undefined ? { k: text(inline.k, `${where}.k`) } : {}),
      ...(marks && marks.length > 0 ? { m: canonicalMarks(marks) } : {}),
      ...(inline.href !== undefined ? { href: text(inline.href, `${where}.href`) } : {}),
      ...withLook(readLook(inline.f, `${where}.f`)),
      ...readTracked(inline, where),
    };
  }
  if (inline.t === "atom") {
    closed(inline, ["t", "k", "kind", "label", "w", "h", "data", "note", "end", "toc", "comment", "ink", "svg", "float", "ins", "del"], where);
    if (!(ATOM_KINDS as readonly unknown[]).includes(inline.kind)) {
      throw new ProjectionError(`${where}: oggetto sconosciuto`);
    }
    const label = optionalText(inline.label, `${where}.label`);
    const w = optionalNumber(inline.w, `${where}.w`);
    const h = optionalNumber(inline.h, `${where}.h`);
    const k = optionalText(inline.k, `${where}.k`);
    const data = optionalText(inline.data, `${where}.data`);
    const note = optionalText(inline.note, `${where}.note`);
    const comment = readAnchor(inline.comment, `${where}.comment`);
    const toc = optionalNumber(inline.toc, `${where}.toc`);
    if (toc !== undefined && (!Number.isInteger(toc) || toc < 1 || toc > 9)) throw new ProjectionError(`${where}.toc: livelli non validi`);
    if (inline.end !== undefined && typeof inline.end !== "boolean") {
      throw new ProjectionError(`${where}.end: atteso un sì o un no`);
    }
    const ink = inline.ink === undefined ? undefined : readInkShape(inline.ink, `${where}.ink`);
    const svg = optionalText(inline.svg, `${where}.svg`);
    const placed = inline.float === undefined ? undefined : readPlace(inline.float, `${where}.float`);
    const bare = note === undefined && inline.end !== true && toc === undefined && comment === undefined;
    // Un oggetto o si tiene (`k`) o è nuovo: un'immagine, una nota, un
    // sommario o il segno di un commento.
    const fresh = toc !== undefined
      ? inline.kind === "field" && comment === undefined && data === undefined && note === undefined && inline.end !== true
      : comment !== undefined
        ? inline.kind === "marker" && data === undefined && note === undefined && inline.end !== true
        : (inline.kind === "image" && data !== undefined && note === undefined && inline.end !== true && ink === undefined && svg === undefined)
          || (inline.kind === "ink" && ink !== undefined && data !== undefined && svg === undefined && bare)
          || (inline.kind === "drawing" && svg !== undefined && data !== undefined && ink === undefined && bare)
          || (inline.kind === "note" && note !== undefined && data === undefined);
    // Una nota tenuta porta, da leggere, il suo testo e se è di chiusura;
    // un'immagine tenuta, da vedere, i suoi byte.
    const kept = toc === undefined
      && (data === undefined || inline.kind === "image" || inline.kind === "ink" || inline.kind === "drawing")
      && (inline.kind === "note" || (note === undefined && inline.end !== true))
      && (ink === undefined || inline.kind === "ink")
      && (svg === undefined || inline.kind === "drawing");
    // Soltanto un oggetto che può stare fuori dal testo ha un posto.
    if (placed !== undefined && k === undefined && !["image", "ink", "drawing"].includes(inline.kind as string)) {
      throw new ProjectionError(`${where}.float: questo oggetto sta nel testo`);
    }
    if (k !== undefined ? !kept : !fresh) {
      throw new ProjectionError(`${where}: oggetto né tenuto né nuovo`);
    }
    return {
      t: "atom",
      ...(k !== undefined ? { k } : {}),
      kind: inline.kind as AtomKind,
      ...(label ? { label } : {}),
      ...(w !== undefined ? { w } : {}),
      ...(h !== undefined ? { h } : {}),
      ...(data !== undefined ? { data } : {}),
      ...(note !== undefined ? { note } : {}),
      ...(inline.end === true ? { end: true } : {}),
      ...(toc !== undefined ? { toc } : {}),
      ...(comment ? { comment } : {}),
      ...(ink ? { ink } : {}),
      ...(svg !== undefined ? { svg } : {}),
      ...(placed ? { float: placed } : {}),
      ...readTracked(inline, where),
    };
  }
  throw new ProjectionError(`${where}: elemento sconosciuto`);
}

function readInkShape(value: unknown, where: string): InkShape {
  const shape = record(value, where);
  closed(shape, ["strokes"], where);
  const strokes = list(shape.strokes, `${where}.strokes`).map((item, i): InkLine => {
    const at = `${where}.strokes[${i}]`;
    const line = record(item, at);
    closed(line, ["color", "width", "hl", "xy", "p"], at);
    const width = optionalNumber(line.width, `${at}.width`);
    if (width === undefined) throw new ProjectionError(`${at}: manca lo spessore`);
    if (line.hl !== undefined && typeof line.hl !== "boolean") throw new ProjectionError(`${at}.hl: atteso un sì o un no`);
    const numbers = (v: unknown, w: string) => list(v, w).map((n, j) => {
      const x = optionalNumber(n, `${w}[${j}]`);
      if (x === undefined) throw new ProjectionError(`${w}[${j}]: atteso un numero`);
      return x;
    });
    const xy = numbers(line.xy, `${at}.xy`);
    const p = line.p === undefined ? [] : numbers(line.p, `${at}.p`);
    return {
      color: text(line.color, `${at}.color`),
      width,
      ...(line.hl === true ? { hl: true } : {}),
      xy,
      ...(p.length > 0 ? { p } : {}),
    };
  });
  return { strokes };
}

function readPlace(value: unknown, where: string): Place {
  const place = record(value, where);
  closed(place, ["wrap", "x", "y"], where);
  if (!(PLACE_WRAPS as readonly unknown[]).includes(place.wrap)) throw new ProjectionError(`${where}.wrap: disposizione sconosciuta`);
  const x = optionalNumber(place.x, `${where}.x`);
  const y = optionalNumber(place.y, `${where}.y`);
  if (x === undefined || y === undefined) throw new ProjectionError(`${where}: manca il posto`);
  return { wrap: place.wrap as PlaceWrap, x, y };
}

/// I tratti di un inchiostro letti da un valore qualunque (un attributo del
/// DOM copiato), `null` se non hanno la forma della proiezione.
export function inkShapeOf(value: unknown): InkShape | null {
  try {
    return readInkShape(value, "ink");
  } catch {
    return null;
  }
}

/// Il posto di un oggetto letto da un valore qualunque, `null` se non ha la
/// forma della proiezione.
export function placeOf(value: unknown): Place | null {
  try {
    return readPlace(value, "float");
  } catch {
    return null;
  }
}

function readPage(value: unknown, where: string): Page {
  const page = record(value, where);
  closed(page, [...PAGE_LENGTHS, "cols", "start"], where);
  const out: Record<string, number> = {};
  for (const key of PAGE_LENGTHS) {
    const n = optionalNumber(page[key], `${where}.${key}`);
    if (n === undefined) throw new ProjectionError(`${where}: manca ${key}`);
    out[key] = n;
  }
  const cols = optionalNumber(page.cols, `${where}.cols`);
  if (cols !== undefined && (!Number.isInteger(cols) || cols < 1)) throw new ProjectionError(`${where}: colonne non valide`);
  if (page.start !== undefined && !SECTION_STARTS.includes(page.start as SectionStart)) throw new ProjectionError(`${where}.start: inizio sconosciuto`);
  const start = page.start as SectionStart | undefined;
  return {
    ...(out as Omit<Page, "cols" | "start">),
    ...(cols !== undefined && cols !== 1 ? { cols } : {}),
    ...(start !== undefined && start !== "next_page" ? { start } : {}),
  };
}

function readRunning(value: unknown, where: string): RunningText {
  const running = record(value, where);
  closed(running, ["lines", "locked"], where);
  if (!Array.isArray(running.lines)) throw new ProjectionError(`${where}.lines: atteso un elenco`);
  const lines = running.lines.map((line: unknown, i: number) => {
    if (!Array.isArray(line)) throw new ProjectionError(`${where}.lines[${i}]: atteso un elenco`);
    return line.map((piece: unknown, j: number): Piece => {
      if (typeof piece === "string") return piece;
      const field = record(piece, `${where}.lines[${i}][${j}]`);
      closed(field, ["field"], `${where}.lines[${i}][${j}]`);
      if (!PAGE_FIELDS.includes(field.field as PageField)) throw new ProjectionError(`${where}.lines[${i}][${j}]: campo sconosciuto`);
      return { field: field.field as PageField };
    });
  });
  if (running.locked !== undefined && typeof running.locked !== "boolean") throw new ProjectionError(`${where}.locked: atteso un booleano`);
  return { lines, ...(running.locked === true ? { locked: true } : {}) };
}

/// Un'intestazione in JSON, come la scrive serde.
export function writeRunning(running: RunningText): string {
  const lines = running.lines.map(
    (line) => `[${line.map((piece) => (typeof piece === "string" ? jsonString(piece) : `{"field":"${piece.field}"}`)).join(",")}]`,
  );
  return `{"lines":[${lines.join(",")}]${running.locked ? `,"locked":true` : ""}}`;
}

/// Una pagina in JSON, con i campi nell'ordine di serde.
export function writePage(page: Page): string {
  const fields = PAGE_LENGTHS.map((key) => `"${key}":${float(page[key])}`);
  if (page.cols !== undefined && page.cols !== 1) fields.push(`"cols":${page.cols}`);
  if (page.start !== undefined && page.start !== "next_page") fields.push(`"start":"${page.start}"`);
  return `{${fields.join(",")}}`;
}

function readLocked(block: Json, version: ProjectionVersion, where: string): { locked?: true } {
  if (block.locked === undefined) return {};
  if (version < 3 || typeof block.locked !== "boolean") throw new ProjectionError(`${where}.locked: atteso un sì o un no`);
  return block.locked ? { locked: true } : {};
}

function readBlock(value: unknown, version: ProjectionVersion, where: string): Block {
  const block = record(value, where);
  if (block.t === "para") {
    closed(block, ["t", "role", "locked", "align", "k", "sect", "page", "header", "footer", "p", "s", "f", "ins", "del", "c"], where);
    const align = block.align;
    if (align !== undefined && !["left", "center", "right", "justify"].includes(align as string)) {
      throw new ProjectionError(`${where}: allineamento sconosciuto`);
    }
    const c = block.c === undefined ? [] : list(block.c, `${where}.c`).map((x, i) => readInline(x, `${where}.c[${i}]`));
    return {
      t: "para",
      role: readRole(block.role, `${where}.role`),
      ...readLocked(block, version, where),
      ...(align !== undefined ? { align: align as Align } : {}),
      ...(block.k !== undefined ? { k: text(block.k, `${where}.k`) } : {}),
      ...(block.sect !== undefined ? { sect: text(block.sect, `${where}.sect`) } : {}),
      ...(block.page !== undefined ? { page: readPage(block.page, `${where}.page`) } : {}),
      ...(block.header !== undefined ? { header: readRunning(block.header, `${where}.header`) } : {}),
      ...(block.footer !== undefined ? { footer: readRunning(block.footer, `${where}.footer`) } : {}),
      ...withLayout(readLayout(block.p, `${where}.p`)),
      ...(block.s !== undefined ? { s: text(block.s, `${where}.s`) } : {}),
      ...withLook(readLook(block.f, `${where}.f`)),
      ...readTracked(block, where),
      ...(c.length > 0 ? { c } : {}),
    };
  }
  if (block.t === "table") {
    closed(block, ["t", "locked", "k", "rows"], where);
    const rows = list(block.rows, `${where}.rows`).map((value, r) => {
      const row = record(value, `${where}.rows[${r}]`);
      closed(row, ["k", "cells"], `${where}.rows[${r}]`);
      const cells = list(row.cells, `${where}.rows[${r}].cells`).map((value, c) => {
        const at = `${where}.rows[${r}].cells[${c}]`;
        const cell = record(value, at);
        closed(cell, ["k", "span", "blocks"], at);
        const span = optionalNumber(cell.span, `${at}.span`);
        if (span !== undefined && (!Number.isInteger(span) || span < 1)) throw new ProjectionError(`${at}.span: atteso un intero positivo`);
        return {
          ...(cell.k !== undefined ? { k: text(cell.k, `${at}.k`) } : {}),
          ...(span !== undefined && span > 1 ? { span } : {}),
          blocks: list(cell.blocks, `${at}.blocks`).map((b, i) => readBlock(b, version, `${at}.blocks[${i}]`)),
        };
      });
      return { ...(row.k !== undefined ? { k: text(row.k, `${where}.rows[${r}].k`) } : {}), cells };
    });
    return { t: "table", ...readLocked(block, version, where), ...(block.k !== undefined ? { k: text(block.k, `${where}.k`) } : {}), rows };
  }
  throw new ProjectionError(`${where}: blocco sconosciuto`);
}

/// Legge il testo del buffer. Lancia `ProjectionError` per tutto ciò che il
/// ritorno al documento rifiuterebbe per forma o versione.
export function parseProjection(source: string): Projection {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new ProjectionError("non è JSON");
  }
  const root = record(value, "proiezione");
  if (root.format !== PROJECTION_FORMAT) throw new ProjectionError("formato sconosciuto");
  const version = root.version as ProjectionVersion;
  if (!PROJECTION_VERSIONS.includes(version)) throw new ProjectionError(`versione ${String(version)}`);
  // Le chiavi di ogni versione, nell'ordine di serde.
  const keys = {
    1: ["format", "version", "readonly", "track", "lang", "f", "styles", "page", "header", "footer", "comments", "blocks"],
    2: ["format", "version", "opaque_schema", "readonly", "track", "lang", "f", "styles", "page", "header", "footer", "comments", "blocks"],
    3: ["format", "version", "opaque_schema", "readonly", "missing", "body_only", "track", "lang", "f", "styles", "roles", "page", "header", "footer", "comments", "blocks"],
    4: ["format", "version", "opaque_schema", "readonly", "missing", "body_only", "track", "lang", "f", "styles", "roles", "page", "header", "footer", "comments", "blocks"],
  }[version];
  closed(root, keys, "proiezione");
  const schema = root.opaque_schema;
  if (version >= 2 && !(typeof schema === "number" && Number.isSafeInteger(schema) && schema >= 0)) {
    throw new ProjectionError("opaque_schema: atteso un intero");
  }
  if (root.body_only !== undefined && typeof root.body_only !== "boolean") throw new ProjectionError("body_only: atteso un sì o no");
  const readonly = root.readonly;
  if (readonly !== undefined && !(READ_ONLY_REASONS as readonly unknown[]).includes(readonly)) {
    throw new ProjectionError("motivo di sola lettura sconosciuto");
  }
  if (root.track !== undefined && typeof root.track !== "boolean") throw new ProjectionError("track: atteso un sì o no");
  return {
    format: PROJECTION_FORMAT,
    version,
    ...(version >= 2 ? { opaque_schema: schema as number } : {}),
    ...(readonly !== undefined ? { readonly: readonly as ReadOnlyReason } : {}),
    ...(root.missing !== undefined ? { missing: list(root.missing, "missing").map((m, i) => readMissing(m, `missing[${i}]`)) } : {}),
    ...(root.body_only === true ? { body_only: true } : {}),
    ...(root.track === true ? { track: true } : {}),
    ...(root.lang !== undefined ? { lang: text(root.lang, "lang") } : {}),
    ...withLook(readLook(root.f, "f")),
    ...(root.styles !== undefined ? { styles: list(root.styles, "styles").map((s, i) => readStyle(s, `styles[${i}]`)) } : {}),
    ...(root.roles !== undefined ? { roles: readRoles(root.roles, "roles") } : {}),
    ...(root.page !== undefined ? { page: readPage(root.page, "page") } : {}),
    ...(root.header !== undefined ? { header: readRunning(root.header, "header") } : {}),
    ...(root.footer !== undefined ? { footer: readRunning(root.footer, "footer") } : {}),
    ...(root.comments !== undefined ? { comments: list(root.comments, "comments").map((c, i) => readComment(c, `comments[${i}]`)) } : {}),
    blocks: list(root.blocks, "blocks").map((b, i) => readBlock(b, version, `blocks[${i}]`)),
  };
}

function withLook(f: Look | undefined): { f?: Look } {
  return f ? { f } : {};
}

function withLayout(p: Layout | undefined): { p?: Layout } {
  return p ? { p } : {};
}

/// L'enfasi senza doppioni, nell'ordine canonico.
export function canonicalMarks(marks: Iterable<Mark>): Mark[] {
  const set = new Set(marks);
  return MARKS.filter((mark) => set.has(mark));
}

function writeRole(role: Role): string {
  switch (role.kind) {
    case "body":
    case "quote":
      return `{"kind":"${role.kind}"}`;
    case "heading":
      return `{"kind":"heading","level":${role.level}}`;
    case "list":
      return `{"kind":"list","ordered":${role.ordered},"level":${role.level}}`;
  }
}

/// Un `f32` come lo scrive serde: un intero porta `.0`, il resto la forma
/// più corta, che JavaScript ritrova uguale perché la legge da quella.
function float(n: number): string {
  return Number.isInteger(n) && Math.abs(n) < 1e16 ? `${n}.0` : String(n);
}

function writeLook(look: Look | undefined, key = "f"): string {
  const body = lookBody(look);
  return body === "{}" ? "" : `,"${key}":${body}`;
}

function lookBody(look: Look | undefined): string {
  const fields: string[] = [];
  if (look?.font !== undefined) fields.push(`"font":${jsonString(look.font)}`);
  if (look?.size !== undefined) fields.push(`"size":${float(look.size)}`);
  if (look?.color !== undefined) fields.push(`"color":${jsonString(look.color)}`);
  if (look?.hl !== undefined) fields.push(`"hl":${jsonString(look.hl)}`);
  return `{${fields.join(",")}}`;
}

function writeRoles(roles: RoleLooks | undefined): string {
  if (!roles) return "";
  let body = "";
  if (roles.h && roles.h.length > 0) body += `,"h":[${roles.h.map(lookBody).join(",")}]`;
  body += writeLook(roles.quote, "quote") + writeLook(roles.list, "list");
  const aligns = writeAligns(roles.align);
  if (aligns) body += `,"align":${aligns}`;
  return body === "" ? "" : `,"roles":{${body.slice(1)}}`;
}

function writeAligns(aligns: RoleAligns | undefined): string {
  if (!aligns) return "";
  const fields: string[] = [];
  if (aligns.body) fields.push(`"body":"${aligns.body}"`);
  if (aligns.h && aligns.h.length > 0) fields.push(`"h":[${aligns.h.map((h) => (h ? `"${h}"` : "null")).join(",")}]`);
  if (aligns.quote) fields.push(`"quote":"${aligns.quote}"`);
  if (aligns.list) fields.push(`"list":"${aligns.list}"`);
  return fields.length > 0 ? `{${fields.join(",")}}` : "";
}

function writeLayout(layout: Layout | undefined): string {
  if (!layout) return "";
  const fields: string[] = [];
  for (const key of LAYOUT_LENGTHS) {
    const n = layout[key];
    if (n !== undefined) fields.push(`"${key}":${float(n)}`);
  }
  if (layout.line) {
    const [kind, n] = Object.entries(layout.line)[0] as [string, number];
    fields.push(`"line":{"${kind}":${float(n)}}`);
  }
  return fields.length > 0 ? `,"p":{${fields.join(",")}}` : "";
}

function writeRev(name: "ins" | "del", rev: Rev | undefined): string {
  if (!rev) return "";
  const fields: string[] = [];
  if (rev.by) fields.push(`"by":${jsonString(rev.by)}`);
  if (rev.at) fields.push(`"at":${jsonString(rev.at)}`);
  if (rev.mv !== undefined) fields.push(`"mv":${jsonString(rev.mv)}`);
  if (rev.utc !== undefined) fields.push(`"utc":${jsonString(rev.utc)}`);
  return `,"${name}":{${fields.join(",")}}`;
}

function writeTracked(tracked: Tracked): string {
  return writeRev("ins", tracked.ins) + writeRev("del", tracked.del);
}

function writeAnchor(anchor: Anchor): string {
  return `{"id":${anchor.id}${anchor.end ? `,"end":true` : ""}}`;
}

/// Un commento in JSON, con i campi nell'ordine di serde.
export function writeComment(comment: CommentView): string {
  let out = `{"id":${comment.id}`;
  if (comment.k !== undefined) out += `,"k":${jsonString(comment.k)}`;
  if (comment.by) out += `,"by":${jsonString(comment.by)}`;
  if (comment.at) out += `,"at":${jsonString(comment.at)}`;
  if (comment.parent !== undefined) out += `,"parent":${comment.parent}`;
  if (comment.done) out += `,"done":true`;
  if (comment.text) out += `,"text":${jsonString(comment.text)}`;
  return out + "}";
}

function writeInline(inline: Inline): string {
  if (inline.t === "text") {
    let out = `{"t":"text","x":${jsonString(inline.x)}`;
    if (inline.k !== undefined) out += `,"k":${jsonString(inline.k)}`;
    if (inline.m && inline.m.length > 0) out += `,"m":${JSON.stringify(inline.m)}`;
    if (inline.href !== undefined) out += `,"href":${jsonString(inline.href)}`;
    out += writeLook(inline.f);
    return out + writeTracked(inline) + "}";
  }
  let out = `{"t":"atom"`;
  if (inline.k !== undefined) out += `,"k":${jsonString(inline.k)}`;
  out += `,"kind":"${inline.kind}"`;
  if (inline.label) out += `,"label":${jsonString(inline.label)}`;
  if (inline.w !== undefined) out += `,"w":${float(inline.w)}`;
  if (inline.h !== undefined) out += `,"h":${float(inline.h)}`;
  if (inline.data !== undefined) out += `,"data":${jsonString(inline.data)}`;
  if (inline.note !== undefined) out += `,"note":${jsonString(inline.note)}`;
  if (inline.end) out += `,"end":true`;
  if (inline.toc !== undefined) out += `,"toc":${inline.toc}`;
  if (inline.comment) out += `,"comment":${writeAnchor(inline.comment)}`;
  if (inline.ink) out += `,"ink":${writeInkShape(inline.ink)}`;
  if (inline.svg !== undefined) out += `,"svg":${jsonString(inline.svg)}`;
  if (inline.float) out += `,"float":{"wrap":"${inline.float.wrap}","x":${float(inline.float.x)},"y":${float(inline.float.y)}}`;
  return out + writeTracked(inline) + "}";
}

function writeInkShape(shape: InkShape): string {
  const strokes = shape.strokes.map((line) => {
    let out = `{"color":${jsonString(line.color)},"width":${float(line.width)}`;
    if (line.hl) out += `,"hl":true`;
    out += `,"xy":[${line.xy.map(float).join(",")}]`;
    if (line.p && line.p.length > 0) out += `,"p":[${line.p.map(float).join(",")}]`;
    return out + "}";
  });
  return `{"strokes":[${strokes.join(",")}]}`;
}

/// Un blocco in JSON, con i campi nell'ordine di serde.
export function writeBlock(block: Block): string {
  if (block.t === "para") {
    let out = `{"t":"para","role":${writeRole(block.role)}`;
    if (block.locked) out += `,"locked":true`;
    if (block.align !== undefined) out += `,"align":"${block.align}"`;
    if (block.k !== undefined) out += `,"k":${jsonString(block.k)}`;
    if (block.sect !== undefined) out += `,"sect":${jsonString(block.sect)}`;
    if (block.page !== undefined) out += `,"page":${writePage(block.page)}`;
    if (block.header !== undefined) out += `,"header":${writeRunning(block.header)}`;
    if (block.footer !== undefined) out += `,"footer":${writeRunning(block.footer)}`;
    out += writeLayout(block.p);
    if (block.s !== undefined) out += `,"s":${jsonString(block.s)}`;
    out += writeLook(block.f);
    out += writeTracked(block);
    if (block.c && block.c.length > 0) out += `,"c":[${block.c.map(writeInline).join(",")}]`;
    return out + "}";
  }
  // Una tabella, una riga o una cella nuova non ha `k`.
  const key = (k: string | undefined, comma: string) => (k === undefined ? "" : `"k":${jsonString(k)}${comma}`);
  const rows = block.rows.map((row) => {
    const cells = row.cells.map((cell) => {
      const span = cell.span !== undefined && cell.span > 1 ? `"span":${cell.span},` : "";
      return `{${key(cell.k, ",")}${span}"blocks":[${cell.blocks.map(writeBlock).join(",")}]}`;
    });
    return `{${key(row.k, ",")}"cells":[${cells.join(",")}]}`;
  });
  return `{"t":"table",${block.locked ? `"locked":true,` : ""}${key(block.k, ",")}"rows":[${rows.join(",")}]}`;
}

/// L'intestazione della proiezione fino all'elenco dei blocchi escluso.
export function writeHead(projection: Pick<Projection, "version" | "opaque_schema" | "readonly" | "missing" | "body_only" | "track" | "lang" | "f" | "styles" | "roles" | "page" | "header" | "footer" | "comments">): string {
  let out = `{"format":"${PROJECTION_FORMAT}","version":${projection.version}`;
  if (projection.opaque_schema !== undefined) out += `,"opaque_schema":${projection.opaque_schema}`;
  if (projection.readonly !== undefined) out += `,"readonly":"${projection.readonly}"`;
  if (projection.missing && projection.missing.length > 0) {
    const missing = projection.missing.map((m) => `{"what":"${m.what}"${m.block !== undefined ? `,"block":${m.block}` : ""}}`);
    out += `,"missing":[${missing.join(",")}]`;
  }
  if (projection.body_only) out += `,"body_only":true`;
  if (projection.track) out += `,"track":true`;
  if (projection.lang !== undefined) out += `,"lang":${jsonString(projection.lang)}`;
  out += writeLook(projection.f);
  if (projection.styles && projection.styles.length > 0) {
    const styles = projection.styles.map(
      (s) => `{"id":${jsonString(s.id)},"name":${jsonString(s.name)}${writeLook(s.f)}${s.align ? `,"align":"${s.align}"` : ""}}`,
    );
    out += `,"styles":[${styles.join(",")}]`;
  }
  out += writeRoles(projection.roles);
  if (projection.page) out += `,"page":${writePage(projection.page)}`;
  if (projection.header) out += `,"header":${writeRunning(projection.header)}`;
  if (projection.footer) out += `,"footer":${writeRunning(projection.footer)}`;
  if (projection.comments && projection.comments.length > 0) {
    out += `,"comments":[${projection.comments.map(writeComment).join(",")}]`;
  }
  return out + `,"blocks":[`;
}

/// La proiezione in JSON. `blocks` già scritti si passano come testo: chi ne
/// tiene una cache per blocco non li riscrive.
export function writeProjection(projection: Projection, blocks?: readonly string[]): string {
  return writeHead(projection) + (blocks ?? projection.blocks.map(writeBlock)).join(",") + "]}";
}
