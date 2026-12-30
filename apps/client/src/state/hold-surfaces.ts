// Fermare le superfici senza perdere ciò che tengono: prima si registra, poi
// si mettono in sola lettura. Al contrario, la sola lettura butterebbe la cella
// aperta di un foglio o il testo che si scrive su un disegno.
//
// Lo usano le strade che portano via la pagina: la chiusura della finestra e
// quella del vault.
import { t } from "../i18n/strings";
import { freezeDocumentSurfaces, showHeldDocuments } from "./document-controller";
import { documentSessions } from "./document-session";
import { Closing, HELD_WAIT_MS, type HeldRefusal } from "./document-session-held";
import { commitFields, fieldsHold, focusedField, type WrittenText } from "./open-fields";

/// Quanto si aspetta in tutto che superfici e campi registrino. Con i 15 secondi
/// delle finestre di documento che non rispondono sta sotto l'attesa dell'host
/// dopo un segnale (`ATTESA`, `crates/fub-app/src/segnali.rs`), e ne avanzano
/// per i salvataggi.
export const RECORD_WAIT_MS = 20_000;

/// La ricarica in arrivo è voluta: chi l'ha chiesta ha già salvato, o ha detto
/// che cosa si lascia, e l'host ha chiuso il vault. Chiedere se uscire
/// terrebbe la persona su una pagina senza più niente dietro.
let wanted = false;

export function expectReload(): void {
  wanted = true;
}

/// Se la pagina se ne va perché lo si è voluto. Vale per una volta.
export function reloadExpected(): boolean {
  const was = wanted;
  wanted = false;
  return was;
}

/// Il campo che aveva il fuoco prima di fermarsi: lo riprende se si resta.
let left: HTMLElement | null = null;

/// Il campo in cui si scrive perde il fuoco, come con un clic fuori: molti
/// scrivono lì, e una scorciatoia da tastiera non glielo toglie. Ciò che ne
/// parte ha un giro per cominciare.
async function leaveField(): Promise<void> {
  const at = focusedField();
  if (!at) return;
  left ??= at;
  at.blur();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/// Si resta: il fuoco torna al campo che l'aveva. Lo chiama chi ha registrato
/// (`recordEverything`) e poi non prosegue.
export function giveBackFocus(): void {
  const field = left;
  left = null;
  if (field?.isConnected && document.activeElement === document.body) field.focus({ preventScroll: true });
}

/// Registra il testo tenuto da ogni superficie e da ogni campo aperto. Una
/// lista non vuota dice che cosa è rimasto fuori e perché.
///
/// L'ordine conta: chi sa rifiutare con la ragione scrive prima che il fuoco se
/// ne vada, perché perdendolo alcuni chiudono il campo e ne buttano il testo.
///
/// `closing` è il giro di chi chiama: tiene ciò che si lascia indietro, e va
/// dato anche al salvataggio che segue. Con `alive` falso dopo un'attesa si
/// ferma lì, senza toccare campi né fuoco: la finestra è di chi viene dopo.
export async function recordEverything(closing: Closing, alive: () => boolean = () => true): Promise<readonly HeldRefusal[]> {
  const until = Date.now() + RECORD_WAIT_MS;
  const remaining = (): number => Math.max(0, Math.min(HELD_WAIT_MS, until - Date.now()));
  const written = new Set<WrittenText>();
  // Ogni chiusura parte dal fuoco di adesso, non da quello di una di prima.
  left = null;
  for (;;) {
    const refused = await documentSessions.recordHeld(undefined, remaining(), closing);
    if (!alive()) return refused;
    if (refused.length === 0) refused.push(...await commitFields(remaining(), written, closing));
    if (!alive()) return refused;
    if (refused.length > 0) {
      giveBackFocus();
      return refused;
    }
    await leaveField();
    if (!alive()) return [];
    // Prima si guarda se resta qualcosa: finito proprio allo scadere del tempo,
    // è finito, e non c'è nessuno che non ha risposto.
    if (!documentSessions.holdsText(closing) && !documentSessions.writesInFlight(closing) && !fieldsHold(closing)) return [];
    if (Date.now() >= until) {
      giveBackFocus();
      return [{ doc: "Fub", reason: t("document.held_no_answer") }];
    }
  }
}

/// Registra tutto e poi ferma le superfici. Una lista non vuota: niente è stato
/// fermato, e chi chiama non deve proseguire. Con `alive` falso dopo l'attesa
/// non porta avanti documenti né ferma le superfici.
///
/// Fra l'ultima registrazione e il fermo non passa nessun tasto: quando le
/// registrazioni rispondono si ricontrolla, e il fermo sta nello stesso passo
/// sincrono del controllo. Un tasto arriva solo fra un compito e l'altro.
export async function holdDocumentSurfaces(closing: Closing, alive?: () => boolean): Promise<readonly HeldRefusal[]> {
  const refused = await recordEverything(closing, alive);
  if (alive && !alive()) return refused;
  if (refused.length > 0) {
    // Un foglio da parte che tiene la formula rifiutata torna davanti: lì la si
    // corregge o la si lascia.
    await showHeldDocuments(refused.map(({ doc }) => doc)).catch((error: unknown) => console.error(error));
    return refused;
  }
  try {
    freezeDocumentSurfaces(true);
  } catch (error) {
    // Un editor che non si ferma: chi chiama non prosegue, e nessuno resta fermo.
    releaseDocumentSurfaces();
    throw error;
  }
  return refused;
}

/// Si resta: le superfici tornano scrivibili, e il fuoco dov'era.
export function releaseDocumentSurfaces(): void {
  freezeDocumentSurfaces(false);
  giveBackFocus();
}

/// La frase di una chiusura rifiutata perché del testo non si è registrato.
export function heldNotice(refused: readonly HeldRefusal[]): string {
  return t("document.close_failed", {
    reason: refused.map(({ doc, reason }) => t("document.held", { doc, reason })).join("; "),
  });
}
