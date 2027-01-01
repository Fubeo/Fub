// **Il centro notifiche** (§10.3): un messaggio all'utente che non chiede una
// risposta — l'esito di un comando, un lavoro finito, un errore che non blocca.
//
// Era un toast solo, che il messaggio dopo cancellava. Bastava finché i
// chiamanti erano tre; con il §20.4 (che ha portato qui i quattordici avvisi
// che erano scritti in `console`) e con l'esito dei lavori lunghi, un messaggio che
// scompare in quattro secondi e sovrascrive il precedente è un canale che
// **perde**, e in silenzio: chi era in un'altra finestra non ha modo di sapere
// cosa gli è stato detto.
//
// Le tre cose che questa voce aggiunge, e le tre ragioni:
//
// 1. **Uno storico.** Un avviso che si può rileggere è la differenza fra
//    «segnalato» e «detto a nessuno». Costa cinquanta righe di memoria
//    ([`MEMORIA`]) e niente altro.
// 2. **Il raggruppamento.** Un salvataggio che fallisce a ogni battuta sono
//    dieci avvisi identici di fila: dieci righe raccontano che è successo dieci
//    volte, e nessuna aggiunge un fatto. Diventano una riga con un contatore.
// 3. **Il tono.** Un lavoro finito e una perdita di dati non chiedono la stessa
//    cosa a chi legge, e con un solo colore la seconda si legge come la prima.
//
// **La sorgente adesso c'è**, ed è quella che la [decisione 0013] aveva
// previsto: *ciò che si limita a informare è un evento*. Il §20.2
// ([decisione 0052]) ha portato il cliente e la variante — `trouble`, con la
// severità e il documento di cui parla — e qui sotto `ascoltaIGuasti` le
// attacca il router degli eventi, che è la riga che questo commento aspettava.
//
// **E il §20.4 è arrivato** ([decisione 0080]): i quattordici `console.warn` e
// `console.error` della shell — che non passavano da un evento del kernel,
// perché nascono di qua dal confine — chiamano tutti questa porta, e con loro il
// salvataggio, che un esito non ce l'aveva proprio. Da lì è uscita anche
// `esisteUnDom` qui sotto: aperta la porta a `state/store.ts` e
// `state/kernel.ts`, che un DOM non ce l'hanno, la promessa di funzionare senza
// disegno ha smesso di essere solo scritto.
//
// [decisione 0013]: ../../../docs/decisions/0185-capability-un-solo-guard.md
// [decisione 0052]: ../../../docs/decisions/0184-eventi-accodati-e-job.md
// [decisione 0080]: ../../../docs/decisions/0184-eventi-accodati-e-job.md

import { onLanguage, plural, t, type Key } from "../i18n/strings";
import type { Gate, KernelEvent } from "../host/contract";
import { onEvent } from "../state/kernel";
import type { Lifetime } from "./lifetime";
import { focusableElements, focusBeforePress } from "./a11y";
import { setTooltip } from "./tooltip";
import { exactTime, relativeTime } from "./when";
import { pageName } from "../rules/mirrored";
import { drawCountButton } from "./icons";
import { errorText } from "../host/errors";
import { DURATION, exitGhost, flip } from "../moto";
import { enterSurface, exitSurface } from "./motion";
/// Quanto **tono** ha un avviso. Due e non cinque: chi disegna deve poterli
/// distinguere a colpo d'occhio, e una scala di severità che nessuno sa dove
/// tagliare finisce con tutto sullo stesso gradino.
export type Tone = "info" | "guasto";

/** Rifiuto strutturato del cancello temi, prima della resa in una notifica. */
export interface ThemeTrouble {
  readonly type: "theme";
  readonly theme: string;
  readonly reasons: readonly string[];
}

/// Un pezzo del testo di un avviso: parole, o **codice**, cioè un tasto, un
/// nome o una riga del file che l'avviso mostra com'è scritta (il `code` del
/// prototipo «Fub, la cornice nuova»: «Scritto nel diagramma: `%% stile: …`»).
///
/// Il codice è un dato, non markup: si disegna con `textContent`, e un `<b>`
/// che arriva lì dentro resta quattro caratteri. Chi chiama non scrive HTML in
/// una stringa, perché la UI non è fidata e un nome di nota o di proprietà
/// arriva dal vault.
export type NoticePart = string | { readonly code: string };

/// Ciò che si dice: una frase, o una frase fatta di pezzi ([`NoticePart`]).
export type NoticeMessage = string | readonly NoticePart[];

/// Un pezzo di codice da mettere in un avviso: `["Premi ", noticeCode("Esc"), "."]`.
export function noticeCode(text: string): NoticePart {
  return { code: text };
}

/// Una frase **tradotta** in cui alcuni nomi fra graffe sono codice.
///
/// `sentence` riceve un segnaposto per ogni nome di `codes` e lo passa al
/// catalogo come un argomento qualunque; la frase che torna si spezza sui
/// segnaposto, e al loro posto va il codice. Così l'ordine delle parole resta
/// quello della lingua, e il codice non passa mai dentro il testo del
/// catalogo, dove una graffa potrebbe cambiarne il senso.
///
/// ```ts
/// notify(withCode((m) => t("mermaid.style.written", m), { line: "%% stile: armonia" }));
/// ```
export function withCode<N extends string>(
  sentence: (marks: Record<N, string>) => string,
  codes: Readonly<Record<N, string>>,
): NoticePart[] {
  const names = Object.keys(codes) as N[];
  // Due caratteri dell'area privata di Unicode, che nessuna frase del
  // catalogo contiene; il numero in mezzo dice quale codice va lì.
  const marks = Object.fromEntries(names.map((name, i) => [name, `${i}`])) as Record<N, string>;
  const parts: NoticePart[] = [];
  sentence(marks)
    .split(/(\d+)/u)
    .forEach((piece, i) => {
      if (i % 2 === 0) {
        if (piece !== "") parts.push(piece);
        return;
      }
      const name = names[Number(piece)];
      if (name !== undefined) parts.push({ code: codes[name] });
    });
  return parts;
}

/// Il testo semplice di un messaggio: i pezzi di codice diventano le loro
/// lettere. È ciò che lo storico confronta e che il lettore di schermo legge.
export function plainText(message: NoticeMessage): string {
  return typeof message === "string"
    ? message
    : message.map((part) => (typeof part === "string" ? part : part.code)).join("");
}

/// Un avviso nello storico: il testo, il tono, quando, e **quante volte**.
export interface Notice {
  /// Il testo semplice ([`plainText`]): due avvisi con lo stesso testo sono
  /// lo stesso fatto.
  text: string;
  /// I pezzi, quando l'avviso ha del codice; senza, il testo è tutto parole.
  parts?: readonly NoticePart[];
  tone: Tone;
  /// L'ultima volta che è successo, in millisecondi (`Date.now`).
  when: number;
  /// Quante volte di fila. Uno è il caso normale; sopra uno la riga mostra
  /// «×N».
  times: number;
}

/// Quanti avvisi si ricordano. Uno storico illimitato è una perdita di memoria
/// travestita da funzionalità; cinquanta coprono una sessione di lavoro
/// difficile e stanno in una schermata di scorrimento.
export const HISTORY_LIMIT = 50;

/// La regola dello storico, e l'unica decisione di questo modulo: **due avvisi
/// identici di fila sono uno**.
///
/// «Di fila» e non «uguali»: raggruppare due messaggi identici lontani nel
/// tempo racconterebbe che è successo una volta sola, mentre raggrupparne dieci
/// consecutivi dice ciò che sta succedendo *adesso*. Un avviso diverso in mezzo
/// chiude il gruppo, e il successivo ricomincia da uno.
///
/// È una funzione pura, e non per gusto: è ciò che di questo modulo si può
/// provare senza un DOM.
export function collect(history: Notice[], newItem: Notice): Notice[] {
  const last = history[0];
  if (last && last.text === newItem.text && last.tone === newItem.tone) {
    const merged: Notice = {
      ...last,
      when: newItem.when,
      times: last.times + 1,
    };
    return [merged, ...history.slice(1)];
  }
  return [newItem, ...history].slice(0, HISTORY_LIMIT);
}

/// Come una riga si legge: il testo, e quante volte se è più di una.
export function lineOf(notice: Notice): string {
  return notice.times > 1 ? `${notice.text} ×${notice.times}` : notice.text;
}

// --- da qui in giù è disegno ------------------------------------------------

/// Per quanto resta a galla un avviso prima di scendere nello storico. Non è la
/// sua vita: è quanto interrompe.
const TOAST_DURATION_MS = 5000;

let history: Notice[] = [];
/// Quanti ne sono arrivati da quando lo storico è stato guardato l'ultima
/// volta. È il numero sul pulsante, ed è l'unica ragione per cui «aprire» il
/// centro è un fatto che vale la pena registrare.
let unreadCount = 0;
let open = false;
/// `true` = l'host ha segnalato assenza di rilevamento modifiche esterne
/// (U66): indicazione persistente nel centro, mai un finto «sincronizzato».
/// Resta finché un segnale contrario non la abbassa — nessun timeout che la
/// faccia sparire da sola.
let watcherOff = false;
/// Il gesto che rimette il rilevamento: riaprire il vault. Lo dà chi alza il
/// segnale, e vale finché il segnale resta.
let reopenVault: (() => Promise<void>) | null = null;
/// Chi ha aperto per ultimo il centro, per riportargli il fuoco (C04).
let opener: HTMLElement | null = null;

/// Testi del centro con chiavi dedicate (U65-U66): `notices.open_problems`
/// {count} per i non letti, `notices.watcher_off` per il rilevamento assente.
type P8Key = "notices.open_problems" | "notices.watcher_off";
function notifyText(key: P8Key, args: Record<string, string | number> = {}): string {
  switch (key) {
    case "notices.open_problems": {
      const count = typeof args["count"] === "number" ? args["count"] : 0;
      return plural(count, "notices.open_problems_one", "notices.open_problems", { count });
    }
    case "notices.watcher_off":
      return t("notices.watcher_off", args);
  }
}

/// Come dire un avviso, oltre al testo, al tono e ai gesti.
export interface NotifyOptions {
  /// **Il posto di una lettura**: lo zoom dell'interfaccia, la dimensione del
  /// testo. Un valore che il gesto successivo cambia non è un fatto da
  /// rileggere, è lo stato di adesso: l'avviso con lo stesso posto ancora a
  /// galla si riscrive sul posto, col tempo che riparte, invece di aprirne un
  /// altro (UX-6202). Non entra nello storico e non conta fra i non letti:
  /// sei passi di zoom sono un valore, non sei notizie. Il lettore di schermo
  /// lo annuncia lo stesso, a ogni passo.
  readonly slot?: string;
  /// L'avviso aspetta una scelta: resta finché non si sceglie o si chiude.
  readonly persist?: boolean;
  /// **L'avviso tiene l'unica copia di un testo**: non esce per far posto ad
  /// altri, e compare anche col centro notifiche aperto, che non ha i gesti.
  readonly sole?: boolean;
  /// **Un fatto di casa** (l'indice aggiornato all'apertura del vault): entra
  /// nello storico della campanella, ma senza toast, senza contare fra i non
  /// letti e senza annuncio, come `ntLog(…, quiet)` del simulatore. Nessuno
  /// l'ha chiesto, quindi non interrompe; chi apre la campanella lo trova.
  readonly quiet?: boolean;
  /// Chi chiama l'ha già detto nella sua regione viva: qui si vede soltanto,
  /// se no un lettore di schermo lo leggerebbe due volte.
  readonly spoken?: boolean;
}

/// Dice un messaggio all'utente. È la porta di tutta la shell, e resta una
/// riga: chi chiama non sa che esistono uno storico e un raggruppamento.
export function notify(
  message: NoticeMessage,
  tone: Tone = "info",
  action?: NoticeAction | readonly NoticeAction[],
  options: NotifyOptions = {},
): NoticeHandle {
  const fresh: Notice = { ...noticeText(message), tone, when: Date.now(), times: 1 };
  if (options.quiet && options.slot === undefined) {
    history = collect(history, fresh);
    redraw();
    return { withdraw: () => {}, rewrite: () => {} };
  }
  let said = fresh;
  if (options.slot === undefined) {
    history = collect(history, fresh);
    if (!open) unreadCount += 1;
    said = history[0]!;
  }
  if (!options.spoken) announce(said);
  const toast = show(said, action === undefined ? [] : "label" in action ? [action] : action, options.slot, options.persist, options.sole);
  redraw();
  if (!toast) return { withdraw: () => {}, rewrite: () => {} };
  holders.set(toast, (holders.get(toast) ?? 0) + 1);
  let held = true;
  return {
    withdraw: () => {
      if (!held) return;
      held = false;
      const left = (holders.get(toast) ?? 1) - 1;
      holders.set(toast, left);
      if (left <= 0) dismissToast(toast);
    },
    rewrite: (next: NoticeMessage) => {
      if (!held || !toast.isConnected) return;
      const notice = noticeText(next);
      toast.dataset["text"] = notice.text;
      const text = toast.querySelector<HTMLElement>(".toast-text");
      if (text) drawText(text, { ...notice, times: 1 });
    },
  };
}

/// Quanti `NoticeHandle` tengono ancora un toast: un avviso uguale all'ultimo
/// rinnova quel toast invece di aprirne un altro (`show`), e allora due
/// handle puntano allo stesso. Il toast se ne va col ritiro dell'ultimo.
const holders = new WeakMap<HTMLElement, number>();

/// Ciò che `notify` rende a chi ha detto qualcosa su uno **stato** (un
/// salvataggio che non riesce, un file cambiato da fuori): quando lo stato
/// finisce, l'avviso a galla se ne va. Lo storico tiene il testo, come per
/// ogni avviso: è successo.
export interface NoticeHandle {
  withdraw(): void;
  /// Riscrive il testo del toast ancora a galla, senza rifarlo: niente nuovo
  /// annuncio, niente riga in più nello storico (la nota ha cambiato nome, il
  /// fatto è lo stesso).
  rewrite(message: NoticeMessage): void;
}

/// Il testo e i pezzi di un messaggio, come li tiene lo storico: i pezzi solo
/// se c'è del codice, perché una frase di sole parole è già il suo testo.
function noticeText(message: NoticeMessage): Pick<Notice, "text" | "parts"> {
  const text = plainText(message);
  if (typeof message === "string" || message.every((part) => typeof part === "string")) return { text };
  return { text, parts: [...message] };
}

/// Scrive il testo di un avviso in `target`: le parole come testo, il codice
/// in un `<code>`, tutto con `textContent` (mai `innerHTML`), e il «×N» in
/// coda come in [`lineOf`].
function drawText(target: HTMLElement, notice: Pick<Notice, "text" | "parts" | "times">): void {
  const nodes: Node[] = (notice.parts ?? [notice.text]).map((part) => {
    if (typeof part === "string") return document.createTextNode(part);
    const code = document.createElement("code");
    code.textContent = part.code;
    return code;
  });
  if (notice.times > 1) nodes.push(document.createTextNode(` ×${notice.times}`));
  target.replaceChildren(...nodes);
}

/// Un gesto che l'avviso offre accanto al testo: «Annulla», «Apri», «Riprova».
/// Vive quanto il toast; lo storico conserva il testo, non il gesto.
export interface NoticeAction {
  readonly label: string;
  /// Che cosa farebbe il gesto, in una frase: il suggerimento del pulsante.
  /// «Annulla» da solo non dice che cosa annulla.
  readonly hint?: string;
  readonly run: () => void | Promise<void>;
}

/** Porta i rifiuti locali dei temi nello stesso centro dei guasti del kernel. */
export function reportThemeTrouble(trouble: ThemeTrouble): void {
  notify(
    [
      t("theme.rejected", { theme: trouble.theme }),
      ...trouble.reasons.map((reason) => `- ${reason}`),
    ].join("\n"),
    "guasto",
  );
}

/// **Il kernel dice che qualcosa è andato storto, e lo si mostra** (§20.2).
///
/// L'unico ascoltatore di `trouble`, e la ragione per cui quella variante
/// esiste: prima di lei ciò che andava storto nel backend finiva su `stderr`,
/// che in un'app impacchettata non ha un lettore.
///
/// La severità sceglie il tono, ed è una traduzione uno a uno perché i due
/// gradini sono stati scelti guardando questi due toni: un derivato perduto
/// informa, ciò che non si ricostruisce è un guasto.
export function listenForFailures(lifetime: Lifetime): void {
  lifetime.add(
    onEvent("trouble", (e) => {
      const notice = failureNotice(e);
      notify(notice.text, notice.tone);
    }),
  );
}

/// Come un guasto del kernel si legge: il testo e il tono.
///
/// È una funzione pura, per la stessa ragione di [`raccogli`]: è la sola parte
/// di questo collegamento che possa essere sbagliata in un modo che guardando
/// l'app non si vede — un `subject` assente che diventa la stringa `"null"`, o
/// una severità che finisce tutta sullo stesso tono.
///
/// **La porta del panico si dice** (§17.3, decisione 0161): quando il kernel
/// sa da dove è entrato il guasto, la frase lo racconta in coda — sapere da che
/// parte guardare quando un componente di terzi esplode è metà della diagnosi.
export function failureNotice(e: Extract<KernelEvent, { type: "trouble" }>): {
  text: string;
  tone: Tone;
} {
  // Un documento che non si legge dice già il gate di formato che cosa è
  // successo: la sua frase è quella di chi guarda, e la prosa del codec («parse
  // failed: rich codec…», in inglese) non arriva allo schermo (IMP-117). Il
  // suffisso «da parsando…» non si aggiunge: direbbe la stessa cosa in gergo.
  const unreadable = e.gate === "format_parse";
  // Il «non trovato» del kernel ha per messaggio il solo percorso: ripetuto
  // accanto al nome della nota non direbbe che cosa è successo.
  const missing = e.error.kind === "not_found" && e.error.message === e.subject;
  const reason = unreadable ? t("trouble.unreadable") : errorText(e.error, missing ? "specie" : "messaggio");
  // Prima che cosa è successo, poi a quale nota: per nome, non per percorso.
  const base = e.subject
    ? t("trouble.about", { doc: pageName(e.subject), reason: reason.charAt(0).toLocaleUpperCase() + reason.slice(1) })
    : t("trouble.vault", { reason });
  return {
    text:
      e.gate === null || unreadable
        ? base
        : base + t("trouble.gate", { gate: t(GATE_LABELS[e.gate]) }),
    tone: e.severity === "failure" ? "guasto" : "info",
  };
}

/// La porta del panico, come **chiave** e non come parola.
///
/// Una tabella di stringhe a livello di modulo si sarebbe risolta all'import,
/// cioè una volta sola e nella lingua di quel momento: cambiare lingua avrebbe
/// lasciato l'avviso a parlare quella di prima, e non lo avrebbe detto nessuno.
/// Le chiavi non invecchiano; le parole sì.
///
/// È un `Record` **esaustivo** di proposito, sul modello di `REACH_KEYS` in
/// `palette.ts`: aggiungere un gate al contratto senza un'etichetta qui è un
/// errore di compilazione, non una porta che l'avviso tace.
const GATE_LABELS: Record<Gate, Key> = {
  command: "gate.command",
  view_render: "gate.view_render",
  view_action: "gate.view_action",
  service: "gate.service",
  event: "gate.event",
  index_feed: "gate.index_feed",
  index_forget: "gate.index_forget",
  index_up_to_date: "gate.index_up_to_date",
  index_reconcile: "gate.index_reconcile",
  format_parse: "gate.format_parse",
  syntax_rule: "gate.syntax_rule",
  custom_render: "gate.custom_render",
  job: "gate.job",
  index_query: "gate.index_query",
};

/// Ciò che è stato detto, dal più recente. Serve a chi disegna lo storico, e ai
/// test che guardano il canale invece del DOM.
export function recentNotices(): Notice[] {
  return history;
}

/// Il pannello dello storico si apre e si chiude da qui: è anche il momento in
/// cui il contatore dei non letti torna a zero. `from` è dove il fuoco torna
/// alla chiusura, se chi apre lo sa meglio del fuoco attuale (il clic sul
/// pulsante, `focusBeforePress`).
export function openHistory(isOpen = !open, from: HTMLElement | null = null): void {
  if (isOpen && !open && typeof document !== "undefined") {
    const active = from ?? document.activeElement;
    if (active instanceof HTMLElement) opener = active;
  }
  open = isOpen;
  if (open) {
    unreadCount = 0;
    redraw();
    panelFirstFocusable()?.focus();
  } else {
    redraw();
    if (opener?.isConnected) opener.focus();
    opener = null;
  }
}

/// Chiuso perché si apre l'altro centro: il fuoco torna al bottone solo se
/// stava dentro questo pannello, altrimenti resta dove l'ha messo chi apre.
function closeQuietly(panel: HTMLElement): void {
  if (!open) return;
  const held = panel.contains(document.activeElement);
  const back = opener;
  open = false;
  opener = null;
  redraw();
  if (held && back?.isConnected) back.focus();
}

/// Segnala che il vault non ha il rilevamento delle modifiche esterne (U66).
///
/// Indicazione **persistente** nel centro finché il segnale resta: nessun
/// timeout che la cancelli, mai un finto «sincronizzato». Resta un'indicazione
/// di contesto — non un avviso raggruppato — così rileggerla non la duplica.
/// Cambio vault la azzera: è del vault di prima, e il nuovo la ridice col suo
/// segnale (I04/R07-R08). Nota: nessun iscritto automatico qui — il segnale
/// `watching` arriva da `vaultStatus()` in desktop-shell, che resta l'unico a
/// chiamarla (ownership sua, nessun secondo writer).
export function setWatcherOff(off: boolean, reopen?: () => Promise<void>): void {
  watcherOff = off;
  reopenVault = off ? reopen ?? null : null;
  redraw();
}

export function clearHistory(): void {
  history = [];
  unreadCount = 0;
  redraw();
}

function panelFirstFocusable(): HTMLElement | null {
  if (!hasDom()) return null;
  const panel = document.getElementById("notify-panel");
  if (!(panel instanceof HTMLElement)) return null;
  return focusableElements(panel)[0] ?? panel;
}

/// C'è un documento su cui disegnare?
///
/// La riga che questo modulo prometteva da sempre — *«se la shell non li ha (un
/// test, un host che monta solo un pezzo) non succede niente»* — e che era vera
/// per il pannello e falsa per tutto il resto: `show` e `redraw` toccavano
/// `document` senza chiederselo. Finché i chiamanti erano pannelli non si vedeva,
/// perché un pannello un DOM ce l'ha per definizione. Col §20.4 la porta è aperta
/// anche a `state/store.ts` e `state/kernel.ts`, che DOM non ne hanno e che nei
/// test girano in Node: il primo avviso da lì è diventato un rifiuto non gestito.
///
/// È il difetto di questa seduta preso dal lato di chi ascolta — un canale che
/// smette di funzionare in silenzio proprio mentre gli si racconta un guasto —
/// e l'ha trovato un test che non guardava questo file.
function hasDom(): boolean {
  return typeof document !== "undefined";
}

/// Quanti toast stanno insieme a schermo. Tre si leggono con un'occhiata; il
/// quarto fa uscire il più vecchio, che resta nello storico e nel conto di
/// «+N altri».
export const TOAST_STACK_LIMIT = 3;

/// Il toast: l'avviso **mentre succede**. Gli avvisi arrivati insieme stanno in
/// **pila**, il più recente in basso, vicino all'angolo: ciascuno ha le sue
/// azioni e il suo tempo, e nessuno cancella un altro che qualcuno sta ancora
/// leggendo o che ha un «Annulla» da premere. Un avviso identico a quello in
/// fondo non ne apre un altro: ne rinnova il contatore e il tempo.
///
/// **Non interrompe chi sta già guardando lo storico.** Il toast e la lista
/// occupano lo stesso angolo e dicono la stessa cosa: a pannello aperto la riga
/// nuova compare in cima da sé, e un rettangolo sopra la lista coprirebbe
/// proprio ciò che l'utente è andato a leggere.
///
/// Un avviso con un **posto** (`slot`, vedi [`NotifyOptions`]) riscrive il
/// toast che tiene già quel posto, dov'è nella pila: testo, tono e gesti
/// nuovi, tempo che riparte, nessuna entrata in scena.
function show(notice: Notice, actions: readonly NoticeAction[], slot?: string, persist?: boolean, sole?: boolean): HTMLElement | null {
  if ((open && !sole) || !hasDom()) return null;
  const stack = toastStack();
  if (slot !== undefined) {
    const held = [...stack.querySelectorAll<HTMLElement>(".toast")].find((toast) => toast.dataset["slot"] === slot);
    if (held) {
      held.dataset.tone = notice.tone;
      held.dataset["text"] = notice.text;
      const text = held.querySelector<HTMLElement>(".toast-text");
      if (text) {
        drawText(text, notice);
        layOut(held, text, actions);
      }
      armToast(held, notice);
      return held;
    }
  }
  const newest = stack.querySelector<HTMLElement>(".toast:last-of-type");
  if (
    slot === undefined &&
    newest &&
    newest.dataset["slot"] === undefined &&
    actions.length === 0 &&
    newest.dataset["text"] === notice.text &&
    newest.dataset.tone === notice.tone
  ) {
    const text = newest.querySelector<HTMLElement>(".toast-text");
    if (text) drawText(text, notice);
    armToast(newest, notice);
    return newest;
  }
  const toast = document.createElement("div");
  const waiting = Boolean(persist) || actions.length > 0;
  toast.className = waiting ? "toast toast-f is-card" : "toast toast-f";
  if (waiting) toast.dataset.persist = "1";
  if (sole) toast.dataset.sole = "1";
  if (slot !== undefined) toast.dataset["slot"] = slot;
  // Gli annunci passano dalla regione viva persistente (`announce`): una
  // regione inserita nel DOM insieme al suo testo molti lettori non la
  // leggono. Qui c'è ciò che si vede e i gesti.
  toast.dataset.tone = notice.tone;
  toast.dataset["text"] = notice.text;
  // Una regione con un nome e non una regione viva: chi usa un lettore di
  // schermo ci arriva dai punti di riferimento per usarne i gesti (Annulla,
  // Riprova), senza che il testo venga letto due volte.
  toast.setAttribute("role", "region");
  toast.setAttribute("aria-label", t("notices.toast"));
  const text = document.createElement("span");
  text.className = "toast-text";
  // Testo semplice: ciò che arriva da un provider non diventa mai markup
  // (stessa regola di `SearchHit.snippet` e `UiNode` non fidato). Il codice è
  // un pezzo tipizzato, scritto anche lui come testo (`drawText`).
  drawText(text, notice);
  const close = document.createElement("button");
  close.type = "button";
  close.className = "toast-close";
  close.textContent = "×";
  close.setAttribute("aria-label", t("notices.dismiss"));
  setTooltip(close, t("notices.dismiss"));
  close.addEventListener("click", () => dismissToast(toast));
  toast.append(close);
  layOut(toast, text, actions);
  stack.appendChild(toast);
  enterSurface(toast);
  // Oltre il limite esce prima il più vecchio che non aspetta una scelta;
  // ciò che diceva resta nello storico, e il conto lo ricorda.
  const toasts = [...stack.querySelectorAll<HTMLElement>(".toast")];
  let excess = toasts.length - TOAST_STACK_LIMIT;
  if (excess > 0) {
    const order = [
      ...toasts.filter((item) => item !== toast && item.dataset.persist !== "1"),
      ...toasts.filter((item) => item !== toast && item.dataset.persist === "1" && item.dataset.sole !== "1"),
    ];
    for (let i = 0; i < excess && i < order.length; i += 1) {
      dismissToast(order[i]!);
      evicted += 1;
    }
  }
  armToast(toast, notice);
  drawMore(stack);
  return toast;
}

/// Il testo e i gesti di un toast, prima della crocetta. Un gesto sta accanto al
/// testo; due lo stringerebbero in una colonna di poche lettere, e stanno sotto,
/// nella cornice della card.
function layOut(toast: HTMLElement, text: HTMLElement, actions: readonly NoticeAction[]): void {
  const buttons = actions.map((action) => actionButton(toast, action));
  const parts: HTMLElement[] = [text, ...buttons];
  if (buttons.length > 1) {
    const row = document.createElement("div");
    row.className = "tf-a";
    row.append(...buttons);
    const body = document.createElement("div");
    body.className = "tf-b";
    body.append(text, row);
    parts.splice(0, parts.length, body);
  }
  text.classList.toggle("tf-t", buttons.length > 1);
  // La crocetta non si muove: spostarla le toglierebbe il fuoco.
  const close = toast.querySelector(":scope > .toast-close");
  for (const child of [...toast.children]) if (child !== close) child.remove();
  toast.prepend(...parts);
}

/// Il pulsante di un gesto del toast: chiude il toast e fa il gesto; se il
/// gesto fallisce, lo dice con un avviso nuovo.
function actionButton(toast: HTMLElement, action: NoticeAction): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "toast-action";
  button.textContent = action.label;
  if (action.hint) {
    setTooltip(button, action.hint);
    button.setAttribute("aria-label", `${action.label}: ${action.hint}`);
  }
  button.addEventListener("click", () => {
    dismissToast(toast);
    void Promise.resolve(action.run()).catch((error: unknown) => notify(errorText(error), "guasto"));
  });
  return button;
}

/// Il contenitore della pila, creato alla prima necessità e tolto quando si
/// svuota. Una regione senza nome: la pila è solo geometria, il nome sta sui
/// toast.
function toastStack(): HTMLElement {
  const existing = document.getElementById("toasts");
  if (existing) return existing;
  const stack = document.createElement("div");
  stack.id = "toasts";
  stack.className = "toast-stack toasts";
  // Chi legge o percorre la pila la tiene ferma tutta: col fuoco su un toast
  // gli altri non escono da sotto di lui (il Tab salterebbe un posto, e il
  // «+N altri» sparirebbe mentre ci si arriva). Gli eventi salgono dai toast,
  // che ricevono il puntatore anche se la pila no.
  const inside = (node: EventTarget | null) => node instanceof Node && stack.contains(node);
  stack.addEventListener("pointerover", () => holdStack(stack, "pointer", true));
  stack.addEventListener("pointerout", (e) => {
    if (!inside(e.relatedTarget)) holdStack(stack, "pointer", false);
  });
  stack.addEventListener("focusin", (e) => {
    if (!inside(e.relatedTarget)) rememberFocus(e.relatedTarget);
    holdStack(stack, "focus", true);
  });
  // Il clic può togliere il fuoco a chi lo aveva prima di darlo al pulsante.
  stack.addEventListener("pointerdown", () => {
    if (!inside(document.activeElement)) rememberFocus(document.activeElement);
  }, true);
  stack.addEventListener("focusout", (e) => {
    if (!inside(e.relatedTarget)) holdStack(stack, "focus", false);
  });
  document.body.appendChild(stack);
  return stack;
}

/// Dove stava il fuoco prima di entrare nella pila: ci torna quando il toast che
/// lo tiene se ne va, invece di cadere sulla pagina.
let beforeStack: HTMLElement | null = null;

function rememberFocus(from: EventTarget | null): void {
  if (from instanceof HTMLElement && from !== document.body) beforeStack = from;
}

/// Prende ciò che c'era prima della pila, una volta sola; `null` se non c'è più.
function takeBeforeStack(): HTMLElement | null {
  const back = beforeStack;
  beforeStack = null;
  return back?.isConnected ? back : null;
}

/// L'avviso appena detto parla del campo che ha il fuoco (una chiusura fermata,
/// un clic fuori che non chiude): si deve leggere mentre ci si scrive. La pila
/// sale sopra il velo di una finestra, e se coprirebbe la finestra, il riquadro o
/// il campo scende in fondo. Vale finché la pila non si svuota.
export function showBesideField(): void {
  const stack = document.getElementById("toasts");
  const field = document.activeElement;
  if (!stack || !field || field === document.body) return;
  stack.dataset["over"] = "";
  delete stack.dataset["low"];
  const covers = (el: Element | null): boolean => {
    const [a, b] = [stack.getBoundingClientRect(), el?.getBoundingClientRect()];
    return b !== undefined && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  };
  const surface = field.closest(".palette-box, .kit-dialog, .kit-popover, .of-pop");
  const [field0, surface0] = [covers(field), covers(surface)];
  if (!field0 && !surface0) return;
  stack.dataset["low"] = "";
  // In fondo non si sta peggio: il campo conta prima della sua superficie.
  if (covers(field) || (!field0 && covers(surface))) delete stack.dataset["low"];
}

/// Ferma o fa ripartire il tempo di ogni toast della pila: ferma finché il
/// puntatore o il fuoco ci sono dentro, poi ogni toast riparte da capo.
function holdStack(stack: HTMLElement, by: "pointer" | "focus", on: boolean): void {
  const key = by === "pointer" ? "heldPointer" : "heldFocus";
  const was = isHeld(stack);
  if (on) stack.dataset[key] = "";
  else delete stack.dataset[key];
  const now = isHeld(stack);
  if (was === now) return;
  for (const toast of stack.querySelectorAll<HTMLElement>(".toast")) {
    if (now) disarm(toast);
    else toastArmers.get(toast)?.();
  }
}

function isHeld(stack: HTMLElement | null): boolean {
  return stack !== null && (stack.dataset["heldPointer"] !== undefined || stack.dataset["heldFocus"] !== undefined);
}

/// «+N altri»: i toast usciti dalla pila per fare posto, con un clic sullo
/// storico. Sta in fondo alla pila solo finché serve.
function drawMore(stack: HTMLElement): void {
  stack.querySelector(".toast-more")?.remove();
  if (evicted === 0) return;
  const more = document.createElement("button");
  more.type = "button";
  more.className = "toast-more";
  more.textContent = t("notices.more", { count: evicted });
  more.addEventListener("click", () => {
    evicted = 0;
    const back = takeBeforeStack();
    for (const toast of stack.querySelectorAll<HTMLElement>(".toast:not([data-sole])")) dismissToast(toast);
    openHistory(true, back);
  });
  stack.prepend(more);
}

/// Un'informazione se ne va dopo cinque secondi, ma non mentre la si sta
/// leggendo (puntatore o fuoco nella pila, vedi `holdStack`); un guasto resta
/// finché non lo si chiude: sparire da solo è il modo in cui un errore non
/// viene letto. Ogni toast ha il suo tempo.
function armToast(toast: HTMLElement, notice: Notice): void {
  disarm(toast);
  if (notice.tone === "guasto" || toast.dataset.persist === "1") {
    toastArmers.delete(toast);
    return;
  }
  const arm = () => {
    disarm(toast);
    toastTimers.set(toast, window.setTimeout(() => dismissToast(toast), TOAST_DURATION_MS));
  };
  toastArmers.set(toast, arm);
  if (!isHeld(toast.parentElement)) arm();
}

/// Come far ripartire il tempo di un toast che se ne va da sé.
const toastArmers = new WeakMap<HTMLElement, () => void>();
const toastTimers = new WeakMap<HTMLElement, number>();
/// Quanti toast sono usciti dalla pila per il limite, dall'ultima volta che era
/// vuota o che si è aperto lo storico.
let evicted = 0;

function disarm(toast: HTMLElement): void {
  const timer = toastTimers.get(toast);
  if (timer !== undefined) window.clearTimeout(timer);
  toastTimers.delete(toast);
}

/// Il toast se ne va subito; ne esce un'immagine ferma, in meno di un
/// battito, e gli altri scorrono al posto lasciato invece di saltarci.
function dismissToast(toast: HTMLElement): void {
  if (!toast.isConnected) return;
  disarm(toast);
  // Prima di togliere il toast, e prima del gesto: una finestra che il gesto
  // apre ricorda da dove viene il fuoco, e deve trovarlo al suo posto.
  if (toast.contains(document.activeElement)) takeBeforeStack()?.focus({ preventScroll: true });
  const stack = toast.parentElement;
  const others = stack ? [...stack.querySelectorAll<HTMLElement>(".toast")].filter((other) => other !== toast) : [];
  // L'immagine sta nel `body`, fuori dalla pila: resta sopra i fogli come la
  // pila da cui viene.
  toast.dataset.leaving = "";
  toast.style.zIndex = "var(--z-toast)";
  exitGhost(toast, { duration: DURATION.swap, easing: "ease-in" });
  flip(others, () => {
    toast.remove();
    if (stack && stack.id === "toasts" && stack.querySelector(".toast") === null) {
      evicted = 0;
      stack.remove();
    }
  }, { scale: false });
}

/// La regione viva: una sola, creata una volta e mai sostituita, a cui cambia
/// soltanto il testo. È la forma che ogni lettore di schermo annuncia.
function announce(notice: Notice): void {
  if (!hasDom()) return;
  let live = document.getElementById("notify-live");
  if (!live) {
    live = document.createElement("div");
    live.id = "notify-live";
    live.className = "sr-only";
    live.setAttribute("role", "status");
    live.setAttribute("aria-live", "polite");
    document.body.appendChild(live);
  }
  const region = live;
  region.setAttribute("aria-live", notice.tone === "guasto" ? "assertive" : "polite");
  // Svuotare e riscrivere al giro dopo: lo stesso testo due volte di fila è
  // un secondo avviso, e va annunciato di nuovo.
  region.textContent = "";
  window.setTimeout(() => {
    region.textContent = notice.tone === "guasto" ? `${t("notices.problem")}: ${lineOf(notice)}` : lineOf(notice);
  }, 30);
}

export interface BellRingState {
  readonly mode: "none" | "det" | "ind";
  readonly fraction?: number;
}

let bellRing: BellRingState = { mode: "none" };
let bellJobsRenderer: ((list: HTMLElement) => boolean) | null = null;

/// Aggiorna l'anello intorno alla campanella (`PLAN-ui/src/attivita.js` 109–119).
export function syncBellRing(next: BellRingState): void {
  bellRing = next;
  if (!hasDom()) return;
  const button = document.getElementById("notify-button");
  if (button) applyBellRing(button);
  if (open) redraw();
}

/// Registra chi disegna i lavori in corso in cima al pannello della campanella.
export function registerBellJobs(renderer: (list: HTMLElement) => boolean): () => void {
  bellJobsRenderer = renderer;
  if (open) redraw();
  return () => {
    if (bellJobsRenderer === renderer) bellJobsRenderer = null;
  };
}

function applyBellRing(button: HTMLElement): void {
  let ring = button.querySelector<SVGSVGElement>(":scope > .at-ring");
  if (bellRing.mode === "none") {
    ring?.remove();
    button.removeAttribute("data-at");
    button.removeAttribute("aria-busy");
    return;
  }
  if (!ring) {
    const svgNS = "http://www.w3.org/2000/svg";
    ring = document.createElementNS(svgNS, "svg");
    ring.setAttribute("class", "at-ring");
    ring.setAttribute("viewBox", "0 0 24 24");
    ring.setAttribute("aria-hidden", "true");
    const trk = document.createElementNS(svgNS, "circle");
    trk.setAttribute("class", "at-trk");
    trk.setAttribute("cx", "12");
    trk.setAttribute("cy", "12");
    trk.setAttribute("r", "10.75");
    const bar = document.createElementNS(svgNS, "circle");
    bar.setAttribute("class", "at-bar");
    bar.setAttribute("cx", "12");
    bar.setAttribute("cy", "12");
    bar.setAttribute("r", "10.75");
    bar.setAttribute("pathLength", "100");
    ring.append(trk, bar);
    button.prepend(ring);
  }
  button.dataset.at = bellRing.mode;
  if (bellRing.mode === "ind") button.setAttribute("aria-busy", "true");
  else button.removeAttribute("aria-busy");
  const bar = ring.querySelector<SVGCircleElement>(".at-bar");
  if (!bar) return;
  if (bellRing.mode === "det") {
    const pct = Math.max(3, Math.min(100, (bellRing.fraction ?? 0) * 100));
    bar.style.setProperty("stroke-dasharray", `${pct.toFixed(1)} 100`);
  } else {
    bar.style.removeProperty("stroke-dasharray");
  }
}

function redraw(): void {
  if (!hasDom()) return;
  const button = document.getElementById("notify-button");
  if (button) {
    // U65: il pulsante resta conteggio reale dei non letti — lo «stato
    // pertinente per problemi aperti» è il centro stesso, che resta finché i
    // problemi restano (storia + watcher), non un badge inventato. C05: il nome
    // resta nel controllo — `aria-label` ridice il conteggio, mai meno. A zero
    // lo dice a parole: «Avvisi 0» inventerebbe un conteggio che non c'è.
    // Come il simulatore: con qualcosa da leggere nome e suggerimento dicono
    // quanto; a zero il nome dice che non c'è niente, il suggerimento a che
    // serve il bottone.
    const label =
      unreadCount > 0
        ? notifyText("notices.open_problems", { count: unreadCount })
        : t("notices.none.label");
    drawCountButton(button, "bell", label, unreadCount);
    setTooltip(button, unreadCount > 0 ? label : t("notices.hint"));
    button.dataset.n = String(unreadCount);
    button.classList.toggle("ha-novita", unreadCount > 0);
    button.setAttribute("aria-expanded", String(open));
    let badge = button.querySelector<HTMLElement>(":scope > .n");
    if (unreadCount > 0) {
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "n";
        badge.setAttribute("aria-hidden", "true");
        button.append(badge);
      }
      badge.textContent = String(unreadCount);
      badge.hidden = false;
    } else if (badge) {
      badge.remove();
    }
    let dot = button.querySelector<HTMLElement>(":scope > .at-dot");
    if (watcherOff) {
      if (!dot) {
        dot = document.createElement("span");
        dot.className = "at-dot";
        dot.setAttribute("aria-hidden", "true");
        button.append(dot);
      }
    } else if (dot) {
      dot.remove();
    }
    applyBellRing(button);
  }

  const panel = document.getElementById("notify-panel");
  if (!panel) return;
  panel.classList.add("av-menu");
  showPanel(panel, open);
  if (!open) return;

  const list = panel.querySelector("#notify-list");
  if (!(list instanceof HTMLElement)) return;
  list.replaceChildren();
  const hasJobs = bellJobsRenderer ? bellJobsRenderer(list) : false;
  // U66: watcher assente = indicazione persistente in testa al centro, finché
  // il segnale resta. Non è un avviso raggruppato: rileggerla non la duplica,
  // chiuderla non si può — sparisce solo quando il rilevamento torna.
  if (watcherOff) list.appendChild(watcherNote());
  if (history.length === 0 && !watcherOff && !hasJobs) {
    const empty = document.createElement("li");
    empty.className = "muted";
    empty.textContent = t("notices.none");
    list.appendChild(empty);
    return;
  }
  for (const notice of history) {
    list.appendChild(noticeRow(notice));
  }
}

/// La riga watcher: testo esistente, tooltip sullo stesso fatto (C05: il nome
/// resta nel controllo).
function watcherNote(): HTMLLIElement {
  const note = document.createElement("li");
  note.className = "at-pin muted";
  const text = document.createElement("p");
  text.textContent = notifyText("notices.watcher_off");
  note.appendChild(text);
  const reopen = reopenVault;
  if (reopen) {
    // Il gesto che il testo nomina, accanto al testo.
    const button = document.createElement("button");
    button.type = "button";
    button.className = "toast-action av-a";
    button.textContent = t("notices.reopen");
    setTooltip(button, t("notices.reopen.hint"));
    button.addEventListener("click", () => {
      void reopen().catch((error: unknown) => notify(errorText(error), "guasto"));
    });
    note.appendChild(button);
  }
  return note;
}
/// Una riga dello storico con dettagli senza console (U65): testo, ora, e i
/// dettagli già nella riga — `title` ridice il testo integrale quando è
/// ellissato, mai la console.
function noticeRow(notice: Notice): HTMLLIElement {
  const row = document.createElement("li");
  row.className = "av-row";
  row.dataset.tone = notice.tone;
  const text = document.createElement("p");
  text.className = "notify-testo av-t";
  drawText(text, notice);
  setTooltip(text, lineOf(notice));
  const foot = document.createElement("div");
  foot.className = "av-f";
  const time = document.createElement("span");
  time.className = "muted notify-ora av-w";
  // Nella lingua che la shell parla, non in quella del sistema; i secondi
  // nel suggerimento.
  time.textContent = relativeTime(notice.when);
  setTooltip(time, exactTime(notice.when));
  foot.append(time);
  if (notice.times > 1) {
    const times = document.createElement("span");
    times.className = "av-x";
    times.textContent = `×${notice.times}`;
    foot.append(times);
  }
  row.append(text, foot);
  return row;
}

/// Accende il centro notifiche: il pulsante nella barra di stato e il pannello.
/// Da chiamare una volta sola, dal punto di montaggio.
export function mountNotifications(lifetime: Lifetime): void {
  const button = document.getElementById("notify-button");
  if (button) {
    const returnTo = focusBeforePress(button, lifetime);
    lifetime.listen(button, "click", () => openHistory(!open, returnTo()));
  }
  const clear = document.getElementById("notify-clear");
  if (clear) lifetime.listen(clear, "click", () => clearHistory());
  const close = document.getElementById("notify-close");
  if (close) lifetime.listen(close, "click", () => openHistory(false));
  const panel = document.getElementById("notify-panel");
  if (panel) lifetime.add(registerDock(panel, () => closeQuietly(panel)));
  lifetime.listen(window, "resize", anchorOpenDocks);
  if (panel)
    lifetime.listen(panel, "keydown", (e: KeyboardEvent) => {
      // C03/C04 come il centro attività: Escape chiude e riporta al trigger,
      // nessun trap parallelo — il centro è un drawer non modale.
      if (e.key === "Escape") {
        e.preventDefault();
        openHistory(false);
      }
    });
  // Come per il centro attività: il pulsante porta un conteggio, quindi non lo
  // può scrivere `applicaStringhe` — e il testo **degli avvisi** resta com'era,
  // perché un avviso è già stato detto e ridirlo in un'altra lingua vorrebbe
  // dire riscrivere la storia di ciò che è successo.
  lifetime.add(onLanguage(redraw));
  redraw();
}

/// Come si chiude ciascun centro, passando dallo stato di chi lo possiede: chi
/// ne apre uno chiude l'altro (UX-002), che altrimenti, ancorato al suo bottone
/// accanto, gli starebbe sotto.
const docks = new Map<HTMLElement, () => void>();

/// Registra come chiudere un centro senza spostare il fuoco altrove; il
/// disposer lo toglie.
export function registerDock(panel: HTMLElement, close: () => void): () => void {
  docks.set(panel, close);
  return () => {
    if (docks.get(panel) === close) docks.delete(panel);
  };
}

/// Allinea il bordo destro del centro a quello del bottone che lo apre
/// (`aria-controls`), come un menu sotto il suo pulsante; il CSS lo tiene
/// dentro la finestra (`skin/centres.css`).
function anchorDock(panel: HTMLElement): void {
  if (!panel.id) return;
  const button = document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(panel.id)}"]`);
  if (!button) return;
  const right = Math.max(0, Math.round(window.innerWidth - button.getBoundingClientRect().right));
  panel.style.setProperty("--dock-right", `${right}px`);
}

/// Riancora i centri aperti: la finestra che cambia larghezza sposta i bottoni.
function anchorOpenDocks(): void {
  for (const panel of docks.keys()) if (!panel.hidden) anchorDock(panel);
}

/// Apre o chiude un centro, con il suo moto se cambia: `redraw` passa di qui
/// a ogni avviso, e un centro già aperto non rientra.
export function showPanel(panel: HTMLElement, open: boolean): void {
  if (open === !panel.hidden) return;
  if (open) {
    for (const [other, close] of docks) if (other !== panel && !other.hidden) close();
    anchorDock(panel);
    panel.hidden = false;
    enterSurface(panel);
  } else {
    exitSurface(panel, () => {
      panel.hidden = true;
    });
  }
}
