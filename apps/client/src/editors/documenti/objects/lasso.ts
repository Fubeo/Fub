// Il lazo per scegliere più oggetti (T26): Alt e trascinare, o la voce «Scegli più oggetti» del menu. Si
// prende un oggetto quando più di metà di lui sta dentro il giro. Il tratto è quello del lazo
// dell'inchiostro (`ink-loop`), con le stesse formiche.
import type { DxPartContext } from "../context";
import type { DocObject } from "../engine/protocol";
import { boxStyle, type PagePoint } from "../geometry";
import { turned } from "./handles";
import { track } from "./track";

export interface LassoPoint {
  readonly x: number;
  readonly y: number;
}

/** Il giro non tiene più punti di così: i lunghissimi si diradano. */
const MAX_POINTS = 512;
/** I punti più vicini di così, in punti, non si tengono. */
const STEP = 1.5;
/** Quanti campioni per lato si guardano di ogni oggetto. */
const SAMPLES = 5;

/** Il punto sta dentro il giro (pari e dispari). */
function inside(p: LassoPoint, ring: readonly LassoPoint[]): boolean {
  let within = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) within = !within;
  }
  return within;
}

/** Se più di metà dell'oggetto sta dentro il giro. */
export function taken(object: DocObject, ring: readonly LassoPoint[]): boolean {
  if (ring.length < 3) return false;
  let count = 0;
  for (let i = 0; i < SAMPLES; i++) {
    for (let j = 0; j < SAMPLES; j++) {
      const p = turned(((i + 0.5) / SAMPLES - 0.5) * object.w, ((j + 0.5) / SAMPLES - 0.5) * object.h, object.deg);
      if (inside({ x: object.x + object.w / 2 + p.x, y: object.y + object.h / 2 + p.y }, ring)) count += 1;
    }
  }
  return count * 2 > SAMPLES * SAMPLES;
}

/** Il giro con un punto in più, se è abbastanza lontano dall'ultimo. */
export function traced(ring: readonly LassoPoint[], p: LassoPoint): readonly LassoPoint[] {
  const last = ring[ring.length - 1];
  if (last && Math.hypot(p.x - last.x, p.y - last.y) < STEP) return ring;
  const next = [...ring, p];
  return next.length > MAX_POINTS ? next.filter((_, i) => i % 2 === 0) : next;
}

const path = (ring: readonly LassoPoint[]): string => `M${ring.map((p) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join("L")}Z`;

const SVG = "http://www.w3.org/2000/svg";

/** Disegna il giro da `from`; alla fine `done` riceve la pagina e il giro, vuoto se era solo un clic. */
export function drawLasso(ctx: DxPartContext, down: PointerEvent, from: PagePoint, at: (event: PointerEvent) => LassoPoint, done: (ring: readonly LassoPoint[] | null) => void): () => void {
  const view = ctx.pane.view();
  const w = ctx.layers.stage.clientWidth / view.u;
  const h = view.heights[from.page] ?? 0;
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "dx-r dx-lasso");
  svg.setAttribute("viewBox", `0 0 ${w.toFixed(2)} ${h.toFixed(2)}`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  svg.style.cssText = boxStyle(view, { page: from.page, x: 0, y: 0, w, h });
  const loop = document.createElementNS(SVG, "path");
  loop.setAttribute("class", "ink-loop");
  loop.setAttribute("aria-busy", "true");
  svg.append(loop);
  ctx.layers.content.append(svg);
  let ring: readonly LassoPoint[] = [{ x: from.x, y: from.y }];
  return track(ctx, down, {
    move(_dx, _dy, events) {
      for (const event of events) ring = traced(ring, at(event));
      loop.setAttribute("d", path(ring));
    },
    end(moved) {
      svg.remove();
      done(moved && ring.length > 3 ? ring : null);
    },
    cancel() {
      svg.remove();
      done(null);
    },
  });
}
