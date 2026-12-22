// Le voci di «Inserisci» che mettono un oggetto (piano cornice-office, T27): la
// griglia della tabella (`dxTablePick`), il menu delle forme (`DX_SHAPES`),
// l'immagine e il disegno (`media.ts`), il link (`link.ts`), la casella di
// testo e l'equazione col suo modulo (`dxInsertEq`, `dxEqEdit` di
// `PLAN-ui/src/docx-cmd.js`). Il modulo dell'equazione scrive nel motore mentre
// si scrive: ogni passo va nello stesso passo di annullamento dell'inserimento,
// e Annulla toglie tutto in una volta, come nel simulatore.
import { officePop, officePopOff, type OfficeControlSpec } from "../../../kit/office-bar";
import type { Lifetime } from "../../../ui/lifetime";
import { barText as t, type BarKey } from "./strings";
import type { DocMedia } from "./media";
import type { BarState, SendExtra } from "./spec";
import { readBinding } from "../../../ui/commands";

type Params = Readonly<Record<string, unknown>>;
type Item = OfficeControlSpec<BarState>;

/** Ciò che le voci di «Inserisci» chiedono al vassoio. */
export interface InsertDeps {
  send(command: string, params?: Params): void;
  /** Un comando che dice se è riuscito (il modulo dell'equazione si apre solo dopo l'inserimento). */
  run(command: string, params?: Params, extra?: SendExtra): Promise<boolean>;
  /** L'immagine e il disegno del vault; una voce senza la sua porta non c'è. */
  readonly media: DocMedia;
  /** Il modulo del link, sotto il suo pulsante. */
  link(button: HTMLElement): void;
  back(): void;
  alive(): boolean;
  /** La vita del vassoio: i riquadri aperti si chiudono con lui. */
  readonly lifetime: Lifetime;
}

/** Le forme del menu, coi nomi del motore (`insert.shape`, `ShapeKind`): `[id del simulatore, tipo del motore, nome, icona]`. */
export const DX_SHAPES: readonly (readonly [id: string, kind: string, name: BarKey, icon: string])[] = [
  ["rect", "rectangle", "sh.rect", "sh-rect"],
  ["round", "roundedRectangle", "sh.round", "sh-round"],
  ["ellipse", "ellipse", "sh.ellipse", "sh-ellipse"],
  ["line", "line", "sh.line", "sh-line"],
  ["arrow", "line", "sh.arrow", "sh-arrow"],
  ["star", "star", "sh.star", "sh-star"],
];

/**
 * I parametri di una forma nuova, con colori e misure di `dxInsertShape` (in
 * punti tipografici, come i pixel del simulatore a zoom 1). La freccia del
 * simulatore è una linea con la punta, senza fondo: nel motore `arrow` è la
 * freccia piena, quindi qui è una `line` con `arrow: "end"`.
 */
export function shapeParams(id: string, kind: string): Params {
  if (id === "arrow") return { kind: "line", width: 140, height: 36, stroke: "2563C9", arrow: "end" };
  return kind === "line"
    ? { kind, width: 140, height: 36, stroke: "2563C9" }
    : { kind, width: 120, height: 80, fill: "DCE8F8", stroke: "2563C9" };
}

/** La formula con cui nasce un'equazione (`dxInsertEq`). */
export const EQ_START = "a^2 + b^2 = c^2";

/** I tasti del modulo dell'equazione (`DX_EQ_KEYS`): la figura, ciò che entra, il nome. */
const EQ_KEYS: readonly (readonly [html: string, insert: string, name: BarKey])[] = [
  ['<span class="dx-eqfr"><i>a</i><i class="dx-eqfr-den">b</i></span>', "\\frac{a}{b}", "eq.k.frac"],
  ["x²", "^{2}", "eq.k.sup"],
  ["xᵢ", "_{i}", "eq.k.sub"],
  ["√", "\\sqrt{x}", "eq.k.sqrt"],
  ["∑", "\\sum_{i} ", "eq.k.sum"],
  ["∫", "\\int ", "eq.k.int"],
  ["π", "\\pi ", "eq.k.pi"],
  ["×", "\\times ", "eq.k.times"],
  ["±", "\\pm ", "eq.k.pm"],
  ["≤", "\\le ", "eq.k.le"],
  ["≥", "\\ge ", "eq.k.ge"],
  ["∞", "\\infty ", "eq.k.inf"],
];

const ROWS = 6;
const COLS = 8;

/**
 * La griglia della tabella (`dxTablePick`): si passa sopra o si va con le
 * frecce, clic o Invio la mettono. Prende il fuoco, a differenza del
 * simulatore (`focus: false`): lì le frecce restavano al testo, e dalla
 * tastiera la misura non si poteva scegliere.
 */
export function openTablePick(b: HTMLElement, deps: InsertDeps): void {
  officePop(
    b,
    (el) => {
      el.classList.add("of-tg");
      const grid = document.createElement("div");
      grid.className = "of-tgg";
      grid.setAttribute("role", "grid");
      grid.setAttribute("aria-label", t("table.grid"));
      const cells: HTMLElement[] = [];
      for (let i = 0; i < ROWS * COLS; i++) cells.push(document.createElement("i"));
      grid.append(...cells);
      const say = document.createElement("div");
      say.className = "of-tgs";
      say.textContent = t("table.hover");
      el.append(grid, say);
      let r = 0;
      let c = 0;
      const mark = (i: number): void => {
        r = Math.floor(i / COLS) + 1;
        c = (i % COLS) + 1;
        cells.forEach((x, j) => x.toggleAttribute("data-on", Math.floor(j / COLS) < r && j % COLS < c));
        say.textContent = t(`table.size.${r === 1 ? "1" : "n"}.${c === 1 ? "1" : "n"}` as BarKey, { r, c });
      };
      const put = (): void => {
        officePopOff();
        deps.send("insert.table", { rows: r, cols: c });
        deps.back();
      };
      const clamp = (v: number, hi: number): number => Math.min(Math.max(v, 0), hi);
      const life = deps.lifetime;
      life.listen(el, "pointermove", (e) => {
        const i = cells.indexOf(e.target as HTMLElement);
        if (i >= 0) mark(i);
      });
      life.listen(el, "click", (e) => {
        if (cells.includes(e.target as HTMLElement)) put();
      });
      life.listen(el, "keydown", (e) => {
        const step = ({ ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] } as Readonly<Record<string, readonly [number, number]>>)[e.key];
        if (step) {
          e.preventDefault();
          mark(clamp(r - 1 + step[0], ROWS - 1) * COLS + clamp(c - 1 + step[1], COLS - 1));
        } else if (e.key === "Enter" && r > 0) {
          e.preventDefault();
          put();
        }
      });
      mark(18);
    },
    { label: t("table.pick"), back: () => deps.back(), lifetime: deps.lifetime },
  );
}

/**
 * Mette un'equazione e apre il suo modulo sotto il pulsante (`dxInsertEq`,
 * `dxEqEdit`). La formula si vede cambiare mentre si scrive; Invio, Esc o un
 * clic fuori chiudono tenendo ciò che è scritto, e una formula vuota torna a
 * quella di prima.
 */
export async function insertEquation(b: HTMLElement, deps: InsertDeps): Promise<void> {
  if (!(await deps.run("insert.equation", { latex: EQ_START, edit: false })) || !deps.alive()) return;
  openEquationForm(b, deps, EQ_START, { fresh: true });
}

/**
 * Il modulo dell'equazione. `fresh`: è appena nata, e ogni passo sta in quello
 * dell'inserimento; sennò il primo cambiamento è un passo suo, e l'oggetto
 * resta scelto. `at`: dove nasce, quando non è sotto un pulsante. `host`: chi
 * lo ospita (la pagina del kit); di solito il documento.
 */
export function openEquationForm(b: HTMLElement, deps: InsertDeps, was: string, o: { readonly fresh?: boolean; readonly at?: DOMRect; readonly host?: HTMLElement } = {}): void {
  let joined = o.fresh === true;
  // Un passo alla volta, e solo l'ultimo scritto: chi scrive in fretta non
  // mette in fila un comando per lettera.
  let busy = false;
  let wanted: string | null = null;
  let sent = was;
  const flush = (): void => {
    if (busy || wanted === null) return;
    const latex = wanted;
    wanted = null;
    if (latex === sent) return;
    busy = true;
    void deps.run("equation.set", { latex }, { ...(joined ? { join: true } : {}), ...(o.fresh ? {} : { stay: true }) }).then((ok) => {
      busy = false;
      if (ok) {
        sent = latex;
        joined = true;
      }
      if (deps.alive()) flush();
    });
  };
  const put = (latex: string): void => {
    if (!latex.trim()) return;
    wanted = latex;
    flush();
  };
  let ta: HTMLTextAreaElement | null = null;
  officePop(
    b,
    (el) => {
      el.classList.add("of-form", "dx-eqf");
      const label = document.createElement("label");
      label.append(t("eq.label"));
      const area = document.createElement("textarea");
      area.className = "of-in dx-eqi";
      area.rows = 2;
      area.spellcheck = false;
      area.value = was;
      label.append(area);
      ta = area;
      const keys = document.createElement("div");
      keys.className = "dx-eqk";
      keys.setAttribute("role", "group");
      keys.setAttribute("aria-label", t("eq.symbols"));
      for (const [html, insert, name] of EQ_KEYS) {
        const k = document.createElement("button");
        k.type = "button";
        k.className = "dx-eqb";
        k.dataset["ins"] = insert;
        k.setAttribute("aria-label", t(name));
        k.dataset["tip"] = t(name);
        // Figure fisse di questo file, mai testo del documento.
        k.innerHTML = html;
        keys.append(k);
      }
      const note = document.createElement("p");
      note.className = "of-note";
      // «Si scrive come in LaTeX: x^2 per l'esponente, …»: i pezzi di codice
      // restano codice, le parole si traducono.
      const pieces: readonly (readonly [code: string, key: BarKey])[] = [
        ["x^2", "eq.note.sup"],
        ["v_i", "eq.note.sub"],
        ["\\frac{a}{b}", "eq.note.frac"],
        ["\\sum", "eq.note.sum"],
      ];
      note.append(`${t("eq.note")} `);
      pieces.forEach(([code, key], i) => {
        const c = document.createElement("code");
        c.textContent = code;
        note.append(c, ` ${t(key)}${i < pieces.length - 1 ? ", " : "."}`);
      });
      el.append(label, keys, note);

      // Il campo cresce con la formula, fino a sei righe; oltre scorre.
      const fit = (): void => {
        area.style.height = "auto";
        area.style.height = `${Math.min(area.scrollHeight + 2, 6 * 19 + 16)}px`;
      };
      const life = deps.lifetime;
      life.listen(area, "input", () => {
        fit();
        put(area.value);
      });
      life.listen(area, "keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          officePopOff();
          deps.back();
        }
      });
      // Un tasto con segnaposto ({a}): il pezzo scelto prima entra nel primo, e
      // resta scelto il segnaposto seguente, da scrivere.
      life.listen(el, "click", (e) => {
        const k = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-ins]") : null;
        if (!k) return;
        const s0 = area.selectionStart;
        const s1 = area.selectionEnd;
        const chosen = area.value.slice(s0, s1);
        const slots = (v: string): RegExpExecArray[] => [...v.matchAll(/\{([^{}]*)\}/g)];
        let ins = k.dataset["ins"] ?? "";
        const ph = slots(ins);
        const first = ph[0];
        if (first && chosen) ins = ins.slice(0, first.index + 1) + chosen + ins.slice(first.index + 1 + (first[1] ?? "").length);
        area.setRangeText(ins, s0, s1, "end");
        const next = slots(ins)[ph.length > 0 && chosen ? 1 : 0];
        if (next) area.setSelectionRange(s0 + next.index + 1, s0 + next.index + 1 + (next[1] ?? "").length);
        area.focus();
        fit();
        put(area.value);
      });
      const n = area.value.length;
      area.setSelectionRange(n, n);
      fit();
    },
    {
      label: t("eq.title"),
      ...(o.at ? { at: o.at } : {}),
      ...(o.host ? { host: o.host } : {}),
      focus: "textarea",
      keys: true,
      back: () => deps.back(),
      lifetime: deps.lifetime,
      done: () => {
        // Una formula vuota non resta: torna quella di prima (`was || 'x'`).
        const value = (ta as HTMLTextAreaElement | null)?.value ?? sent;
        if (!value.trim() && deps.alive()) {
          wanted = was || "x";
          flush();
        }
      },
    },
  );
}

/** Le voci da «Tabella» a «Link», nell'ordine del simulatore. */
export function insertObjectItems(deps: InsertDeps, engineOff: (s: BarState, command: string) => string | false): Item[] {
  const { picture, drawing } = deps.media;
  return [
    { id: "table", name: t("table"), text: t("table"), icon: "table", pri: 9, off: (s) => engineOff(s, "insert.table"), open: (b) => openTablePick(b, deps) },
    ...(picture ? [{ id: "img", name: t("img"), text: t("img"), icon: "image", pri: 8, off: (s: BarState) => engineOff(s, "insert.picture"), run: () => picture() }] : []),
    ...(drawing ? [{ id: "draw", name: t("draw"), text: t("draw"), icon: "layers", pri: 7, off: (s: BarState) => engineOff(s, "insert.picture"), open: (b: HTMLElement) => drawing(b) }] : []),
    {
      id: "shape",
      name: t("shape"),
      text: t("shape"),
      icon: "shapes",
      pri: 6,
      off: (s) => engineOff(s, "insert.shape"),
      menu: () => DX_SHAPES.map(([id, kind, name, icon]) => ({ label: t(name), icon, run: () => deps.send("insert.shape", shapeParams(id, kind)) })),
    },
    { id: "box", name: t("box"), text: t("box.text"), icon: "box", pri: 4, off: (s) => engineOff(s, "insert.textBox"), run: () => deps.send("insert.textBox", { width: 160 }) },
    { id: "eq", name: t("eq"), text: t("eq"), icon: "equation", pri: 3, off: (s) => engineOff(s, "insert.equation"), run: (b) => void insertEquation(b, deps) },
    {
      id: "link",
      name: t("link"),
      key: readBinding("Mod-k"),
      text: t("link"),
      icon: "link",
      pri: 8,
      on: (s) => !!s.cmd?.link,
      off: (s) => engineOff(s, "insert.link"),
      open: (b) => deps.link(b),
    },
  ];
}
