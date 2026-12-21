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

/** Se `p` prende l'oggetto: dentro una casella di testo si scrive, la si prende dal bordo. */
export function grabbed(object: DocObject, p: { readonly x: number; readonly y: number }, edge: number = EDGE): boolean {
  const cx = object.x + object.w / 2;
  const cy = object.y + object.h / 2;
  const back = turned(p.x - cx, p.y - cy, -object.deg);
  const x = cx + back.x;
  const y = cy + back.y;
  if (!within(x, y, object, edge)) return false;
  // Una casella stretta si prende anche da dentro: il bordo non basterebbe.
  const texts = [...(object.textBox ? [object] : []), ...object.boxes.map(([bx, by, w, h]) => ({ x: bx, y: by, w, h }))];
  return !texts.some((box) => Math.min(box.w, box.h) > 3 * edge && within(x, y, box, -edge));
}

/** Il primo preso, il più in alto; dietro al testo non si cerca qui, perché lì il testo viene prima. */
export function topmost(objects: readonly DocObject[], p: { readonly x: number; readonly y: number }, hf: boolean): DocObject | null {
  return objects.find((object) => object.hf === hf && object.wrap !== "behindText" && grabbed(object, p)) ?? null;
}

export interface Pick {
  /** L'oggetto sotto il punto, con ciò che si sa adesso. */
  at(p: PagePoint): DocObject | null;
  /** Tutti gli oggetti di una pagina, aggiornati. */
  page(page: number): Promise<readonly DocObject[]>;
  /** Il puntatore passa di qui: si chiede ciò che manca. */
  hover(p: PagePoint): void;
  dispose(): void;
}

/** `learned` avvisa quando il motore ha risposto: ciò che sta sotto un puntatore fermo può essere cambiato. */
export function createPick(ctx: DxPartContext, learned: () => void = () => {}): Pick {
  const pages = new Map<number, readonly DocObject[]>();
  const fresh = new Set<number>();
  const asking = new Set<number>();
  let version = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let behind: { readonly p: PagePoint; readonly object: DocObject | null } | null = null;
  let probing = false;

  const load = async (page: number): Promise<readonly DocObject[]> => {
    const asked = version;
    const { objects } = await ctx.doc.objects({ page });
    const list = objects.filter((object): object is DocObject => object !== null);
    if (asked === version) {
      pages.set(page, list);
      fresh.add(page);
      learned();
    }
    return list;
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
    (pages.get(p.page) ?? []).some((object) => object.wrap === "behindText" && object.hf === hf && grabbed(object, p));

  return {
    at(p) {
      const hf = ctx.state.get().hf;
      const found = topmost(pages.get(p.page) ?? [], p, hf);
      if (found) return found;
      return behind && near(behind.p, p) && behind.object?.hf === hf ? behind.object : null;
    },
    page: load,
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
