// «Vai a»: la regola che la finestra di Ctrl+G/F5 e la casella del nome
// condividono. Il riferimento lo risolve il provider (`edit.goTo`: una cella,
// un intervallo, `Foglio2!A1:C3`, un nome o una tabella); qui c'è solo come
// si legge ciò che una persona ha scritto, e come si dice un rifiuto, perché
// le due strade non dicano cose diverse sullo stesso testo.
import { t } from "../../i18n/strings";
import type { GridRun } from "./engine-host";

/// Il comando del catalogo che porta la selezione a un riferimento.
export const GO_TO_COMMAND = "edit.goTo";

/// Il riferimento da chiedere al provider, o `null` se non c'è niente da
/// chiedere. Gli spazi attorno non contano, e un «=» davanti (chi copia da una
/// formula) si toglie, come in Excel.
export function goToReference(text: string): string | null {
  const reference = text.trim().replace(/^=/, "").trim();
  return reference ? reference : null;
}

/// I parametri di `edit.goTo` per un riferimento già letto.
export function goToParams(reference: string): { reference: string } {
  return { reference };
}

/// Perché `edit.goTo` non è andato a `reference`, nella lingua di chi guarda.
///
/// - Il provider dice il perché con un codice (`refusals.ts`: il riferimento
///   non si legge, il foglio o il nome non c'è, è fuori dal foglio, il foglio
///   è protetto): la sua frase.
/// - `error: null` vuol dire che il comando non è arrivato (nessuna cartella
///   aperta, o il provider non lo dà): non è colpa di ciò che si è scritto.
/// - Un rifiuto senza codice non porta mai la prosa del motore: si dice che
///   il riferimento non porta a una cella.
export function goToRefusalText(run: Extract<GridRun, { ok: false }>, reference: string): string {
  if (run.refusal && run.error) return run.error;
  if (run.error === null) return t("grid.name_box.unavailable");
  return t("grid.name_box.invalid", { reference });
}
