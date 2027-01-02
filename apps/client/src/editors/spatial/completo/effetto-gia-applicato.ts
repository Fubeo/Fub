// La domanda di «Effetto…» quando la pila dell'oggetto ha già quell'effetto (`effect.dialog` di
// VectorCraft): modificarlo, aggiungerne un altro, o niente. Chiuderla (Esc, clic fuori, Annulla)
// non è una risposta, e non apre nessuna finestra.

import { openDialog } from "../../../kit/dialog";
import type { Lifetime } from "../../../ui/lifetime";
import { t } from "../strings";

export type RispostaEffetto = "modifica" | "aggiungi" | null;

export function chiediEffettoGiaApplicato(effetto: string, vita: Lifetime): Promise<RispostaEffetto> {
  return openDialog<RispostaEffetto>({
    title: t("draw.effectExists.title"),
    description: t("draw.effectExists.question", { effetto }),
    actions: [
      { id: "cancel", label: t("draw.window.cancel"), value: null },
      { id: "add", label: t("draw.effectExists.addNew"), value: "aggiungi" },
      { id: "edit", label: t("draw.effectExists.edit"), kind: "primary", value: "modifica" },
    ],
    dismissValue: null,
    lifetime: vita,
    className: "draw-effect-exists-dialog",
  }).result;
}
