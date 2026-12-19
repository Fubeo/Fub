// La parte «views» del documento (piano dell'editor Word, T28): i modi, lo
// zoom, la notte della carta e i suggerimenti. Ognuno monta col contesto
// delle parti e si smonta da sé; qui si montano insieme, nell'ordine in cui
// leggono lo stato: la notte prima dello zoom, che ridisegna la carta.
import type { Disposer, DxPartContext } from "../context";
import { mountModes } from "./modes";
import { mountNight } from "./night";
import { mountHints } from "./suggerimenti";
import { mountZoom } from "./zoom";

export function mount(ctx: DxPartContext): Disposer {
  const disposers = [mountNight(ctx), mountModes(ctx), mountZoom(ctx), mountHints(ctx)];
  return () => {
    for (const dispose of disposers.reverse()) dispose();
  };
}
