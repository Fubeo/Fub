// La copia del testo per i lettori di schermo (T24, da `dxMirror` del prototipo): le pagine in vista,
// riga per riga, in `.dx-flow`. Il prototipo aveva l'albero del documento e scriveva titoli, elenchi e
// tabelle; il client ha soltanto ciò che il motore disegna, quindi qui ci sono le righe di ogni pagina.
import type { Disposer, DxPartContext } from "../context";
import type { DisplayItem, PageDisplay } from "../engine/display";
import { onLanguage } from "../../../i18n/strings";
import { visiblePages } from "../geometry";
import { LONG_PAGE_PT } from "../paint/bands";
import { inputText } from "./strings";

/** Dopo quanto un cambiamento si riflette nella copia: chi scrive non aspetta il lettore di schermo. */
export const A11Y_DEBOUNCE_MS = 300;

type Matrix = readonly [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const times = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];

interface Run {
  readonly x: number;
  readonly y: number;
  readonly text: string;
}

/**
 * Le righe di una pagina: i gruppi di glifi sulla stessa linea di base (la
 * `y` delle lettere, dopo le trasformazioni dei gruppi), dall'alto in basso
 * e da sinistra a destra.
 */
export const pageLines = (list: PageDisplay): string[] => linesOf(runsOf(list));

function runsOf(list: PageDisplay): Run[] {
  const runs: Run[] = [];
  const walk = (items: readonly DisplayItem[], m: Matrix): void => {
    for (const item of items) {
      if (item.k === "t") walk(item.d, times(m, item.m));
      else if (item.k === "x") walk(item.d, m);
      else if (item.k === "g" && item.cl.length > 0) {
        const text = item.cl.map((c) => c[2]).join("");
        if (!text) continue;
        const [x0, y0] = item.cl[0]!;
        runs.push({ x: m[0] * x0 + m[2] * y0 + m[4], y: m[1] * x0 + m[3] * y0 + m[5], text });
      }
    }
  };
  walk(list.d, IDENTITY);
  return runs;
}

function linesOf(runs: readonly Run[]): string[] {
  interface Line {
    readonly at: number;
    readonly y: number;
    readonly runs: Run[];
  }
  const lines: Line[] = [];
  // Le righe per mezzo punto di altezza: chi sta a meno di mezzo punto è lì o accanto. Fra più
  // d'una vale la prima trovata, e la ricerca non cresce con la pagina.
  const near = new Map<number, Line[]>();
  for (const run of runs) {
    const slot = Math.floor(run.y * 2);
    let line: Line | undefined;
    for (const s of [slot - 1, slot, slot + 1]) for (const l of near.get(s) ?? []) if (Math.abs(l.y - run.y) < 0.5 && (!line || l.at < line.at)) line = l;
    if (line) {
      line.runs.push(run);
      continue;
    }
    line = { at: lines.length, y: run.y, runs: [run] };
    lines.push(line);
    const mates = near.get(slot);
    if (mates) mates.push(line);
    else near.set(slot, [line]);
  }
  return lines
    .sort((a, b) => a.y - b.y)
    .map((l) =>
      l.runs
        .sort((a, b) => a.x - b.x)
        .map((r) => r.text)
        .join("")
        .replace(/\uFFFC/g, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(Boolean);
}

export function mountA11y(ctx: DxPartContext): Disposer {
  const flow = ctx.layers.flow;
  const scroller = ctx.pane.scroller;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let token = 0;
  /** Ciò che la copia dice adesso: le pagine, e i paragrafi di ognuna. */
  let written: { readonly page: number; readonly lines: readonly string[]; readonly section: HTMLElement }[] = [];

  /**
   * Le righe di una pagina, `null` se nel frattempo c'è di che rifarle. Una pagina lunga si legge
   * a fasce, una dopo l'altra: fra due il motore serve i tasti, che non aspettano tutta la copia.
   */
  const read = async (page: number, height: number, current: () => boolean): Promise<string[] | null> => {
    if (!(height > LONG_PAGE_PT)) return ctx.doc.display(page).then((r) => pageLines(r.list), () => []);
    const runs: Run[] = [];
    let revision: string | number | null = null;
    for (let from = 0, end = height; from < end; from += LONG_PAGE_PT) {
      const to = from + LONG_PAGE_PT;
      const got = await ctx.doc.display(page, [from, to]).catch(() => null);
      if (!got) return [];
      if (!current()) return null;
      revision ??= got.revision;
      if (got.revision !== revision) {
        schedule();
        return null;
      }
      end = got.list.h;
      // Una voce a cavallo di due fasce sta intera in tutte e due: la dice quella della sua riga.
      for (const run of runsOf(got.list)) if ((from === 0 || run.y >= from) && (to >= end || run.y < to)) runs.push(run);
    }
    return linesOf(runs);
  };

  /** Porta i paragrafi di `section` da `old` a `lines`, toccando solo quelli cambiati. */
  const patch = (section: HTMLElement, old: readonly string[], lines: readonly string[]): void => {
    const most = Math.min(old.length, lines.length);
    let head = 0;
    while (head < most && old[head] === lines[head]) head++;
    let tail = 0;
    while (tail < most - head && old[old.length - 1 - tail] === lines[lines.length - 1 - tail]) tail++;
    const paras = lines.slice(head, lines.length - tail).map((line) => {
      const para = document.createElement("p");
      para.textContent = line;
      return para;
    });
    const gone = [...section.children].slice(head, old.length - tail);
    const after = section.children[old.length - tail] ?? null;
    for (const node of gone) node.remove();
    for (const para of paras) section.insertBefore(para, after);
  };

  const write = async (): Promise<void> => {
    timer = null;
    const mine = ++token;
    const view = ctx.pane.view();
    const pages = visiblePages(view, scroller.scrollTop, scroller.clientHeight, ctx.doc.pageCount());
    // Una risposta vecchia non scrive sopra una più nuova, e una modifica in arrivo rifarà tutto.
    const current = (): boolean => mine === token && timer === null && !ctx.signal.aborted;
    const texts = await Promise.all(pages.map((p) => read(p, view.heights[p] ?? 0, current)));
    if (mine !== token || ctx.signal.aborted || texts.includes(null)) return;
    const next = pages.map((page, i) => {
      const lines = texts[i]!;
      const old = written.find((w) => w.page === page);
      const section = old?.section ?? document.createElement("section");
      if (!old) section.setAttribute("aria-label", inputText("page", { n: page + 1 }));
      patch(section, old?.lines ?? [], lines);
      return { page, lines, section };
    });
    const same = next.length === written.length && next.every((n, i) => n.section === written[i]!.section);
    written = next;
    if (!same) flow.replaceChildren(...next.map((n) => n.section));
  };

  const schedule = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => void write(), A11Y_DEBOUNCE_MS);
  };
  scroller.addEventListener("scroll", schedule, { passive: true });
  // Il documento cambia anche senza un tasto di questo riquadro: la barra, un pannello, un altro
  // riquadro, un file riletto da fuori.
  const stopDoc = ctx.doc.subscribe(schedule);
  // Lo zoom, la finestra o le pagine rimisurate mettono in vista altre pagine anche senza scorrere.
  // Il cursore avvisa allo stesso modo, e da solo non fa rileggere niente.
  const stopPane = ctx.pane.subscribe(() => {
    const pages = visiblePages(ctx.pane.view(), scroller.scrollTop, scroller.clientHeight, ctx.doc.pageCount());
    if (pages.length !== written.length || pages.some((page, i) => page !== written[i]!.page)) schedule();
  });
  const stopLanguage = onLanguage(() => {
    for (const { page, section } of written) section.setAttribute("aria-label", inputText("page", { n: page + 1 }));
  });
  schedule();
  return () => {
    token++;
    if (timer !== null) clearTimeout(timer);
    scroller.removeEventListener("scroll", schedule);
    stopDoc();
    stopPane();
    stopLanguage();
  };
}
