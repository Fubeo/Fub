// Gli embed `![[…]]` delle schede vive come testo: riconoscerli in una riga,
// misure e larghezze scritte nell'alias, e le transazioni che li cambiano
// (misura, forma, parte, file, accanto, togli). Solo `EditorState`, niente
// DOM: la scheda viva (`live-cards.ts`) li usa e li riesporta.
import { type EditorState, type TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { mediaKindOfId } from "../../../media/media-types";
import { parseWikilinkInner } from "../../../../rules/syntax";
import { formatKindOf } from "../../../../ui/format-kind";
import { innermostAt } from "./blocks/model";
import { modelOf } from "./blocks/transform";
import { columnCount, dropAsColumn, MAX_COLUMNS } from "./blocks/columns";
import { siblingsOf } from "./blocks/move";
import { embedSize, embedSizeText, pdfPassage } from "./media";
import { liveStrings } from "./strings";
import { CELL_VALUE_DISPLAY, cellShownAsValue, cellValueRef } from "./cell-value";

/// Un embed che è una scheda: ciò che il paragrafo scrive, letto.
export interface LiveCardEmbed {
  /// Il nome del file come sta scritto (`Contratto.pdf`, `Cartella/Conti.xlsx`).
  readonly page: string;
  /// `#page=3`, `#Budget`…, o `null`.
  readonly subpath: string | null;
  /// Il testo dopo la barra, se c'è (`|640x300`, un alias).
  readonly alias: string | null;
}

/// Un paragrafo che è soltanto un `![[…]]`.
export const EMBED_PARAGRAPH = /^\s*!\[\[([^\]\n]+)\]\]\s*$/;

/// L'estensione dell'ultimo segmento, in minuscolo; `null` senza.
export function extensionOf(page: string): string | null {
  const base = page.split("/").pop() ?? "";
  const point = base.lastIndexOf(".");
  if (point <= 0 || point === base.length - 1) return null;
  return base.slice(point + 1).toLowerCase();
}

/// Se il file `page` (senza `#…`) si mostra come scheda viva nella nota.
///
/// No per ciò che la nota mostra già a modo suo: una nota (la trasclusione
/// viva, T29), una Base, un'immagine, un suono, un video. Il resto (un PDF,
/// un foglio, un documento di Word o ODT, un file Craft, una lavagna, che
/// nella nota è una zona lavagna, T47, un formato che la nota non sa
/// mostrare) è una scheda; quale specie lo dice l'ospite, quando arriva. Un SVG è una scheda
/// (T46, ADR 0248): un disegno di Fub ci si disegna sul posto, un SVG
/// qualunque resta un'immagine ferma dentro la scheda.
export function isLiveCardFile(page: string): boolean {
  const extension = extensionOf(page);
  if (extension === null) return false;
  if (extension === "md" || extension === "markdown" || extension === "base") return false;
  const media = mediaKindOfId(page);
  if ((media === "image" && extension !== "svg") || media === "audio" || media === "video") return false;
  const format = formatKindOf(page);
  if (format === "note") return false;
  // L'XMP di LightCraft e le foto RAW sono dati di una foto, non una scheda.
  if (format === "photo" && extension !== "pcraft") return false;
  return true;
}

/// La scheda che un paragrafo scrive, o `null` se il paragrafo non è soltanto
/// l'embed di un file che si mostra come scheda.
export function liveCardEmbed(source: string): LiveCardEmbed | null {
  if (source.length > 2048) return null;
  const match = EMBED_PARAGRAPH.exec(source);
  if (!match) return null;
  const link = parseWikilinkInner(match[1]!);
  if (link.page === "" || link.block !== null || !isLiveCardFile(link.page)) return null;
  return { page: link.page, subpath: link.heading === null ? null : `#${link.heading}`, alias: link.alias };
}

/// Un blocco reso (le colonne, una citazione) con dentro almeno una scheda:
/// una sua riga, tolti i `>`, è un embed che diventa scheda. Scelto coi
/// Blocchi resta reso, come la scheda da sola: si sceglie, non si scrive.
export function holdsLiveCard(source: string): boolean {
  if (source.length > 64 * 1024 || !source.includes("![[")) return false;
  return source.split("\n").some((line) => liveCardEmbed(line.replace(/^(?:\s{0,3}>)+/, "")) !== null);
}

/// La parte che la testata dice: `p. 3` per una pagina, il `#…` per il resto.
export function liveCardPart(subpath: string | null): string | null {
  if (subpath === null) return null;
  const page = /^#page=(\d{1,6})$/.exec(subpath);
  if (page) return liveStrings.t("live_card.page", { page: page[1]! });
  // Un passo di un PDF (T49): la pagina e «un passo», non la selezione.
  const passage = pdfPassage(subpath);
  if (passage) return liveStrings.t("live_card.passage", { page: String(passage.page) });
  const text = subpath.replace(/^#/, "").trim();
  // Un intervallo col suo foglio (T43, prototipo passo 16): «Budget · A1:E7».
  const range = /^(?:'((?:[^']|'')+)'|([^!'"\s][^!]*))!(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?)$/.exec(text);
  if (range) return `${range[1]?.replaceAll("''", "'") ?? range[2]!} · ${range[3]!}`;
  return text === "" ? null : text;
}

// ── La misura e «Mostra come» (T42) ────────────────────────────────────────
// La misura sta dopo la barra, come Obsidian la capisce per un embed:
// `![[Conti.xlsx|640x300]]` (larghezza e altezza in pixel) o `|640` (solo la
// larghezza). La larghezza è quella della scheda: meno della colonna la
// stringe, di più la allarga oltre il testo, prima a destra (64 px, «Larga»,
// come la Base) e poi anche a sinistra (altri 64, «Tutta la pagina»), finché la
// finestra ha il margine per farlo. L'altezza è di tutta la scheda, testata
// compresa; senza, è quella della specie. «Riga» si scrive `|row`, una parola
// del formato come `[!columns]`: un altro programma la ignora e mostra l'embed.

/// La parola dopo la barra che mostra la scheda come una riga (icona e nome).
export const CARD_ROW = "row";
/// La scheda più stretta e quella più bassa che una misura scritta fa.
export const CARD_MIN_WIDTH = 160;
export const CARD_MIN_HEIGHT = 120;
/// La scheda più alta: una misura più grande si legge così.
export const CARD_MAX_HEIGHT = 2400;
/// Di quanto «Larga» e «Tutta la pagina» vanno oltre la colonna del testo.
export const CARD_WIDE_PX = 64;
export const CARD_PAGE_PX = 128;
/// Quanto due larghezze possono differire e restare la stessa scelta.
export const WIDTH_SLACK = 16;

/// La misura che l'embed scrive, già nei limiti: `null` dove non dice niente.
export interface LiveCardSize {
  readonly width: number | null;
  readonly height: number | null;
}

/// La misura di un embed dal testo dopo la barra. `|0x0`, `|0` e una parola
/// non sono misure: la scheda resta della sua specie. Fuori dai limiti la
/// misura si porta dentro (`|20x9000` → 160 × 2400).
export function liveCardSize(alias: string | null): LiveCardSize {
  const size = embedSize(alias ?? undefined);
  if (!size) return { width: null, height: null };
  const width = Number(size.width);
  const height = size.height === undefined ? 0 : Number(size.height);
  return {
    width: width > 0 ? Math.max(CARD_MIN_WIDTH, width) : null,
    height: height > 0 ? Math.min(CARD_MAX_HEIGHT, Math.max(CARD_MIN_HEIGHT, height)) : null,
  };
}

/// Come l'embed chiede di mostrare il file: scheda, o riga.
export function liveCardDisplay(alias: string | null): "card" | "row" {
  return alias !== null && alias.trim().toLowerCase() === CARD_ROW ? "row" : "card";
}

/// Le tre larghezze del menu.
export type LiveCardWidth = "column" | "wide" | "page";

/// Quale delle tre larghezze è `width` per una colonna larga `column`.
export function liveCardWidthOf(width: number | null, column: number): LiveCardWidth {
  if (width === null || column <= 0 || width <= column + WIDTH_SLACK) return "column";
  return width <= column + CARD_WIDE_PX + WIDTH_SLACK ? "wide" : "page";
}

/// La larghezza da scrivere per una delle tre, con la colonna di adesso.
export function liveCardWidthPx(choice: LiveCardWidth, column: number): number {
  return Math.round(column) + (choice === "wide" ? CARD_WIDE_PX : choice === "page" ? CARD_PAGE_PX : 0);
}

/// La colonna del testo della Scrittura, in pixel: la larghezza di
/// `.cm-content` senza i suoi margini di lato.
export function columnWidthOf(view: EditorView): number {
  const content = view.contentDOM;
  const style = content.ownerDocument.defaultView?.getComputedStyle(content);
  const pad = style ? (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0) : 0;
  return Math.max(0, content.clientWidth - pad);
}

/// Il testo `![[…]]` di un embed nella nota.
export interface EmbedRange {
  readonly from: number;
  readonly to: number;
}

/// L'embed della riga `lineFrom`, se la riga è soltanto una scheda.
export function embedRangeAtLine(state: EditorState, lineFrom: number): EmbedRange | null {
  const line = state.doc.lineAt(lineFrom);
  if (!liveCardEmbed(line.text)) return null;
  const open = line.text.indexOf("![[");
  const close = line.text.lastIndexOf("]]");
  return open < 0 || close < open ? null : { from: line.from + open, to: line.from + close + 2 };
}

/// L'embed di `range`, se il testo lì è ancora la scheda.
export function embedOf(state: EditorState, range: EmbedRange): LiveCardEmbed | null {
  if (range.from < 0 || range.to > state.doc.length || range.to <= range.from) return null;
  const text = state.doc.sliceString(range.from, range.to);
  return text.startsWith("![[") && text.endsWith("]]") ? liveCardEmbed(text) : null;
}

/// Il dopo-barra che la nota ha scritto di suo: né una misura, né `row`, né
/// `value` (il valore nel testo, T53).
export function ownAlias(alias: string | null): string | null {
  if (alias === null || embedSize(alias) || liveCardDisplay(alias) === "row" || cellShownAsValue(alias)) return null;
  return alias;
}

export function embedText(page: string, subpath: string | null, alias: string | null, bang: boolean): string {
  return `${bang ? "!" : ""}[[${page}${subpath ?? ""}${alias === null ? "" : `|${alias}`}]]`;
}

/// La misura nuova dell'embed in `range`: `width` e `height` in pixel, o
/// `null` per toglierle. Un'altezza senza larghezza prende `column`, perché
/// Obsidian non sa leggere un'altezza sola. Un dopo-barra scritto a mano lascia
/// il posto alla misura: dopo la barra ci sta una cosa sola.
export function sizeEmbedAt(state: EditorState, range: EmbedRange, size: LiveCardSize, column = 0): TransactionSpec | null {
  const embed = embedOf(state, range);
  if (!embed) return null;
  let width = size.width;
  const height = size.height;
  if (width === null && height !== null) {
    // Senza una colonna misurata l'altezza non si scrive: andrebbe persa.
    if (column <= 0) return null;
    width = column;
  }
  const alias = width === null ? ownAlias(embed.alias) : embedSizeText(width, height);
  const insert = embedText(embed.page, embed.subpath, alias, true);
  if (insert === state.doc.sliceString(range.from, range.to)) return null;
  return { changes: { from: range.from, to: range.to, insert }, userEvent: "input" };
}

/// «Mostra come»: la scheda (`![[…]]`, con la sua misura), il link (`[[…]]`,
/// senza misura), la riga (`![[…|row]]`) o, per una cella sola di un foglio,
/// il valore nel testo (`![[…|value]]`, T53). Cambia solo l'embed nella nota.
export function showEmbedAt(state: EditorState, range: EmbedRange, as: "card" | "link" | "row" | "value"): TransactionSpec | null {
  const embed = embedOf(state, range);
  if (!embed) return null;
  if (as === "value" && cellValueRef(embed.page, embed.subpath?.replace(/^#/, "") ?? null) === null) return null;
  const alias = as === "row" ? CARD_ROW
    : as === "value" ? CELL_VALUE_DISPLAY
    : as === "link" ? ownAlias(embed.alias)
    : liveCardDisplay(embed.alias) === "row" || cellShownAsValue(embed.alias) ? null : embed.alias;
  const insert = embedText(embed.page, embed.subpath, alias, as !== "link");
  if (insert === state.doc.sliceString(range.from, range.to)) return null;
  return { changes: { from: range.from, to: range.to, insert }, userEvent: "input" };
}

/// Ciò che «Affianca» farebbe sulla scheda della riga `lineFrom`: la
/// transazione, `"full"` se le colonne accanto sono già quattro, `null` se non
/// c'è una scheda (o delle colonne) subito sotto o sopra.
export function besideCardAt(state: EditorState, lineFrom: number): TransactionSpec | "full" | null {
  if (!embedRangeAtLine(state, lineFrom)) return null;
  const blocks = modelOf(state);
  const index = innermostAt(blocks, lineFrom);
  if (index < 0 || blocks[index]!.parent !== -1) return null;
  const sibs = siblingsOf(blocks, index);
  const at = sibs.indexOf(index);
  // Prima la scheda sotto (questa va a sinistra), poi quella sopra.
  const partners: [number | undefined, "left" | "right"][] = [[sibs[at + 1], "left"], [sibs[at - 1], "right"]];
  let full = false;
  for (const [target, side] of partners) {
    if (target === undefined) continue;
    const block = blocks[target]!;
    const count = columnCount(state, block);
    const card = count === null && embedRangeAtLine(state, block.from) !== null && block.to === state.doc.lineAt(block.from).to;
    if (count === null && !card) continue;
    if (count !== null && count >= MAX_COLUMNS) {
      full = true;
      continue;
    }
    const spec = dropAsColumn(state, blocks, { first: index, last: index }, target, side);
    if (spec) return { ...spec, userEvent: "input.columns" };
  }
  return full ? "full" : null;
}

// ── Gli estratti e «Annota» (E25, T49) ─────────────────────────────────────
// Un estratto è un pezzo di un file legato alla sua fonte: nella nota è un
// embed la cui parte nomina il pezzo, come gli estratti della lavagna (N6
// T73, `editors/canvas/parts.ts`) ne scrivono il `subpath`. È una finestra,
// non una copia: se la fonte cambia, l'estratto la segue.
//
// - Di un foglio: «Estrai» dalla scheda attiva scrive sotto
//   `![[Conti.xlsx#Budget!B2:C4]]`, le celle scelte, che si mostrano con la
//   scheda di foglio (T43); un estratto di un estratto è un altro intervallo
//   dello stesso file, mai una catena.
// - Di un PDF: un passo come lo scrive Obsidian (`#page=2&selection=4,0,4,163`).
//   Il testo del passo lo trova il motore dei PDF (PdfCraft), che il client
//   non ha: «Estrai» lo dice, e un passo scritto altrove si mostra come
//   citazione che lo dice, col nome della fonte e «Vai alla pagina».
// - «Annota» avvolge la scheda in una zona lavagna (T47) con dentro soltanto
//   lei: la penna non sta mai nella nota, e l'inchiostro resta attaccato
//   alla pagina come sulla lavagna (`fub:ink`).

/// Un nome di foglio che una formula scrive senza apici: lettere, cifre,
/// `_` e `.`, e che non sembri una cella (`A1`, `R1C1`).
export function bareSheetName(sheet: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_.]*$/.test(sheet) && !/^[A-Za-z]{1,3}\d+$/.test(sheet) && !/^R\d*C\d*$/i.test(sheet);
}

/// La parte di un estratto di foglio: `Budget!B2:C4`, `'Conti 2025'!A1`.
/// `null` se il nome o l'intervallo non si scrivono in un collegamento (un
/// `#`, una `|`, un `^`, un a capo) o l'intervallo non è in A1.
export function sheetExcerptPart(sheet: string, range: string): string | null {
  const cells = range.replaceAll("$", "").trim();
  if (sheet.trim() === "" || !/^[A-Za-z]{1,3}\d{1,7}(?::[A-Za-z]{1,3}\d{1,7})?$/.test(cells)) return null;
  if (/[#|\]^[\n\r]/.test(sheet)) return null;
  const name = bareSheetName(sheet) ? sheet : `'${sheet.replaceAll("'", "''")}'`;
  return `${name}!${cells.toUpperCase()}`;
}

/// La riga dopo la quale va ciò che nasce sotto la scheda in `range`: la sua,
/// o per una scheda dentro una citazione o delle colonne (T42) l'ultima riga
/// del riquadro.
export function lastLineOf(state: EditorState, range: EmbedRange): ReturnType<EditorState["doc"]["line"]> {
  const { doc } = state;
  let line = doc.lineAt(range.from);
  if (!/^\s{0,3}>/.test(line.text)) return line;
  while (line.number < doc.lines && /^\s{0,3}>/.test(doc.line(line.number + 1).text)) line = doc.line(line.number + 1);
  return line;
}

/// «Estrai»: la transazione che scrive sotto la scheda in `range` un
/// paragrafo nuovo con l'estratto della parte `part` dello stesso file
/// (`![[Conti.xlsx#Budget!B2:C4]]`), staccato da una riga vuota sopra e
/// sotto. Il nome del file è quello scritto nella nota. `null` se lì non c'è
/// più la scheda o la parte non si scrive in un collegamento. Un passo
/// d'annullamento; il cursore non si muove.
export function extractEmbedAt(state: EditorState, range: EmbedRange, part: string): TransactionSpec | null {
  const embed = embedOf(state, range);
  const text = part.trim();
  if (!embed || text === "" || /[#|\]^[\n\r]/.test(text.replace(/^#/, ""))) return null;
  const line = lastLineOf(state, range);
  const next = line.number < state.doc.lines ? state.doc.line(line.number + 1) : null;
  const excerpt = embedText(embed.page, `#${text.replace(/^#/, "")}`, null, true);
  const insert = `\n\n${excerpt}${next !== null && next.text.trim() !== "" ? "\n" : ""}`;
  return {
    changes: { from: line.to, insert },
    effects: EditorView.scrollIntoView(line.to + 2, { y: "nearest" }),
    userEvent: "input.extract",
  };
}

/// Il nome della lavagna di «Annota» per il file `path`, senza estensione:
/// «Contratto (annotazioni)». Pulito come i nomi del «/» (`baseStem`).
export function annotationBoardStem(path: string): string {
  const base = fileName(path);
  const point = base.lastIndexOf(".");
  const stem = (point > 0 ? base.slice(0, point) : base)
    .replace(/[\\/#|^[\]:*?"<>\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s.]+|[\s.]+$/g, "");
  return liveStrings.t("live_card.annotate.name", { name: stem || liveStrings.t("live_card.annotate.fallback") });
}

/// «Annota»: la transazione che mette al posto della scheda in `range` la
/// zona lavagna `board` (il nome del `.canvas` come si scrive in un link),
/// con la misura della scheda: quella scritta, o l'altezza `height` sulla
/// larghezza `column`. `null` se lì non c'è più la scheda.
export function annotateEmbedIn(state: EditorState, range: EmbedRange, board: string, height: number, column: number): TransactionSpec | null {
  const embed = embedOf(state, range);
  if (!embed || board === "" || /[#|\]^[\n\r]/.test(board)) return null;
  const written = liveCardSize(embed.alias);
  const tall = written.height ?? Math.round(Math.min(CARD_MAX_HEIGHT, Math.max(CARD_MIN_HEIGHT, height)));
  const wide = written.width ?? Math.round(column);
  const alias = wide > 0 && Number.isFinite(tall) ? embedSizeText(wide, tall) : null;
  return {
    changes: { from: range.from, to: range.to, insert: embedText(board, null, alias, true) },
    userEvent: "input.annotate",
  };
}

/// La transazione che toglie l'embed della riga `lineFrom` con le righe vuote
/// che lo staccavano dal blocco dopo (o, in fondo, da quello prima).
export function removeEmbedAt(state: EditorState, lineFrom: number): TransactionSpec | null {
  const line = state.doc.lineAt(lineFrom);
  if (!liveCardEmbed(line.text)) return null;
  const doc = state.doc;
  let to = line.to;
  let number = line.number;
  while (number < doc.lines && doc.line(number + 1).text.trim() === "") {
    number += 1;
    to = doc.line(number).to;
  }
  let from = line.from;
  if (number < doc.lines) {
    to = doc.line(number + 1).from;
  } else {
    // In fondo: vanno via le righe vuote prima, e l'a capo che lo legava.
    let before = line.number;
    while (before > 1 && doc.line(before - 1).text.trim() === "") before -= 1;
    // L'a capo in fondo al file resta, se c'era.
    const closing = doc.line(doc.lines).text === "" ? 1 : 0;
    from = before > 1 ? Math.min(doc.line(before - 1).to + closing, to) : 0;
  }
  return {
    changes: { from, to },
    selection: { anchor: from },
    userEvent: "delete.block",
    scrollIntoView: true,
  };
}

/// La transazione che fa nominare all'embed della riga `lineFrom` la parte
/// `part` (`Budget!A1:E7`) dello stesso file, scritto com'era, con l'alias
/// di prima; `null` se la riga non è un embed o la parte non si scrive in un
/// collegamento (`#`, `|`, `]]`, `^`, un a capo).
export function repartEmbedAt(state: EditorState, lineFrom: number, part: string): TransactionSpec | null {
  const line = state.doc.lineAt(lineFrom);
  const embed = liveCardEmbed(line.text);
  const text = part.trim();
  if (!embed || text === "" || /[#|\]\^\n\r[]/.test(text)) return null;
  const open = line.text.indexOf("![[");
  const close = line.text.lastIndexOf("]]");
  if (open < 0 || close < open) return null;
  const inner = `${embed.page}#${text}${embed.alias === null ? "" : `|${embed.alias}`}`;
  return {
    changes: { from: line.from + open + 3, to: line.from + close, insert: inner },
    userEvent: "input",
  };
}

/// La transazione che fa nominare all'embed della riga `lineFrom` il file
/// `path`, con la parte e l'alias di prima.
export function relinkEmbedAt(state: EditorState, lineFrom: number, path: string): TransactionSpec | null {
  const range = embedRangeAtLine(state, lineFrom);
  return range ? relinkEmbedIn(state, range, path) : null;
}

/// Lo stesso, per l'embed in `range` (anche dentro una colonna).
export function relinkEmbedIn(state: EditorState, range: EmbedRange, path: string): TransactionSpec | null {
  const embed = embedOf(state, range);
  if (!embed) return null;
  const inner = `${path}${embed.subpath ?? ""}${embed.alias === null ? "" : `|${embed.alias}`}`;
  return {
    changes: { from: range.from + 3, to: range.to - 2, insert: inner },
    userEvent: "input",
  };
}

/// Il nome del file, senza cartelle.
export function fileName(path: string): string {
  return path.split("/").pop() || path;
}
