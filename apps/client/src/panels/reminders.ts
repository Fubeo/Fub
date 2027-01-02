// I promemoria passati, all'avvio (E10, T36).
//
// Ciò che è suonato mentre l'app era chiusa non arriva come una raffica di
// notifiche (il notificatore dell'app non fa suonare niente al primo sguardo,
// `fub-features/src/tasks/reminders.rs`): arriva qui, in un dialogo solo
// quando il vault si apre e il suo indice è pronto. Ogni riga ha «Apri», che
// porta al compito, e «Fatto», che lo spunta nella nota d'origine.
//
// Perché un dialogo e non gli avvisi della barra di stato: gli avvisi sono al
// più tre, uno per riga, e le loro azioni muoiono con loro; un elenco con due
// azioni per voce è una lista da leggere, e i promemoria sono cose che
// l'utente ha chiesto esplicitamente che gli si dicessero. All'apertura del
// vault la shell chiede già così ciò che non può aspettare (i link `fub://`,
// il visore web).
//
// Di serie l'elenco mostra solo i promemoria che non si sono visti (UX-1802):
// quelli suonati a schermo li ricorda il notificatore dell'app, nello stato di
// vista della macchina (`RUNG_STATE`, scritto da `crates/fub-app/src/promemoria.rs`
// solo quando il sistema ha accettato la notifica), e qui si lasciano fuori.
// Ripeterli a ogni apertura era rumore: la persona li aveva già visti, e il
// dialogo diceva che la loro ora era arrivata a Fub chiuso. Chi li vuole
// ritrovare accende `tasks.startup_rung`, e tornano in un gruppo a parte che
// dice che sono già visti. Un ricordo che non si legge vale vuoto: il peggio
// è rivedere un promemoria, mai perderne uno.
//
// Anche il dialogo stesso conta come visto (UX-2804, UX-4805): i promemoria
// che ha mostrato non tornano all'avvio dopo. Senza questo ricordo un
// promemoria la cui notifica non era arrivata (notifiche spente, nessun
// servizio di notifiche, Fub chiuso) tornava a ogni avvio finché il compito
// non era fatto. Lo ricorda questo file, in una chiave sua dello stato di
// vista dello stesso vault (`SEEN_STATE`): due chiavi con un solo scrittore
// ciascuna, così la shell e il filo del notificatore non si coprono le
// scritture a vicenda. Una scrittura che fallisce lascia il ricordo di prima,
// e al più il promemoria si rivede.
//
// Qui si legge anche il permesso delle notifiche dei compiti, per la
// pastiglia e la scelta nella nota (`setReminderNotifications`).
import { api } from "../host/ipc";
import { settings, vaultStatus } from "../host/query";
import { errorText } from "../host/errors";
import { openDialog, textButton } from "../kit";
import { t, resolvedLanguage } from "../i18n/strings";
import type { Lifetime } from "../ui/lifetime";
import { permissionKey } from "../ui/permissions";
import { onEvent } from "../state/kernel";
import { on, openVaultRoot, vaultArg } from "../state/store";
import { settingTouches } from "../state/setting-change";
import { pageName } from "../rules/mirrored";
import {
  reminderLong,
  reminderTimeOf,
  setReminderNotifications,
} from "../editors/text/profiles/markdown/task-reminder";

/// Il componente dei compiti, che tiene l'indice dei promemoria e la
/// spunta (`note.task.toggle`).
const TASKS = "fub.tasks";
/// L'impostazione del permesso delle notifiche dei compiti.
export const NOTIFICATIONS_SETTING = permissionKey(TASKS, "fub:notifications");
/// L'impostazione «All'avvio, anche i promemoria già visti» (`STARTUP_RUNG_KEY`
/// in `fub-features/src/tasks/reminders.rs`).
export const STARTUP_RUNG_SETTING = "tasks.startup_rung";
/// La chiave dello stato di vista dove il notificatore dell'app ricorda i
/// promemoria suonati a schermo (`RUNG_KEY` in `crates/fub-app/src/promemoria.rs`).
export const RUNG_STATE = "reminders.rung";
/// La chiave dello stato di vista dove questo dialogo ricorda i promemoria che
/// ha mostrato (`{ version: 1, seen: [{ doc, when, text }] }`). La scrive solo
/// questo file; la chiave che manca vale «nessuno», per cui non serve una
/// migrazione.
export const SEEN_STATE = "reminders.seen";
/// La versione della forma del valore di `SEEN_STATE`: un'altra si butta.
const SEEN_VERSION = 1;
/// Quanti promemoria mostrati se ne ricordano al più, i più recenti per ora
/// (come `RUNG_MAX`): dimenticarne uno vecchio vuol dire al più rivederlo.
export const SEEN_MAX = 500;
/// Quanti se ne mostrano al più: oltre, una riga dice quanti altri.
export const STARTUP_LIMIT = 50;
/// Quanti promemoria l'indice dà al più in una risposta (`REMINDER_LIMIT`).
const ASK_MAX = 1_000;
/// Ogni quanto si guarda se l'indice dell'apertura è arrivato in fondo, e
/// per quanto al più.
const INDEX_POLL_MS = 1_500;
const INDEX_WAIT_MS = 180_000;

/// Un promemoria come lo porta l'indice (`ReminderEntry` in `fub-features`).
export interface ReminderEntry {
  readonly doc: string;
  /// Il byte del segno del compito nel file.
  readonly at: number;
  /// `AAAA-MM-GG HH:MM`, l'ora del muro.
  readonly when: string;
  readonly text: string;
  readonly heading?: string | null;
}

export interface ReminderList {
  readonly reminders: readonly ReminderEntry[];
  readonly more: boolean;
}

/// Ciò che l'elenco chiede al resto della shell: i test lo danno finto.
export interface RemindersPort {
  /// I promemoria con l'ora fino a `until` compreso, in ordine d'ora.
  /// Con `after`, solo quelli dopo quel minuto.
  ask(until: string, limit: number, after?: string): Promise<ReminderList>;
  /// Spunta il compito della nota `doc` al byte `at`.
  done(doc: string, at: number): Promise<void>;
  /// Apre la nota sul compito.
  open(doc: string, at: number): void;
  /// L'indice del vault aperto è pronto.
  indexed(): Promise<boolean>;
  /// Le notifiche dei compiti sono accese.
  notificationsOn(): Promise<boolean>;
  /// I promemoria del vault `vault` già suonati a schermo su questa macchina,
  /// per `rungKey`.
  rung(vault: string): Promise<ReadonlySet<string>>;
  /// I promemoria che questo dialogo ha già mostrato nel vault `vault`, per
  /// `rungKey`.
  seen(vault: string): Promise<ReadonlySet<string>>;
  /// Ricorda che il dialogo ha mostrato questi promemoria nel vault `vault`.
  /// Non fallisce: un ricordo non scritto fa al più rivedere un promemoria.
  markSeen(vault: string, entries: readonly ReminderEntry[]): Promise<void>;
  /// All'avvio si mostrano anche i già suonati (`STARTUP_RUNG_SETTING`).
  showRung(): Promise<boolean>;
}

/// Quali promemoria passati mostrare.
export interface PastFilter {
  /// I già suonati a schermo, per `rungKey`.
  readonly rung: ReadonlySet<string>;
  /// Mostrarli lo stesso, in un gruppo a parte.
  readonly showRung: boolean;
}

/// Nessun ricordo: si mostra tutto.
export const NO_RUNG: PastFilter = { rung: new Set(), showRung: false };

/// Come si riconosce un promemoria suonato: la nota, l'ora e il testo. Non il
/// byte del compito, che si sposta quando si scrive sopra di lui.
export function rungKey(entry: Pick<ReminderEntry, "doc" | "when" | "text">): string {
  return `${entry.doc}\u0000${entry.when}\u0000${entry.text}`;
}

/// Il ricordo dei promemoria suonati, letto dallo stato di vista
/// (`{ version: 1, rung: [{ doc, when, text }] }`). Ciò che non ha la forma
/// non conta: un ricordo perso fa rivedere un promemoria, non lo nasconde.
export function readRung(value: unknown): Set<string> {
  const out = new Set<string>();
  if (typeof value !== "object" || value === null) return out;
  const { version, rung } = value as { version?: unknown; rung?: unknown };
  if (version !== 1 || !Array.isArray(rung)) return out;
  for (const item of rung) {
    if (typeof item !== "object" || item === null) continue;
    const { doc, when, text } = item as Record<string, unknown>;
    if (typeof doc === "string" && typeof when === "string" && typeof text === "string") out.add(rungKey({ doc, when, text }));
  }
  return out;
}

type Remembered = Pick<ReminderEntry, "doc" | "when" | "text">;

/// Il ricordo dei promemoria mostrati dal dialogo, letto dallo stato di vista
/// (`SEEN_STATE`). Ciò che non ha la forma non conta, come in `readRung`.
function readSeenEntries(value: unknown): Remembered[] {
  if (typeof value !== "object" || value === null) return [];
  const { version, seen } = value as { version?: unknown; seen?: unknown };
  if (version !== SEEN_VERSION || !Array.isArray(seen)) return [];
  const out: Remembered[] = [];
  for (const item of seen) {
    if (typeof item !== "object" || item === null) continue;
    const { doc, when, text } = item as Record<string, unknown>;
    if (typeof doc === "string" && typeof when === "string" && typeof text === "string") out.push({ doc, when, text });
  }
  return out;
}

/// Le chiavi (`rungKey`) dei promemoria mostrati dal dialogo.
export function readSeen(value: unknown): Set<string> {
  return new Set(readSeenEntries(value).map(rungKey));
}

/// Il nuovo valore di `SEEN_STATE`: quello di prima più `shown`, senza
/// ripetizioni, in ordine d'ora e al più `SEEN_MAX` (i più recenti). Un valore
/// di prima che non si legge si butta.
export function seenWith(previous: unknown, shown: readonly Remembered[]): { version: number; seen: Remembered[] } {
  const seen = readSeenEntries(previous);
  const keys = new Set(seen.map(rungKey));
  for (const entry of shown) {
    const key = rungKey(entry);
    if (keys.has(key)) continue;
    keys.add(key);
    seen.push({ doc: entry.doc, when: entry.when, text: entry.text });
  }
  // Stabile: a pari ora resta l'ordine d'arrivo.
  seen.sort((a, b) => (a.when < b.when ? -1 : a.when > b.when ? 1 : 0));
  return { version: SEEN_VERSION, seen: seen.slice(Math.max(0, seen.length - SEEN_MAX)) };
}

/// Dove sta il ricordo: lo stato di vista di un vault, o un finto nei test.
export interface SeenStore {
  read(): Promise<unknown>;
  write(value: unknown): Promise<void>;
}

/// Aggiunge `shown` al ricordo di `store`. Una lettura che fallisce non
/// scrive niente (non si copre un ricordo che non si è letto), una scrittura
/// che fallisce lascia il valore di prima: in entrambi i casi l'errore va a
/// chi chiama.
export async function rememberSeen(store: SeenStore, shown: readonly Remembered[]): Promise<void> {
  if (shown.length === 0) return;
  const previous = await store.read();
  await store.write(seenWith(previous, shown));
}

/// Il filtro di questa apertura del vault `vault`: i già suonati a schermo e i
/// già mostrati dal dialogo. Ciò che non si legge vale «nessun ricordo» e
/// l'impostazione di serie.
async function pastFilter(port: RemindersPort, vault: string): Promise<PastFilter> {
  const [rung, seen, showRung] = await Promise.all([
    port.rung(vault).catch(() => new Set<string>()),
    port.seen(vault).catch(() => new Set<string>()),
    port.showRung().catch(() => false),
  ]);
  return { rung: new Set([...rung, ...seen]), showRung };
}

/// I promemoria passati fino a `until` da mostrare: senza i già suonati (se il
/// filtro non li vuole) e senza quelli che `skip` scarta, al più `limit`.
/// L'indice ne dà in ordine d'ora, e a chiederne `limit` i nascosti
/// prenderebbero il posto di quelli da mostrare: se ne chiedono tanti in più
/// quanti sono i nascosti. Una chiave nasconde però ogni riga che le somiglia
/// (stessa nota, ora e testo): se la risposta non basta a riempire la pagina
/// e l'indice ne ha altri, si chiede di nuovo il doppio, fino a `ASK_MAX`.
export async function askPast(
  port: RemindersPort,
  until: string,
  limit: number,
  filter: PastFilter,
  skip: { readonly size: number; has(key: string): boolean } = new Set<string>(),
  keyOfSkip: (entry: ReminderEntry) => string = rungKey,
): Promise<ReminderList> {
  const hidden = (filter.showRung ? 0 : filter.rung.size) + skip.size;
  let asked = Math.min(ASK_MAX, limit + hidden);
  for (;;) {
    const answer = await port.ask(until, asked);
    const kept = answer.reminders.filter(
      (entry) => !skip.has(keyOfSkip(entry)) && (filter.showRung || !filter.rung.has(rungKey(entry))),
    );
    if (kept.length > limit || !answer.more || asked >= ASK_MAX) {
      return { reminders: kept.slice(0, limit), more: answer.more || kept.length > limit };
    }
    asked = Math.min(ASK_MAX, asked * 2);
  }
}

const pad = (n: number) => String(n).padStart(2, "0");

/// L'ora del muro di adesso, nella forma dell'indice.
export function wallMinute(now: Date): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

/// Il minuto prima di `when` (`AAAA-MM-GG HH:MM`). Si conta in UTC perché
/// l'ora del muro è un'etichetta: il fuso di qui non deve spostarla.
export function minuteBefore(when: string): string {
  const at = Date.parse(`${when.replace(" ", "T")}:00Z`);
  return new Date(at - 60_000).toISOString().slice(0, 16).replace("T", " ");
}

/// La risposta dell'indice, letta: `null` se non ha la forma.
export function readReminderList(value: unknown): ReminderList | null {
  if (typeof value !== "object" || value === null) return null;
  const { reminders, more } = value as { reminders?: unknown; more?: unknown };
  if (!Array.isArray(reminders)) return null;
  const out: ReminderEntry[] = [];
  for (const item of reminders) {
    if (typeof item !== "object" || item === null) return null;
    const { doc, at, when, text, heading } = item as Record<string, unknown>;
    if (typeof doc !== "string" || typeof at !== "number" || typeof when !== "string" || typeof text !== "string") return null;
    out.push({ doc, at, when, text, heading: typeof heading === "string" ? heading : null });
  }
  return { reminders: out, more: more === true };
}

/// La porta vera: il canale dati, il registro dei comandi e le impostazioni.
export function hostRemindersPort(open: (doc: string, at: number) => void): RemindersPort {
  /// Le scritture del ricordo in fila: la seconda legge ciò che ha scritto la
  /// prima, e non la copre.
  let remembering: Promise<void> = Promise.resolve();
  return {
    ask: async (until, limit, after) => {
      const answer = await api.queryIndex(
        { kind: "custom", ns: TASKS, query: { kind: "reminders", version: 1, until, limit, ...(after ? { after } : {}) } },
        ...vaultArg(openVaultRoot()),
      );
      const list = answer.kind === "custom" ? readReminderList(answer.value) : null;
      if (!list) throw new Error(t("reminders.startup.unreadable"));
      return list;
    },
    done: async (doc, at) => {
      await api.invokeCommand("note.task.toggle", { doc, at: [at] }, "apply", ...vaultArg(openVaultRoot()));
    },
    open,
    indexed: async () => (await vaultStatus()).indexing !== "running",
    notificationsOn: async () => (await settings(TASKS)).find((entry) => entry.spec.key === NOTIFICATIONS_SETTING)?.value !== false,
    rung: async (vault) => readRung(await api.viewState<unknown>(RUNG_STATE, ...vaultArg(vault))),
    seen: async (vault) => readSeen(await api.viewState<unknown>(SEEN_STATE, vault)),
    markSeen: (vault, entries) => {
      const store: SeenStore = {
        read: () => api.viewState<unknown>(SEEN_STATE, vault),
        write: (value) => api.setViewState(SEEN_STATE, value, vault),
      };
      remembering = remembering.then(() => rememberSeen(store, entries)).catch((error: unknown) => {
        console.warn("promemoria mostrati non ricordati", error);
      });
      return remembering;
    },
    showRung: async () => (await settings(TASKS)).find((entry) => entry.spec.key === STARTUP_RUNG_SETTING)?.value === true,
  };
}

/// Il dialogo dei promemoria passati. Con più promemoria del limite, dopo
/// l'ultimo «Fatto» mostra i successivi; si chiude da sé quando non ne resta
/// nessuno. `lifetime` lo chiude con la finestra o col vault. Con `filter`
/// che li vuole, i promemoria già visti stanno in fondo, sotto una riga che
/// lo dice. Con `vault`, i promemoria mostrati si ricordano come visti in quel
/// vault, e all'avvio dopo non tornano.
export function showPastReminders(
  list: ReminderList,
  port: RemindersPort,
  lifetime: Lifetime,
  now = new Date(),
  filter: PastFilter = NO_RUNG,
  vault: string | null = null,
): void {
  const own = lifetime.child();
  const language = resolvedLanguage();
  const body = document.createElement("ul");
  body.className = "reminders-list";
  const rows = new Map<HTMLElement, ReminderEntry>();
  /// I promemoria già fatti qui: l'indice potrebbe non averli ancora riletti
  /// quando si chiedono i successivi.
  const done = new Set<string>();
  const keyOf = (entry: ReminderEntry): string => `${entry.doc}\u0000${entry.at}\u0000${entry.when}`;
  /// Ce ne sono altri oltre quelli in elenco.
  let more = list.more;
  let moreRow: HTMLElement | null = null;
  /// La riga «Già suonati»: c'è finché in elenco c'è un promemoria suonato.
  let groupRow: HTMLElement | null = null;
  const isRung = (entry: ReminderEntry): boolean => filter.showRung && filter.rung.has(rungKey(entry));
  let handle: ReturnType<typeof openDialog<null>> | null = null;

  const addRow = (entry: ReminderEntry): void => {
    const row = document.createElement("li");
    row.className = "reminders-row";
    const text = document.createElement("div");
    text.className = "reminders-text";
    const title = document.createElement("span");
    title.className = "reminders-task";
    title.textContent = entry.text.trim() || t("reminders.startup.untitled");
    const where = document.createElement("span");
    where.className = "reminders-where";
    const when = reminderTimeOf(entry.when);
    const place = entry.heading ? `${pageName(entry.doc)} › ${entry.heading}` : pageName(entry.doc);
    where.textContent = t("reminders.startup.where", { when: when ? reminderLong(when, language) : entry.when, note: place });
    text.append(title, where);
    const say = document.createElement("span");
    say.className = "reminders-error";
    say.setAttribute("role", "alert");
    say.hidden = true;
    text.append(say);
    const actions = document.createElement("div");
    actions.className = "reminders-actions";
    const openButton = textButton({
      label: t("reminders.startup.open"),
      lifetime: own,
      onPress: () => {
        handle?.close(null);
        port.open(entry.doc, entry.at);
      },
    });
    openButton.setAttribute("aria-label", t("reminders.startup.open_named", { task: title.textContent }));
    const doneButton = textButton({
      label: t("reminders.startup.done"),
      lifetime: own,
      onPress: () => void markDone(row, entry, doneButton, say),
    });
    doneButton.setAttribute("aria-label", t("reminders.startup.done_named", { task: title.textContent }));
    doneButton.dataset.done = "";
    actions.append(openButton, doneButton);
    row.append(text, actions);
    rows.set(row, entry);
    if (isRung(entry)) {
      row.dataset.rung = "";
      if (!groupRow) {
        groupRow = document.createElement("li");
        groupRow.className = "reminders-group";
        groupRow.textContent = t("reminders.startup.rung_group");
        body.insertBefore(groupRow, moreRow);
      }
      body.insertBefore(row, moreRow);
    } else {
      body.insertBefore(row, groupRow ?? moreRow);
    }
  };

  /// Toglie la riga «Già suonati» quando sotto non resta niente.
  const dropEmptyGroup = (): void => {
    if (groupRow && ![...rows.values()].some(isRung)) {
      groupRow.remove();
      groupRow = null;
    }
  };

  /// La riga in fondo che dice che ce ne sono altri, o perché non si sono
  /// potuti mostrare; `null` la toglie.
  const showMore = (text: string | null): void => {
    if (text === null) {
      moreRow?.remove();
      moreRow = null;
      return;
    }
    if (!moreRow) {
      moreRow = document.createElement("li");
      moreRow.className = "reminders-more";
      body.append(moreRow);
    }
    moreRow.textContent = text;
  };

  for (const entry of list.reminders) addRow(entry);
  if (more) showMore(t("reminders.startup.more"));

  /// Dopo l'ultimo «Fatto», con altri oltre il limite: i successivi al posto
  /// di quelli fatti.
  const refill = async (): Promise<void> => {
    const fresh = await askPast(port, wallMinute(now), STARTUP_LIMIT, filter, done, keyOf);
    if (own.closed) return;
    more = fresh.more;
    for (const entry of fresh.reminders) addRow(entry);
    if (vault) void port.markSeen(vault, fresh.reminders);
    showMore(more ? t("reminders.startup.more") : null);
  };

  /// «Fatto»: prima si rilegge l'indice, perché il compito potrebbe essere
  /// cambiato da quando l'elenco è apparso (la spunta non porta una
  /// revisione: rovescerebbe un compito già spuntato altrove).
  const markDone = async (row: HTMLElement, entry: ReminderEntry, button: HTMLButtonElement, say: HTMLElement): Promise<void> => {
    // Il fuoco si legge prima di spegnere il pulsante: un pulsante spento lo
    // perde, e dopo l'attesa sarebbe già sul corpo della pagina (UX-3801).
    const hadFocus = row.contains(document.activeElement);
    button.disabled = true;
    say.hidden = true;
    try {
      // Solo il minuto di questo promemoria: chiederli tutti dal più vecchio
      // lascerebbe fuori quelli oltre il tetto, e un compito che la risposta
      // non contiene passerebbe per già fatto.
      const fresh = await port.ask(entry.when, ASK_MAX, minuteBefore(entry.when));
      if (own.closed) return;
      const still = fresh.reminders.some((each) => each.doc === entry.doc && each.at === entry.at && each.when === entry.when);
      if (!still && fresh.more) throw new Error(t("reminders.startup.crowded"));
      if (still) await port.done(entry.doc, entry.at);
      if (own.closed) return;
      done.add(keyOf(entry));
    } catch (error) {
      if (own.closed) return;
      button.disabled = false;
      say.hidden = false;
      say.textContent = t("reminders.startup.failed", { reason: errorText(error) });
      return;
    }
    // Il fuoco era sul «Fatto» della riga che se ne va: passa al «Fatto»
    // della riga dopo (o di quella prima), così la tastiera non lo perde.
    const sibling = (step: (el: Element) => Element | null): HTMLButtonElement | null => {
      for (let el = step(row); el; el = step(el)) {
        const found = el.querySelector<HTMLButtonElement>("button[data-done]");
        if (found) return found;
      }
      return null;
    };
    const next = sibling((el) => el.nextElementSibling) ?? sibling((el) => el.previousElementSibling);
    const closeButton = (): HTMLButtonElement | null =>
      handle?.element.querySelector<HTMLButtonElement>(".kit-dialog-actions button") ?? null;
    row.remove();
    rows.delete(row);
    dropEmptyGroup();
    if (rows.size === 0 && more) {
      // Mentre arrivano i successivi il fuoco aspetta su Chiudi, non sul
      // corpo della pagina.
      if (hadFocus) closeButton()?.focus();
      try {
        await refill();
      } catch (error) {
        if (own.closed) return;
        // Il dialogo resta aperto e dice perché: chiuderlo farebbe credere
        // che non ce ne siano altri.
        showMore(t("reminders.startup.more_failed", { reason: errorText(error) }));
        retitle();
        return;
      }
      if (own.closed) return;
      if (rows.size > 0) {
        retitle();
        if (hadFocus) body.querySelector<HTMLButtonElement>("button[data-done]")?.focus();
        return;
      }
    }
    // L'ultimo fatto chiude il dialogo: non resta niente da decidere, e un
    // dialogo vuoto chiederebbe un clic in più per dire «niente».
    if (rows.size === 0) {
      handle?.close(null);
      return;
    }
    retitle();
    // Senza un «Fatto» vicino, il fuoco va su Chiudi: resta nel dialogo, e
    // Esc lo chiude sempre.
    if (hadFocus) (next ?? closeButton())?.focus();
  };

  /// Il titolo conta le righe ancora aperte; oltre il limite dice «N+».
  const titleFor = (count: number): string =>
    count === 1 && !more
      ? t("reminders.startup.title.one")
      : t("reminders.startup.title", { count: more ? `${count}+` : String(count) });
  /// Riscrive il titolo dopo un «Fatto» (IMP-4804).
  const retitle = (): void => {
    const heading = handle?.element.querySelector(".kit-dialog-title");
    if (heading) heading.textContent = titleFor(rows.size);
  };

  handle = openDialog<null>({
    title: titleFor(list.reminders.length),
    description: t(list.reminders.some(isRung) ? "reminders.startup.description_rung" : "reminders.startup.description"),
    body,
    actions: [{ id: "close", label: t("reminders.startup.close"), kind: "primary", value: null, autofocus: true }],
    dismissValue: null,
    lifetime: own,
    className: "reminders-dialog",
  });
  void handle.result.then(() => own.close());
  // Ciò che il dialogo mostra è visto: all'avvio dopo non torna.
  if (vault) void port.markSeen(vault, list.reminders);
}

/// Monta l'elenco dei promemoria passati e il permesso delle notifiche.
/// Una volta per vault e per finestra: riaprire lo stesso vault non lo
/// ripete; il vault cambiato lo chiede di nuovo.
export function mountReminders(lifetime: Lifetime, port: RemindersPort): void {
  const shown = new Set<string>();
  let current: Lifetime | null = null;
  /// Il vault di `current`: la chiusura di un altro vault (quello appena
  /// lasciato, che si chiude dopo che questo si è aperto) non lo ferma (#216).
  let currentRoot = "";

  const readPermission = (): void => {
    void port.notificationsOn().then(
      (on) => { if (!lifetime.closed) setReminderNotifications(on); },
      () => {},
    );
  };

  const startup = (): void => {
    current?.close();
    const root = openVaultRoot();
    if (!root) return;
    readPermission();
    if (shown.has(root)) return;
    const own = lifetime.child();
    current = own;
    currentRoot = root;
    const since = Date.now();
    const look = async (): Promise<void> => {
      if (own.closed || openVaultRoot() !== root) return;
      const ready = await port.indexed().catch(() => false);
      if (own.closed || openVaultRoot() !== root) return;
      if (!ready) {
        if (Date.now() - since < INDEX_WAIT_MS) later();
        return;
      }
      shown.add(root);
      const now = new Date();
      const filter = await pastFilter(port, root);
      if (own.closed || openVaultRoot() !== root) return;
      const list = await askPast(port, wallMinute(now), STARTUP_LIMIT, filter).catch(() => null);
      if (own.closed || openVaultRoot() !== root || !list || list.reminders.length === 0) return;
      showPastReminders(list, port, own, now, filter, root);
    };
    const later = (): void => {
      const timer = setTimeout(() => void look(), INDEX_POLL_MS);
      own.add(() => clearTimeout(timer));
    };
    // Il primo sguardo aspetta un giro anche lui: l'apertura del vault ha i
    // suoi passi (registri, viste, prima nota), e l'elenco viene dopo di loro,
    // non in mezzo.
    later();
  };

  lifetime.add(on("vault", startup));
  lifetime.add(onEvent("vault_closed", (event) => {
    if (event.root === currentRoot) current?.close();
  }));
  lifetime.add(onEvent("setting_changed", (event) => {
    if (settingTouches(event.key, (key) => key === NOTIFICATIONS_SETTING)) readPermission();
  }));
  lifetime.add(() => current?.close());
  if (openVaultRoot()) startup();
}
