// Ciò che si scrive di come si guardava un vault, prima di lasciarlo o di
// chiudere la finestra: i punti di lettura, le pagine lette, la disposizione del
// margine, l'ultimo pezzo di una registrazione. Un posto solo, perché le uscite
// sono tre e aspettano allo stesso modo.
import { flushMarginLayouts, waitingMarginLayouts } from "../ui/margin/vault-layout";
import { flushReadProgress } from "../ui/read-progress";
import { inTime, LEAVE_WAIT_MS, type Closing } from "./document-session-held";
import { closeRecorders } from "./open-recorders";
import { captureOpenSpots, flushSpots } from "./resume";
import { waitingWrites } from "./store";

/// Scrive tutto, e aspetta al più `LEAVE_WAIT_MS`. Un rifiuto non ferma chi se ne
/// va, e nemmeno un host che tace. Falso se qualcosa è rimasto senza risposta:
/// chi ha chiamato lo dice. `closing` è il giro di chi chiude la finestra: ciò che
/// ha già detto non si ridice.
export async function flushViewState(closing?: Closing): Promise<boolean> {
  captureOpenSpots();
  const landed = (work: Promise<void>): Promise<boolean> =>
    inTime(work.catch(() => {}), LEAVE_WAIT_MS).then(() => true, () => false);
  const answers = await Promise.all([landed(flushSpots()), landed(flushReadProgress()), landed(closeRecorders()), flushMarginLayouts(closing)]);
  return !answers.includes(false);
}

/// Ciò che `vault` non ha ancora scritto, una cosa per una: chi avvisa sa così se
/// è la stessa di prima o un'altra.
export function waitingViewState(vault: string | undefined): object[] {
  return [...waitingWrites(vault), ...waitingMarginLayouts()];
}
