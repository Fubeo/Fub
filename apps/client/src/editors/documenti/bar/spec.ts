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
//
// Le sezioni che qui mancano (Disegna, Layout, Tabella, Oggetto), le voci di
// Inserisci che vogliono un riquadro (tabella, immagine, disegno, forme,
// casella, equazione, link), i passi delle revisioni e i due pulsanti di
// destra arrivano con le loro parti: la riga del vassoio in `docs/TODO.md`.
import type { DocCommandState } from "../engine/protocol";
import {
  OF_INK,
  officeColors,
  officeList,
  type OfficeBarSpec,
  type OfficeControlSpec,
  type OfficeItemSpec,
  type OfficeListEntry,
  type OfficeSwatch,
} from "../../../kit/office-bar";
import { readBinding } from "../../../ui/commands";
import { barText as t, type BarKey } from "./strings";

/** Ciò che le voci leggono: il motore, il file e i due colori ricordati. */
export interface BarState {
  /** Lo stato dei comandi alla selezione; `null` finché il documento si apre. */
  readonly cmd: DocCommandState | null;
  readonly readonly: boolean;
  readonly broken: boolean;
  /** L'ultimo colore del testo dato (`#rrggbb`): il clic sul pulsante lo ridà. */
  readonly lastInk: string;
  /** L'ultimo evidenziatore dato, col nome del motore (`yellow`…). */
  readonly lastHl: string;
}

/** Uno stile di `styles.list`, come lo dà il motore. */
export interface DocStyleEntry {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly quick?: boolean;
}

/** Ciò che le voci chiedono a chi monta il vassoio. */
export interface BarDeps {
  /** Lo stato di adesso, senza i colori ricordati (li tiene lo spec). */
  read(): Omit<BarState, "lastInk" | "lastHl">;
  /** Dà un comando del motore alla selezione del riquadro; poi lo stato si rilegge. */
  send(command: string, params?: Readonly<Record<string, unknown>>): void;
  undo(step: -1 | 1): void;
  /** Gli stili del documento (`styles.list`), letti quando si apre il menu. */
  styles(): Promise<readonly DocStyleEntry[]>;
  /** «Registra» è cambiato: chi monta lo dice con un avviso. */
  tracked(on: boolean): void;
  comment(): void;
  /** Il fuoco torna al documento quando un riquadro si chiude. */
  back(): void;
  /** Il vassoio è ancora vivo (un menu letto tardi non si apre su un vassoio smontato). */
  alive(): boolean;
}

type Params = Readonly<Record<string, unknown>>;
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

const hlHex = (name: string): string => DX_HIGHLIGHTS.find(([n]) => n === name)?.[2] ?? "";

/** I comandi del motore delle voci: il vassoio chiede quali sono spenti adesso. */
export const BAR_COMMANDS: readonly string[] = [
  "para.style",
  "format.font",
  "format.size",
  "format.bold",
  "format.italic",
  "format.underline",
  "format.strikethrough",
  "format.subscript",
  "format.superscript",
  "format.color",
  "format.highlight",
  "format.clear",
  "para.bullets",
  "para.numbering",
  "para.outdent",
  "para.indent",
  "para.align",
  "para.lineSpacing",
  "references.footnote",
  "references.endnote",
  "insert.pageBreak",
  "references.toc",
  "insert.pageField",
  "review.trackChanges",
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
  };
  const key = known[name];
  return key ? t(key) : name;
}

/** Un numero con la virgola, come lo scrive il simulatore («10,5»). */
const comma = (n: number): string => String(n).replace(".", ",");

const fmt = (s: BarState): Readonly<Record<string, unknown>> => s.cmd?.format ?? {};

/** Le voci: lo spec della barra del kit, con le due regole di spegnimento in fondo. */
export function docBarSpec(deps: BarDeps): OfficeBarSpec<BarState> {
  const memo = { ink: "#d93a2b", hl: "yellow" };
  const back = (): void => deps.back();
  const list = (anchor: HTMLElement, items: readonly OfficeListEntry[], o: { label: string; w?: number }): void => {
    officeList(anchor, items, { back, ...o });
  };
  /** Spenta dal motore: il perché generico, la voce non sa dire di più. */
  const engineOff = (s: BarState, command: string): string | false =>
    s.cmd?.disabled.includes(command) === true && t("off.engine");
  const send = (command: string, params?: Params): void => deps.send(command, params);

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
  const ink = (hex: string): void => {
    if (hex) memo.ink = hex;
    send("format.color", { color: hex ? hex.replace("#", "").toUpperCase() : "auto" });
  };
  const highlight = (name: string): void => {
    if (name !== "none") memo.hl = name;
    send("format.highlight", { color: name });
  };

  const openStyles = (anchor: HTMLElement): void => {
    const style = fmt(state())["style"];
    const current = typeof style === "string" ? style : null;
    void deps.styles().then((styles) => {
      if (!deps.alive() || !anchor.isConnected) return;
      const items = styles
        .filter((st) => st.kind === "paragraph" && st.quick === true)
        .map((st) => ({ t: styleLabel(st.name), check: st.id === current, run: () => send("para.style", { style: st.id }) }));
      list(anchor, items, { label: t("styles"), w: 260 });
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
    "|",
    {
      id: "ul",
      name: t("ul"),
      key: readBinding("Mod-Shift-8"),
      icon: "list-b",
      pri: 7,
      on: (s) => s.cmd?.para?.list === "bullet",
      off: (s) => engineOff(s, "para.bullets"),
      run: () => send("para.bullets", state().cmd?.para?.list === "bullet" ? { off: true } : {}),
    },
    {
      id: "ol",
      name: t("ol"),
      key: readBinding("Mod-Shift-7"),
      icon: "list-n",
      pri: 6,
      on: (s) => s.cmd?.para?.list === "number",
      off: (s) => engineOff(s, "para.numbering"),
      run: () => send("para.numbering", state().cmd?.para?.list === "number" ? { off: true } : {}),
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
    { id: "fn", name: t("fn"), key: readBinding("Mod-Alt-f"), text: t("fn.text"), icon: "footnote", pri: 5, off: (s) => engineOff(s, "references.footnote"), run: () => send("references.footnote", {}) },
    { id: "en", name: t("en"), key: readBinding("Mod-Alt-d"), icon: "footnote", pri: 2, off: (s) => engineOff(s, "references.endnote"), run: () => send("references.endnote", {}) },
    { id: "pb", name: t("pb"), key: readBinding("Mod-Enter"), text: t("pb.text"), icon: "page-break", pri: 6, off: (s) => engineOff(s, "insert.pageBreak"), run: () => send("insert.pageBreak") },
    { id: "toc", name: t("toc"), text: t("toc"), icon: "toc", pri: 4, off: (s) => engineOff(s, "references.toc"), run: () => send("references.toc", {}) },
    { id: "pfield", name: t("pfield"), icon: "page-num", pri: 1, off: (s) => engineOff(s, "insert.pageField"), run: () => send("insert.pageField") },
  ];

  const review: Item[] = [
    {
      id: "track",
      name: t("track"),
      text: t("track.text"),
      icon: "track",
      pri: 9,
      on: (s) => s.cmd?.track === true,
      off: (s) => engineOff(s, "review.trackChanges"),
      run: () => {
        const on = state().cmd?.track !== true;
        send("review.trackChanges");
        deps.tracked(on);
      },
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

  const state = (): BarState => ({ ...deps.read(), lastInk: memo.ink, lastHl: memo.hl });
  const sections = [
    { id: "home", name: t("sec.home"), icon: "o-home", items: home },
    { id: "insert", name: t("sec.insert"), icon: "o-insert", items: insert },
    { id: "review", name: t("sec.review"), icon: "o-review", items: review },
  ];
  const left: Item[] = [
    { id: "undo", name: t("undo"), key: readBinding("Mod-z"), icon: "undo", off: (s) => s.cmd?.undo !== true && t("off.undo"), run: () => deps.undo(-1) },
    { id: "redo", name: t("redo"), key: readBinding("Mod-Shift-z"), icon: "redo", off: (s) => s.cmd?.redo !== true && t("off.redo"), run: () => deps.undo(1) },
  ];
  return { label: t("label"), state, left: guardAll(left, false), sections: sections.map((sec) => ({ ...sec, items: guardAll(sec.items, true) })) };
}

/**
 * Le due regole in fondo a `dxBarSpec`, più una: un file che non si apre
 * spegne tutto senza stati premuti, valori né colori (`DX_BROKEN_OFF`); un
 * file di sola lettura spegne le voci delle sezioni (`edits`), che lo
 * cambierebbero; finché il motore non ha dato lo stato, ogni voce aspetta.
 */
function guardAll(items: readonly Item[], edits: boolean): Item[] {
  return items.map((it) => {
    if (it === "|") return it;
    const { off, on, val, color } = it;
    return {
      ...it,
      off: (s: BarState) =>
        s.broken ? t("off.broken") : edits && s.readonly ? t("off.readonly") : !s.cmd ? t("off.opening") : off ? off(s) : false,
      ...(on ? { on: (s: BarState) => !s.broken && on(s) } : {}),
      ...(val ? { val: (s: BarState) => (s.broken ? "—" : val(s)) } : {}),
      ...(color ? { color: (s: BarState) => (s.broken ? "" : color(s)) } : {}),
    };
  });
}
