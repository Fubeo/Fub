// Lo **stato del salvataggio** di un documento (§20.4): il fatto, non il modo
// in cui si disegna.
//
// Sta in un file suo e non accanto ai buffer per una ragione che si è vista
// provandolo: `panels/document.ts` monta editor, linguetta e riquadri, e importarlo
// vuol dire portarsi dietro mezza shell e un `document` globale. La decisione
// che qui dentro c'è — quale dei due fatti veri insieme vince — si prova in
// mezzo secondo e senza un DOM, ed è la stessa disciplina di `raccogli` in
// `ui/notify.ts`.

import { asPluginError, errorText, isErrorKind } from "../host/errors";
import type { Origin } from "../host/contract";
import type { Key } from "../i18n/strings";

/// L'esito dell'ultima scrittura di un buffer.
///
/// `conflitto` è separato da `fallito` e non è una sfumatura (§18.1): i due si
/// riparano in due modi che non si somigliano. Un disco pieno si riprova — la
/// prossima battuta ci riprova da sola, ed è giusto così. Un conflitto no:
/// riprovare è la sovrascrittura silenziosa che la guardia esiste per
/// impedire, e ciò che manca non è un tentativo ma una **decisione**. Tenerli
/// insieme vorrebbe dire che l'autosave, insistendo, risolve da sé un caso in
/// cui insistere è il danno.
export type Outcome = "ok" | "in_corso" | "fallito" | "conflitto";

/// Cosa la barra di stato dice del documento che si sta guardando.
///
/// **Cinque** [conta: stati-salvataggio] e non due, perché due sarebbero
/// «salvato» e «non salvato» e i due casi che questo tipo esiste per coprire —
/// *ho provato e non ci sono riuscito*, *è cambiato sotto e devo decidere* —
/// finirebbero indistinguibili da *devo ancora provare*, che è quello innocuo.
///
/// Il numero sta fra parentesi quadre e non a memoria: quando questa riga è
/// stata scritto diceva «quattro», ed era vera; poi è arrivato `conflitto` e la
/// riga è rimasta indietro senza che niente diventasse rosso. Un conteggio
/// scritto in una frase è **prosa che parla dei sorgenti** (§16.8), e da qui in
/// avanti lo rifà `check-prosa` a ogni giro.
export type SaveState =
  | "salvato"
  | "in_corso"
  | "non_salvato"
  | "fallito"
  | "conflitto";

/// La regola, ed è l'unica decisione di questo pezzo: **un fallimento si vede
/// finché non è stato riparato**. Un salvataggio fallito resta scritto anche se
/// nel frattempo l'utente ha continuato a battere (cioè anche a buffer sporco):
/// è ciò che distingue «non l'ho ancora scritto» da «non riesco a scriverlo», e
/// invertire i due rami vorrebbe dire che la prossima battuta nasconde il
/// guasto.
///
/// È una funzione pura, per la ragione di `raccogli` in `ui/notify.ts`: è la
/// parte di questo lavoro che si può sbagliare in un modo che, guardando l'app
/// mentre tutto funziona, non si vede.
export function stateOf(buf: { dirty: boolean; result: Outcome } | undefined): SaveState | null {
  if (!buf) return null;
  // Prima di `fallito` per la stessa ragione per cui `fallito` viene prima di
  // tutto il resto, e in più una sua: è l'unico stato che l'utente deve
  // **risolvere** invece di aspettare, e uno stato da risolvere che si nasconde
  // dietro uno da aspettare non viene risolto.
  if (buf.result === "conflitto") return "conflitto";
  if (buf.result === "fallito") return "fallito";
  if (buf.result === "in_corso") return "in_corso";
  return buf.dirty ? "non_salvato" : "salvato";
}

/// La parola che dice uno stato del salvataggio: la stessa nella testata di un
/// riquadro (`#save-state`) e nella riga del titolo di una scheda della
/// lavagna che scrive nel documento (N6 T96), perché le due dicano la stessa
/// cosa della stessa sessione.
export function saveStateKey(state: SaveState): Key {
  return SAVE_STATE_KEY[state];
}

const SAVE_STATE_KEY = {
  "salvato": "save.saved",
  "in_corso": "save.saving",
  "non_salvato": "save.unsaved",
  "fallito": "save.failed",
  "conflitto": "save.conflitto",
} as const satisfies Record<SaveState, Key>;

/// Lo stato da **dire** di un documento guardato in un riquadro: `null` è
/// nessuna parola. Di un file che il riquadro non ha potuto leggere «Salvato»
/// non si dice: Fub non ne ha scritto niente, e la spunta accanto all'errore
/// direbbe che va tutto bene. Ciò che resta da scrivere o da risolvere si dice
/// sempre.
export function shownSaveState(state: SaveState | null, unreadable: boolean): SaveState | null {
  return unreadable && state === "salvato" ? null : state;
}

/// Lo stato del salvataggio di **più documenti insieme**, detto con una parola
/// sola: quella dello stato che conta di più fra i loro, e quanti sono in quello
/// stato. La banda di stato lo dice di tutto ciò che è aperto; la testata dice
/// lo stato del documento a fuoco con la stessa parola (`saveStateKey`), così
/// le due non chiamano in due modi la stessa cosa (UX-022, UX-041).
export interface SaveSummary {
  readonly state: SaveState;
  /// Quanti documenti sono in `state`; zero se non ce n'è nessuno aperto.
  readonly count: number;
}

/// Quale stato copre gli altri: lo stesso ordine di `stateOf` per un documento
/// solo. Ciò che va **risolto** (conflitto) prima di ciò che va riprovato
/// (fallito), poi ciò che sta succedendo, poi ciò che aspetta.
const SAVE_STATE_WEIGHT = {
  "salvato": 0,
  "non_salvato": 1,
  "in_corso": 2,
  "fallito": 3,
  "conflitto": 4,
} as const satisfies Record<SaveState, number>;

/// Riassume gli stati di più documenti (`null` è un documento senza stato, che
/// non conta). Funzione pura, come `stateOf`.
export function summarizeSaveStates(states: Iterable<SaveState | null>): SaveSummary {
  let state: SaveState = "salvato";
  let count = 0;
  for (const each of states) {
    if (each === null) continue;
    if (SAVE_STATE_WEIGHT[each] > SAVE_STATE_WEIGHT[state]) {
      state = each;
      count = 1;
    } else if (each === state) count += 1;
  }
  return { state, count };
}

/// **Che specie di fallimento è questo**, e quindi cosa se ne fa chi salva.
///
/// È una funzione e non un `if` in mezzo a `saveDoc` per la ragione di tutto
/// questo file: è una decisione, e le decisioni si provano dove non c'è un DOM.
/// La domanda che risponde è quella che il §18.1 ha reso possibile fare — prima
/// il salvataggio aveva un ramo solo, perché un solo esito era distinguibile.
///
/// `conflitto` non è una sfumatura di `fallito`: un disco pieno si **riprova**,
/// e la battuta dopo ci riprova da sola; un conflitto no, perché riprovare è la
/// sovrascrittura silenziosa che la guardia ha appena impedito. Ciò che manca
/// non è un tentativo ma una decisione, e la decisione è dell'utente.
///
/// Che la specie si legga dal `kind` e non da una sottostringa del messaggio è
/// la [0041](../../../docs/decisions/0192-impostazioni-locale-e-temi.md):
/// il messaggio è già tradotto quando arriva, e cercarci dentro «conflict»
/// smetterebbe di funzionare nella lingua in cui l'app viene usata.
export function failureOutcome(e: unknown): "conflitto" | "fallito" {
  return isErrorKind(e, "conflict") ? "conflitto" : "fallito";
}

/// Cosa è successo quando qualcuno riscrive un file **sotto un buffer sporco**.
///
/// **Quattro** [conta: esiti-cambio-sotto] risposte e non due, e la quarta è
/// quella che mancava:
///
///   - `muto` — il buffer è pulito: non c'è niente da coprire, e la ricarica se
///     ne occupa da sé;
///   - `eco` — l'ha riscritto **il nostro salvataggio**, e l'evento che ce lo
///     dice è il ritorno di quella scrittura;
///   - `altra_app` — l'ha riscritto qualcun altro fuori da Fub (watcher): quel
///     lavoro non è nostro e non lo possiamo rifare;
///   - `riscrittura` — l'ha riscritto il kernel o un plugin: lo si riottiene
///     rifacendo l'operazione.
///
/// La riga che conta è la seconda. Senza, scrivere una nota e continuare a
/// battere durante il debounce dice a ogni salvataggio «il file è cambiato sotto
/// di te» — del file che contiene ciò che abbiamo appena scritto noi. È il
/// difetto peggiore che un centro notifiche possa avere: **un avviso che compare
/// quando non è successo niente insegna a ignorare quelli che contano**.
export type UnderChange = "muto" | "eco" | "altra_app" | "riscrittura";

/// L'origine ha l'identità dell'eco (vedi `consumeUnderChange`): attore
/// `user` fuori da un lotto.
function echoIdentity(source: Origin): boolean {
  return source.actor.kind === "user" && source.batch === null;
}

/// Se l'evento è l'eco di una nostra scrittura ancora attesa, la consuma e
/// dice di sì: chi lo sa prima di `consumeUnderChange` può non toccare il
/// buffer, perché sul disco c'è ciò che abbiamo scritto noi. Un'altra
/// origine non tocca il conto.
export function consumeOwnEcho(buf: { echoes: number } | undefined, source: Origin): boolean {
  if (buf === undefined || !echoIdentity(source) || buf.echoes <= 0) return false;
  buf.echoes -= 1;
  return true;
}

/// Chi ha riscritto il file, **consumando l'eco che quell'evento era**.
///
/// Questa funzione non è pura, ed è l'unica di questo file a non esserlo: è la
/// **seconda metà** del conto degli echoes, e la prima è `writeCountingEcho` qui
/// sotto. Il conto ha due eventi — nasce con la scrittura, muore con l'evento
/// che quella scrittura produce — e chi possiede un conto deve possedere i due
/// **eventi**, non i due segni. Finché la sottrazione stava nel `case "eco"` di
/// chi avvisa, la metà che toglie era una riga che il prossimo ramo (o il
/// prossimo ascoltatore di `document_changed`) si dimentica, e un ramo
/// dimenticato non si vede provando l'app: si vede un avviso di troppo, o di
/// meno, tre settimane dopo.
///
/// **L'eco si consuma anche quando non c'è niente da dire**, ed è la riga che
/// prima non c'era. Il `muto` di un buffer pulito tornava senza toccare il
/// conto: ogni salvataggio finito mentre l'utente aveva già smesso di battere —
/// cioè quasi tutti, perché l'autosave parte 400 ms dopo l'ultima battuta —
/// lasciava il suo eco appeso, e ogni eco appeso si mangia **il prossimo cambio
/// vero**. Bastava tornare a battere e una riscrittura del kernel o di un
/// plugin veniva scambiata per la nostra: l'avviso che doveva comparire non
/// compariva. Il commento su `Buffer.echoes` dichiarava già la regola giusta — «il
/// primo evento non-watcher su quel documento lo consuma» — ed era il codice a
/// non applicarla.
///
/// `source` risponde **prima** del contatore e non lo tocca mai, ed è
/// l'invariante che resta intero: un evento che non ha l'identità del nostro
/// eco non può consumare l'attesa di una nostra scrittura — né la watcher (il
/// caso grave, il lavoro di un'altra applicazione che stiamo per coprire, che
/// non si può zittire), né un comando dell'utente in lotto, né il kernel o un
/// plugin.
///
/// **L'identità dell'eco** è l'origine di una scrittura diretta del ponte:
/// attore `user` **fuori da un lotto** (`batch: null`). È così che viaggia
/// `writeDocument`, ed è la sola origine che una nostra scrittura può avere —
/// e l'unica che l'eco consuma. Un comando che l'utente lancia (rinomina,
/// annulla, ripristino) riscrive dentro un lotto e arriva con lo stesso attore
/// ma `batch` pieno: un cambio vero, non l'eco. Il kernel e i plugin riscrivono
/// col loro attore, dentro o fuori da un lotto. Prima l'identità era «tutto ciò
/// che non è watcher», e un evento diverso dall'eco in volo mentre la nostra
/// scrittura era in corso veniva consumato come l'eco: l'avviso che doveva
/// comparire non compariva, e alla scrittura fallita il conto scendeva sotto
/// zero — la scrittura successiva veniva scambiata per un cambio vero (difetto
/// 0010).
export function consumeUnderChange(
  buf: { dirty: boolean; echoes: number } | undefined,
  source: Origin,
): UnderChange {
  if (!buf) return "muto";
  if (source.actor.kind === "watcher") return buf.dirty ? "altra_app" : "muto";
  // L'eco di una scrittura della shell arriva da attore `user` fuori da un
  // lotto. Ogni altra origine — kernel, plugin, comando dell'utente in lotto —
  // è un cambio vero: non consuma l'attesa (che aspetta il nostro evento) e a
  // buffer sporco si dice.
  if (!echoIdentity(source)) {
    return buf.dirty ? "riscrittura" : "muto";
  }
  const ours = buf.echoes > 0;
  if (ours) buf.echoes -= 1;
  if (!buf.dirty) return "muto";
  return ours ? "eco" : "riscrittura";
}

/// Scrive **contando l'eco**, e possiede tutta la nascita di quel conto: lo
/// mette prima di partire e se lo riprende se il kernel rifiuta.
///
/// L'eco si annuncia **prima** della scrittura, e non è un dettaglio d'ordine:
/// l'evento che quell'eco descrive lo emette il kernel *dentro* la scrittura,
/// cioè prima che la promise risolva. Contarlo dopo vuol dire che l'evento
/// arriva quando il contatore è ancora a zero, `cambioSotto` non trova niente
/// da consumare e risponde `riscrittura` — «il file è cambiato sotto di te»
/// detto di una scrittura nostra, che è esattamente l'avviso a vuoto per cui
/// `cambioSotto` esiste. Il difetto era nella riga giusta al posto sbagliato.
///
/// E la scrittura che fallisce toglie il suo: se il kernel ha rifiutato — disco
/// pieno, conflitto — non ha scritto niente, quindi nessun evento arriverà mai
/// a consumare quell'eco. Lasciarlo appeso è il difetto **simmetrico e
/// peggiore**: il prossimo cambio vero verrebbe scambiato per l'eco di una
/// scrittura che non c'è stata, e l'avviso che doveva comparire non
/// comparirebbe.
///
/// Le due metà stanno qui, in un `try/catch` solo, invece che nei rami di chi
/// salva: i rami di fallimento di `saveDoc` sono due oggi e chi ne aggiungesse
/// un terzo — o un secondo chiamante di `writeDocument` — non deve doversi
/// ricordare di sottrarre. Un ramo dimenticato non si vede provando l'app.
///
/// E l'altra metà — quella che toglie l'eco quando l'evento **arriva** — è
/// `consumaUnderChange` qui sopra: il conto vive tutto in questo file, e fuori
/// di qui le righe che lo muovono sono **zero** [conta: echoes-fuori-dal-padrone].
/// Non è una promessa di stile: è la sola cosa che rende vero il paragrafo
/// precedente, perché un padrone che possiede metà di un conto non ne possiede
/// nessuna.
export async function writeCountingEcho<T>(
  buf: { echoes: number },
  write: () => Promise<T>,
): Promise<T> {
  buf.echoes += 1;
  try {
    return await write();
  } catch (e) {
    buf.echoes -= 1;
    throw e;
  }
}

/// **Come si dice un salvataggio fallito** a chi scrive (UX-039).
///
/// Prima la riga del guasto riportava il messaggio dell'errore così com'era:
/// per un `io` è la prosa del sistema operativo, in inglese e col percorso
/// intero («I/O su /home/…: Permission denied (os error 13)»), e chi legge non
/// sa che cosa fare. Adesso le parti sono tre, e ognuna ha il suo posto:
///
/// - `denied` sceglie la frase: un permesso negato (il file o la sua cartella
///   non si scrivono) si ripara dando il permesso, un guasto qualunque
///   controllando il disco;
/// - `reason` è il motivo nella lingua di chi guarda: per un errore del
///   contratto la frase della specie (`errorText(e, "specie")`), per un
///   `Error` della webview il suo messaggio, che è già una frase nostra;
/// - `detail` è il messaggio tecnico intero, per «Dettagli» e per il registro:
///   chi deve capire il guasto lo trova, chi scrive non lo legge per forza.
export interface SaveFailure {
  readonly denied: boolean;
  readonly reason: string;
  readonly detail: string;
}

export function saveFailureOf(e: unknown): SaveFailure {
  const plugin = asPluginError(e);
  if (plugin) {
    return {
      denied: plugin.kind === "permission_denied",
      reason: errorText(plugin, "specie"),
      detail: plugin.message,
    };
  }
  const reason = errorText(e);
  return { denied: false, reason, detail: reason };
}

/// L'ultimo salvataggio fallito di ogni documento, finché un salvataggio non
/// riesce o la sessione non si chiude: lo legge la riga del foglio, che si
/// ridisegna senza l'evento in mano. Lo scrive solo il controllore dei
/// salvataggi (`document-controller-save.ts`).
const lastFailures = new Map<string, SaveFailure>();

export function rememberSaveFailure(doc: string, e: unknown): SaveFailure {
  const failure = saveFailureOf(e);
  lastFailures.set(doc, failure);
  return failure;
}

export function lastSaveFailure(doc: string): SaveFailure | null {
  return lastFailures.get(doc) ?? null;
}

export function forgetSaveFailure(doc: string): void {
  lastFailures.delete(doc);
}

/// La nota cambia nome: il suo guasto la segue.
export function moveSaveFailure(from: string, to: string): void {
  const failure = lastFailures.get(from);
  lastFailures.delete(from);
  if (failure) lastFailures.set(to, failure);
}
