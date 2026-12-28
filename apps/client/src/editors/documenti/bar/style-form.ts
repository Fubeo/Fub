// La galleria degli stili coi nomi nel loro aspetto e il modulo che crea o
// cambia uno stile: `dxStyleCss`, `dxStyleMenu` e `dxStyleForm` di
// `PLAN-ui/src/docx-cmd.js` (righe 79-149), con le classi `dx-stl`/`dx-stf`
// che il tema ha già.
//
// Differenze dal simulatore, ognuna perché l'app la vuole:
// - il modulo si fa con `createElement` e non con `innerHTML`: nome dello
//   stile e carattere vengono dal documento, che non è fidato;
// - l'aspetto di uno stile lo dà il worker già risolto lungo la catena
//   «basato su» (`look` di `styles.list`, `crates/fub-docx-wasm/src/styles.rs`):
//   il simulatore lo leggeva dal suo modello;
// - salvare non cambia il modello qui: lo fa chi monta il vassoio coi comandi
//   `styles.create` e `styles.modify` del motore, in un passo solo di Annulla;
// - il nome di uno stile di serie si mostra tradotto («Titolo 1») ma si manda
//   al motore solo se la persona lo cambia: Word riconosce gli stili di serie
//   dal nome inglese;
// - l'anteprima prende l'aspetto da `style.cssText` e non dall'attributo
//   `style`, che la CSP dell'app (`style-src-attr 'none'`) scarta;
// - il pulsante «Salva» ha `of-btn-pri`, il nome del `.go` del simulatore
//   nel resto del vassoio.
import { OF_INK, ofNight, officeList, officePop, officePopOff, type OfficeListEntry } from "../../../kit/office-bar";
import { DX_FONTS, DX_SPACINGS, styleLabel, type DocStyleEntry, type DocStyleLook } from "./spec";
import { barText as t } from "./strings";

/** Ciò che il modulo manda a chi monta il vassoio quando si salva. */
export interface StyleSave {
  /** Lo stile da cambiare; `null` ne crea uno dal testo scelto. */
  readonly id: string | null;
  /** Il nome nuovo; `null` lascia quello di prima (uno stile di serie resta di serie). */
  readonly name: string | null;
  /** Il nome come lo vede la persona, per l'avviso. */
  readonly shown: string;
  /**
   * L'aspetto: di uno stile che c'è solo ciò che è cambiato nel modulo, così
   * quello che eredita, o che il modulo non sa mostrare, resta com'è.
   */
  readonly look: Partial<StyleLook>;
  /** Lo stile del paragrafo dopo; quello stesso per «Lo stesso». Assente: non è cambiato. */
  readonly next?: string | null;
}

export interface StyleLook {
  readonly font: string;
  readonly size: number;
  readonly bold: boolean;
  readonly italic: boolean;
  readonly caps: boolean;
  /** `RRGGBB`, o vuoto per automatico. */
  readonly color: string;
  readonly spaceBefore: number;
  readonly spaceAfter: number;
  readonly lineSpacing: number;
}

const LOOK_KEYS = ["font", "size", "bold", "italic", "caps", "color", "spaceBefore", "spaceAfter", "lineSpacing"] as const satisfies readonly (keyof StyleLook)[];

/** Come appare il testo sotto il cursore: il vestito di «Aggiorna dal testo scelto». */
export interface TextLook {
  readonly font?: string;
  readonly size?: number;
  readonly bold?: boolean;
  readonly italic?: boolean;
  /** `RRGGBB`, o vuoto per automatico. */
  readonly color?: string;
}

export interface StyleMenuOptions {
  readonly styles: readonly DocStyleEntry[];
  /** L'id dello stile del paragrafo del cursore. */
  readonly current: string | null;
  /** Il testo sotto il cursore (dallo stato del motore). */
  readonly under: TextLook;
  /** Si può cambiare il documento (non in sola lettura né in Lettura). */
  readonly editable: boolean;
  /** Dove nascono i riquadri (la pagina del kit); di solito il documento. */
  readonly host?: HTMLElement;
  apply(id: string): void;
  save(save: StyleSave): void;
  back(): void;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** La luce scura: l'inchiostro di uno stile si schiarisce come sulla carta scura (`isDark` del simulatore). */
const dark = (): boolean => document.documentElement.dataset.theme === "dark";

/** La famiglia con cui mostrare un carattere: quella di `DX_FONTS`, sennò il nome stesso. */
export function fontFamily(name: string): string {
  const row = DX_FONTS.find(([n]) => n === name);
  if (row) return row[1];
  const safe = name.replace(/["\\;{}]/g, "").trim();
  return safe ? `"${safe}", serif` : DX_FONTS[0]![1];
}

/** L'aspetto di uno stile, per la galleria (`big` falso) e per l'anteprima del modulo: `dxStyleCss`. */
export function styleCss(e: Partial<DocStyleLook>, big: boolean): string {
  const hex = e.color ? `#${e.color.replace("#", "")}` : "";
  const c = hex ? (dark() ? ofNight(hex) : hex) : "";
  const size = clamp((e.size || 11) * (big ? 1.333 : 1.1), 11, big ? 30 : 19).toFixed(1);
  return (
    `font-family:${fontFamily(e.font || "Cambria")};font-size:${size}px;font-weight:${e.bold ? 700 : 400};` +
    `font-style:${e.italic ? "italic" : "normal"}${c ? `;color:${c}` : ""}` +
    `${e.caps ? ";text-transform:uppercase;letter-spacing:.04em" : ""}`
  );
}

/** Gli stili della galleria: i paragrafi segnati per la galleria (`w:qFormat`). */
const gallery = (styles: readonly DocStyleEntry[]): DocStyleEntry[] =>
  styles.filter((st) => st.kind === "paragraph" && st.quick === true);

/** L'elenco degli stili, con in fondo «Modifica lo stile…» e «Nuovo stile…»: `dxStyleMenu`. */
export function openStyleMenu(anchor: HTMLElement, o: StyleMenuOptions): void {
  const items: OfficeListEntry[] = gallery(o.styles).map((st) => ({
    t: styleLabel(st.name),
    check: st.id === o.current,
    style: st.look ? styleCss(st.look, false) : "",
    run: () => o.apply(st.id),
  }));
  const cur = o.styles.find((st) => st.id === o.current) ?? o.styles.find((st) => st.id === "Normal") ?? null;
  if (o.editable) {
    items.push("-");
    if (cur) {
      items.push({ t: t("stl.edit", { name: styleLabel(cur.name) }), cls: "dx-stl-x", run: () => openStyleForm(anchor, cur, o) });
    }
    items.push({ t: t("stl.new"), cls: "dx-stl-x", run: () => openStyleForm(anchor, null, o) });
  }
  officeList(anchor, items, { label: t("styles"), w: 260, cls: "dx-stl", back: o.back, ...(o.host ? { host: o.host } : {}) });
}

type Flag = "bold" | "italic" | "caps";
const FLAG_KEY: Record<Flag, string> = { bold: "b", italic: "i", caps: "caps" };
const FLAG_OF: Record<string, Flag | undefined> = { b: "bold", i: "italic", caps: "caps" };

interface Draft {
  name: string;
  font: string;
  size: number;
  bold: boolean;
  italic: boolean;
  caps: boolean;
  color: string;
  spaceBefore: number;
  spaceAfter: number;
  /** `null`: un'interlinea in punti, che il modulo non sa scrivere. */
  lineSpacing: number | null;
  next: string;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

const option = (value: string, text: string, on: boolean): HTMLOptionElement => {
  const o = el("option", undefined, text);
  o.value = value;
  o.selected = on;
  return o;
};

const numberField = (key: string, value: number, min: number, max: number, step: string): HTMLInputElement => {
  const i = el("input", "of-in");
  i.dataset.v = key;
  i.type = "number";
  i.min = String(min);
  i.max = String(max);
  i.step = step;
  i.value = String(value);
  return i;
};

const labelled = (text: string, field: HTMLElement, cls?: string): HTMLLabelElement => {
  const l = el("label", cls, text);
  l.append(field);
  return l;
};

/** Il modulo di uno stile (`dxStyleForm`): cambiarlo cambia tutti i paragrafi che lo usano; «nuovo» lo crea dal testo scelto. */
export function openStyleForm(anchor: HTMLElement, style: DocStyleEntry | null, o: StyleMenuOptions): void {
  if (!o.editable) return;
  const u = o.under;
  const own: Partial<DocStyleLook> = style?.look ?? o.styles.find((st) => st.id === o.current)?.look ?? {};
  // Il nuovo parte dal testo sotto il cursore; uno che c'è dai suoi valori.
  const src: Partial<DocStyleLook> = style ? own : { ...own, font: u.font ?? own.font, size: u.size ?? own.size, bold: u.bold ?? own.bold, italic: u.italic ?? own.italic, color: u.color ?? own.color };
  const shownName = style ? styleLabel(style.name) : t("stl.defaultName");
  const v: Draft = {
    name: shownName,
    font: src.font || "Cambria",
    size: src.size || 11,
    bold: !!src.bold,
    italic: !!src.italic,
    caps: !!src.caps,
    color: (src.color ?? "").replace("#", "").toUpperCase(),
    spaceBefore: Math.round(src.spaceBefore ?? 0),
    spaceAfter: Math.round(src.spaceAfter ?? 0),
    lineSpacing: src.lineSpacing === undefined ? 1 : src.lineSpacing,
    next: style?.next && style.next !== style.id ? style.next : "",
  };
  const colors: [hex: string, name: string][] = [["", t("stl.auto")], ...OF_INK.slice(0, 9).map(([n, c]): [string, string] => [c.replace("#", "").toUpperCase(), n])];
  if (v.color && !colors.some(([c]) => c === v.color)) colors.push([v.color, t("stl.ownColor")]);
  const start: Readonly<Draft> = { ...v };
  const spacings = [...new Set([...DX_SPACINGS, ...(v.lineSpacing === null ? [] : [v.lineSpacing])])].sort((x, y) => x - y);
  const others = gallery(o.styles).filter((st) => st.id !== style?.id);
  // Lo stile successivo fuori dalla galleria resta scelto, col suo nome o col suo id.
  if (v.next && !others.some((st) => st.id === v.next)) {
    others.push(o.styles.find((st) => st.id === v.next) ?? { id: v.next, name: v.next, kind: "paragraph" });
  }

  officePop(
    anchor,
    (root) => {
      root.classList.add("of-form", "dx-stf");
      const pv = el("div", "dx-stf-pv");
      pv.setAttribute("aria-hidden", "true");
      const sample = el("span", undefined, t("stl.sample"));
      pv.append(sample);

      const name = el("input", "of-in");
      name.dataset.v = "name";
      name.type = "text";
      name.value = v.name;
      name.spellcheck = false;

      const font = el("select", "dx-sel");
      font.dataset.v = "f";
      for (const [n] of DX_FONTS) font.append(option(n, n, n === v.font));
      if (!DX_FONTS.some(([n]) => n === v.font)) font.append(option(v.font, v.font, true));
      font.value = v.font;
      const fontRow = el("div", "dx-stf-row");
      fontRow.append(labelled(t("stl.font"), font, "grow"), labelled(t("stl.size"), numberField("z", v.size, 6, 96, "0.5"), "dx-stf-n"));

      const seg = el("div", "dx-seg");
      seg.setAttribute("role", "group");
      seg.setAttribute("aria-label", t("stl.look"));
      // I nomi brevi del simulatore (`data-t="b"`, `data-v="f"`): la mappa di conformità li cerca.
      const flag = (key: Flag, label: string, glyph: HTMLElement): HTMLButtonElement => {
        const b = el("button", "dx-segb");
        b.type = "button";
        b.dataset.t = FLAG_KEY[key];
        b.setAttribute("aria-pressed", String(v[key]));
        b.setAttribute("aria-label", label);
        b.dataset.tip = label;
        b.append(glyph);
        return b;
      };
      seg.append(
        flag("bold", t("bold"), el("b", undefined, t("glyph.bold"))),
        flag("italic", t("italic"), el("i", undefined, t("glyph.italic"))),
        flag("caps", t("stl.caps"), el("span", "dx-caps", "Aa")),
      );

      const swatches = el("div", "dx-stf-c");
      swatches.setAttribute("role", "radiogroup");
      swatches.setAttribute("aria-label", t("stl.color"));
      for (const [c, n] of colors) {
        const b = el("button");
        b.type = "button";
        b.setAttribute("role", "radio");
        b.setAttribute("aria-checked", String(c === v.color));
        b.tabIndex = c === v.color ? 0 : -1;
        b.dataset.c = c;
        b.setAttribute("aria-label", n);
        b.dataset.tip = n;
        const dot = el("i");
        dot.style.setProperty("--c", c ? `#${c}` : "var(--ink)");
        if (!c) dot.dataset.auto = "";
        b.append(dot);
        swatches.append(b);
      }

      const line = el("select", "dx-sel");
      line.dataset.v = "ls";
      if (v.lineSpacing === null) line.append(option("", t("stl.linePoints"), true));
      for (const x of spacings) line.append(option(String(x), String(x).replace(".", ","), x === v.lineSpacing));
      line.value = String(v.lineSpacing ?? "");
      const spaceRow = el("div", "dx-stf-row");
      spaceRow.append(
        labelled(t("stl.before"), numberField("sb", v.spaceBefore, 0, 200, "1"), "dx-stf-n"),
        labelled(t("stl.after"), numberField("sa", v.spaceAfter, 0, 200, "1"), "dx-stf-n"),
        labelled(t("stl.line"), line, "grow"),
      );

      const next = el("select", "dx-sel");
      next.dataset.v = "next";
      next.append(option("", t("stl.same"), !v.next));
      for (const st of others) next.append(option(st.id, styleLabel(st.name), st.id === v.next));
      next.value = v.next;

      const buttons = el("div", "of-row");
      const button = (x: string, text: string, go = false): HTMLButtonElement => {
        // Il `.go` del simulatore nell'app si chiama `of-btn-pri` (`skin/ufficio.css`).
        const b = el("button", go ? "of-btn of-btn-pri" : "of-btn", text);
        b.type = "button";
        b.dataset.x = x;
        return b;
      };
      if (style) buttons.append(button("pick", t("stl.pick")));
      buttons.append(el("span", "grow"), button("no", t("stl.cancel")), button("ok", t("stl.save"), true));

      root.append(pv, labelled(t("stl.name"), name), fontRow, seg, swatches, spaceRow, labelled(t("stl.next"), next), buttons);

      const field = <T extends HTMLElement>(k: string): T => root.querySelector<T>(`[data-v="${k}"]`)!;
      const paint = (): void => {
        sample.style.cssText = styleCss(v, true);
        pv.style.setProperty("--sb", String(clamp(v.spaceBefore, 0, 18)));
        pv.style.setProperty("--sa", String(clamp(v.spaceAfter, 0, 18)));
      };
      // Un valore del documento fuori dai limiti del campo resta finché non lo si cambia.
      const num = (k: string, was: number, fallback: number, lo: number, hi: number): number => {
        const { value } = field<HTMLInputElement>(k);
        return value === String(was) ? was : clamp(Number(value) || fallback, lo, hi);
      };
      const read = (): void => {
        v.name = name.value.trim();
        v.font = font.value;
        v.size = num("z", v.size, 11, 6, 96);
        v.spaceBefore = num("sb", v.spaceBefore, 0, 0, 200);
        v.spaceAfter = num("sa", v.spaceAfter, 0, 0, 200);
        v.lineSpacing = line.value === "" ? null : Number(line.value) || 1;
        v.next = next.value;
        paint();
      };
      const radios = (): HTMLButtonElement[] => [...swatches.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
      const pickColor = (btn: HTMLButtonElement): void => {
        for (const x of radios()) {
          const on = x === btn;
          x.setAttribute("aria-checked", String(on));
          x.tabIndex = on ? 0 : -1;
        }
        v.color = btn.dataset.c ?? "";
        paint();
      };
      const save = (): void => {
        read();
        // Un nome già preso prende un numero, come nel simulatore («Stile nuovo 2»).
        const wanted = v.name || t("stl.defaultName");
        const taken = (n: string): boolean =>
          o.styles.some((st) => st.id !== style?.id && (st.name.toLowerCase() === n.toLowerCase() || styleLabel(st.name).toLowerCase() === n.toLowerCase()));
        // «Nuovo» porta tutto l'aspetto, ma non un'interlinea in punti.
        const look: Partial<StyleLook> = Object.fromEntries(
          LOOK_KEYS.filter((key) => v[key] !== null && (!style || v[key] !== start[key])).map((key) => [key, v[key]]),
        );
        let final = wanted;
        for (let n = 2; taken(final); n++) final = `${wanted} ${n}`;
        officePopOff();
        const renamed = !style || final !== shownName;
        if (!renamed && Object.keys(look).length === 0 && v.next === start.next) {
          o.back();
          return;
        }
        o.save({
          id: style?.id ?? null,
          name: renamed ? final : null,
          shown: final,
          look,
          ...(style && v.next === start.next ? {} : { next: v.next || style?.id || null }),
        });
      };

      root.addEventListener("input", read);
      root.addEventListener("change", read);
      root.addEventListener("click", (ev) => {
        const target = ev.target instanceof Element ? ev.target : null;
        const tg = target?.closest<HTMLElement>("[data-t]");
        const c = target?.closest<HTMLButtonElement>("[data-c]");
        const x = target?.closest<HTMLElement>("[data-x]");
        if (tg) {
          const k = FLAG_OF[tg.dataset.t ?? ""];
          if (!k) return;
          v[k] = !v[k];
          tg.setAttribute("aria-pressed", String(v[k]));
          paint();
        } else if (c) pickColor(c);
        else if (x?.dataset.x === "no") {
          officePopOff();
          o.back();
        } else if (x?.dataset.x === "pick") {
          // Lo stile prende il vestito del testo sotto il cursore.
          v.font = u.font ?? v.font;
          v.size = u.size ?? v.size;
          v.bold = u.bold ?? v.bold;
          v.italic = u.italic ?? v.italic;
          v.color = (u.color ?? v.color).replace("#", "").toUpperCase();
          if (!DX_FONTS.some(([n]) => n === v.font) && ![...font.options].some((op) => op.value === v.font)) font.append(option(v.font, v.font, false));
          font.value = v.font;
          field<HTMLInputElement>("z").value = String(v.size);
          for (const k of ["bold", "italic"] as const) root.querySelector(`[data-t="${FLAG_KEY[k]}"]`)?.setAttribute("aria-pressed", String(v[k]));
          const cb = radios().find((b) => b.dataset.c === v.color);
          if (cb) pickColor(cb);
          else paint();
        } else if (x?.dataset.x === "ok") save();
      });
      swatches.addEventListener("keydown", (ev) => {
        const d = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>)[ev.key];
        if (!d) return;
        ev.preventDefault();
        const l = radios();
        const i = l.findIndex((b) => b.getAttribute("aria-checked") === "true");
        const n = l[(i + d + l.length) % l.length]!;
        pickColor(n);
        n.focus();
      });
      root.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" && ev.target instanceof HTMLInputElement) {
          ev.preventDefault();
          save();
        }
      });
      paint();
    },
    { label: style ? t("stl.title", { name: shownName }) : t("stl.titleNew"), focus: "input", back: o.back, cls: "dx-stf-pop", typed: true, ...(o.host ? { host: o.host } : {}) },
  );
}
