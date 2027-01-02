// I gruppi del blocco nella barra di formato (E8, T11): col cursore in un
// compito la barra porta «Compito» con la scadenza, in un riquadro il tipo e la
// ripiegatura, in un blocco di codice il linguaggio e la copia.
//
// Il gruppo lo dichiara la superficie (`EditorSurface.blockGroup`), non la
// spec del comando (A-9): qui stanno, per la nota Markdown, quale blocco c'è
// sotto il cursore — una lettura pura dello stato — e i gesti di ciascuno, coi
// comandi che già esistono: le azioni dell'editor della tabella, gli stessi id
// e gli stessi gesti del menu del tasto destro (`markdown.code.copy`,
// `markdown.image.width`, `markdown.link.open`). Un gruppo nuovo è una riga di
// `GROUPS` e un caso di `blockAt`.
//
// Le voci si leggono di nuovo quando si usano: la barra tiene il disegno e
// chiede il gruppo fresco al clic, così un gesto agisce sempre sul blocco dove
// sta il cursore adesso, anche dopo che il testo sopra è cambiato.
import { syntaxTree } from "@codemirror/language";
import type { EditorState, TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import type { SurfaceBlockGroup } from "../../../core/registry";
import type { SurfaceMenuEntry, SurfaceMenuItem } from "../../../core/editor-menu";
import { t } from "../../../../i18n/strings";
import { calloutHead, opensQuoted, type CalloutHead } from "./callout-head";
import { calloutChoices, calloutName } from "./callout";
import { parseImage, widthWritable, rewriteImage, openImageAt, type ImageSource } from "./image-live";
import { codeFenceAt, setLanguage } from "./code-fence";
import type { LiveCards } from "./live-cards";
import { codeBlockAt, linkAt, tableAt, taskAt } from "./menu";
import { DUE_ACTION, REMINDER_ACTION } from "./slash";
import { liveStrings } from "./strings";
import {
  besideCardAt,
  columnWidthOf,
  embedRangeAtLine,
  liveCardDisplay,
  liveCardEmbed,
  liveCardSize,
  liveCardWidthOf,
  liveCardWidthPx,
  removeEmbedAt,
  showEmbedAt,
  sizeEmbedAt,
  type LiveCardWidth,
} from "./live-cards";
import { cellShownAsValue, cellValueRef } from "./cell-value";
import { TABLE_SHEET_ACTION } from "./table-grid";
import { splitSheetPart } from "./table-sheet";
import { formatKindOf } from "../../../../ui/format-kind";
import { diagramBarGesture, drawnDiagramAt, type DiagramBarGesture } from "./diagram-live";

/// I linguaggi che «Linguaggio ▸» offre, col loro nome nel menu: gli altri si
/// scrivono con «Altro…». Gli stessi nel menu del tasto destro e nella barra.
export const MENU_CODE_LANGUAGES: readonly (readonly [string, string])[] = [
  ["python", "Python"],
  ["rust", "Rust"],
  ["typescript", "TypeScript"],
  ["json", "JSON"],
  ["bash", "Bash"],
];

/// Le larghezze di «Larghezza ▸», in pixel CSS; «Piena» è la colonna del
/// testo, «Originale» toglie la misura.
export const IMAGE_WIDTHS = { small: 240, medium: 480 } as const;

/// I file che `![[…]]` mostra come immagine.
const IMAGE_FILE = /\.(?:png|jpe?g|gif|webp|svg|bmp|avif|ico|tiff?)$/i;
/// I file che `![[…]]` incorpora senza essere una nota: niente «Trasclusione».
const MEDIA_FILE = /\.(?:pdf|mp3|mp4|m4a|mov|webm|ogg|ogv|wav|flac|canvas|excalidraw|drawio|xlsx|xls|ods|csv|docx|odt|pptx)$/i;
/// Una riga che è soltanto un `![[…]]`.
const EMBED_LINE = /^\s*!\[\[[^\]\n]+\]\]\s*$/;
/// Una riga citata: il riquadro che la contiene lo dice l'albero (`calloutAt`).
const QUOTED = /^\s*>/;

/// Il blocco sotto il cursore che ha un gruppo nella barra, con ciò che i suoi
/// gesti devono sapere. `start` dice quale blocco è: due punti dello stesso
/// blocco hanno lo stesso.
export type MarkdownBlock =
  | { readonly kind: "code"; readonly start: number; readonly language: string; readonly code: string; readonly info: { readonly from: number; readonly to: number } }
  | { readonly kind: "callout"; readonly start: number; readonly head: CalloutHead }
  | { readonly kind: "table"; readonly start: number }
  | { readonly kind: "image"; readonly start: number; readonly from: number; readonly to: number; readonly image: ImageSource }
  | { readonly kind: "base"; readonly start: number; readonly page: string }
  | { readonly kind: "transclusion"; readonly start: number; readonly page: string; readonly heading: string | null; readonly block: string | null }
  | { readonly kind: "card"; readonly start: number; readonly page: string; readonly subpath: string | null; readonly alias: string | null }
  | { readonly kind: "task"; readonly start: number; readonly end: number };

export type BlockKind = MarkdownBlock["kind"];

/// Il blocco che contiene `pos`, o `null` dove non c'è un blocco con un
/// gruppo (testo, titolo, riga vuota fra due blocchi).
export function blockAt(state: EditorState, pos: number): MarkdownBlock | null {
  const code = codeBlockAt(state, pos);
  if (code) return { kind: "code", start: code.from, language: code.language, code: code.code, info: code.info };
  const line = state.doc.lineAt(pos);
  // Un compito in una citazione o in un riquadro ha il suo gruppo: la scadenza
  // si scrive solo da lì, mentre il tipo del riquadro si cambia da ogni altra
  // sua riga, testata compresa.
  if (QUOTED.test(line.text) && !taskAt(state, pos)) {
    return calloutAt(state, line.to);
  }
  const table = tableAt(state, pos);
  if (table) return { kind: "table", start: state.doc.lineAt(table.from).from };
  const trimmed = line.text.trim();
  const image = trimmed === "" ? null : parseImage(trimmed);
  // Un disegno incorporato col wikilink è una scheda (T46), non un'immagine.
  if (image && (image.syntax === "markdown" || (IMAGE_FILE.test(image.file) && !liveCardEmbed(trimmed)))) {
    const from = line.from + line.text.indexOf(trimmed);
    return { kind: "image", start: line.from, from, to: from + trimmed.length, image };
  }
  if (EMBED_LINE.test(line.text)) {
    // Un file che si mostra come scheda viva (T41): il gruppo «Scheda».
    const card = liveCardEmbed(line.text);
    if (card) return { kind: "card", start: line.from, page: card.page, subpath: card.subpath, alias: card.alias };
    const link = linkAt(state, line.from + line.text.indexOf("!"));
    if (link?.kind === "wikilink" && link.embed && link.page !== "") {
      if (/\.base$/i.test(link.page)) return { kind: "base", start: line.from, page: link.page };
      if (!IMAGE_FILE.test(link.page) && !MEDIA_FILE.test(link.page)) {
        return { kind: "transclusion", start: line.from, page: link.page, heading: link.heading, block: link.block };
      }
    }
    return null;
  }
  if (taskAt(state, pos)) return { kind: "task", start: line.from, end: line.to };
  return null;
}

/// Il riquadro più interno che contiene `pos`: la citazione che comincia con
/// `[!tipo]`. Una riga del riquadro di fuori, dopo uno annidato, è di quello di
/// fuori. Le colonne sono un'impaginazione, non un riquadro: cambiarne il tipo
/// le disferebbe, e il loro testo non ha un gruppo.
function calloutAt(state: EditorState, pos: number): MarkdownBlock | null {
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1);
  for (; node; node = node.parent) {
    if (node.name !== "Blockquote" || opensQuoted(node)) continue;
    const line = state.doc.lineAt(node.from);
    const head = calloutHead(line.text);
    if (!head) continue;
    return head.type === "columns" || head.type === "column" ? null : { kind: "callout", start: line.from, head };
  }
  return null;
}

/// Il blocco della selezione: quello del cursore, o quello che contiene tutta
/// la selezione. Più cursori, o una selezione su più blocchi: nessuno.
export function selectionBlock(state: EditorState): MarkdownBlock | null {
  if (state.selection.ranges.length > 1) return null;
  const { from, to, head } = state.selection.main;
  // Una selezione finisce dopo il suo ultimo carattere: il blocco è quello di
  // quel carattere. Un recinto scelto coi Blocchi finisce subito dopo i ```
  // di chiusura, dove l'albero non vede più il recinto.
  const end = to > from ? to - 1 : to;
  const here = blockAt(state, head === to ? end : head);
  if (!here || from === to) return here;
  const first = blockAt(state, from);
  const last = blockAt(state, end);
  return first && last && first.kind === here.kind && last.kind === here.kind && first.start === here.start && last.start === here.start ? here : null;
}

/// La ripiegatura della testata di un riquadro, accesa o spenta: `[!tip]`
/// diventa `[!tip]+` (ripiegabile, aperto) e `[!tip]-` o `[!tip]+` tornano
/// `[!tip]`. Si riscrive soltanto il segno.
export function toggleCalloutFoldable(state: EditorState, start: number): TransactionSpec | null {
  const line = state.doc.lineAt(start);
  const head = calloutHead(line.text);
  if (!head) return null;
  const at = line.from + head.typeText.to + 1;
  return head.fold
    ? { changes: { from: at, to: at + 1, insert: "" }, userEvent: "input" }
    : { changes: { from: at, insert: "+" }, userEvent: "input" };
}

/// Il tipo nuovo del riquadro: soltanto i byte fra `[!` e `]`.
function setType(state: EditorState, start: number, type: string): TransactionSpec | null {
  const line = state.doc.lineAt(start);
  const head = calloutHead(line.text);
  if (!head) return null;
  return { changes: { from: line.from + head.typeText.from, to: line.from + head.typeText.to, insert: type }, userEvent: "input" };
}

/// La scheda da staccare come tabella (T52): dove comincia, il file com'è
/// scritto e la parte (`Foglio1!A1:C3`).
export interface DetachCard {
  readonly start: number;
  readonly page: string;
  readonly part: string;
}

/// Ciò che i gesti dei gruppi chiedono alla superficie che li ospita.
export interface BlockGroupHost {
  /// Legge lo stato del testo adesso.
  read<T>(read: (state: EditorState) => T): T;
  /// Una modifica dell'utente, nella cronologia locale; `null` non scrive.
  write(change: (state: EditorState) => TransactionSpec | null): boolean;
  /// Un gesto sulla vista: il riquadro dell'immagine, la colonna del testo.
  view(gesture: (view: EditorView) => boolean): boolean;
  /// Si scrive adesso: modalità di scrittura e non in sola lettura.
  editable(): boolean;
  /// Copia negli appunti, e lo dice.
  copy(text: string): void;
  /// Apre la nota (o il file) di un link, al titolo o al blocco.
  openLink(page: string, heading: string | null, block: string | null): void;
  /// «Modifica qui» sulla trasclusione del blocco che comincia in `start`
  /// (`transclusion.ts`): `false` se lì non si scrive. Senza, la voce non c'è.
  editHere?(start: number): boolean;
  /// Attiva la scheda viva del blocco che comincia in `start` (`live-cards.ts`):
  /// `false` se lì non c'è una scheda che si attiva. Senza, la voce non c'è.
  activateCard?(start: number): boolean;
  /// La scheda che comincia in `start` si attiva adesso? Una mostrata come riga
  /// o col file che manca no. Senza, si prova.
  cardActivates?(start: number): boolean;
  /// «Stacca come tabella» (T52): la parte di foglio della scheda che
  /// comincia in `start` diventa una tabella coi valori mostrati. Senza, la
  /// voce non c'è.
  detachCard?(card: DetachCard): void;
  /// «Annota» sulla scheda viva del blocco che comincia in `start` (T49): la
  /// avvolge in una zona lavagna. `false` se lì non si annota. Senza, la voce
  /// non c'è.
  annotateCard?(start: number): boolean;
}

/// Il gruppo di una scheda di foglio attiva nella nota (T43, prototipo passo
/// 16): «Foglio», la cella attiva con la sua formula (o niente, finché la
/// griglia non c'è) e «Apri». Le righe, le colonne, i formati e i grafici
/// stanno nel foglio aperto.
export function sheetCardGroup(sheet: {
  readonly open: () => void;
  readonly context: { readonly cell: string; readonly formula: string } | null;
}): SurfaceBlockGroup {
  return {
    id: "sheet",
    label: liveStrings.t("blockgroup.sheet"),
    context: sheet.context,
    items: [{
      id: "markdown.card.open",
      label: liveStrings.t("blockgroup.card.open"),
      icon: "fmt-open",
      run: () => sheet.open(),
    }],
  };
}

/// Le voci della misura e del posto di una scheda (T42): «Mostra come»
/// (scheda, link, riga), la larghezza (colonna, larga, tutta la pagina),
/// l'altezza della specie quando ce n'è una scritta, «Affianca». Ogni gesto
/// rilegge l'embed quando si usa, e scrive un passo d'annullamento.
/// La cella sola di un foglio che la scheda nomina, se è una (T53).
function cardCell(block: Extract<MarkdownBlock, { kind: "card" }>): boolean {
  return cellValueRef(block.page, block.subpath === null ? null : block.subpath.slice(1)) !== null;
}

/// La scheda è una cella mostrata come valore nel testo (`|value`, T53).
/// Ciò che il menu «Scheda» chiede alle schede vive della nota.
export function cardGroupHost(
  cards: Pick<LiveCards, "activateAt" | "activatesAt" | "annotateAt">,
  run: (gesture: (view: EditorView) => boolean) => boolean,
): Pick<BlockGroupHost, "activateCard" | "cardActivates" | "annotateCard"> {
  return {
    activateCard: (start) => run((view) => cards.activateAt(view, start)),
    cardActivates: (start) => run((view) => cards.activatesAt(view, start)),
    annotateCard: (start) => run((view) => cards.annotateAt(view, start)),
  };
}

function shownAsValue(block: Extract<MarkdownBlock, { kind: "card" }>): boolean {
  return cellShownAsValue(block.alias) && cardCell(block);
}

/// La parte di un intervallo di foglio che la scheda nomina (`Foglio1!A1:C3`),
/// se è una: «Stacca come tabella» (T52) vale per lei, non per un foglio
/// intero, un nome o una cella sola.
function sheetRange(block: Extract<MarkdownBlock, { kind: "card" }>): string | null {
  if (block.subpath === null || formatKindOf(block.page) !== "sheet" || cardCell(block)) return null;
  const part = block.subpath.slice(1);
  return splitSheetPart(part) === null ? null : part;
}

function cardLayout(block: Extract<MarkdownBlock, { kind: "card" }>, host: BlockGroupHost): SurfaceMenuEntry[] {
  // Una cella sola di un foglio si mostra anche come valore nel testo (T53).
  const cell = cardCell(block);
  const display = shownAsValue(block) ? "value" : liveCardDisplay(block.alias);
  const size = liveCardSize(block.alias);
  const column = (): number => {
    let width = 0;
    host.view((view) => {
      width = Math.round(columnWidthOf(view));
      return true;
    });
    return width;
  };
  const write = (change: (state: EditorState, range: NonNullable<ReturnType<typeof embedRangeAtLine>>) => TransactionSpec | null) =>
    void host.write((state) => {
      const range = embedRangeAtLine(state, Math.min(block.start, state.doc.length));
      return range ? change(state, range) : null;
    });
  const show = (as: "card" | "link" | "row" | "value"): SurfaceMenuItem => ({
    id: `markdown.card.show.${as}`,
    label: liveStrings.t(`blockgroup.card.show.${as}`),
    radio: true,
    checked: as === display,
    run: () => write((state, range) => showEmbedAt(state, range, as)),
  });
  const width = (choice: LiveCardWidth, now: LiveCardWidth, columnPx: number): SurfaceMenuItem => ({
    id: `markdown.card.width.${choice}`,
    label: liveStrings.t(`blockgroup.card.width.${choice}`),
    radio: true,
    checked: choice === now,
    run: () => write((state, range) => sizeEmbedAt(state, range, {
      // La colonna senza altezza non scrive niente: è la scheda di sempre.
      width: choice === "column" && size.height === null ? null : liveCardWidthPx(choice, columnPx),
      height: size.height,
    }, columnPx)),
  });
  const beside = host.read((state) => besideCardAt(state, Math.min(block.start, state.doc.length)));
  return [
    {
      id: "markdown.card.show",
      label: liveStrings.t("blockgroup.card.show"),
      icon: "eye",
      items: [show("card"), show("link"), show("row"), ...(cell ? [show("value")] : [])],
    },
    ...(display === "card" ? [{
      id: "markdown.card.width",
      label: liveStrings.t("blockgroup.card.width"),
      // La colonna del testo si misura quando il menu si apre, come la
      // larghezza di un'immagine.
      load: async (): Promise<SurfaceMenuEntry[]> => {
        const columnPx = column();
        const now = liveCardWidthOf(size.width, columnPx);
        return [width("column", now, columnPx), width("wide", now, columnPx), width("page", now, columnPx)];
      },
    }] : []),
    ...(display === "card" && size.height !== null ? [{
      id: "markdown.card.height",
      label: liveStrings.t("blockgroup.card.height"),
      run: () => write((state, range) => sizeEmbedAt(state, range, { width: size.width, height: null })),
    }] : []),
    // Un valore nel testo non si affianca: è una riga di testo.
    ...(display === "value" ? [] : [{
      id: "markdown.card.beside",
      label: liveStrings.t("blockgroup.card.beside"),
      icon: "fmt-columns",
      ...(beside === null || beside === "full" ? {
        enabled: false,
        description: liveStrings.t(beside === "full" ? "blockgroup.card.beside.full" : "blockgroup.card.beside.none"),
      } : {}),
      run: () => void host.write((state) => {
        const spec = besideCardAt(state, Math.min(block.start, state.doc.length));
        return spec === null || spec === "full" ? null : spec;
      }),
    }]),
  ];
}

/// I nomi dei gruppi, nella lingua dell'interfaccia.
const LABELS = {
  task: "blockgroup.task",
  callout: "blockgroup.callout",
  base: "blockgroup.base",
  transclusion: "blockgroup.transclusion",
  card: "blockgroup.card",
  table: "blockgroup.table",
  code: "blockgroup.code",
  image: "blockgroup.image",
} as const satisfies Record<BlockKind, Parameters<typeof liveStrings.t>[0]>;

/// Le voci di ogni gruppo: chi non scrive ha soltanto quelle che non scrivono.
type Build<K extends BlockKind> = (block: Extract<MarkdownBlock, { kind: K }>, host: BlockGroupHost, writable: boolean) => SurfaceMenuEntry[];

const GROUPS: { readonly [K in BlockKind]: Build<K> } = {
  // La scadenza (#134) apre il calendario, che scrive `📅 AAAA-MM-GG` in
  // fondo alla riga (`DUE_ACTION`, `due-picker.ts`). Il promemoria
  // (T36) apre la scelta del giorno e dell'ora sul compito (`REMINDER_ACTION`).
  task: (block, host, writable) => {
    if (!writable) return [];
    const toEnd = () => void host.write((state) => {
      const line = state.doc.lineAt(Math.min(block.end, state.doc.length));
      return { selection: { anchor: line.to }, scrollIntoView: true };
    });
    return [{
      id: DUE_ACTION,
      label: liveStrings.t("blockgroup.task.due"),
      icon: "fmt-date",
      action: DUE_ACTION,
      run: toEnd,
    }, {
      id: REMINDER_ACTION,
      label: liveStrings.t("blockgroup.task.reminder"),
      icon: "fmt-alarm",
      action: REMINDER_ACTION,
      run: toEnd,
    }];
  },
  callout: (block, host, writable) => writable ? [
    {
      id: "markdown.callout.type",
      label: calloutName(block.head.type),
      icon: "fmt-callout",
      description: liveStrings.t("live.callout.types"),
      items: calloutChoices(block.head.type).map((type): SurfaceMenuItem => ({
        id: `markdown.callout.type.${type}`,
        label: calloutName(type),
        radio: true,
        checked: type === block.head.type.toLowerCase(),
        run: () => void host.write((state) => setType(state, block.start, type)),
      })),
    },
    {
      id: "markdown.callout.fold",
      label: liveStrings.t("blockgroup.callout.foldable"),
      checked: block.head.fold !== null,
      run: () => void host.write((state) => toggleCalloutFoldable(state, block.start)),
    },
  ] : [],
  base: (block, host) => [{
    id: "markdown.link.open",
    label: liveStrings.t("blockgroup.base.full"),
    icon: "fmt-expand",
    run: () => host.openLink(block.page, null, null),
  }],
  // «Modifica qui» (E14) scrive nella nota d'origine: c'è dove la nota che
  // ospita si scrive, e per una sezione o un blocco, non per la nota intera.
  transclusion: (block, host, writable) => [
    {
      id: "markdown.link.open",
      label: liveStrings.t("blockgroup.transclusion.open"),
      icon: "fmt-open",
      run: () => host.openLink(block.page, block.heading, block.block),
    },
    ...(writable && host.editHere && (block.heading !== null || block.block !== null) ? [{
      id: "markdown.transclusion.edit",
      // Il blocco sincronizzato (T30) si scrive dove sta: niente «Modifica qui».
      label: liveStrings.t(block.block !== null ? "blockgroup.synced.edit" : "blockgroup.transclusion.edit"),
      run: () => void host.editHere?.(block.start),
    }] : []),
  ],
  // La scheda viva (T41): «Apri» e «Attiva» come in testata, e «Togli dalla
  // nota», che toglie l'embed e mai il file. Chi scrive ha anche (T42)
  // «Mostra come», la larghezza, l'altezza della specie e «Affianca».
  card: (block, host, writable) => [
    {
      id: "markdown.link.open",
      label: liveStrings.t("blockgroup.card.open"),
      icon: "fmt-open",
      run: () => host.openLink(block.page, block.subpath === null ? null : block.subpath.slice(1), null),
    },
    ...(host.activateCard && !shownAsValue(block) && host.cardActivates?.(block.start) !== false ? [{
      id: "markdown.card.activate",
      label: liveStrings.t("blockgroup.card.activate"),
      run: () => void host.activateCard?.(block.start),
    }] : []),
    // «Annota» (T49): la scheda in una zona lavagna, dove si disegna. Una
    // lavagna è già una zona, e un valore nel testo non è una scheda.
    ...(writable && host.annotateCard && !shownAsValue(block) && !/\.canvas$/i.test(block.page) ? [{
      id: "markdown.card.annotate",
      label: liveStrings.t("blockgroup.card.annotate"),
      icon: "pen",
      run: () => void host.annotateCard?.(block.start),
    }] : []),
    ...(writable ? cardLayout(block, host) : []),
    ...(writable && host.detachCard && sheetRange(block) !== null ? [{
      id: "markdown.card.detach",
      label: liveStrings.t("blockgroup.card.detach"),
      run: () => host.detachCard?.({ start: block.start, page: block.page, part: sheetRange(block)! }),
    }] : []),
    ...(writable ? [{
      id: "markdown.card.remove",
      label: liveStrings.t("blockgroup.card.remove"),
      run: () => void host.write((state) => removeEmbedAt(state, block.start)),
    }] : []),
  ],
  // Le azioni della tabella, coi nomi corti della barra e i tre pulsanti del
  // prototipo (`#tb-row`, `#tb-sort`, `#tb-xlsx`): Riga sotto la riga attiva,
  // Ordina crescente sulla colonna attiva, In foglio (T52). Le altre
  // operazioni stanno nel menu della griglia e in «Operazioni sulla tabella».
  // Le spegne la superficie dove non c'è una tabella da cambiare.
  table: (_block, _host, writable) => [
    { id: "markdown.table.row.after", label: liveStrings.t("blockgroup.table.row"), icon: "fmt-plus", action: "markdown.table.row.after" },
    { id: "markdown.table.sort.ascending", label: liveStrings.t("blockgroup.table.sort"), icon: "fmt-sort", action: "markdown.table.sort.ascending" },
    ...(writable ? [{ id: TABLE_SHEET_ACTION, label: liveStrings.t("blockgroup.table.sheet"), icon: "fmt-base", action: TABLE_SHEET_ACTION }] : []),
  ],
  code: (block, host, writable) => {
    const current = block.language.toLowerCase();
    const known = MENU_CODE_LANGUAGES.find(([value]) => value === current);
    const language = (value: string, label: string): SurfaceMenuItem => ({
      id: `markdown.code.language.${value || "text"}`,
      label,
      radio: true,
      checked: current === value,
      run: () => void host.write((state) => {
        const fresh = codeFenceAt(state, Math.min(block.start, state.doc.length));
        return fresh ? setLanguage(state, fresh, value) : null;
      }),
    });
    return [
      ...(writable ? [{
        id: "markdown.code.language",
        label: known?.[1] ?? (block.language || t("editor_menu.code.plain")),
        description: t("editor_menu.code.language"),
        items: [
          ...(known || block.language === "" ? [] : [{ id: "markdown.code.language.current", label: block.language, radio: true, checked: true }]),
          ...MENU_CODE_LANGUAGES.map(([value, label]) => language(value, label)),
          language("", t("editor_menu.code.plain")),
        ],
      }] : []),
      { id: "markdown.code.copy", label: liveStrings.t("blockgroup.code.copy"), icon: "copy", run: () => host.copy(block.code) },
    ];
  },
  image: (block, host, writable) => {
    if (!writable) return [];
    const width = (value: number | null, full: number): SurfaceMenuItem => ({
      id: `markdown.image.width.${value ?? "original"}`,
      label: t(value === null ? "editor_menu.image.original" : value === full ? "editor_menu.image.full" : value === IMAGE_WIDTHS.small ? "editor_menu.image.small" : "editor_menu.image.medium"),
      radio: true,
      checked: block.image.width === value,
      run: () => void host.write((state) => rewriteImage(state, block.from, block.to, { width: value })),
    });
    return [
      ...(widthWritable(block.image) ? [{
        id: "markdown.image.width",
        label: t("editor_menu.image.width"),
        // La colonna del testo si misura quando il menu si apre, non a ogni
        // cambio di blocco: è una lettura dell'impaginazione.
        load: async (): Promise<SurfaceMenuEntry[]> => {
          let full = 0;
          host.view((view) => {
            full = Math.round(view.contentDOM.clientWidth);
            return true;
          });
          return [width(IMAGE_WIDTHS.small, full), width(IMAGE_WIDTHS.medium, full), ...(full > 0 ? [width(full, full)] : []), width(null, full)];
        },
      }] : []),
      {
        id: "markdown.image.replace",
        label: liveStrings.t("blockgroup.image.alt"),
        run: () => void host.view((view) => openImageAt(view, block.from, block.to)),
      },
    ];
  },
};

/// Il gruppo «Diagramma» (prototipo `data-ctx="diagram"`, riga 1565): un
/// ```mermaid disegnato ha Stile, che apre il menu del tasto destro sotto il
/// pulsante, Sorgente, che lo apre o lo chiude, e Ingrandisci. La lingua e la
/// copia del codice restano nella testata del recinto aperto.
function diagramGroup(start: number, host: BlockGroupHost, writable: boolean): SurfaceBlockGroup {
  const gesture = (id: DiagramBarGesture, icon: string): SurfaceMenuItem => ({
    id: `markdown.diagram.${id}`,
    label: liveStrings.t(`blockgroup.diagram.${id}`),
    icon,
    run: (at) => void host.view((view) => diagramBarGesture(view, Math.min(start, view.state.doc.length), id, at)),
  });
  return {
    id: "diagram",
    label: liveStrings.t("blockgroup.diagram"),
    items: [gesture("style", "fmt-palette"), ...(writable ? [gesture("source", "fmt-code")] : []), gesture("enlarge", "fmt-expand")],
  };
}

/// Il gruppo del blocco in `pos`, o di quello della selezione quando `pos` è
/// `null`. Un gruppo senza voci (un compito in sola lettura) non c'è.
export function markdownBlockGroup(host: BlockGroupHost, pos: number | null): SurfaceBlockGroup | null {
  const block = host.read((state) => (pos === null ? selectionBlock(state) : blockAt(state, Math.min(pos, state.doc.length))));
  if (!block) return null;
  if (block.kind === "code" && block.language.toLowerCase() === "mermaid"
    && host.view((view) => drawnDiagramAt(view, Math.min(block.start, view.state.doc.length)))) {
    return diagramGroup(block.start, host, host.editable());
  }
  const build = GROUPS[block.kind] as Build<typeof block.kind>;
  const items = build(block as never, host, host.editable());
  if (items.length === 0) return null;
  // La trasclusione di un blocco è il blocco sincronizzato (T30).
  const label = block.kind === "transclusion" && block.block !== null ? "blockgroup.synced" : LABELS[block.kind];
  return { id: block.kind, label: liveStrings.t(label), items };
}
