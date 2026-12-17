// L'inchiostro di una pagina (piano dell'editor Word, T19): le voci `i` della
// lista del ponte, dipinte col contorno delle penne di Fub (`src/ink/`), lo
// stesso delle altre superfici con l'inchiostro. Il motore dà il tratto già
// passato per la sua penna: i punti, la larghezza, il colore e l'opacità,
// non la penna. Un tratto pieno ha la punta del Pennarello (larghezza
// costante, punte tonde), un tratto velato quella dell'Evidenziatore, che si
// fonde con la carta.
//
// Il contorno costa: una pagina può avere `MAX_INK_PER_PAGE` (2000) tratti, e
// la lista di una pagina si rilegge a ogni cambio. Il contorno si ricorda per
// il contenuto del tratto, non per l'oggetto della lista.

import type { DisplayInk } from "../engine/display";
import { inkPath } from "../../../ink/outline";
import { penBrush, penLook, type PenBlend, type PenId } from "../../../ink/pens";
import { quantizeInk, type InkSample } from "../../../ink/sample";

/** I contorni ricordati: più dei tratti di una pagina piena. */
export const INK_PATHS_KEPT = 4096;

/** La penna con cui si ridisegna un tratto del motore. */
export function inkPenOf(item: DisplayInk): PenId {
  return item.a < 1 ? "highlighter" : "marker";
}

/** Il tracciato SVG (`d`) del contorno di un tratto; vuoto se non si disegna. */
export function inkOutline(item: DisplayInk): string {
  if (!(item.w > 0) || item.p.length === 0) return "";
  const samples: InkSample[] = item.p.map(([x, y], i) => ({ x, y, t: i * 8 }));
  // Un punto solo è un tocco: un puntino tondo, come nelle altre superfici.
  if (samples.length === 1) samples.push({ ...samples[0]!, x: samples[0]!.x + 0.01, t: 8 });
  try {
    return inkPath(quantizeInk(samples), penBrush(inkPenOf(item), item.w, false));
  } catch {
    return "";
  }
}

/** Vero se il tratto si può dipingere insieme ad altri: pieno, senza fusione. */
export function inkJoins(item: DisplayInk): boolean {
  return item.a >= 1;
}

/** La chiave del contenuto di un tratto: forma, larghezza e penna. */
function inkKey(item: DisplayInk): string {
  let h = 0x811c9dc5;
  for (const [x, y] of item.p) {
    h = Math.imul(h ^ Math.round(x * 100), 0x01000193);
    h = Math.imul(h ^ Math.round(y * 100), 0x01000193);
  }
  return `${inkPenOf(item)}|${item.w}|${item.p.length}|${(h >>> 0).toString(36)}`;
}

/** Il contorno pronto di un tratto e come si fonde con la carta. */
interface InkShape {
  readonly path: Path2D;
  readonly blend: PenBlend;
}

export interface InkPainter {
  /** Dipinge un tratto. */
  paint(ctx: CanvasRenderingContext2D, item: DisplayInk): void;
  /**
   * Dipinge insieme, con un riempimento solo, tratti pieni dello stesso
   * colore uno dopo l'altro nella lista: lo stesso disegno (coprono e basta),
   * molto meno lavoro della tela su una pagina piena d'inchiostro.
   */
  paintRun(ctx: CanvasRenderingContext2D, items: readonly DisplayInk[]): void;
  /** Quanti contorni ricorda. */
  size(): number;
  clear(): void;
}

export interface InkPainterOptions {
  /** Il tracciato di Canvas2D da `d`; le prove ne danno uno finto. */
  readonly path?: (d: string) => Path2D;
  /** Un tracciato fatto di più tracciati; le prove ne danno uno finto. */
  readonly combine?: (paths: readonly Path2D[]) => Path2D;
  readonly kept?: number;
}

export function createInkPainter(options: InkPainterOptions = {}): InkPainter {
  const makePath = options.path ?? ((d: string) => new Path2D(d));
  const kept = Math.max(1, options.kept ?? INK_PATHS_KEPT);
  const combine =
    options.combine ??
    ((parts: readonly Path2D[]) => {
      const all = new Path2D();
      for (const part of parts) all.addPath(part);
      return all;
    });
  // Il tracciato di una fila, per il suo primo tratto: la stessa lista si
  // ridipinge in ogni tassello.
  const runs = new WeakMap<DisplayInk, { readonly items: readonly DisplayInk[]; readonly path: Path2D }>();
  const sameRun = (a: readonly DisplayInk[], b: readonly DisplayInk[]): boolean => a.length === b.length && a.every((item, i) => item === b[i]);
  // In ordine d'uso: il primo è il più vecchio.
  const paths = new Map<string, InkShape | null>();

  const shapeOf = (item: DisplayInk): InkShape | null => {
    const key = inkKey(item);
    const known = paths.get(key);
    if (known !== undefined) {
      paths.delete(key);
      paths.set(key, known);
      return known;
    }
    const d = inkOutline(item);
    const pen = inkPenOf(item);
    const shape = d === "" ? null : { path: makePath(d), blend: penLook(penBrush(pen, item.w, false), "pen").blend };
    paths.set(key, shape);
    if (paths.size > kept) {
      const oldest = paths.keys().next().value;
      if (oldest !== undefined) paths.delete(oldest);
    }
    return shape;
  };

  const paintOne = (ctx: CanvasRenderingContext2D, item: DisplayInk): void => {
    const shape = shapeOf(item);
    if (shape === null) return;
    ctx.globalAlpha = item.a;
    ctx.fillStyle = item.c;
    if (shape.blend === "multiply") {
      ctx.globalCompositeOperation = "multiply";
      ctx.fill(shape.path);
      ctx.globalCompositeOperation = "source-over";
    } else ctx.fill(shape.path);
  };

  return {
    paint: paintOne,
    paintRun(ctx, items) {
      const first = items[0];
      if (first === undefined) return;
      if (items.length === 1) {
        paintOne(ctx, first);
        return;
      }
      let run = runs.get(first);
      if (run === undefined || !sameRun(run.items, items)) {
        const parts: Path2D[] = [];
        for (const item of items) {
          const shape = shapeOf(item);
          if (shape !== null) parts.push(shape.path);
        }
        run = { items: [...items], path: combine(parts) };
        runs.set(first, run);
      }
      ctx.globalAlpha = first.a;
      ctx.fillStyle = first.c;
      ctx.fill(run.path);
    },
    size: () => paths.size,
    clear: () => paths.clear(),
  };
}
