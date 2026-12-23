// Il testo scritto nei campi delle Impostazioni e non ancora salvato.
//
// Sta in un registro, una voce per campo, e non nei campi: un ridisegno, un
// cambio di pagina, una ricerca e la linguetta che si smonta li tolgono dal
// documento quando vogliono. La voce nasce e cambia con `input`, sa quale testo
// è in viaggio verso l'host e se è stato rifiutato, e finisce quando il testo è
// salvato o chi scrive lo lascia. Ridisegni, uscite e chiusure leggono da qui.
//
// Un campo che un clic fuori scriverebbe si scrive (`change`, la sua strada di
// sempre). Uno che aspetta un gesto (`data-needs-confirm`: una voce da
// aggiungere, il CSS, un profilo) non lo si conferma al posto di chi scrive: il
// testo torna nel campo quando il campo torna. Ogni voce, e ogni riga con una
// scrittura in volo, si dichiara con `declareField`: quanto si aspetta un host
// che tace e quando si esce lo stesso lo decide `commitFields`, come per ogni
// campo aperto (`docs/architecture/page-leaving.md`). Qui sta solo ciò che è
// delle Impostazioni: riportare il testo nel suo campo, su una pagina che forse
// non c'è, e dire che cosa manca.
import { errorText } from "../host/errors";
import { t } from "../i18n/strings";
import { composingKey } from "../kit/ime";
import { HELD_WAIT_MS, withExit } from "../state/document-session-held";
import { declareField, type OpenField } from "../state/open-fields";
import type { Lifetime, Teardown } from "../ui/lifetime";
import { notify } from "../ui/notify";
import { isDraftControl, isReplacingBody, savedValues, type Draft } from "./settings-drafts";

type DraftControl = HTMLInputElement | HTMLTextAreaElement;

/// Una scrittura partita: una per gesto, anche in fila sulla stessa riga.
export interface Flight {
  readonly key: string;
  /// Di che cosa parla un suo avviso.
  readonly label: string;
}

interface HeldText {
  readonly id: string;
  /// La chiave della sua riga, sotto cui partono le scritture.
  readonly key: string;
  /// La pagina che ha il campo.
  readonly page: string;
  readonly label: string;
  /// Aspetta un pulsante.
  readonly confirm: boolean;
  text: string;
  /// L'ultimo gesto di chi scrive su questa voce (`OpenField.mark`): un testo
  /// nuovo o una scrittura nuova, non quella che fa partire la chiusura.
  mark: object;
  /// Il valore salvato da cui è partito. `null` dopo che un testo di prima è
  /// stato scritto: vale quello che mostrerà il prossimo disegno.
  base: string | null;
  /// Il disegno superato da quella scrittura.
  stale: object | undefined;
  /// Il testo in viaggio (`null`: nessuno, `""` è un testo), e la sua scrittura.
  flying: string | null;
  flight: Flight | null;
  /// Un altro gesto di chi scrive sulla stessa voce («Ripristina», un cursore):
  /// se riesce, la voce finisce.
  over: Flight | null;
  /// Il valore salvato quando il testo è stato rifiutato.
  seen: string | null;
  /// Perché l'ultimo testo non è entrato.
  reason: string | null;
  /// Il testo sta nel campo. Un rifiuto rimette il valore salvato, e il testo
  /// sta sotto la riga.
  shown: boolean;
}

export interface HeldPorts {
  /// Il pannello si vede: è montato in una linguetta.
  isOpen(): boolean;
  /// La pagina che ha la riga `key` (senza riga, quella di adesso).
  page(key: string | null): string;
  /// Apre le Impostazioni su una pagina, senza filtri, disegnata.
  reveal(page: string): Promise<void>;
  /// Rimette le bozze nei campi del corpo.
  restore(): void;
  /// Il motivo di un rifiuto e il testo provato, sotto la riga `key`; `null` lo
  /// toglie, perché il campo riprova.
  explain(key: string, refusal: { message: string; input: string } | null): void;
}

export interface HeldFields {
  /// Le bozze da rimettere nei campi appena disegnati.
  drafts(): Draft[];
  /// La linguetta si è smontata: scrive ciò che si scrive, tiene il resto.
  leave(): void;
  /// I valori salvati appena riletti. Se quello di un testo rifiutato è
  /// cambiato, il testo torna nel campo, che lo dice.
  saw(values: Iterable<readonly [string, unknown]>): void;
  /// Il vault se n'è andato, col suo testo. `queued`: le scritture che
  /// aspettavano il loro turno, e che non partono più.
  forget(queued: readonly { flight: Flight; attempted: string | null }[]): void;
}

interface Registry {
  depart(key: string, ids?: readonly string[]): Flight;
  land(flight: Flight, reason: string | null): boolean;
  replace(old: Flight, next: Flight): void;
  /// La riga `key` ha una scrittura da aspettare.
  track(key: string): void;
  end(keys: ReadonlySet<string>): void;
  saw(values: Iterable<readonly [string, unknown]>): void;
  drafts(): Draft[];
}

let registry: Registry | null = null;

/// Le scritture in volo, per chiave: la promessa dà la ragione di un rifiuto,
/// o `null`.
const works = new Map<string, Promise<string | null>>();

/// Una scrittura senza una riga sua (`write`, un pulsante) ha una chiave usa e
/// getta: riguarda solo il campo che l'ha chiesta.
const LOOSE = "loose:";
let looseCount = 0;
export const looseWorkKey = (): string => `${LOOSE}${++looseCount}`;
export const themeWorkKey = (key: string): string => `theme:${key}`;

/// Il testo dei campi di `key` parte adesso.
export const departText = (key: string): Flight => registry?.depart(key) ?? { key, label: "" };

/// La scrittura ha avuto il suo esito. Va detto **prima** del ridisegno, che
/// rimette nei campi le bozze rimaste. Vero se un avviso ha già detto il rifiuto.
export const landText = (flight: Flight, reason: string | null): boolean => registry?.land(flight, reason) ?? false;

/// `next` ha preso il posto di `old`, che non è partita o non è andata.
export const replaceText = (old: Flight, next: Flight): void => registry?.replace(old, next);

/// Chi scrive ha cambiato queste voci con un altro gesto («Ripristina gruppo»,
/// un profilo): i testi rifiutati finiscono.
export const endText = (keys: Iterable<string>): void => registry?.end(new Set(keys));

/// I valori salvati di righe che non sono impostazioni (le voci del tema).
export const sawValues = (values: Iterable<readonly [string, unknown]>): void => registry?.saw(values);

/// Cambia quando il vault se ne va: chi aspetta il suo turno per scrivere non
/// scrive in quello nuovo.
let turn = 0;
export const vaultTurn = (): number => turn;

/// Le bozze dei campi, per chi ridisegna da sé una parte del corpo.
export const heldDrafts = (): Draft[] => registry?.drafts() ?? [];

/// Tiene la scrittura fra quelle da aspettare. `reason` si chiede a scritture
/// finite: con più di una in fila conta l'esito dell'ultima.
export function trackWork(key: string, work: Promise<unknown>, reason: () => string | null): void {
  const all = Promise.allSettled([works.get(key), work]).then(reason);
  works.set(key, all);
  registry?.track(key);
  void all.then(() => {
    if (works.get(key) === all) works.delete(key);
  });
}

/// Il gesto che conferma il testo di questi campi (un pulsante): se l'host lo
/// rifiuta il testo resta una bozza.
export async function confirmText(ids: readonly string[], work: Promise<unknown>): Promise<void> {
  const key = looseWorkKey();
  let refused: string | null = null;
  const flight = registry?.depart(key, ids) ?? { key, label: "" };
  const landing = work.then(
    () => landText(flight, null),
    (error: unknown) => {
      refused = errorText(error);
      landText(flight, refused);
      throw error;
    },
  );
  trackWork(key, landing, () => refused);
  await landing;
}

function rowKey(el: Element): string | null {
  return el.closest<HTMLElement>("[data-setting-key]")?.dataset.settingKey ?? null;
}

const needsConfirm = (el: Element): boolean => el.hasAttribute("data-needs-confirm");

export function mountHeldFields(body: HTMLElement, lifetime: Lifetime, ports: HeldPorts): HeldFields {
  const texts = new Map<string, HeldText>();
  /// Il campo il cui `change` o `submit` si sta gestendo adesso.
  let acting: string | null = null;
  /// Chi chiude sta facendo partire una scrittura: non è un gesto di chi scrive.
  let closingWrite = false;
  /// Le chiusure che aspettano un esito, e fino a quando: i rifiuti li dicono
  /// loro. Chi chiude rinuncia senza dirlo a chi si è dichiarato, quindi oltre
  /// il limite un rifiuto si dice da sé, e nessuno sposta più il fuoco.
  const listening = new Set<{ readonly until: number }>();
  /// I testi partiti da un vault che se n'è andato: un rifiuto li ridice.
  const gone = new Map<Flight, { label: string; text: string }>();

  /// Le voci e le righe dichiarate a chi porta via la pagina.
  const declared = new Map<HeldText, Teardown>();
  const rows = new Map<string, { label: string; undeclare: Teardown }>();
  const drop = (id: string): void => {
    const held = texts.get(id);
    if (!held) return;
    texts.delete(id);
    declared.get(held)?.();
    declared.delete(held);
  };

  const find = (id: string): DraftControl | null => {
    const el = body.querySelector(`[id="${CSS.escape(id)}"]`);
    return isDraftControl(el) ? el : null;
  };
  /// Il campo nel corpo di adesso, se un filtro non ne nasconde la riga.
  const visible = (id: string): DraftControl | null => {
    const el = ports.isOpen() ? find(id) : null;
    return el?.closest(".setting-row")?.closest("[hidden]") ? null : el;
  };
  const unsent = (held: HeldText): boolean => held.flying !== held.text;
  const labelOf = (el: DraftControl): string =>
    body.querySelector(`label[for="${CSS.escape(el.id)}"]:not(.sr-only)`)?.textContent?.trim() ||
    el.getAttribute("aria-label") ||
    t("settings.title");
  const rowLabel = (key: string): string =>
    body.querySelector(`[data-setting-key="${CSS.escape(key)}"] .setting-text label`)?.textContent?.trim() ||
    t("settings.title");

  const tell = (label: string, reason: string, text: string): void => {
    const why = reason.replace(/[.\s]+$/, "");
    notify(
      t("document.held", { doc: label, reason: text === "" ? why : t("settings.draft.left", { reason: why, text }) }),
      "guasto",
    );
  };

  /// Ciò che il campo ha dentro adesso diventa la sua voce, o la toglie se è il
  /// valore salvato.
  const note = (el: DraftControl): void => {
    if (el.id === "" || el.type === "search") return;
    const state = savedValues.get(el);
    const saved = state?.saved ?? el.defaultValue;
    let held = texts.get(el.id);
    if (el.value === saved && (held?.flying ?? null) === null) {
      drop(el.id);
      return;
    }
    if (!held) {
      const key = rowKey(el);
      const theme = el.closest<HTMLElement>("[data-theme-setting]")?.dataset.themeSetting;
      held = {
        id: el.id,
        key: theme === undefined ? key ?? "" : themeWorkKey(theme),
        page: theme === undefined ? ports.page(key) : "temi",
        label: labelOf(el),
        confirm: needsConfirm(el),
        text: el.value,
        mark: {},
        base: state?.base ?? saved,
        stale: undefined,
        flying: null,
        flight: null,
        over: null,
        seen: null,
        reason: null,
        shown: true,
      };
      texts.set(el.id, held);
      declared.set(held, declareField(openText(held)));
    }
    if (held.text !== el.value) {
      held.mark = {};
      held.reason = null;
      held.over = null;
    }
    if (held.base === null && state && state !== held.stale) held.base = state.base;
    held.text = el.value;
    held.shown = true;
  };

  /// Una scrittura della stessa voce è riuscita: il valore salvato è un altro.
  const rebase = (held: HeldText): void => {
    held.base = null;
    held.seen = null;
    const el = find(held.id);
    held.stale = el ? savedValues.get(el) : undefined;
  };

  const drafts = (): Draft[] =>
    [...texts.values()].filter((held) => held.shown).map(({ id, text, base }) => ({ id, value: text, base }));

  registry = {
    drafts,
    depart(key, ids) {
      // Il campo può aver riscritto in ordine il suo testo prima di mandarlo.
      const el = acting === null ? null : find(acting);
      if (el) note(el);
      const own = acting === null ? undefined : texts.get(acting);
      const mine = own !== undefined && (key.startsWith(LOOSE) || own.key === key);
      const going = ids ? ids.map((id) => texts.get(id)) : mine ? [own] : [];
      const flight = { key, label: going[0]?.label ?? rowLabel(key) };
      for (const held of going) {
        if (!held) continue;
        held.flying = held.text;
        held.flight = flight;
        if (!closingWrite) held.mark = {};
        held.over = null;
        held.reason = null;
        if (!held.confirm) ports.explain(held.key, null);
      }
      if (!ids && !mine) {
        for (const held of texts.values()) {
          if (held.key !== key || held.confirm) continue;
          held.over = flight;
          held.mark = {};
        }
      }
      return flight;
    },
    replace(old, next) {
      for (const held of texts.values()) {
        if (held.over === old) held.over = next;
        if (held.flight !== old) continue;
        // Un testo battuto dopo è più nuovo anche di `next`.
        if (!unsent(held)) held.over = next;
        held.flying = null;
        held.flight = null;
      }
    },
    track(key) {
      if (key.startsWith(LOOSE)) return;
      const label = [...texts.values()].find((held) => held.key === key)?.label ?? rowLabel(key);
      const row = rows.get(key);
      if (row) row.label = label;
      else rows.set(key, { label, undeclare: declareField(openRow(key)) });
    },
    land(flight, reason) {
      const before = gone.get(flight);
      if (before) {
        gone.delete(flight);
        if (reason !== null) tell(before.label, reason, before.text);
        return reason !== null;
      }
      const quiet = ports.isOpen() || [...listening].some(({ until }) => Date.now() < until);
      let said = false;
      let known = false;
      for (const held of [...texts.values()]) {
        if (held.over === flight) {
          // Il gesto più nuovo non è andato: il testo di prima resta com'era.
          held.over = null;
          if (reason === null) drop(held.id);
          continue;
        }
        if (held.flight !== flight) {
          if (reason === null && held.key === flight.key) rebase(held);
          continue;
        }
        known = true;
        const same = !unsent(held);
        held.flying = null;
        held.flight = null;
        if (reason === null) {
          if (same) drop(held.id);
          else rebase(held);
          continue;
        }
        // Un testo più nuovo non è quello rifiutato.
        if (!same) continue;
        held.reason = reason;
        held.seen = null;
        if (!held.confirm) {
          held.shown = false;
          ports.explain(held.key, { message: reason, input: held.text });
        }
        if (quiet) continue;
        tell(held.label, reason, held.text);
        said = true;
        if (!held.confirm) drop(held.id);
      }
      if (!known && reason !== null && !quiet && !flight.key.startsWith(LOOSE)) {
        tell(flight.label, reason, "");
        said = true;
      }
      return said;
    },
    end(keys) {
      for (const held of [...texts.values()]) {
        // Un tasto del Disegno completo sta dentro l'impostazione `draw.keys`.
        if ((keys.has(held.key) || keys.has(held.key.split(":")[0]!)) && !held.confirm && held.flying === null) drop(held.id);
      }
    },
    saw(values) {
      const refused = [...texts.values()].filter((held) => !held.shown);
      if (refused.length === 0) return;
      const now = new Map([...values].map(([key, value]) => [key, JSON.stringify(value) ?? ""]));
      for (const held of refused) {
        const value = now.get(held.key);
        if (value === undefined || value === held.seen) continue;
        if (held.seen !== null) {
          held.shown = true;
          // Un valore da cui non è partito: il campo dice che è cambiato.
          held.base ??= held.text;
        }
        held.seen = value;
      }
    },
  };
  const own = registry;
  works.clear();
  lifetime.add(() => {
    if (registry === own) registry = null;
    for (const id of [...texts.keys()]) drop(id);
    for (const { undeclare } of rows.values()) undeclare();
  });

  /// Il campo ha finito di gestire il suo gesto. Se niente è partito e il testo
  /// è ancora lì, non lo sa leggere, e la sua diagnosi dice perché.
  const settle = (el: DraftControl): void => {
    // Rifiutato adesso dalla riga, che sta per rimettere il valore salvato.
    // E una voce già finita non rinasce da un campo che ha ancora il suo testo:
    // a linguetta chiusa l'avviso l'ha detta, e nessuno ridisegna.
    if (texts.get(el.id)?.shown !== true) return;
    note(el);
    const held = texts.get(el.id);
    if (!held || held.confirm || held.reason !== null || !unsent(held)) return;
    const saved = savedValues.get(el)?.saved ?? el.defaultValue;
    // Solo spazi in più: è il valore di prima.
    if (el.value.trim() === saved.trim()) {
      el.value = saved;
      note(el);
      return;
    }
    held.reason =
      el.closest(".setting-row")?.querySelector(".setting-diagnostic")?.textContent?.trim() || t("settings.draft.unread");
  };

  /// Fa scrivere un campo come un clic fuori.
  const write = (el: DraftControl): void => {
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };

  /// Porta al campo di una voce, col suo testo dentro. `null` se la sua pagina
  /// non ce l'ha più: allora la voce finisce, e chi chiama ridice il testo.
  const show = async (held: HeldText): Promise<DraftControl | null> => {
    held.shown = true;
    if (!visible(held.id)) await ports.reveal(held.page);
    ports.restore();
    const el = visible(held.id);
    if (!el) drop(held.id);
    return el;
  };
  /// Dà il fuoco al campo. Falso se non lo prende: lì Esc non arriva.
  const focus = (el: DraftControl): boolean => {
    const details = el.closest("details");
    if (details) details.open = true;
    if (el.disabled) return false;
    el.focus({ preventScroll: true });
    el.scrollIntoView?.({ block: "nearest" });
    return document.activeElement === el;
  };

  /// Le Impostazioni mostrano una pagina alla volta: i campi di una chiusura ci
  /// passano in fila.
  let turns: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const next = turns.then(work);
    turns = next.catch(() => {});
    return next;
  };
  /// I campi che una chiusura fa scrivere insieme: il fuoco va al primo che lo
  /// prende, gli altri riprendono il testo dove sono.
  let batch: { focused: boolean } | null = null;
  const sameBatch = (): { focused: boolean } => {
    if (batch) return batch;
    queueMicrotask(() => {
      batch = null;
    });
    return (batch = { focused: false });
  };

  /// Un testo che non si può più riportare in un campo dove premere Esc: la voce
  /// finisce, e chi chiude lo ridice. Fermare ogni volta non avrebbe uscita.
  const lost = (held: HeldText, reason: string): Error => {
    drop(held.id);
    return new Error(t("settings.draft.left", { reason: (held.reason ?? reason).replace(/[.\s]+$/, ""), text: held.text }));
  };

  /// Scrive una voce per chi chiude, e ne aspetta l'esito senza un limite suo.
  /// Un testo rifiutato o non confermato rifiuta ogni volta, col testo e il fuoco
  /// nel campo.
  const commitText = async (held: HeldText, until: number, first: { focused: boolean }): Promise<void> => {
    const over = (): boolean => texts.get(held.id) !== held || Date.now() >= until;
    let written = false;
    while (!over()) {
      const flying = held.over ?? held.flight;
      const work = flying ? works.get(flying.key) : undefined;
      if (work) {
        await work;
        continue;
      }
      if (!unsent(held)) return;
      const writes = !held.confirm && held.shown && !written;
      if (!writes && !held.confirm && held.reason === null) return;
      const at = await inTurn(async (): Promise<"done" | "off" | "gone"> => {
        if (over()) return "done";
        const quiet = !writes && first.focused;
        if (quiet) {
          held.shown = true;
          ports.restore();
        }
        const el = quiet ? visible(held.id) : await show(held);
        if (!el) return quiet ? "done" : "gone";
        if (over()) return "done";
        if (el.disabled) return "off";
        if (!writes) {
          if (!quiet) first.focused = focus(el);
          return "done";
        }
        closingWrite = true;
        try {
          write(el);
        } finally {
          closingWrite = false;
        }
        return "done";
      });
      if (at === "gone") throw lost(held, t("settings.draft.no_field"));
      if (at === "off") {
        // Una riga spenta finché l'host risponde: un host che tace è l'unico caso
        // in cui un testo non confermato si lascia alla seconda chiusura, perché
        // in quel campo non si può né confermare né premere Esc.
        const busy = works.get(held.key);
        if (!busy) throw lost(held, t("settings.draft.off"));
        await busy;
        continue;
      }
      if (writes) {
        written = true;
        continue;
      }
      if (over()) return;
      throw new Error(held.reason === null ? t("document.held_unconfirmed") : withExit(held.reason));
    }
  };

  const listen = async (work: (until: number) => Promise<void>): Promise<void> => {
    const closing = { until: Date.now() + HELD_WAIT_MS };
    listening.add(closing);
    try {
      await work(closing.until);
    } finally {
      listening.delete(closing);
    }
  };

  /// Una voce tiene del testo, o il suo testo è in viaggio.
  const holds = (held: HeldText): boolean =>
    texts.get(held.id) === held && (unsent(held) || (held.flight !== null && works.has(held.flight.key)));

  function openText(held: HeldText): OpenField {
    return {
      name: () => held.label,
      holds() {
        // Un campo può cambiare il suo testo da sé (un numero riscritto in ordine).
        const el = ports.isOpen() && held.shown && texts.get(held.id) === held ? find(held.id) : null;
        if (el) note(el);
        return holds(held);
      },
      text: () => (held.confirm || !unsent(held) ? null : `${held.id}\n${held.text}`),
      mark: () => held.mark,
      commit() {
        const first = sameBatch();
        return listen((until) => commitText(held, until, first));
      },
      explained: () => true,
    };
  }

  /// Una scrittura di riga senza un testo (una scelta, un interruttore). Una riga
  /// che ha anche una voce la dichiara la voce.
  function openRow(key: string): OpenField {
    return {
      name: () => rows.get(key)?.label ?? rowLabel(key),
      holds: () => works.has(key) && ![...texts.values()].some((held) => held.key === key && holds(held)),
      text: () => null,
      mark: () => works.get(key) ?? null,
      commit: () => listen(async () => {
        const reason = await works.get(key);
        // La riga mostra già il valore di prima, e la prossima chiusura esce.
        if (reason) throw new Error(reason);
      }),
      explained: () => true,
    };
  }

  lifetime.listen(body, "input", (event) => {
    if (isDraftControl(event.target)) note(event.target);
  });
  lifetime.listen(body, "change", (event) => {
    if (isReplacingBody() || !isDraftControl(event.target) || needsConfirm(event.target)) return;
    note(event.target);
    acting = event.target.id;
  }, { capture: true });
  lifetime.listen(body, "change", (event) => {
    acting = null;
    if (!isReplacingBody() && isDraftControl(event.target) && !needsConfirm(event.target)) settle(event.target);
  });
  lifetime.listen(body, "submit", (event) => {
    acting = (event.target as Element).querySelector("[data-needs-confirm]")?.id ?? null;
  }, { capture: true });
  lifetime.listen(body, "submit", () => {
    acting = null;
  });

  // Esc lascia il testo di prima, come in ogni campo dichiarato.
  lifetime.listen(body, "keydown", (event) => {
    const el = event.target;
    if (event.key !== "Escape" || composingKey(event) || !isDraftControl(el) || el.type === "search") return;
    const held = texts.get(el.id);
    const saved = savedValues.get(el)?.saved;
    if (!held || saved === undefined) return;
    // Il testo rifiutato sta sotto la riga, e il campo ha già il valore di prima.
    if (!held.shown) {
      drop(held.id);
      return;
    }
    // Sopra un testo in viaggio si torna a quello; di nuovo, a quello di prima.
    // La scrittura partita va avanti da sé.
    const before = held.flying !== null && el.value !== held.flying ? held.flying : saved;
    if (before === saved) drop(held.id);
    if (el.value === before) return;
    event.preventDefault();
    event.stopPropagation();
    el.value = before;
    el.removeAttribute("aria-invalid");
    document.getElementById(`${el.id}-changed`)?.remove();
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });

  return {
    drafts,
    saw: own.saw,
    leave() {
      if (lifetime.closed) return;
      for (const held of [...texts.values()]) {
        if (held.confirm || !unsent(held) || held.over !== null) continue;
        const el = held.shown ? find(held.id) : null;
        if (el?.disabled) continue;
        if (el) write(el);
        // Un campo di un'altra pagina torna con la sua pagina.
        else if (held.shown) continue;
        // Il rifiuto di adesso l'ha già detto `land`, che toglie la voce.
        if (held.reason === null || texts.get(held.id) !== held) continue;
        tell(held.label, held.reason, held.text);
        ports.explain(held.key, { message: held.reason, input: held.text });
        drop(held.id);
      }
    },
    forget(queued) {
      turn++;
      const stopped = new Map(queued.map((each) => [each.flight, each]));
      for (const held of texts.values()) {
        if (held.flight !== null && !stopped.delete(held.flight)) {
          gone.set(held.flight, { label: held.label, text: held.flying! });
          if (!unsent(held)) continue;
        }
        tell(held.label, held.reason ?? t("settings.draft.vault_closed"), held.text);
      }
      for (const { flight, attempted } of stopped.values()) {
        tell(flight.label, t("settings.draft.vault_closed"), attempted ?? "");
      }
      for (const id of [...texts.keys()]) drop(id);
      works.clear();
    },
  };
}
