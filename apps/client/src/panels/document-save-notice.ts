// La riga del foglio che dice un salvataggio fallito (UX-039).
//
// Sta in un file suo perché `panels/document.ts` è già al suo tetto di righe,
// e perché la riga ha una regola sua: **una frase sola**, che dice che cosa è
// successo e che cosa fare, nella lingua di chi guarda. Il permesso negato (il
// file o la sua cartella non si scrivono) si ripara dando il permesso; ogni
// altro guasto guardando il disco. Il messaggio tecnico, che per un errore di
// I/O è la prosa del sistema operativo col percorso intero, sta dietro
// «Dettagli»: chi deve capire il guasto lo trova, chi scrive non lo legge per
// forza.
import { t } from "../i18n/strings";
import { pageName } from "../rules/mirrored";
import { lastSaveFailure } from "../state/saving";
import { showDetails } from "../ui/dialogs";

export interface SaveFailedLine {
  readonly id: "save_failed";
  readonly tone: "danger";
  readonly text: string;
  readonly actions: readonly { readonly label: string; readonly run: () => void }[];
}

/// La riga di `doc`, il cui ultimo salvataggio è fallito. `retry` è
/// «Riprova»; «Dettagli» c'è quando il guasto è noto.
export function saveFailedLine(doc: string, retry: () => void): SaveFailedLine {
  const name = pageName(doc);
  const failure = lastSaveFailure(doc);
  // Il guasto si rilegge al clic: il foglio non ridisegna una riga col testo
  // uguale, e il tentativo dopo può aver portato un motivo nuovo.
  const details = failure
    ? [{
        label: t("notice.save_details"),
        run: () => {
          const now = lastSaveFailure(doc) ?? failure;
          showDetails(t("notice.save_details_title", { doc: name }), now.reason, now.detail);
        },
      }]
    : [];
  return {
    id: "save_failed",
    tone: "danger",
    text: t(failure?.denied ? "notice.save_denied" : "notice.save_failed", { doc: name }),
    actions: [{ label: t("app.retry"), run: retry }, ...details],
  };
}
