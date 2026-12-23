// I margini che si mostrano un momento quando la carta cambia (T25, da `dxRelay` del prototipo): formato,
// orientamento o margini nuovi accendono la cornice del testo per un secondo e mezzo, e la pagina
// rifatta sfuma dentro. All'apertura no, e nemmeno con i movimenti ridotti.
import { animate } from "../../../moto/animate";
import { motionLevel } from "../../../moto/level";
import { openLifetime } from "../../../ui/lifetime";
import { DX_ATTR } from "../attrs";
import type { Disposer, DxPartContext, PaneView } from "../context";

/** Per quanto i margini restano in vista. */
export const GUIDES_MS = 1500;
const FADE_MS = 220;

/** La carta di un documento: le misure della prima pagina e i margini di ogni sezione. */
function paperKey(view: PaneView): string {
  const pages = view.pages ?? [];
  const sections = new Map<number, string>();
  for (const page of pages) if (!sections.has(page.section)) sections.set(page.section, page.margins.join(","));
  return pages[0] ? `${pages[0].widthPt}×${pages[0].heightPt}|${[...sections.values()].join("|")}` : "";
}

export function mountGuides(ctx: DxPartContext): Disposer {
  const life = openLifetime();
  const root = ctx.layers.root;
  let key = "";
  let timer: ReturnType<typeof setTimeout> | null = null;
  const stop = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    delete root.dataset[DX_ATTR.guides];
  };
  life.add(ctx.pane.subscribe(() => {
    const now = paperKey(ctx.pane.view());
    if (now === key) return;
    const first = key === "" || ctx.file.status() !== "open";
    key = now;
    if (first || now === "" || ctx.state.get().mode === "scrittura" || motionLevel() === "reduced") return;
    stop();
    root.dataset[DX_ATTR.guides] = "";
    timer = setTimeout(stop, GUIDES_MS);
    // Sfuma un velo del colore della carta (`.dx-paper::after`), non le tessere: il pittore le rifà
    // subito dopo, e la corsa sparirebbe con loro. Un cambio che ne interrompe un altro prosegue da
    // dov'è il velo. Le carte dopo l'ultima pagina se ne stanno andando.
    const papers = [...root.querySelectorAll(".dx-paper")].slice(0, ctx.pane.view().pages?.length ?? 0);
    for (const paper of papers) {
      animate(paper, { pseudo: "::after", from: { opacity: 0.8 }, to: { opacity: 0 }, duration: FADE_MS, whenReduced: "none" });
    }
  }));
  life.add(stop);
  return () => life.close();
}
