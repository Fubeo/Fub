// La gomma (`dxInkErase` del prototipo): i tratti interi che tocca si
// attenuano finché la si trascina, e alzandola si tolgono tutti in un passo
// solo di Annulla; Esc li rimette com'erano senza toccare il documento. I
// tratti di una pagina li dà il ponte quando la gomma ci arriva
// (`objects({ page })`), coi punti com'erano dipinti: quali tocca lo si
// decide qui, anche per i punti passati prima della risposta.
import type { DisplayInk } from "../engine/display";
import type { DocInk, DocObject, DocPos } from "../engine/protocol";
import { POINTER_PRIORITY, type Disposer, type DxPartContext } from "../context";
import { dragInk, panInk } from "./drag";
import type { InkEngineState } from "./engine-state";
import { pageUnder, type Notify } from "./stroke";
import { docInkText } from "./strings";
import { cellsLost } from "../engine/client";

type Point = readonly [number, number];
type InkObject = DocObject & { readonly ink: DocInk };

/** I tratti di una pagina, o i punti passati prima che il ponte li dica. */
interface RubbedPage {
  strokes: readonly InkObject[] | null;
  revision: number;
  readonly waiting: Point[];
}

/** Quanto lontano arriva la gomma, in pixel dello schermo (`7 / d.u` del prototipo). */
const REACH_PX = 7;
/** Due punti della pagina sono lo stesso, in punti: il ponte li dà arrotondati. */
const SAME = 0.05;

/** La distanza del punto dal segmento `a`-`b`. */
function toSegment([x, y]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const k = len === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len));
  return Math.hypot(x - ax - k * dx, y - ay - k * dy);
}

/** La gomma nel punto `p` tocca il tratto: a `reach` punti dal suo bordo. */
export function touchesInk(ink: DocInk, p: Point, reach: number): boolean {
  const limit = reach + ink.width / 2;
  return ink.paths.some((path) => {
    if (path.length === 1) return Math.hypot(p[0] - path[0]![0], p[1] - path[0]![1]) <= limit;
    for (let i = 1; i < path.length; i++) if (toSegment(p, path[i - 1]!, path[i]!) <= limit) return true;
    return false;
  });
}

/**
 * Riconosce fra le voci della lista di disegno quelle di un tratto. La lista
 * non dice di chi sono: si confrontano i punti. Un tratto girato la lista lo
 * dà diritto, dentro una voce che lo gira, e qui si raddrizza.
 */
export function paintedAs(object: InkObject): (item: DisplayInk) => boolean {
  const angle = (object.deg * Math.PI) / 180;
  const fx = object.flipH ? -1 : 1;
  const fy = object.flipV ? -1 : 1;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const cx = object.x + object.w / 2;
  const cy = object.y + object.h / 2;
  const straight = ([x, y]: Point): Point => [cx + fx * (cos * (x - cx) + sin * (y - cy)), cy + fy * (cos * (y - cy) - sin * (x - cx))];
  const paths = object.ink.paths.filter((path) => path.length > 0).map((path) => ({
    length: path.length,
    marks: [0, path.length >> 1, path.length - 1].map((i) => [i, straight(path[i]!)] as const),
  }));
  // Un percorso chiuso nella lista ripete in fondo il suo primo punto.
  return (item) => paths.some(({ length, marks }) =>
    (item.p.length === length || item.p.length === length + 1)
    && marks.every(([i, [x, y]]) => Math.abs(item.p[i]![0] - x) < SAME && Math.abs(item.p[i]![1] - y) < SAME));
}

const inkOf = (objects: readonly (DocObject | null)[]): InkObject[] =>
  objects.filter((object): object is InkObject => object !== null && object.ink !== null);

/** Lo stesso tratto fra quelli di una pagina cambiata intanto: il testo prima di lui può averlo spostato. */
function sameStroke(stroke: InkObject, now: readonly InkObject[]): InkObject | undefined {
  const key = ({ ink }: InkObject): string => JSON.stringify([ink.order, ink.tool, ink.color, ink.width, ink.paths.map((path) => path.length)]);
  const far = (other: InkObject): number => Math.hypot(other.x - stroke.x, other.y - stroke.y);
  const mine = key(stroke);
  return now.filter((other) => key(other) === mine).sort((a, b) => far(a) - far(b))[0];
}

export function mountErase(ctx: DxPartContext, engine: InkEngineState, notify: Notify): Disposer {
  /** I tratti attenuati di tutti i gesti: quelli di prima possono essere ancora sulla pagina. */
  const faded = new Map<InkObject, (item: DisplayInk) => boolean>();
  const repaint = (): void => {
    const all = [...faded.values()];
    ctx.painter.fadeInk(all.length === 0 ? null : (item) => all.some((is) => is(item)));
  };
  /** Una passata alla volta: quella dopo legge le posizioni che questa ha lasciato. */
  let queue: Promise<void> = Promise.resolve();
  let frame = 0;

  const rub = (down: PointerEvent): void => {
    const reach = REACH_PX / ctx.pane.view().u;
    const pages = new Map<number, RubbedPage>();
    const loads: Promise<void>[] = [];
    const hit = new Set<InkObject>();
    let last = { clientX: down.clientX, clientY: down.clientY };
    let cancelled = false;

    const touch = (strokes: readonly InkObject[], points: readonly Point[]): void => {
      let more = false;
      for (const stroke of strokes) {
        if (hit.has(stroke) || !points.some((p) => touchesInk(stroke.ink, p, reach))) continue;
        hit.add(stroke);
        faded.set(stroke, paintedAs(stroke));
        more = true;
      }
      if (more) repaint();
    };
    const at = (event: { clientX: number; clientY: number }): void => {
      const under = pageUnder(ctx, event);
      if (under === null) return;
      const p: Point = [under.x, under.y];
      const known = pages.get(under.page);
      if (known) {
        if (known.strokes) touch(known.strokes, [p]);
        else known.waiting.push(p);
        return;
      }
      const page: RubbedPage = { strokes: null, revision: 0, waiting: [p] };
      pages.set(under.page, page);
      const load = ctx.doc.objects({ page: under.page }).then(({ objects, revision }) => {
        page.strokes = inkOf(objects);
        page.revision = revision;
        if (!cancelled) touch(page.strokes, page.waiting);
      });
      // Il rifiuto lo dice chi alza la gomma: un gesto annullato non ha niente da dire.
      load.catch(() => {});
      loads.push(load);
    };
    /** Dal punto di prima a questo, a passi non più lunghi della gomma: un gesto svelto non salta un tratto. */
    const along = (event: { clientX: number; clientY: number }): void => {
      const dx = event.clientX - last.clientX;
      const dy = event.clientY - last.clientY;
      const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / REACH_PX));
      for (let i = 1; i <= n; i++) at({ clientX: last.clientX + (dx * i) / n, clientY: last.clientY + (dy * i) / n });
      last = { clientX: event.clientX, clientY: event.clientY };
    };
    const release = (): void => {
      for (const stroke of hit) faded.delete(stroke);
      repaint();
    };
    const erase = async (): Promise<void> => {
      await Promise.all(loads);
      const touched = [...pages].filter(([, page]) => page.strokes?.some((stroke) => hit.has(stroke)));
      const items: DocPos[] = [];
      for (const [index, page] of touched) {
        const mine = page.strokes!.filter((stroke) => hit.has(stroke));
        const now = await ctx.doc.objects({ page: index });
        const strokes = now.revision === page.revision ? mine : mine.map((stroke) => sameStroke(stroke, inkOf(now.objects)));
        for (const stroke of new Set(strokes)) if (stroke) items.push(stroke.pos);
      }
      if (items.length === 0) return;
      await ctx.doc.cmd("draw.erase", { items });
      // I tratti restano attenuati finché la pagina senza di loro non è dipinta, o lampeggerebbero
      // interi: la lista chiesta qui arriva dopo quella che la superficie chiede per il cambio.
      await Promise.all(touched.map(([index]) => ctx.doc.display(index).catch(() => null)));
      await new Promise<void>((done) => {
        frame = requestAnimationFrame(() => done());
      });
    };

    at(down);
    dragInk(ctx, down, {
      move(steps) {
        for (const step of steps) along(step);
      },
      end(cancel) {
        if (cancel) {
          cancelled = true;
          release();
          return;
        }
        queue = queue
          .then(erase)
          .catch((error: unknown) => {
            if (!cellsLost(error)) notify(docInkText("failed"), "guasto");
          })
          .finally(release);
      },
    });
  };

  const release = ctx.pointer.claim(POINTER_PRIORITY.ink, (event) => {
    const state = ctx.state.get();
    if (state.tool !== "eraser" || event.button !== 0 || !event.isPrimary) return false;
    if (state.readonly || state.broken || state.mode === "lettura") return false;
    if (event.pointerType === "touch") {
      panInk(ctx, event);
      return true;
    }
    ctx.pane.scroller.focus({ preventScroll: true });
    // L'inchiostro nascosto non si vede, e non si toglie.
    if (!engine.ink().hidden && pageUnder(ctx, event) !== null) rub(event);
    return true;
  });
  return () => {
    release();
    cancelAnimationFrame(frame);
  };
}
