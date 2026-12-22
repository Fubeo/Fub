// Un comando del motore sui punti scelti, fuori dalla fila delle opzioni del
// Completo: la barretta del Semplice in modalità punti («Rendi curvo», «Rendi
// spigolo», «Togli il punto»; `svg-modi.js`, `svxBarDo`).
//
// - **Gli stessi comandi della fila.** `path.convertAnchors` con `to` e
//   `path.removeAnchors`, coi punti dello strumento nel `value`
//   (`completo/famiglie/tracciati/opzioni-punto.ts`): il Semplice non carica il
//   Completo, quindi il comando va dritto alla sessione del motore.
// - **Un passo d'annulla.** Le operazioni dell'esito entrano in un commit solo;
//   un rifiuto si dice con le parole di sempre e non cambia niente.
// - **Lo stato si rilegge.** Dopo il comando i punti scelti possono essere
//   cambiati (un punto tolto non c'è più): lo stato dello strumento si rilegge,
//   e la barretta con lui.
// - **Chiuso, non risponde più.** A editor chiuso un esito in volo si butta.

import type { DrawingAnchor } from "../../../host/contract";
import { t } from "../strings";
import { gesture as asGesture } from "../tools/edit";
import type { EditorContext } from "../tools/editor/context";
import { ATTESA_APERTURA_MS, opsDellEsito } from "./gesti";
import { motivoDelRifiuto } from "./rifiuto";

/// I comandi che la barretta manda, con il prefisso che Fub vuole (`opzioni-punto.ts`).
export const COMANDO_CONVERTI_PUNTI = "disegno.path.convertAnchors";
export const COMANDO_TOGLI_PUNTI = "disegno.path.removeAnchors";

/// I punti scelti con lo strumento del motore di adesso; vuoto senza strumento.
export function puntiScelti(ctx: Pick<EditorContext, "motoreTool" | "statoStrumento">): readonly DrawingAnchor[] {
  const id = ctx.motoreTool;
  const punti = id === null ? undefined : ctx.statoStrumento(id)?.anchors;
  return Array.isArray(punti) ? punti : [];
}

/// Manda `id` col valore `valore` (più i punti scelti) e applica l'esito.
/// Senza punti scelti, con un gesto in corso o senza motore non manda niente.
export async function comandoSuiPunti(ctx: EditorContext, id: string, valore: Readonly<Record<string, unknown>>): Promise<void> {
  const punti = puntiScelti(ctx);
  const strumento = ctx.motoreTool;
  const porta = ctx.options.motore;
  if (punti.length === 0 || strumento === null || ctx.current !== null || ctx.disposed || porta === undefined) return;
  const sessione = await porta.pronta(ATTESA_APERTURA_MS);
  if (ctx.disposed) return;
  if (sessione === null) {
    ctx.announce(t("draw.window.unanswered"));
    return;
  }
  const esito = await sessione.comando({ id, selection: [...ctx.selection], value: { ...valore, anchors: [...punti] } });
  if (ctx.disposed) return;
  if (esito === null || ("kind" in esito && esito.kind !== "argomenti")) {
    ctx.announce(t("draw.window.unanswered"));
    return;
  }
  if ("kind" in esito) {
    ctx.announce(esito.message);
  } else if (esito.refused !== null) {
    ctx.announce(t("draw.rejected", { reason: t(motivoDelRifiuto(esito.refused) ?? "draw.reason.invalid") }));
  } else {
    const letto = opsDellEsito(esito.ops);
    if ("reason" in letto) {
      console.error(`motore del disegno: un'operazione dell'esito non vale (${letto.reason}): ${letto.detail}`);
      ctx.announce(t("draw.rejected", { reason: t("draw.reason.invalid") }));
    } else if (letto.ops.length === 0 || ctx.commit("draw.engine.tool", asGesture(letto.ops)) !== null) {
      ctx.select(esito.selection, true);
      if (letto.ops.length > 0) ctx.announce(t("draw.engine.done"));
    }
  }
  if (ctx.motoreTool === strumento) ctx.rileggiStato(strumento);
}
