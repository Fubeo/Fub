// Le voci del vassoio del documento: `dxBarSpec` del simulatore
// (`PLAN-ui/src/docx-bar.js` 108-230) voce per voce, con gli stessi id, nomi,
// scorciatoie, icone, priorità e motivi di spegnimento, e il comando del
// motore (`vendor/wordcraft`) che ognuna dà.
//
// È l'unico posto dove le voci prendono il comportamento: `index.ts` monta la
// barra del kit con lo spec che esce di qui e non sa che cosa fa una voce.
// Lo stato (premuta, spenta, valore) viene dal motore (`DocCommandState`,
// `fub_state` del ponte): il formato dei caratteri come lo dà `format.state`,
// il paragrafo del cursore, annulla e ripeti, «Registra», e gli id che il
// motore adesso non farebbe partire.
import type { DxChosen, DxDecide } from "../context";
import type { DocCommandState, DocPageState, DocSelection, DocWrap } from "../engine/protocol";
import {
  OF_INK,
  OF_MARK,
  officeColors,
  officeList,
  type OfficeBarSpec,
  type OfficeControlSpec,
  type OfficeItemSpec,
  type OfficeListEntry,
  type OfficeSwatch,
} from "../../../kit/office-bar";
import { readBinding } from "../../../ui/commands";
import type { Lifetime } from "../../../ui/lifetime";
import { insertObjectItems } from "./insert";
import type { DocMedia } from "./media";
import { openBandForm, type Band } from "./running-form";
import { barText as t, type BarKey } from "./strings";
import { openStyleMenu, type StyleSave } from "./style-form";

/** Ciò che le voci leggono: il motore, il file e i due colori ricordati. */
export interface BarState {
  /** Lo stato dei comandi alla selezione; `null` finché il documento si apre. */
  readonly cmd: DocCommandState | null;
  readonly readonly: boolean;
  readonly broken: boolean;
  /** Lo zoom che si legge sul pulsante: 1 è il 100%. */
  readonly zoom: number;
  /** L'ultimo colore del testo dato (`#rrggbb`): il clic sul pulsante lo ridà. */
  readonly lastInk: string;
  /** L'ultimo evidenziatore dato, col nome del motore (`yellow`…). */
  readonly lastHl: string;
  /** L'oggetto scelto, per la sezione «Oggetto»; `null` se si scrive. */
  readonly chosen: DxChosen | null;
  /** Riproduci sta riscrivendo i segni. */
  readonly inkPlay?: boolean;
  /** «Copia formato» ha in mano un aspetto da dare. */
  readonly painter?: boolean;
}

/** Uno stile di `styles.list`, come lo dà il motore. */
export interface DocStyleEntry {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly quick?: boolean;
  /** Lo stile del paragrafo dopo (`w:next`). */
  readonly next?: string | null;
  /** L'aspetto risolto lungo la catena «basato su», per la galleria e il modulo; manca negli stili di tabella e di elenco. */
  readonly look?: DocStyleLook;
}

/** L'aspetto di uno stile come lo dà `styles.list` (`crates/fub-docx-wasm/src/styles.rs`). */
export interface DocStyleLook {
  readonly font: string;
  readonly size: number;
  readonly bold: boolean;
  readonly italic: boolean;
  readonly caps: boolean;
  /** `RRGGBB`, `null` per automatico. */
  readonly color: string | null;
  readonly spaceBefore?: number;
  readonly spaceAfter?: number;
  /** Il multiplo dell'interlinea; `null` quando è fissa o minima. */
  readonly lineSpacing?: number | null;
}

/** Ciò che le voci chiedono a chi monta il vassoio. */
export interface BarDeps {
  /** Lo stato di adesso, senza i colori ricordati (li tiene lo spec). */
  read(): Omit<BarState, "lastInk" | "lastHl">;
  /**
   * Dà un comando del motore alla selezione del riquadro; poi lo stato si
   * rilegge. `stay` tiene la selezione dov'era (l'intestazione cambiata dal
   * vassoio), `join` mette il comando nel passo di Annulla di prima.
   */
  send(command: string, params?: Readonly<Record<string, unknown>>, extra?: SendExtra): void;
  /** Un'azione della shell (`DOC_ACTIONS`), decisa sullo stato del suo turno. */
  act(id: string): void;
  undo(step: -1 | 1): void;
  /** Gli stili del documento (`styles.list`), letti quando si apre il menu. */
  styles(): Promise<readonly DocStyleEntry[]>;
  /** Accende (`true`) o spegne «Registra modifiche»: chi firma lo chiede il pannello delle revisioni, in un modulo sotto `from`. */
  track(on: boolean, from?: HTMLElement): void;
  /** Il modulo di uno stile ha salvato: chi monta dà i comandi `styles.*` e l'avviso con «Annulla». */
  saveStyle(save: StyleSave): void;
  comment(): void;
  /** La riga «Trova». */
  find(): void;
  /** Si scrive sulla pagina: il modo Pagina, l'unico che mostra intestazione e piè. */
  paged(): boolean;
  /** Porta il cursore a scrivere nell'intestazione (o nel piè) della pagina del cursore. */
  editBand(which: Band): void;
  /** Il riquadro dello zoom, sotto il pulsante. */
  zoom(anchor: HTMLElement): void;
  /** Nasconde l'inchiostro, o lo mostra se è nascosto (la parte «ink»). */
  hideInk(): void;
  /** Riproduci i segni, o fermali se si stanno riscrivendo (la parte «ink»). */
  replayInk(): void;
  /** Trasforma in forma i segni presi col lazo, o tutti (la parte «ink»). */
  inkShapes(): void;
  /** Accende o spegne Forma automatica (la parte «ink»). */
  inkAuto(): void;
  /** «Copia formato»: prende l'aspetto del testo scelto, o lo lascia (`painter.ts`). */
  painter(): void;
  /** Il fuoco torna al documento quando un riquadro si chiude. */
  back(): void;
  /** Un comando della sezione «Oggetto» che fa la parte `objects`: il testo alternativo, il disegno accanto, togliere. */
  object(action: "alt" | "drawing" | "remove"): void;
  /** Il vassoio è ancora vivo (un menu letto tardi non si apre su un vassoio smontato). */
  alive(): boolean;
  /** Come `send`, ma dice se il comando è riuscito (il modulo dell'equazione). */
  run(command: string, params?: Readonly<Record<string, unknown>>, extra?: SendExtra): Promise<boolean>;
  /** L'immagine e il disegno del vault (`media.ts`). */
  readonly media: DocMedia;
  /** Il modulo del link, sotto il suo pulsante. */
  link(button: HTMLElement): void;
  /** Il modulo dell'equazione scelta, sotto il suo pulsante. */
  equation(button: HTMLElement): void;
  /** La vita del vassoio: i riquadri che le voci aprono si chiudono con lui. */
  readonly lifetime: Lifetime;
}

type Params = Readonly<Record<string, unknown>>;

/** Ciò che un comando del vassoio può portare oltre ai parametri. */
export interface SendExtra {
  readonly stay?: boolean;
  readonly join?: boolean;
  /** Il tratto a cui dare il comando, quando non è quello scelto. */
  readonly selection?: DocSelection;
  /** I parametri scelti al turno del comando (`DxCommandExtra.decide`). */
  readonly decide?: DxDecide;
}
type Spec = OfficeControlSpec<BarState>;
type Item = OfficeItemSpec<BarState>;

/** I tipi di carattere del menu, coi nomi di `DX_FONTS` (`docx-model.js`) e la famiglia che li mostra. */
export const DX_FONTS: readonly (readonly [name: string, css: string])[] = [
  ["Cambria", '"Cambria", "Caladea", Georgia, serif'],
  ["Calibri", '"Calibri", "Carlito", "Hanken Grotesk", sans-serif'],
  ["Times New Roman", '"Times New Roman", "Liberation Serif", serif'],
  ["Arial", 'Arial, "Liberation Sans", sans-serif'],
  ["Courier New", '"Courier New", "Liberation Mono", monospace'],
  ["Newsreader", "Newsreader, Georgia, serif"],
  ["Hanken Grotesk", '"Hanken Grotesk", sans-serif'],
  ["IBM Plex Mono", '"IBM Plex Mono", monospace'],
];
export const DX_SIZES: readonly number[] = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];
export const DX_SPACINGS: readonly number[] = [1, 1.15, 1.5, 2, 2.5, 3];

/**
 * I colori dell'evidenziatore: quelli che il motore sa scrivere
 * (`format.highlight`, i nomi di `cmd/format.rs`, i colori di
 * `doc/props/char_props.rs`). Non sono `OF_MARK` del simulatore: in un .docx
 * l'evidenziatore ha solo questi sedici, e un colore libero si salverebbe
 * come un altro.
 */
export const DX_HIGHLIGHTS: readonly (readonly [engine: string, key: BarKey, hex: string])[] = [
  ["yellow", "hl.yellow", "#ffff00"],
  ["brightGreen", "hl.green", "#00ff00"],
  ["turquoise", "hl.cyan", "#00ffff"],
  ["pink", "hl.magenta", "#ff00ff"],
  ["blue", "hl.blue", "#0000ff"],
  ["red", "hl.red", "#ff0000"],
  ["darkBlue", "hl.darkBlue", "#000080"],
  ["teal", "hl.darkCyan", "#008080"],
  ["green", "hl.darkGreen", "#008000"],
  ["violet", "hl.darkMagenta", "#800080"],
  ["darkRed", "hl.darkRed", "#800000"],
  ["darkYellow", "hl.darkYellow", "#808000"],
  ["gray50", "hl.darkGray", "#808080"],
  ["gray25", "hl.lightGray", "#c0c0c0"],
  ["black", "hl.black", "#000000"],
];

/** I margini di «Layout»: il gruppo del motore, il nome e le misure (`DX_MARGINS`). */
export const DX_MARGINS: readonly (readonly [preset: string, name: BarKey, note: BarKey])[] = [
  ["normal", "marg.normal", "marg.normal.note"],
  ["narrow", "marg.narrow", "marg.narrow.note"],
  ["moderate", "marg.moderate", "marg.moderate.note"],
  ["wide", "marg.wide", "marg.wide.note"],
];
/** Le carte di «Layout», col nome che il motore dà e riconosce (`DX_PAPER`). */
export const DX_PAPER: readonly (readonly [engine: string, name: BarKey, note: BarKey])[] = [
  ["A4", "paper.a4", "paper.a4.note"],
  ["A5", "paper.a5", "paper.a5.note"],
  ["Letter", "paper.letter", "paper.letter.note"],
];

const hlHex = (name: string): string => DX_HIGHLIGHTS.find(([n]) => n === name)?.[2] ?? "";

/** I comandi del motore delle voci: il vassoio chiede quali sono spenti adesso. */
export const BAR_COMMANDS: readonly string[] = [
  "para.style",
  "format.font",
  "format.size",
  "format.growFont",
  "format.shrinkFont",
  "format.bold",
  "format.italic",
  "format.underline",
  "format.strikethrough",
  "format.subscript",
  "format.superscript",
  "format.color",
  "format.highlight",
  "format.clear",
  "edit.pasteFormat",
  "para.bullets",
  "para.numbering",
  "para.outdent",
  "para.indent",
  "para.align",
  "para.lineSpacing",
  "references.footnote",
  "references.endnote",
  "insert.table",
  "insert.shape",
  "insert.textBox",
  "insert.equation",
  "insert.picture",
  "insert.link",
  "insert.removeLink",
  "equation.set",
  "insert.pageBreak",
  "text.columnBreak",
  "references.toc",
  "insert.pageField",
  "insert.header",
  "insert.footer",
  "insert.pageNumber",
  "layout.margins",
  "layout.orientation",
  "layout.size",
  "review.trackChanges",
  "review.previousChange",
  "review.nextChange",
  "review.accept",
  "review.reject",
  "review.acceptAll",
  "review.rejectAll",
  "table.insertRowAbove",
  "table.insertRowBelow",
  "table.insertColumnLeft",
  "table.insertColumnRight",
  "table.moveRow",
  "table.moveColumn",
  "table.merge",
  "table.split",
  "table.deleteRow",
  "table.deleteColumn",
  "table.deleteTable",
  "arrange.wrap",
  "shape.fill",
  "shape.outline",
  "object.altText",
];

/** Dove vanno le righe e le colonne scelte: il verso, il comando del motore e l'accordo di prima. */
export const CELL_MOVES: readonly {
  readonly way: "up" | "down" | "left" | "right";
  readonly name: BarKey;
  readonly command: string;
  readonly by: -1 | 1;
  readonly chord: string;
}[] = [
  { way: "up", name: "row.up", command: "table.moveRow", by: -1, chord: "Mod-Alt-ArrowUp" },
  { way: "down", name: "row.down", command: "table.moveRow", by: 1, chord: "Mod-Alt-ArrowDown" },
  { way: "left", name: "col.toLeft", command: "table.moveColumn", by: -1, chord: "Mod-Alt-ArrowLeft" },
  { way: "right", name: "col.toRight", command: "table.moveColumn", by: 1, chord: "Mod-Alt-ArrowRight" },
];

/** In quante parti si divide una cella dal menu. */
export const CELL_SPLITS: readonly { readonly name: BarKey; readonly columns: number; readonly rows: number }[] = [
  { name: "split.cols2", columns: 2, rows: 1 },
  { name: "split.cols3", columns: 3, rows: 1 },
  { name: "split.rows2", columns: 1, rows: 2 },
];

/** Più celle scelte si dividono una per una: unirle prima ne mischierebbe il testo. */
export const splitParams = (x: { readonly columns: number; readonly rows: number }): Params => ({
  columns: x.columns,
  rows: x.rows,
  mergeFirst: false,
});

/**
 * Come il testo gira intorno all'oggetto, nell'ordine della cornice
 * (`DX_WRAPS` di `docx-cmd.js`), col nome del motore (`arrange.wrap`).
 */
export const DX_WRAPS: readonly (readonly [engine: DocWrap, id: string, name: BarKey, icon: string])[] = [
  ["inline", "inline", "wrap.inline", "wrap-inline"],
  ["square", "square", "wrap.square", "wrap-square"],
  ["topAndBottom", "topbot", "wrap.topbot", "wrap-topbot"],
  ["inFrontOfText", "front", "wrap.front", "wrap-front"],
  ["behindText", "behind", "wrap.behind", "wrap-behind"],
];

/** Il nome di uno stile come lo legge chi usa Fub: quelli di Word nella lingua della shell. */
export function styleLabel(name: string): string {
  const heading = /^Heading ([1-9])$/.exec(name);
  if (heading) return t("style.Heading", { n: heading[1]! });
  const known: Readonly<Record<string, BarKey>> = {
    Normal: "style.Normal",
    Title: "style.Title",
    Subtitle: "style.Subtitle",
    Quote: "style.Quote",
    "Intense Quote": "style.IntenseQuote",
    "List Paragraph": "style.ListParagraph",
    "No Spacing": "style.NoSpacing",
    Caption: "style.Caption",
    Header: "style.Header",
    Footer: "style.Footer",
  };
  const key = known[name];
  return key ? t(key) : name;
}

/** Un numero con la virgola, come lo scrive il simulatore («10,5»). */
const comma = (n: number): string => String(n).replace(".", ",");

const fmt = (s: BarState): Readonly<Record<string, unknown>> => s.cmd?.format ?? {};

/** I due colori ricordati e il modo di darli: gli stessi per il vassoio e la mini-barra. */
export interface TextColors {
  readonly memo: { readonly ink: string; readonly hl: string };
  /** Dà un colore al testo (`#rrggbb`) e lo ricorda; vuoto è «Automatico». */
  ink(hex: string): void;
  /** Dà un evidenziatore, col nome del motore, e lo ricorda; `none` lo toglie. */
  highlight(name: string): void;
}

export function textColors(send: BarDeps["send"]): TextColors {
  const memo = { ink: "#d93a2b", hl: "yellow" };
  return {
    memo,
    ink(hex) {
      if (hex) memo.ink = hex;
      send("format.color", { color: hex ? hex.replace("#", "").toUpperCase() : "auto" });
    },
    highlight(name) {
      if (name !== "none") memo.hl = name;
      send("format.highlight", { color: name });
    },
  };
}

/** Le voci: lo spec della barra del kit, con le due regole di spegnimento in fondo. */
export function docBarSpec(deps: BarDeps, colors: TextColors): OfficeBarSpec<BarState> {
  const { memo, ink, highlight } = colors;
  const back = (): void => deps.back();
  const list = (anchor: HTMLElement, items: readonly OfficeListEntry[], o: { label: string; w?: number }): void => {
    officeList(anchor, items, { back, ...o });
  };
  /** Spenta dal motore: il perché generico, la voce non sa dire di più. */
  const engineOff = (s: BarState, command: string): string | false =>
    s.cmd?.disabled.includes(command) === true && t("off.engine");
  const send = (command: string, params?: Params, extra?: SendExtra): void => deps.send(command, params, extra);

  const toggle = (id: string, name: BarKey, chord: string, command: string, key: string, glyph: { glyph?: string; gcls?: string; icon?: string }, pri: number): Spec => ({
    id,
    name: t(name),
    key: readBinding(chord),
    ...glyph,
    pri,
    on: (s) => fmt(s)[key] === true,
    off: (s) => engineOff(s, command),
    run: () => send(command),
  });
  const align = (id: string, value: string, name: BarKey, chord: string, icon: string, pri: number): Spec => ({
    id,
    name: t(name),
    key: readBinding(chord),
    icon,
    pri,
    on: (s) => s.cmd?.para?.align === value,
    off: (s) => engineOff(s, "para.align"),
    run: () => send("para.align", { value }),
  });

  const openStyles = (anchor: HTMLElement): void => {
    const s = state();
    const f = fmt(s);
    const style = f["style"];
    const str = (k: string): string | undefined => (typeof f[k] === "string" ? (f[k] as string) : undefined);
    const num = (k: string): number | undefined => (typeof f[k] === "number" ? (f[k] as number) : undefined);
    const bool = (k: string): boolean | undefined => (typeof f[k] === "boolean" ? (f[k] as boolean) : undefined);
    const color = str("color");
    void deps.styles().then((styles) => {
      if (!deps.alive() || !anchor.isConnected) return;
      openStyleMenu(anchor, {
        styles,
        current: typeof style === "string" ? style : null,
        under: {
          font: str("font"),
          size: num("size"),
          bold: bool("bold"),
          italic: bool("italic"),
          color: color === undefined ? undefined : color === "auto" ? "" : color,
        },
        editable: engineOff(s, "para.style") === false,
        apply: (id) => send("para.style", { style: id }),
        save: (v) => deps.saveStyle(v),
        back,
      });
    });
  };

  const home: Item[] = [
    {
      id: "style",
      name: t("style"),
      val: (s) => {
        const name = fmt(s)["styleName"];
        return typeof name === "string" ? styleLabel(name) : s.cmd ? "" : t("style.Normal");
      },
      w: 124,
      pri: 8,
      off: (s) => engineOff(s, "para.style"),
      open: (b) => openStyles(b),
    },
    {
      id: "font",
      name: t("font"),
      val: (s) => {
        const font = fmt(s)["font"];
        return typeof font === "string" ? font : s.cmd ? "" : "Calibri";
      },
      w: 120,
      pri: 3,
      off: (s) => engineOff(s, "format.font"),
      open: (b) => {
        const f = fmt(state());
        const shownAs = typeof f["fontShownAs"] === "string" ? f["fontShownAs"] : "";
        list(
          b,
          DX_FONTS.map(([name, css]) => ({
            t: name,
            style: `font-family:${css};font-size:14.5px`,
            d: f["font"] === name && shownAs && shownAs !== name ? t("font.shownAs", { font: shownAs }) : "",
            check: f["font"] === name,
            run: () => send("format.font", { name }),
          })),
          { label: t("font"), w: 220 },
        );
      },
    },
    {
      id: "size",
      name: t("size"),
      val: (s) => {
        const size = fmt(s)["size"];
        return typeof size === "number" ? comma(size) : s.cmd ? "" : "11";
      },
      w: 50,
      pri: 6,
      off: (s) => engineOff(s, "format.size"),
      open: (b) => {
        const size = fmt(state())["size"];
        list(b, DX_SIZES.map((n) => ({ t: String(n), check: size === n, run: () => send("format.size", { size: n }) })), { label: t("size"), w: 84 });
      },
    },
    "|",
    toggle("b", "bold", "Mod-b", "format.bold", "bold", { glyph: t("glyph.bold"), gcls: "" }, 9),
    toggle("i", "italic", "Mod-i", "format.italic", "italic", { glyph: t("glyph.italic"), gcls: "i" }, 9),
    toggle("u", "underline", "Mod-u", "format.underline", "underline", { glyph: t("glyph.underline"), gcls: "u" }, 8),
    toggle("s", "strike", "Mod-Shift-x", "format.strikethrough", "strike", { glyph: t("glyph.strike"), gcls: "s" }, 3),
    toggle("sub", "sub", "Mod-=", "format.subscript", "subscript", { icon: "x-sub" }, 1),
    toggle("sup", "sup", "Mod-Shift-=", "format.superscript", "superscript", { icon: "x-sup" }, 1),
    "|",
    {
      id: "ink",
      name: t("ink"),
      glyph: "A",
      pri: 6,
      color: (s) => s.lastInk,
      off: (s) => engineOff(s, "format.color"),
      run: () => ink(memo.ink),
      arrow: (b) => {
        officeColors(b, { back, label: t("ink"), colors: OF_INK, none: t("ink.auto"), cur: memo.ink, pick: (c) => ink(c) });
      },
    },
    {
      id: "hl",
      name: t("hl"),
      icon: "highlighter",
      pri: 7,
      color: (s) => hlHex(s.lastHl),
      off: (s) => engineOff(s, "format.highlight"),
      run: () => highlight(memo.hl),
      arrow: (b) => {
        const colors: readonly OfficeSwatch[] = DX_HIGHLIGHTS.map(([, key, hex]) => [t(key), hex] as const);
        officeColors(b, {
          back,
          label: t("hl"),
          colors,
          none: t("hl.none"),
          cur: hlHex(memo.hl),
          pick: (c) => highlight(c ? DX_HIGHLIGHTS.find(([, , hex]) => hex === c.toLowerCase())?.[0] ?? "none" : "none"),
        });
      },
    },
    { id: "clear", name: t("clear"), icon: "clear-format", pri: 2, off: (s) => engineOff(s, "format.clear"), run: () => send("format.clear") },
    // Nel simulatore non c'è: era nella barra di prima, e chi la usava la ritrova qui.
    {
      id: "painter",
      name: t("painter"),
      icon: "painter",
      pri: 1,
      on: (s) => s.painter === true,
      inHand: true,
      off: (s) => engineOff(s, "edit.pasteFormat"),
      run: () => {
        deps.painter();
        back();
      },
    },
    "|",
    {
      id: "ul",
      name: t("ul"),
      key: readBinding("Mod-Shift-8"),
      icon: "list-b",
      pri: 7,
      on: (s) => s.cmd?.para?.list === "bullet",
      off: (s) => engineOff(s, "para.bullets"),
      run: () => deps.act("markdown.list.bullet"),
    },
    {
      id: "ol",
      name: t("ol"),
      key: readBinding("Mod-Shift-7"),
      icon: "list-n",
      pri: 6,
      on: (s) => s.cmd?.para?.list === "number",
      off: (s) => engineOff(s, "para.numbering"),
      run: () => deps.act("markdown.list.ordered"),
    },
    {
      id: "ind-",
      name: t("ind.less"),
      key: readBinding("Mod-Shift-m"),
      icon: "indent-less",
      pri: 2,
      off: (s) => (s.cmd?.para && s.cmd.para.indent <= 0 && s.cmd.para.level <= 0 ? t("off.margin") : engineOff(s, "para.outdent")),
      run: () => send("para.outdent"),
    },
    { id: "ind+", name: t("ind.more"), key: readBinding("Mod-m"), icon: "indent-more", pri: 2, off: (s) => engineOff(s, "para.indent"), run: () => send("para.indent") },
    "|",
    align("al-l", "left", "al.left", "Mod-l", "al-left", 5),
    align("al-c", "center", "al.center", "Mod-e", "al-center", 5),
    align("al-r", "right", "al.right", "Mod-r", "al-right", 4),
    align("al-j", "justify", "al.justify", "Mod-j", "al-just", 4),
    {
      id: "ls",
      name: t("spacing"),
      icon: "spacing",
      pri: 3,
      off: (s) => engineOff(s, "para.lineSpacing"),
      menu: (s) =>
        DX_SPACINGS.map((v) => {
          const chord = ({ 1: "Mod-1", 1.5: "Mod-5", 2: "Mod-2" } as Readonly<Record<number, string>>)[v];
          return {
            label: comma(v),
            ...(chord ? { hint: readBinding(chord) } : {}),
            choice: "radio" as const,
            checked: s.cmd?.para?.lineSpacing === v,
            run: () => send("para.lineSpacing", { value: v }),
          };
        }),
    },
  ];

  const insert: Item[] = [
    ...insertObjectItems(deps, engineOff),
    "|",
    { id: "fn", name: t("fn"), key: readBinding("Mod-Alt-f"), text: t("fn.text"), icon: "footnote", pri: 5, off: (s) => engineOff(s, "references.footnote"), run: () => send("references.footnote", {}) },
    { id: "en", name: t("en"), key: readBinding("Mod-Alt-d"), icon: "footnote", pri: 2, off: (s) => engineOff(s, "references.endnote"), run: () => send("references.endnote", {}) },
    { id: "pb", name: t("pb"), key: readBinding("Mod-Enter"), text: t("pb.text"), icon: "page-break", pri: 6, off: (s) => engineOff(s, "insert.pageBreak"), run: () => send("insert.pageBreak") },
    { id: "toc", name: t("toc"), text: t("toc"), icon: "toc", pri: 4, off: (s) => engineOff(s, "references.toc"), run: () => send("references.toc", {}) },
    { id: "pfield", name: t("pfield"), icon: "page-num", pri: 1, off: (s) => engineOff(s, "insert.pageField"), run: () => send("insert.pageField") },
  ];

  // «Disegna»: gli attrezzi stanno nell'astuccio, che c'è con la sezione (`ink/strip.ts`); qui ciò che vale
  // per tutti i segni. Le voci le fa la parte «ink».
  const noInk = (s: BarState): string | false => !s.cmd?.ink.any && t("off.ink");
  const draw: Item[] = [
    { id: "k-play", name: t("draw.play"), text: t("draw.play.text"), icon: "replay", pri: 7, on: (s) => s.inkPlay === true, off: (s) => !s.inkPlay && noInk(s), run: () => deps.replayInk() },
    { id: "k-shape", name: t("draw.shape"), text: t("draw.shape"), icon: "shapes", pri: 6, off: noInk, run: () => deps.inkShapes() },
    "|",
    { id: "k-auto", name: t("draw.auto"), text: t("draw.auto.text"), icon: "shape-auto", pri: 5, on: (s) => s.cmd?.ink.auto === true, run: () => deps.inkAuto() },
    {
      id: "k-hide",
      name: t("ink.hide"),
      text: t("ink.hide.text"),
      icon: "eyeoff",
      pri: 4,
      on: (s) => s.cmd?.ink.hidden === true,
      off: (s) => !s.cmd?.ink.any && !s.cmd?.ink.hidden && t("off.ink"),
      run: () => deps.hideInk(),
    },
  ];

  /**
   * Una scelta fra più: il menu segna quella di adesso, che non si ridà. Lo si decide al turno del
   * comando: la spunta può essere di prima di una scelta appena fatta.
   */
  const choice = (label: string, note: string, is: (page: DocPageState | undefined) => boolean, s: BarState, command: string, params: Params, extra?: SendExtra) => ({
    label,
    ...(note ? { description: note } : {}),
    choice: "radio" as const,
    checked: is(s.cmd?.page),
    run: () => send(command, undefined, { ...extra, decide: async (turn) => (is((await turn.state([])).page) ? null : params) }),
  });
  /** «Intestazione» e «Piè di pagina»: accese se ci sono, il modulo per il testo (`dxRunning`). */
  const band = (which: Band, pri: number): Item => {
    const [set, remove] = which === "head" ? ["insert.header", "insert.removeHeader"] : ["insert.footer", "insert.removeFooter"];
    return {
      id: which,
      name: t(which),
      text: t(which),
      icon: which === "head" ? "page-head" : "page-foot",
      pri,
      on: (s) => (which === "head" ? s.cmd?.page.header : s.cmd?.page.footer) != null,
      off: (s) => engineOff(s, set),
      open: (anchor) => {
        const page = state().cmd?.page;
        openBandForm(anchor, {
          which,
          band: (which === "head" ? page?.header : page?.footer) ?? null,
          sections: page?.sections ?? 1,
          paged: deps.paged(),
          toggle: (on, text) => (on ? send(set, { text }, { stay: true }) : send(remove, undefined, { stay: true })),
          write: (text, join) => send(set, { text }, { stay: true, join }),
          page: () => deps.editBand(which),
          back,
        });
      },
    };
  };
  const layout: Item[] = [
    {
      id: "marg",
      name: t("marg"),
      text: t("marg"),
      icon: "margins",
      pri: 9,
      off: (s) => engineOff(s, "layout.margins"),
      menu: (s) => DX_MARGINS.map(([preset, name, note]) => choice(t(name), t(note), (page) => page?.margins === preset, s, "layout.margins", { preset })),
    },
    {
      id: "orient",
      name: t("orient"),
      text: t("orient"),
      icon: "orient",
      pri: 7,
      off: (s) => engineOff(s, "layout.orientation"),
      menu: (s) => [
        choice(t("orient.portrait"), "", (page) => page?.landscape === false, s, "layout.orientation", { value: "portrait" }),
        choice(t("orient.landscape"), "", (page) => page?.landscape === true, s, "layout.orientation", { value: "landscape" }),
      ],
    },
    {
      id: "paper",
      name: t("paper"),
      text: t("paper"),
      icon: "paper",
      pri: 6,
      off: (s) => engineOff(s, "layout.size"),
      menu: (s) => DX_PAPER.map(([engine, name, note]) => choice(t(name), t(note), (page) => page?.paper === engine, s, "layout.size", { name: engine })),
    },
    "|",
    band("head", 5),
    band("foot", 4),
    {
      id: "pnum",
      name: t("pnum"),
      text: t("pnum.text"),
      icon: "page-num",
      pri: 3,
      off: (s) => engineOff(s, "insert.pageNumber"),
      menu: (s) => {
        // Le parole di «Pagina 1 di 2» nella lingua di Fub: il motore riconosce
        // il numero che ha messo con queste, e lo cambia invece di aggiungerne un altro.
        const words = [t("pnum.before"), t("pnum.between")];
        const pick = (key: BarKey, id: DocPageState["number"], params: Params) =>
          choice(t(key), "", (page) => page?.number === id, s, "insert.pageNumber", { ...params, words }, { stay: true });
        return [
          pick("pnum.none", "none", { remove: true }),
          pick("pnum.center", "center", { align: "center" }),
          pick("pnum.right", "right", { align: "right" }),
          pick("pnum.of", "of", { format: "x of y" }),
        ];
      },
    },
  ];

  /** Le revisioni: i passi e «tutte» ne vogliono almeno una, Accetta e Rifiuta il cursore sopra. */
  const anyChange = (s: BarState, command: string): string | false => (s.cmd?.changes ? engineOff(s, command) : t("off.noChanges"));
  const onChange = (s: BarState, command: string): string | false => (s.cmd?.change ? engineOff(s, command) : t("off.notOnChange"));
  const review: Item[] = [
    {
      id: "track",
      name: t("track"),
      text: t("track.text"),
      icon: "track",
      pri: 9,
      on: (s) => s.cmd?.track === true,
      off: (s) => engineOff(s, "review.trackChanges"),
      run: (b) => deps.track(state().cmd?.track !== true, b),
    },
    "|",
    { id: "rv-p", name: t("rv.prev"), icon: "caret-up", pri: 5, off: (s) => anyChange(s, "review.previousChange"), run: () => send("review.previousChange") },
    { id: "rv-n", name: t("rv.next"), icon: "caret-down", pri: 6, off: (s) => anyChange(s, "review.nextChange"), run: () => send("review.nextChange") },
    { id: "rv-a", name: t("rv.accept"), text: t("rv.accept"), icon: "check", pri: 8, off: (s) => onChange(s, "review.accept"), run: () => send("review.accept") },
    { id: "rv-r", name: t("rv.reject"), text: t("rv.reject"), icon: "close", pri: 8, off: (s) => onChange(s, "review.reject"), run: () => send("review.reject") },
    {
      id: "rv-all",
      name: t("rv.all"),
      icon: "more",
      pri: 4,
      plain: true,
      off: (s) => anyChange(s, "review.acceptAll"),
      menu: () => [
        { label: t("rv.acceptAll"), icon: "check", run: () => send("review.acceptAll") },
        { label: t("rv.rejectAll"), icon: "close", run: () => send("review.rejectAll") },
      ],
    },
    "|",
    {
      id: "cm",
      name: t("comment"),
      key: readBinding("Mod-Alt-m"),
      text: t("comment.text"),
      icon: "comment-add",
      pri: 7,
      off: (s) => s.cmd?.selection !== true && t("off.noSelection"),
      run: () => deps.comment(),
    },
  ];

  const cell = (id: string, name: BarKey, text: BarKey, icon: string, command: string, pri = 6): Spec => ({
    id,
    name: t(name),
    text: t(text),
    icon,
    pri,
    off: (s) => engineOff(s, command),
    run: () => send(command),
  });
  const table: Item[] = [
    cell("tr-a", "row.above", "row.above.text", "caret-up", "table.insertRowAbove"),
    cell("tr-b", "row.below", "row.below.text", "caret-down", "table.insertRowBelow"),
    cell("tc-l", "col.left", "col.left.text", "caret-left", "table.insertColumnLeft", 3),
    cell("tc-r", "col.right", "col.right.text", "caret-right", "table.insertColumnRight", 3),
    "|",
    // Spostare, unire e dividere non sono nel simulatore: li aveva la barra di prima.
    {
      id: "t-mv",
      name: t("move"),
      text: t("move.text"),
      icon: "cell-size",
      pri: 4,
      off: (s) => {
        const c = s.cmd?.cells;
        return engineOff(s, "table.moveRow") || (!(c?.up || c?.down || c?.left || c?.right) && t("off.move"));
      },
      menu: (s) =>
        CELL_MOVES.map((m) => ({
          label: t(m.name),
          hint: readBinding(m.chord),
          disabled: s.cmd?.cells?.[m.way] !== true,
          run: () => send(m.command, { by: m.by }),
        })),
    },
    {
      id: "t-mg",
      name: t("cells.merge"),
      text: t("cells.merge.text"),
      icon: "cells-merge",
      pri: 4,
      off: (s) => engineOff(s, "table.merge") || (s.cmd?.cells?.merge !== true && t("off.merge")),
      run: () => send("table.merge"),
    },
    {
      id: "t-sp",
      name: t("cells.split"),
      text: t("cells.split.text"),
      icon: "cells-split",
      pri: 3,
      off: (s) => engineOff(s, "table.split") || (s.cmd?.cells?.split !== true && t("off.split")),
      menu: (s) =>
        CELL_SPLITS.map((x) => ({
          label: t(x.name),
          disabled: x.rows > 1 && s.cmd?.cells?.halve !== true,
          run: () => send("table.split", splitParams(x)),
        })),
    },
    "|",
    {
      id: "td-x",
      name: t("del"),
      text: t("del"),
      icon: "trash",
      pri: 5,
      off: (s) => engineOff(s, "table.deleteTable"),
      menu: () => [
        { label: t("del.row"), run: () => send("table.deleteRow") },
        { label: t("del.col"), run: () => send("table.deleteColumn") },
        { label: t("del.table"), icon: "trash", danger: true, separator: true, run: () => send("table.deleteTable") },
      ],
    },
  ];

  // Cercare e lo zoom non cambiano il documento: si usano anche in sola lettura e mentre il
  // motore apre il file; spenti solo dove non c'è una carta da ingrandire o
  // dove cercare.
  const right: Item[] = [
    { id: "find", name: t("find"), key: readBinding("Mod-f"), icon: "search", run: () => deps.find() },
    {
      id: "zoom",
      name: t("zoom"),
      label: true,
      cls: "of-zb",
      off: (s) => s.broken && t("off.broken"),
      val: (s) => (s.broken ? "—" : `${Math.round(s.zoom * 100)}%`),
      open: (b) => deps.zoom(b),
    },
  ];

  // «Oggetto» (`dxBarSpec`, la linguetta `obj`): una per tutti gli oggetti, coi
  // comandi del tipo scelto (`when`).
  const kind = (s: BarState): string => s.chosen?.kind ?? "";
  const tinted = (s: BarState): boolean => kind(s) === "shape" || kind(s) === "text";
  const engineHex = (c: string): string | null => (c ? c.replace(/^#/, "").toUpperCase() : null);
  const object: Item[] = [
    ...DX_WRAPS.map(
      ([engine, id, name, icon]): Item => ({
        id: `ow-${id}`,
        name: t(name),
        text: t(`${name}.text` as BarKey),
        icon,
        pri: engine === "inline" || engine === "square" ? 8 : 6,
        when: (s) => kind(s) !== "equation",
        on: (s) => s.chosen?.wrap === engine,
        off: (s) => engineOff(s, "arrange.wrap"),
        run: () => {
          if (state().chosen?.wrap !== engine) send("arrange.wrap", { wrap: engine });
        },
      }),
    ),
    "|",
    {
      id: "o-fill",
      name: t("o.fill"),
      text: t("o.fill"),
      icon: "bucket",
      pri: 5,
      when: tinted,
      off: (s) => engineOff(s, "shape.fill"),
      open: (b) => officeColors(b, { back, label: t("o.fill"), colors: OF_MARK, none: t("o.fill.none"), pick: (c) => send("shape.fill", { color: engineHex(c) }) }),
    },
    {
      id: "o-line",
      name: t("o.line"),
      text: t("o.line"),
      icon: "pencil",
      pri: 5,
      when: tinted,
      off: (s) => engineOff(s, "shape.outline"),
      open: (b) => officeColors(b, { back, label: t("o.line.label"), colors: OF_INK, none: t("o.line.none"), pick: (c) => send("shape.outline", { color: engineHex(c) }) }),
    },
    { id: "o-ed", name: t("o.drawing"), text: t("o.edit"), icon: "pencil", pri: 7, when: (s) => s.chosen?.drawing === true, run: () => deps.object("drawing") },
    { id: "o-eq", name: t("o.equation"), text: t("o.edit"), icon: "equation", pri: 8, when: (s) => kind(s) === "equation", off: (s) => engineOff(s, "equation.set"), open: (b) => deps.equation(b) },
    { id: "o-alt", name: t("o.alt"), text: t("o.alt"), icon: "text", pri: 4, when: (s) => kind(s) !== "equation", off: (s) => engineOff(s, "object.altText"), run: () => deps.object("alt") },
    "|",
    { id: "o-x", name: t("o.remove"), icon: "trash", pri: 4, run: () => deps.object("remove") },
  ];

  const state = (): BarState => ({ ...deps.read(), lastInk: memo.ink, lastHl: memo.hl });
  const sections = [
    { id: "home", name: t("sec.home"), icon: "o-home", items: home },
    { id: "insert", name: t("sec.insert"), icon: "o-insert", items: insert },
    { id: "draw", name: t("sec.draw"), icon: "nib", items: draw },
    { id: "layout", name: t("sec.layout"), icon: "o-layout", items: layout },
    { id: "review", name: t("sec.review"), icon: "o-review", items: review },
    { id: "table", name: t("sec.table"), icon: "table", ctx: true, when: (s: BarState) => !s.broken && s.cmd?.table === true, items: table },
    { id: "obj", name: t("sec.obj"), icon: "image", ctx: true, when: (s: BarState) => !s.broken && s.chosen !== null, items: object },
  ];
  const left: Item[] = [
    { id: "undo", name: t("undo"), key: readBinding("Mod-z"), icon: "undo", off: (s) => s.cmd?.undo !== true && t("off.undo"), run: () => deps.undo(-1) },
    { id: "redo", name: t("redo"), key: readBinding("Mod-Shift-z"), icon: "redo", off: (s) => s.cmd?.redo !== true && t("off.redo"), run: () => deps.undo(1) },
  ];
  return { label: t("label"), state, left: guardAll(left), sections: sections.map((sec) => ({ ...sec, items: guardAll(sec.items) })), right };
}

/**
 * Le due regole in fondo a `dxBarSpec`, più una: un file che non si apre
 * spegne tutto senza stati premuti, valori né colori (`DX_BROKEN_OFF`); un
 * file di sola lettura spegne le voci delle sezioni e Annulla e Ripeti, che
 * lo cambierebbero; finché il motore non ha dato lo stato, ogni voce aspetta.
 */
function guardAll(items: readonly Item[]): Item[] {
  return items.map((it) => {
    if (it === "|") return it;
    const { off, on, val, color } = it;
    return {
      ...it,
      off: (s: BarState) =>
        s.broken ? t("off.broken") : s.readonly ? t("off.readonly") : !s.cmd ? t("off.opening") : off ? off(s) : false,
      ...(on ? { on: (s: BarState) => !s.broken && on(s) } : {}),
      ...(val ? { val: (s: BarState) => (s.broken ? "—" : val(s)) } : {}),
      ...(color ? { color: (s: BarState) => (s.broken ? "" : color(s)) } : {}),
    };
  });
}
