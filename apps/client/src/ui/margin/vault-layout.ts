// La disposizione del margine di un vault. Appartiene al vault e non alla
// barra, che si rifà a ogni cambio dei pannelli del documento: qui stanno lo
// stato, l'unica lettura dal disco, le modifiche fatte prima che risponda e la
// scrittura, che parte subito e che chi chiude aspetta. La barra si iscrive e si
// toglie.
import { isErrorKind } from "../../host/errors";
import { api } from "../../host/ipc";
import { t } from "../../i18n/strings";
import { heldReason, inTime, LEAVE_WAIT_MS, type Closing } from "../../state/document-session-held";
import { declareField } from "../../state/open-fields";
import { vaultArg } from "../../state/store";
import type { Teardown } from "../lifetime";
import { notify } from "../notify";
import { defaultLayout, fromInspectorTab, MARGIN_KEY, parseLayout, type MarginLayout, type MarginView } from "./model";

/// Una modifica: dalla disposizione di adesso a quella nuova. Si può rifare su
/// un'altra disposizione, quindi non porta con sé niente letto prima.
export type MarginEdit = (now: MarginLayout) => MarginLayout;

export interface VaultLayout {
  readonly layout: MarginLayout;
  /// La disposizione salvata è arrivata: gli id delle schede sono quelli veri.
  readonly settled: boolean;
  change(edit: MarginEdit): void;
  /// Iscrive una barra, e legge dal disco se non si è ancora letto.
  /// `views` serve a convertire la scheda del vecchio ispettore.
  attach(views: readonly MarginView[], redraw: () => void): Teardown;
}

interface Kept extends VaultLayout {
  /// Nessuna barra, niente da leggere e niente da scrivere: si può scordare.
  readonly idle: boolean;
  /// Quando ciò che manca al disco è scritto, o non si può scrivere.
  landed(): Promise<void>;
  /// L'ultima modifica, come la conosce il giro di chiusura (`Closing.fields`).
  readonly edited: object;
  /// C'è qualcosa che il disco non ha.
  readonly waiting: boolean;
}

function openLayout(vault: string | undefined): Kept {
  let layout = defaultLayout();
  let state: "unread" | "reading" | "ready" = "unread";
  /// Le modifiche fatte prima della risposta: si rifanno sulla disposizione
  /// salvata, invece di scriverle sopra quella di serie.
  let pending: MarginEdit[] = [];
  /// La scheda del vecchio ispettore la cui view non è ancora montata.
  let legacy: string | null = null;
  let views: readonly MarginView[] = [];
  let unsaved = false;
  /// Disposizione scritta da un Fub più nuovo (`v > 1`): si lavora in memoria
  /// con quella di serie senza mai sovrascrivere il disco.
  let future = false;
  let toldFuture = false;
  let reading: Promise<void> | null = null;
  let writing: Promise<void> | null = null;
  /// L'ultima modifica, e quella di cui si è già detto che non si scrive.
  let edited: object = {};
  let told: object | null = null;
  let held: Teardown | null = null;
  const bars = new Set<() => void>();

  const redraw = (): void => {
    for (const bar of [...bars]) bar();
  };

  /// Finché c'è qualcosa che il disco non ha, chi porta via la pagina lo aspetta
  /// come un campo aperto (`state/open-fields.ts`).
  const hold = (): void => {
    held ??= declareField({
      name: () => t("margine.region"),
      // Una disposizione di tutta la finestra: nessuna scheda che si chiude l'aspetta.
      at: () => null,
      holds: () => true,
      text: () => null,
      mark: () => edited,
      explained: () => true,
      commit,
    });
  };
  const letGo = (): void => {
    held?.();
    held = null;
  };

  /// Una scrittura alla volta: ciò che cambia mentre è in viaggio parte dopo di
  /// lei, e vince l'ultima disposizione. Rifiuta se il disco non la prende.
  const write = (): Promise<void> => (writing ??= (async () => {
    while (unsaved) {
      const written = layout;
      try {
        await api.setViewState(MARGIN_KEY, written, ...vaultArg(vault));
        if (written === layout) unsaved = false;
      } catch (error) {
        if (written !== layout) continue;
        writing = null;
        leftBehind(error);
        throw error;
      }
    }
    writing = null;
    letGo();
  })());

  /// Un vault che l'host ha già chiuso non prende più niente, e riprovare non
  /// serve: la modifica resta qui, e si scrive quando ci si torna.
  const leftBehind = (error: unknown): void => {
    if (isErrorKind(error, "not_found")) letGo();
  };

  /// La modifica è scritta, o si dice perché no: la prima volta ferma chi chiude,
  /// la seconda riprova e lo lascia andare.
  const commit = async (): Promise<void> => {
    const now = edited;
    try {
      if (state !== "ready") await read();
      if (held) await write();
    } catch (error) {
      if (!held) return;
      if (told === now) return letGo();
      told = now;
      throw new Error(t("document.held_leave", { reason: heldReason(error) }));
    }
  };

  const save = (): void => {
    if (future) {
      unsaved = false;
      letGo();
      if (!toldFuture) {
        toldFuture = true;
        notify(t("margine.newer_version"), "guasto");
      }
      return;
    }
    unsaved = true;
    hold();
    // Un rifiuto lo dice chi chiude, che riprova.
    write().catch(() => {});
  };

  /// La prima volta sul computer: la scheda scelta nel vecchio ispettore
  /// (`inspector.tab`) si converte e si scrive subito. Se la sua view non è
  /// ancora montata si riprova alla prossima barra.
  const convert = (): void => {
    if (legacy === null || !views.some((view) => view.id === legacy)) return;
    layout = fromInspectorTab(layout, legacy, views);
    legacy = null;
    save();
  };

  /// Una lettura alla volta. Rifiuta se non riesce, e chi non la aspetta riprova
  /// più tardi.
  const read = (): Promise<void> => (reading ??= readSaved().finally(() => (reading = null)));
  const start = (): void => void read().catch(() => {});

  const readSaved = async (): Promise<void> => {
    state = "reading";
    let saved: unknown;
    let tab: unknown = null;
    try {
      saved = await api.viewState(MARGIN_KEY, ...vaultArg(vault));
      if (saved === null || saved === undefined) tab = await api.viewState("inspector.tab", ...vaultArg(vault));
    } catch (error) {
      // Una lettura fallita non è una disposizione che manca: non si scrive
      // niente, e si riprova alla prossima barra o alla prossima scelta.
      state = "unread";
      leftBehind(error);
      throw error;
    }
    state = "ready";
    future =
      typeof saved === "object" &&
      saved !== null &&
      !Array.isArray(saved) &&
      typeof (saved as Record<string, unknown>).v === "number" &&
      ((saved as Record<string, unknown>).v as number) > 1;
    layout = saved === null || saved === undefined ? defaultLayout() : parseLayout(saved);
    legacy = typeof tab === "string" && tab.length > 0 ? tab : null;
    convert();
    const before = layout;
    for (const edit of pending) layout = edit(layout);
    pending = [];
    if (layout !== before) {
      legacy = null;
      save();
    } else if (!unsaved) letGo();
    redraw();
  };

  return {
    get layout() {
      return layout;
    },
    get settled() {
      return state === "ready";
    },
    get idle() {
      return bars.size === 0 && state !== "reading" && pending.length === 0 && !unsaved;
    },
    landed: () => (held ? commit() : Promise.resolve()),
    get edited() {
      return edited;
    },
    get waiting() {
      return held !== null;
    },
    change(edit) {
      // Senza un vault la disposizione vive quanto la sua barra: un avviso
      // premuto dopo scriverebbe nel vault aperto nel frattempo.
      if (vault === undefined && bars.size === 0) return;
      const before = layout;
      layout = edit(before);
      if (state !== "ready") {
        pending.push(edit);
        edited = {};
        hold();
      } else if (layout !== before) {
        legacy = null;
        edited = {};
        save();
      }
      redraw();
      if (state === "unread") start();
    },
    attach(mounted, bar) {
      views = mounted;
      bars.add(bar);
      if (state === "unread") start();
      else if (state === "ready") {
        convert();
        if (unsaved && !writing) save();
      }
      return () => {
        bars.delete(bar);
      };
    },
  };
}

const kept = new Map<string, Kept>();

/// La disposizione del vault, la stessa per ogni barra che si rifà e per ogni
/// avviso rimasto a schermo. Quelle degli altri vault senza niente in sospeso
/// si scordano: si rileggono dal disco quando servono.
export function vaultLayout(vault: string | undefined): VaultLayout {
  if (vault === undefined) return openLayout(undefined);
  for (const [other, layout] of kept) if (other !== vault && layout.idle) kept.delete(other);
  let own = kept.get(vault);
  if (!own) kept.set(vault, (own = openLayout(vault)));
  return own;
}

/// Le disposizioni in viaggio, dopo che i campi aperti sono già stati aspettati:
/// una modifica può arrivare mentre la chiusura scrive il resto. Si aspetta poco, e
/// chi non risponde non ferma nessuno: falso se qualcuno è rimasto senza risposta.
/// Una modifica che `closing` ha già detto e lasciato indietro non conta: chi
/// chiude per la seconda volta non va fermato di nuovo per la stessa cosa.
export async function flushMarginLayouts(closing?: Closing): Promise<boolean> {
  const answers = await Promise.all([...kept.values()].map((layout) =>
    inTime(layout.landed().catch(() => {}), LEAVE_WAIT_MS)
      .then(() => true, () => closing?.fields.has(layout.edited) ?? false)));
  return !answers.includes(false);
}

/// Le modifiche che il disco non ha ancora, una per disposizione.
export function waitingMarginLayouts(): object[] {
  return [...kept.values()].filter((layout) => layout.waiting).map((layout) => layout.edited);
}
