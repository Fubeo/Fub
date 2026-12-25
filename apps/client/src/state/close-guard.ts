// La guardia di chiusura della finestra, come servizio.
//
// È l'ultimo momento in cui ciò che è stato battuto può ancora finire sul
// disco o in una bozza: le superfici registrano ciò che tengono e si fermano,
// le finestre documento si svuotano, la coda di salvataggio si chiude — e se
// qualcosa resta soltanto nella webview la chiusura si rifiuta. Non disegna niente: ciò che ha da dire
// lo dice dalla porta degli avvisi che la shell le passa, e chi la monta
// decide **quando** (subito dopo i documenti, prima del vault) e a quale
// `Lifetime` appendere il disposer che riceve.
import { errorText } from "../host/errors";
import { onClose } from "../host/ipc";
import { t } from "../i18n/strings";
import { openLifetime, type Teardown } from "../ui/lifetime";
import { showBesideField, type Tone } from "../ui/notify";
import { documentSessions, flushBeforeClose } from "./document-session";
import { Closing } from "./document-session-held";
import { drainDocumentWindows } from "./document-windows";
import { flushViewState, waitingViewState } from "./flush-view";
import { heldNotice, holdDocumentSurfaces, releaseDocumentSurfaces, reloadExpected } from "./hold-surfaces";
import { asksBeforeLeaving } from "./open-fields";
import { openVaultRoot, settleStateWrites } from "./store";

/// Ciò che la guardia chiede alla shell che la monta.
export interface CloseGuardPorts {
  /// Un avviso all'utente: la chiusura rifiutata, e perché.
  notify(message: string, tone?: Tone): void;
}

/// Una ricarica della pagina (F5, il menu nativo della webview, una navigazione)
/// non passa dalla chiusura e non aspetta nessuna promessa. Se del testo vive
/// soltanto qui, le sue bozze partono subito e la webview chiede prima di
/// lasciare la pagina; quando ogni testo ha la sua copia la ricarica passa
/// senza domande. Un campo aperto (`open-fields.ts`) una bozza non ce l'ha: finché
/// tiene del testo si chiede, e quello che scrive perdendo il fuoco lo perde qui
/// (`asksBeforeLeaving`). Le bozze partono qui e non a ogni tasto: nessuna chiamata in più
/// mentre si scrive. La ricarica che chiude il vault non chiede (`expectReload`).
function askBeforeUnload(event: BeforeUnloadEvent): void {
  if (reloadExpected()) return;
  // Una superficie che tiene del testo ce l'ha già nella bozza: la sua cella
  // resta aperta.
  const unsafe = (): boolean => documentSessions.protectNow().length > 0;
  if (asksBeforeLeaving(unsafe, () => documentSessions.holdsText())) event.preventDefault();
}

/// Si iscrive alla chiusura della finestra e restituisce chi toglie
/// l'iscrizione.
///
/// L'iscrizione **non si attende**: parte qui, in sincrono, e il disposer la
/// scioglie quando arriva — anche se viene chiamato prima che sia arrivata.
export function mountCloseGuard(ports: CloseGuardPorts): Teardown {
  /// Le scritture di cui si è già detto che possono non essere salvate. Un avviso
  /// vale per loro: se arrivano, o se dopo se ne ferma un'altra, si dice di nuovo.
  let announced = new Set<object>();
  const NAMELESS = {};
  const closeListener = onClose(async () => {
    const closing = new Closing();
    try {
      // Prima si registra ciò che gli editor tengono ancora, poi si fermano.
      const refused = await holdDocumentSurfaces(closing);
      if (refused.length > 0) {
        ports.notify(heldNotice(refused), "guasto");
        showBesideField();
        return false;
      }
      if (!await drainDocumentWindows("app")) {
        releaseDocumentSurfaces();
        return false;
      }
      // Un buffer che non è finito né sul disco né in una bozza vive soltanto
      // in questa webview: la chiusura si rifiuta, e il testo resta aperto.
      const unprotected = await flushBeforeClose(closing);
      if (unprotected.length > 0) {
        releaseDocumentSurfaces();
        ports.notify(t("document.close_unprotected", { docs: unprotected.join(", ") }), "guasto");
        return false;
      }
      // Come si guardava il vault, e gli elenchi della persona (i segnalibri):
      // un host che tace si dice una volta, poi chi vuole uscire esce.
      const vault = openVaultRoot();
      // Prima di scrivere: ciò che aggiunge questa chiusura non è un gesto nuovo.
      const before = waitingViewState(vault);
      const viewed = await flushViewState(closing);
      const landed = await settleStateWrites(vault);
      if (!(viewed && landed)) {
        const hung = waitingViewState(vault);
        if (hung.length === 0) hung.push(NAMELESS);
        const insists = hung.some((one) => announced.has(one)) && before.every((one) => announced.has(one));
        if (!insists) {
          announced = new Set(hung);
          releaseDocumentSurfaces();
          ports.notify(t("state.close_unsaved"), "guasto");
          return false;
        }
      }
      return true;
    } catch (error) {
      releaseDocumentSurfaces();
      ports.notify(t("document.close_failed", { reason: errorText(error) }), "guasto");
      return false;
    }
  }, (error) => {
    releaseDocumentSurfaces();
    ports.notify(t("document.close_failed", { reason: errorText(error) }), "guasto");
  }).catch(() => {
    ports.notify(t("document.close_unhooked"), "guasto");
    return () => {};
  });
  const life = openLifetime();
  life.listen(window, "beforeunload", askBeforeUnload);
  return () => {
    life.close();
    void closeListener.then(
      (unlisten) => unlisten(),
      () => ports.notify(t("document.close_unhooked"), "guasto"),
    );
  };
}
