// Le scritture delle righe delle Impostazioni: la fila per chiave, l'esito
// sotto la riga, il rifiuto prima di scrivere. Il disegno resta a `settings.ts`,
// che si dà qui con `bindWrites`; il testo dei campi a `settings-held.ts`.
import { errorText } from "../host/errors";
import { t, type Key } from "../i18n/strings";
import { notify } from "../ui/notify";
import { departText, endText, landText, looseWorkKey, replaceText, trackWork, vaultTurn, type Flight } from "./settings-held";
import { row } from "./settings-vault";

/// Ciò che una scrittura chiede al pannello.
export interface WritesView {
  /// La riga resta in vista anche se il filtro la escluderebbe.
  pin(key: string): void;
  row(key: string): HTMLElement | null;
  /// La riga mostra ciò che il suo stato ricordato non dice: si ridisegna.
  stale(key: string): void;
  /// Il pannello non si vede: niente da ridisegnare.
  closed(): boolean;
  refresh(key: string): Promise<void>;
  render(): Promise<void>;
  /// Ricorda il fuoco di adesso, e dà il gesto che ce lo rimette.
  keepFocus(): () => void;
  /// Un nodo messo dalla vista, che il prossimo disegno della riga toglie.
  own(el: HTMLElement): void;
}

let view: WritesView;
export function bindWrites(next: WritesView): void {
  view = next;
}

/// Scritture in volo e fallite, per chiave: è ciò che disegna l'esito vicino
/// al controllo (U53) invece di dirlo solo in un toast lontano dalla riga.
///
/// Non sono un bus né uno store: due contenitori di questo pannello, letti da
/// `renderRow`/`renderPermission` e scritti da `writeRow` e dal watcher
/// `setting_changed`. La chiusura le svuota, così una riapertura non ritrova
/// esiti di un vault che non c'è più.
export const pendingRows = new Set<string>();

export interface RowError {
  message: string;
  input: string;
}

export const rowErrors = new Map<string, RowError>();

/// L'esito di una scrittura in volo, vicino al controllo che l'ha chiesta.
///
/// Il testo riusa una chiave esistente via `t()` (nessuna attesa P8): la riga
/// è marcata `aria-busy`, e un secondo invio dalla stessa riga si mette in fila
/// dietro quello in volo (`writeRow`).
export function rowPending(): HTMLElement {
  const el = row("setting-pending", t("save.saving"));
  view.own(el);
  el.setAttribute("role", "status");
  return el;
}

/// L'esito di una scrittura fallita, vicino al controllo che l'ha chiesta.
///
/// Il controllo mostra il valore autorevole appena riletto, e qui sotto resta
/// l'input che l'utente aveva provato: nessuno dei due sparisce in un toast.
/// `role="alert"` lo annuncia a chi non guarda lo schermo.
export function rowErrorNode(err: RowError): HTMLElement {
  const box = document.createElement("div");
  view.own(box);
  box.className = "setting-error";
  box.setAttribute("role", "alert");
  box.append(row("setting-error-message", err.message));
  if (err.input !== "") box.append(row("setting-attempted", err.input));
  return box;
}

/// Come si scrive una riga, oltre al suo valore.
interface RowWriteOptions {
  /// La frase da dire se non è andata: un permesso non cambiato e
  /// un'impostazione non cambiata sono due cose diverse per chi legge, e dirle
  /// uguali manderebbe a cercare il difetto nella scheda sbagliata.
  failure?: Key;
  /// La scrittura è un **cambio rispetto al valore disegnato** (una voce
  /// aggiunta o tolta da una lista), non un valore intero: una seconda
  /// scrittura partita dallo stesso disegno perderebbe la prima. La riga in
  /// volo allora si spegne finché l'esito non la ridisegna.
  block?: boolean;
}

/// Una scrittura chiesta da una riga.
export interface RowWrite {
  attempted: string | null;
  action: () => Promise<void>;
  failure: Key;
  flight: Flight;
}

/// La scrittura che aspetta quella in volo della stessa chiave: una sola, la
/// più recente. Le richieste di mezzo non partono mai.
const nextWrites = new Map<string, RowWrite>();

/// Le righe in volo spente (`block`): le sole i cui controlli si disabilitano.
export const blockedRows = new Set<string>();

/// Scrive una riga, e la ridisegna (con `refresh`, la riga sola quando si
/// può): la sourceLabel cambia insieme al valore, e un form che non si
/// ridisegnasse mostrerebbe «valore predefinito» sotto un valore appena scelto.
///
/// La riga in volo **resta usabile** e il fuoco resta dov'è (A03): dice
/// l'attesa con `aria-busy` e la riga «Salvataggio…», e chi continua a
/// scegliere — un cursore tenuto premuto, due clic di fila — non perde il gesto.
/// Le scritture della stessa chiave sono in fila: una sola in volo, e dietro
/// solo l'ultima chiesta, che prende il posto di quella che aspettava. Così
/// all'host arrivano in ordine, l'ultima vince e una vecchia non la può
/// sovrascrivere. Il ridisegno arriva una volta, quando la fila è vuota.
///
/// `attempted` è l'input che l'utente aveva provato, come lo scriverebbe un
/// umano (`null` dove non c'è un input: azzera): se l'ultima scrittura della
/// fila non va, resta sotto la riga mentre il controllo torna al valore
/// autorevole. L'esito di una scrittura superata da una più nuova non conta:
/// vale quello della volontà più recente.
export function writeRow(
  key: string,
  attempted: string | null,
  action: () => Promise<void>,
  options: RowWriteOptions = {},
): Promise<void> {
  const flight = departText(key);
  const work = queueRow(flight, attempted, action, options);
  trackWork(key, work, () => rowErrors.get(key)?.message ?? null);
  return work;
}

async function queueRow(
  flight: Flight,
  attempted: string | null,
  action: () => Promise<void>,
  options: RowWriteOptions,
): Promise<void> {
  const { key } = flight;
  const request: RowWrite = { attempted, action, failure: options.failure ?? "settings.not_changed", flight };
  view.pin(key);
  rowErrors.delete(key);
  if (pendingRows.has(key)) {
    const waiting = nextWrites.get(key);
    if (waiting) replaceText(waiting.flight, flight);
    nextWrites.set(key, request);
    return;
  }
  // Dove stava guardando l'utente: se il ridisegno dell'esito toglie il
  // controllo che aveva il fuoco (lo ricostruisce), il fuoco torna sul
  // controllo nuovo della stessa riga invece di cadere su BODY (A03). Senza lo
  // scroll: lo rimette già il ridisegno intero, e la riga sola non lo cambia.
  const refocus = view.keepFocus();
  const turn = vaultTurn();
  pendingRows.add(key);
  if (options.block) blockedRows.add(key);
  // Dopo il gesto che l'ha chiesta, non dentro: un radiogroup attiva e poi
  // sposta il fuoco nello stesso giro.
  await Promise.resolve();
  if (pendingRows.has(key)) markPending(key, options.block === true);
  let failed: RowError | null = null;
  for (let current = request; ; ) {
    try {
      await current.action();
      failed = null;
    } catch (e) {
      failed = { message: t(current.failure, { reason: errorText(e) }), input: current.attempted ?? "" };
    }
    const reason = failed?.message ?? null;
    // Il vault se n'è andato: le righe di adesso sono di un altro.
    if (turn !== vaultTurn()) {
      if (!landText(current.flight, reason) && reason !== null) {
        notify(t("document.held", { doc: current.flight.label || t("settings.title"), reason }), "guasto");
      }
      return;
    }
    const next = nextWrites.get(key);
    if (!next) {
      // Un valore rifiutato dalla riga mentre questa scrittura era in volo è più
      // nuovo di lei, e il suo motivo resta.
      if (failed && !rowErrors.has(key)) rowErrors.set(key, failed);
      pendingRows.delete(key);
      blockedRows.delete(key);
      // Il ridisegno mostra il valore autorevole (l'input provato, se è andata
      // male, sta sotto la riga) e ciò che si è battuto intanto.
      landText(current.flight, reason);
      break;
    }
    nextWrites.delete(key);
    if (reason === null) landText(current.flight, null);
    else replaceText(current.flight, next.flight);
    current = next;
  }
  // A linguetta chiusa non c'è niente da ridisegnare: un rifiuto lo dice
  // `settings-held.ts`, e la riga lo mostra alla riapertura.
  if (view.closed()) return;
  await view.refresh(key);
  // Ripara solo ciò che il ridisegno ha rotto: se nel frattempo l'utente si è
  // spostato, il focus attuale non si tocca.
  if (document.activeElement === document.body) refocus();
}

/// Il giro di pending **sulla riga sola**: la riga dice l'attesa, e solo una
/// riga `block` spegne i suoi controlli. Il ridisegno resta uno, dopo l'esito,
/// perché cambia la provenienza.
function markPending(key: string, block: boolean): void {
  const el = view.row(key);
  if (!el) return;
  // La riga ora mostra l'attesa, che nessuno stato salvato dice: il prossimo
  // aggiornamento la ridisegna comunque.
  view.stale(key);
  el.setAttribute("aria-busy", "true");
  el.querySelector(".setting-error")?.remove();
  el.querySelector(".setting-text")?.append(rowPending());
  if (!block) return;
  for (const node of el.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>("input, select, button")) {
    node.disabled = true;
  }
}

/// Un valore che la riga stessa rifiuta prima di scriverlo (un numero che non
/// è il numero scritto, una scorciatoia che non si sa premere): come per un
/// rifiuto dell'host, il controllo torna al valore salvato e sotto la riga
/// restano il motivo e ciò che si era scritto. Niente parte verso l'host, e il
/// valore salvato resta quello che era.
export function refuseRow(key: string, message: string, attempted: string): void {
  rowErrors.set(key, { message, input: attempted });
  landText(departText(key), message);
  view.pin(key);
  const refocus = view.keepFocus();
  const redraw = view.closed() ? Promise.resolve() : view.refresh(key);
  trackWork(key, redraw, () => message);
  void redraw.then(() => {
    if (document.activeElement === document.body) refocus();
  });
}

/// Chi torna a scrivere in una riga rifiutata non porta con sé l'esito di
/// prima: il motivo valeva per ciò che aveva scritto allora (IMP-022).
export function forgetRowError(target: EventTarget | null): void {
  if (!(target instanceof Element)) return;
  const row = target.closest<HTMLElement>("[data-setting-key]");
  const key = row?.dataset.settingKey;
  if (!row || key === undefined || !rowErrors.has(key)) return;
  rowErrors.delete(key);
  row.querySelector(".setting-error")?.remove();
  // La riga non dice più ciò che il suo stato ricordato dice: il prossimo
  // aggiornamento la ridisegna.
  view.stale(key);
}

/// Una scrittura per voce: una che fallisce non ferma le altre. Il primo errore
/// arriva a chi chiama quando il giro è finito; `false` da `one` lo ferma.
export async function writeEach<T>(entries: readonly T[], one: (entry: T) => Promise<boolean>): Promise<void> {
  const errors: unknown[] = [];
  for (const entry of entries) {
    try {
      if (!(await one(entry))) break;
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0) throw errors[0];
}

/// Scrive senza una riga (banner dei tasti proposti, catalogo dei temi,
/// registro dei vault): qui non c'è un controllo a cui legare l'esito, e
/// l'errore resta nel toast come prima.
export function write(action: () => Promise<void>, failure: Key = "settings.not_changed"): Promise<void> {
  let refused: string | null = null;
  const key = looseWorkKey();
  const flight = departText(key);
  const work = writeLoose(flight, action, failure, (reason) => {
    refused = reason;
  });
  trackWork(key, work, () => refused);
  return work;
}

async function writeLoose(flight: Flight, action: () => Promise<void>, failure: Key, refuse: (reason: string) => void): Promise<void> {
  try {
    await action();
    landText(flight, null);
  } catch (e) {
    const reason = t(failure, { reason: errorText(e) });
    refuse(reason);
    if (!landText(flight, reason)) notify(reason, "guasto");
  }
  // `render` rimette il focus sullo stesso controllo della stessa riga (A03):
  // qui non si tocca né focus né valori, così l'input successivo resta quello
  // digitato dall'utente.
  await view.render();
}

/// Chi scrive ha cambiato queste voci con un altro gesto («Ripristina gruppo», un
/// profilo): i testi rifiutati finiscono, col loro motivo.
export function settleRows(keys: readonly string[]): void {
  // Un tasto del Disegno completo ha la sua riga dentro `draw.keys`.
  for (const key of keys) for (const each of [...rowErrors.keys()]) if (each === key || each.startsWith(`${key}:`)) rowErrors.delete(each);
  endText(keys);
}

/// Dimentica le scritture e i loro esiti; dà quelle ancora in fila.
export function dropWrites(): RowWrite[] {
  const queued = [...nextWrites.values()];
  pendingRows.clear();
  blockedRows.clear();
  nextWrites.clear();
  rowErrors.clear();
  return queued;
}
