// Il Contagocce del Completo quando non c'è una scelta: prende lo stile per ciò
// che si disegna dopo. Il motore cambia solo i suoi valori predefiniti, ma le
// forme nascono con lo stile di Fub (`motore/stile-forme.ts`): senza questo
// passo il colore preso non arriverebbe a nessuna forma.

import { readEyedropperSample } from "../../../motore/contagocce-semplice";
import type { Point } from "../../../scene/matrix";
import { t } from "../../../strings";
import { HIT_PX } from "../constants";
import type { EditorContext } from "../context";

/// L'id dello strumento del motore.
export const CONTAGOCCE = "eyedropper";

/// Che cosa copia il Contagocce, dalle caselle «Riempimento» e «Contorno» della sua fila.
export interface CopiaDelloStile {
  readonly riempimento: boolean;
  readonly contorno: boolean;
}

/// Prende riempimento, contorno e spessore dalla forma sotto `punto`, nella scena.
/// Con una scelta non fa niente: il motore ha già dato lo stile a lei. Il campione si
/// legge subito, e vale solo se all'arrivo di `copia` si è ancora col Contagocce e
/// senza una scelta.
export async function prendiLoStile(ctx: EditorContext, punto: Point, copia: () => Promise<CopiaDelloStile>): Promise<void> {
  const model = ctx.engine.model;
  if (model === null || ctx.selection.length > 0) return;
  const preso = readEyedropperSample(model, ctx.currentIndex(), punto, HIT_PX.mouse / ctx.camera.scale);
  if (preso === null) return;
  const { riempimento, contorno } = await copia();
  if (ctx.disposed || ctx.motoreTool !== CONTAGOCCE || ctx.selection.length > 0) return;
  const pieno = preso.paint.fill !== "none";
  // Una forma senza contorno dà il suo riempimento anche alle linee, come nel Semplice:
  // «Nessun contorno» farebbe nascere linee che non si vedono.
  const linea = preso.stroke !== "none" ? preso.stroke : preso.fill;
  // Il riempimento che segue il colore del contorno si ferma prima che il contorno cambi.
  if (contorno && !riempimento) ctx.fillColor ??= ctx.style().color;
  if (contorno && linea !== "none") {
    ctx.strokeNone = false;
    ctx.setColor(linea);
  }
  if (contorno && preso.strokeWidth !== null) ctx.setWidth(preso.strokeWidth);
  if (riempimento) {
    if (preso.fill !== "none") ctx.fillColor = preso.fill;
    ctx.shapeFill = pieno ? "pieno" : "vuoto";
  }
  if (!riempimento && !contorno) return;
  ctx.syncShapeFill?.();
  ctx.syncControls();
  const detto = contorno ? linea : preso.fill;
  if (detto !== "none") ctx.announce(t("draw.cornice.eyedropper.picked", { color: detto }));
}
