// L'oggetto sotto il puntatore (T26, da `dxObjAt` del prototipo). Il gesto deve sapere subito se è suo,
// senza aspettare il motore: gli oggetti delle pagine in vista si chiedono prima e si tengono qui.
import type { Disposer, DxPartContext } from "../context";
import type { DocObject } from "../engine/protocol";
import { visiblePages, type PagePoint } from "../geometry";
import { turned } from "./handles";

/** Quanto vicino al bordo conta ancora come bordo, in punti. */
const EDGE = 5;
/** Le pagine si richiedono quando il documento resta fermo così a lungo. */
const REFRESH_MS = 300;

const within = (x: number, y: number, b: { x: number; y: number; w: number; h: number }, by: number): boolean =>
  x >= b.x - by && x <= b.x + b.w + by && y >= b.y - by && y <= b.y + b.h + by;

type Point = { readonly x: number; readonly y: number };
type Area = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
/** `p` nella cornice diritta dell'oggetto. */
const upright = (object: DocObject, p: Point): Point => {
  const cx = object.x + object.w / 2;
  const cy = object.y + object.h / 2;
  const back = turned(p.x - cx, p.y - cy, -object.deg);
  return { x: cx + back.x, y: cy + back.y };
};
/**
 * Dove si scrive in un oggetto, e `p` visto da lì: la casella stessa, che gira con lui, o quelle del suo gruppo,
 * che il motore disegna diritte sulla pagina anche se il gruppo è ruotato.
 */
const textAreas = (object: DocObject, p: Point): readonly { readonly area: Area; readonly at: Point }[] => [
  ...(object.textBox ? [{ area: object, at: upright(object, p) }] : []),
  ...object.boxes.map(([x, y, w, h]) => ({ area: { x, y, w, h }, at: p })),
];
/** Una casella così stretta si prende anche da dentro: il bordo non basterebbe. */
const narrow = (box: Area, edge: number): boolean => Math.min(box.w, box.h) <= 3 * edge;

/** Se `p` sta in una casella di testo dell'oggetto. */
export function inText(object: DocObject, p: Point): boolean {
  return textAreas(object, p).some(({ area, at }) => within(at.x, at.y, area, 0));
}
/** Se `p` sta in una casella troppo stretta per scriverci con un clic, che prende l'oggetto. */
export function inNarrowText(object: DocObject, p: Point, edge: number = EDGE): boolean {
  return textAreas(object, p).some(({ area, at }) => narrow(area, edge) && within(at.x, at.y, area, 0));
}

/** Se `p` prende l'oggetto: dentro una casella di testo si scrive, la si prende dal bordo. */
export function grabbed(object: DocObject, p: Point, edge: number = EDGE): boolean {
  const areas = textAreas(object, p);
  const { x, y } = upright(object, p);
  // Una casella diritta può sporgere dal suo gruppo ruotato: lì si scrive, e il suo bordo è dell'oggetto.
  if (!within(x, y, object, edge) && !areas.some(({ area, at }) => within(at.x, at.y, area, edge))) return false;
  return !areas.some(({ area, at }) => !narrow(area, edge) && within(at.x, at.y, area, -edge));
}

/** Il primo preso, il più in alto; dietro al testo non si cerca qui, perché lì il testo viene prima. */
export function topmost(objects: readonly DocObject[], p: { readonly x: number; readonly y: number }, hf: boolean): DocObject | null {
  return objects.find((object) => object.hf === hf && object.wrap !== "behindText" && grabbed(object, p)) ?? null;
}

/** Gli oggetti di una pagina, con la revisione del documento in cui stavano lì. */
export interface KnownObjects {
  readonly objects: readonly DocObject[];
  readonly revision: number;
}

export interface Pick {
  /** L'oggetto sotto il punto, con ciò che si sa adesso. */
  at(p: PagePoint): DocObject | null;
  /** Tutti gli oggetti di una pagina, aggiornati. */
  page(page: number): Promise<readonly DocObject[]>;
  /** Ciò che si sa adesso di una pagina; `fresh` se il documento non è cambiato da allora. */
  known(page: number): (KnownObjects & { readonly fresh: boolean }) | undefined;
  /** Gli oggetti di una pagina chiesti al motore adesso: è già il turno di chi chiede. */
  read(page: number): Promise<KnownObjects>;
  /** Il puntatore passa di qui: si chiede ciò che manca. */
  hover(p: PagePoint): void;
  dispose(): void;
}

/** `learned` avvisa quando il motore ha risposto: ciò che sta sotto un puntatore fermo può essere cambiato. */
export function createPick(ctx: DxPartContext, learned: () => void = () => {}): Pick {
  const pages = new Map<number, KnownObjects>();
  const fresh = new Set<number>();
  const asking = new Set<number>();
  let version = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let behind: { readonly p: PagePoint; readonly object: DocObject | null } | null = null;
  let probing = false;

  const read = async (page: number): Promise<KnownObjects> => {
    const { objects, revision } = await ctx.doc.objects({ page });
    return { objects: objects.filter((object): object is DocObject => object !== null), revision };
  };
  const load = async (page: number): Promise<readonly DocObject[]> => {
    const asked = version;
    const now = await read(page);
    if (asked === version) {
      pages.set(page, now);
      fresh.add(page);
      learned();
    }
    return now.objects;
  };
  const ask = (page: number): void => {
    if (fresh.has(page) || asking.has(page) || page >= ctx.doc.pageCount()) return;
    asking.add(page);
    const asked = version;
    // Una pagina che intanto non c'è più, o il documento che si chiude: si richiede al prossimo passaggio.
    void load(page).catch(() => {}).finally(() => {
      asking.delete(page);
      // Il documento è cambiato mentre il motore rispondeva: quella risposta non valeva più.
      if (asked !== version && !ctx.signal.aborted) ask(page);
    });
  };
  const schedule = (): void => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const { scrollTop, clientHeight } = ctx.pane.scroller;
      for (const page of visiblePages(ctx.pane.view(), scrollTop, clientHeight, ctx.doc.pageCount())) ask(page);
    }, REFRESH_MS);
  };

  const stop: Disposer = ctx.doc.subscribe(() => {
    version += 1;
    fresh.clear();
    behind = null;
    schedule();
  });
  ctx.pane.scroller.addEventListener("scroll", schedule, { passive: true });
  schedule();

  const near = (a: PagePoint, b: PagePoint): boolean => a.page === b.page && Math.hypot(a.x - b.x, a.y - b.y) <= 3;
  const hidden = (p: PagePoint, hf: boolean): boolean =>
    (pages.get(p.page)?.objects ?? []).some((object) => object.wrap === "behindText" && object.hf === hf && grabbed(object, p));

  return {
    at(p) {
      const hf = ctx.state.get().hf;
      const found = topmost(pages.get(p.page)?.objects ?? [], p, hf);
      if (found) return found;
      return behind && near(behind.p, p) && behind.object?.hf === hf ? behind.object : null;
    },
    page: load,
    known(page) {
      const now = pages.get(page);
      return now && { ...now, fresh: fresh.has(page) };
    },
    read,
    hover(p) {
      ask(p.page);
      // Dietro al testo: se lì c'è una lettera o lo sfondo lo sa solo il motore.
      if (probing || (behind && near(behind.p, p)) || !hidden(p, ctx.state.get().hf)) return;
      probing = true;
      const asked = version;
      void ctx.doc.objects({ at: { page: p.page, x: p.x, y: p.y, edge: EDGE } }).then(
        ({ objects }) => {
          if (asked !== version) return;
          behind = { p, object: objects[0] ?? null };
          learned();
        },
        () => {},
      ).finally(() => {
        probing = false;
      });
    },
    dispose() {
      stop();
      clearTimeout(timer);
      ctx.pane.scroller.removeEventListener("scroll", schedule);
    },
  };
}
