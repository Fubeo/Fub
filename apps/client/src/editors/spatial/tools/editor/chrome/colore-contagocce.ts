// Il contagocce della scheda del colore (`svcPickStart`, `svcPickAt` e
// `svcPickEnd` di `PLAN-ui/sorgenti/svg-v28.js` 378–406, Piano 8 T16): un velo
// sulla tavola prende il colore da una forma del disegno, il riempimento o il
// contorno secondo che cosa si colora; la lente segue il puntatore col colore
// che c'è sotto. Esc annulla. Il velo è un piano nato dalla scheda
// (`openLayer`), così il clic sulla tavola non la chiude.

import { openLayer } from "../../../../../kit/layers";
import { parseColor, toHexText } from "../../../../../kit/color/model";
import { openLifetime } from "../../../../../ui/lifetime";
import { readEyedropperSample } from "../../../motore/contagocce-semplice";
import { toScene } from "../../../view";
import { HIT_PX } from "../constants";
import type { EditorContext } from "../context";

export interface ContagocceOptions {
  /// Il pulsante della scheda che l'ha aperto: il velo nasce dal suo piano.
  readonly origin: HTMLElement;
  /// Che cosa si colora: decide se vale prima il riempimento o il contorno.
  readonly target: () => "fill" | "stroke";
  /// Detto all'inizio («Tocca una forma del disegno · Esc annulla»).
  readonly hint: string;
  /// Detto quando sotto non c'è una forma colorata.
  readonly nothing: string;
}

/// Il colore della forma sotto il punto del client, o `null`.
export function coloreSottoIlPunto(
  ctx: EditorContext,
  clientX: number,
  clientY: number,
  target: "fill" | "stroke",
): string | null {
  const model = ctx.engine.model;
  if (model === null) return null;
  const local = ctx.localPoint(clientX, clientY);
  const point = toScene(ctx.camera, [local.x, local.y]);
  const sample = readEyedropperSample(model, ctx.currentIndex(), point, HIT_PX.mouse / ctx.camera.scale);
  if (sample === null) return null;
  const hex = (paint: string): string | null => {
    if (paint === "none") return null;
    const parsed = parseColor(paint);
    return parsed ? toHexText({ ...parsed, a: 1 }) : null;
  };
  const fill = hex(sample.fill);
  const stroke = hex(sample.stroke);
  return target === "fill" ? (fill ?? stroke) : (stroke ?? fill);
}

/// Apre il velo; si risolve col colore preso, o `null` se si annulla (Esc, la
/// scheda che si chiude).
export function apriContagocce(ctx: EditorContext, options: ContagocceOptions): Promise<string | null> {
  const doc = ctx.host.ownerDocument;
  const stage = ctx.stage;
  const life = openLifetime();
  ctx.life.add(() => life.close());
  const veil = doc.createElement("div");
  veil.className = "draw-colore-pick";
  const loupe = doc.createElement("div");
  loupe.className = "draw-colore-lente";
  loupe.hidden = true;
  stage.append(veil, loupe);
  life.add(() => {
    veil.remove();
    loupe.remove();
  });

  return new Promise<string | null>((resolve) => {
    let done = false;
    const finish = (color: string | null): void => {
      if (done) return;
      done = true;
      life.close();
      resolve(color);
    };
    const { release } = openLayer(veil, options.origin, null, () => finish(null));
    life.add(release);
    // La scheda che si chiude porta via il velo.
    if (!options.origin.isConnected) {
      finish(null);
      return;
    }

    const at = (event: PointerEvent): string | null => coloreSottoIlPunto(ctx, event.clientX, event.clientY, options.target());
    life.listen(veil, "pointermove", (event) => {
      const color = at(event);
      loupe.hidden = color === null;
      if (color === null) return;
      const box = stage.getBoundingClientRect();
      loupe.style.left = `${event.clientX - box.left}px`;
      loupe.style.top = `${event.clientY - box.top}px`;
      loupe.style.background = color;
    });
    life.listen(veil, "pointerleave", () => {
      loupe.hidden = true;
    });
    life.listen(veil, "pointerdown", (event) => {
      event.stopPropagation();
      event.preventDefault();
    });
    life.listen(veil, "click", (event) => {
      event.stopPropagation();
      const color = at(event as PointerEvent);
      if (color === null) {
        ctx.announce(options.nothing);
        return;
      }
      finish(color);
    });
    life.listen(
      doc,
      "keydown",
      (event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        finish(null);
      },
      { capture: true },
    );
    ctx.announce(options.hint);
  });
}
