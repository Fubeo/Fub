// La copia del testo per i lettori di schermo (T24, da `dxMirror` del prototipo): le pagine in vista,
// riga per riga, in `.dx-flow`. Il prototipo aveva l'albero del documento e scriveva titoli, elenchi e
// tabelle; il client ha soltanto ciò che il motore disegna, quindi qui ci sono le righe di ogni pagina.
import type { DxPartContext } from "../context";
import type { DisplayItem, PageDisplay } from "../engine/display";
import { visiblePages } from "../geometry";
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

/**
 * Le righe di una pagina: i gruppi di glifi sulla stessa linea di base (la
 * `y` delle lettere, dopo le trasformazioni dei gruppi), dall'alto in basso
 * e da sinistra a destra.
 */
export function pageLines(list: PageDisplay): string[] {
  const runs: { x: number; y: number; text: string }[] = [];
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
  const lines: { y: number; runs: { x: number; text: string }[] }[] = [];
  for (const run of runs) {
    const line = lines.find((l) => Math.abs(l.y - run.y) < 0.5);
    if (line) line.runs.push(run);
    else lines.push({ y: run.y, runs: [run] });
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

export function mountA11y(ctx: DxPartContext): { schedule(): void; dispose(): void } {
  const flow = ctx.layers.flow;
  const scroller = ctx.pane.scroller;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let token = 0;
  let written = "";

  const write = async (): Promise<void> => {
    timer = null;
    const mine = ++token;
    const view = ctx.pane.view();
    const pages = visiblePages(view, scroller.scrollTop, scroller.clientHeight, ctx.doc.pageCount());
    const lists = await Promise.all(pages.map((p) => ctx.doc.display(p).then((r) => r.list, () => null)));
    // Una risposta vecchia non scrive sopra una più nuova.
    if (mine !== token || ctx.signal.aborted) return;
    const sections = pages.map((p, i) => {
      const section = document.createElement("section");
      section.setAttribute("aria-label", inputText("page", { n: p + 1 }));
      const list = lists[i];
      for (const line of list ? pageLines(list) : []) {
        const para = document.createElement("p");
        para.textContent = line;
        section.append(para);
      }
      return section;
    });
    const key = sections.map((s) => s.outerHTML).join("");
    if (key === written) return;
    written = key;
    flow.replaceChildren(...sections);
  };

  const schedule = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => void write(), A11Y_DEBOUNCE_MS);
  };
  scroller.addEventListener("scroll", schedule, { passive: true });
  schedule();
  return {
    schedule,
    dispose() {
      token++;
      if (timer !== null) clearTimeout(timer);
      scroller.removeEventListener("scroll", schedule);
    },
  };
}
