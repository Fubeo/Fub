// L'editor del disegno: il livello corrente attraverso un passo o un testo
// nuovo. Un livello senza id si chiama per percorso, e ci si disegna dentro:
// vale la regola della selezione (`follow-steps.ts`, `follow-text.ts`), lui o
// nessuno, mai un altro al suo posto.
//
// La scelta è della cella del disegno (`livello-corrente.ts`), condivisa dagli
// editor sullo stesso documento, che ricevono lo stesso testo uno dopo l'altro.
// Per questo un percorso porta con sé il testo in cui vale: chi ha già quel
// testo lo legge com'è, e nessuno segue due volte lo stesso cambio. Un livello
// che non si ritrova resta scritto col suo testo di prima: finché manca si
// disegna in cima, e torna corrente se torna.

import { keyOf } from "../../describe";
import type { LivelloScelto } from "../../livello-corrente";
import { SceneEngine } from "../../scene/engine";
import { elementChildren } from "../../scene/model";
import type { Op } from "../../scene/ops";
import type { LayerInfo } from "../hit";
import { rootLayers } from "../layers";
import type { EditorContext } from "./context";
import { stepFollower } from "./follow-steps";
import { textFollower } from "./follow-text";

const perPercorso = (key: string): boolean => key.startsWith("@");

/// Il livello `layer` come lo tiene la cella: col testo di adesso.
export const scelto = (ctx: EditorContext, key: string): LivelloScelto => ({ key, text: ctx.engine.normalized });

/// Le scelte rimaste a un testo di prima: il suo disegno riaperto, e la chiave
/// nell'ultimo testo in cui si è cercata.
const indietro = new WeakMap<LivelloScelto, { readonly before: SceneEngine; text: string; key: string | null }>();

/// La chiave di `chosen` nel testo di adesso; `null` se non si ritrova.
function chiaveAdesso(ctx: EditorContext, chosen: LivelloScelto): string | null {
  const text = ctx.engine.normalized;
  if (!perPercorso(chosen.key) || chosen.text === text) return chosen.key;
  let known = indietro.get(chosen);
  if (known?.text === text) return known.key;
  const before = known?.before ?? SceneEngine.open(chosen.text);
  known = { before, text, key: textFollower(before, ctx.engine)(chosen.key) };
  indietro.set(chosen, known);
  return known.key;
}

/// Il livello `chosen` nel disegno di adesso, o `null` se non c'è più o non si
/// sa quale sia.
export function livelloDi(ctx: EditorContext, chosen: LivelloScelto | null): LayerInfo | null {
  if (chosen === null) return null;
  const key = chiaveAdesso(ctx, chosen);
  return key === null ? null : (rootLayers(ctx.currentLayers()).find((layer) => keyOf(layer) === key) ?? null);
}

/// Ricorda `layer` per chi agirà più tardi (un menu, una finestra): ciò che
/// rende lo ritrova nel disegno di allora.
export function ricorda(ctx: EditorContext, layer: LayerInfo): () => LayerInfo | null {
  const chosen = scelto(ctx, keyOf(layer));
  return () => livelloDi(ctx, chosen);
}

/// Il livello corrente dopo un testo ricevuto, dal testo `before`, con la
/// chiave che dà `follow`. La scelta che un altro editor ha già portato avanti
/// resta com'è.
export function followLayer(ctx: EditorContext, before: string, follow: (key: string) => string | null): void {
  const chosen = ctx.chosen;
  if (chosen === null || !perPercorso(chosen.key) || chosen.text !== before) return;
  const key = follow(chosen.key);
  if (key !== null) ctx.chosenNext = scelto(ctx, key);
}

/// La scelta portata al testo di adesso, per chi parte da un disegno di cui non
/// ha visto i cambi (montato, riletto, dopo un salto nella cronologia).
export function settleLayer(ctx: EditorContext): void {
  const chosen = ctx.chosen;
  if (chosen === null || !perPercorso(chosen.key) || chosen.text === ctx.engine.normalized) return;
  const key = chiaveAdesso(ctx, chosen);
  if (key !== null) ctx.chosenNext = scelto(ctx, key);
}

/// La superficie ha la scena nuova: la scelta di dopo diventa quella di adesso.
export function adottaLivello(ctx: EditorContext): void {
  if (ctx.chosenNext !== null) ctx.chosen = ctx.chosenNext;
  ctx.chosenNext = null;
}

/// Il livello corrente attraverso un passo: si chiama prima che si scriva, e ciò
/// che rende dopo, come [`stepFollower`]. Si segue anche chi ha un id: un passo
/// può toglierlo.
export function layerFollower(ctx: EditorContext): (written: Op, inverse?: Op) => void {
  const layer = livelloDi(ctx, ctx.chosen);
  const model = ctx.engine.model;
  if (layer === null || model === null) return () => {};
  const key = keyOf(layer);
  const node = elementChildren(model.root)[layer.path[0]!] ?? null;
  const followed = stepFollower([key], () => node);
  return (written, inverse) => {
    const now = followed(written, inverse)(key);
    if (now !== null) ctx.chosenNext = scelto(ctx, now);
  };
}
