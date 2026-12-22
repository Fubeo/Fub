// La disposizione del margine di un vault. Appartiene al vault e non alla
// barra, che si rifà a ogni cambio dei pannelli del documento: qui stanno lo
// stato, l'unica lettura dal disco, le modifiche fatte prima che risponda e la
// scrittura rimandata. La barra si iscrive e si toglie.
import { api } from "../../host/ipc";
import { vaultArg } from "../../state/store";
import type { Teardown } from "../lifetime";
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
}

const SAVE_AFTER = 250;

function openLayout(vault: string | undefined): Kept {
  let layout = defaultLayout();
  let state: "unread" | "reading" | "ready" = "unread";
  /// Le modifiche fatte prima della risposta: si rifanno sulla disposizione
  /// salvata, invece di scriverle sopra quella di serie.
  let pending: MarginEdit[] = [];
  /// La scheda del vecchio ispettore la cui view non è ancora montata.
  let legacy: string | null = null;
  let views: readonly MarginView[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let unsaved = false;
  const bars = new Set<() => void>();

  const redraw = (): void => {
    for (const bar of [...bars]) bar();
  };

  const writeNow = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    const written = layout;
    void api.setViewState(MARGIN_KEY, written, ...vaultArg(vault)).then(
      () => {
        if (written === layout) unsaved = false;
      },
      () => {},
    );
  };
  const save = (): void => {
    unsaved = true;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(writeNow, SAVE_AFTER);
  };

  /// La prima volta sul computer: la scheda scelta nel vecchio ispettore
  /// (`inspector.tab`) si converte e si scrive subito. Se la sua view non è
  /// ancora montata si riprova alla prossima barra.
  const convert = (): void => {
    if (legacy === null || !views.some((view) => view.id === legacy)) return;
    layout = fromInspectorTab(layout, legacy, views);
    legacy = null;
    unsaved = true;
    writeNow();
  };

  const read = async (): Promise<void> => {
    state = "reading";
    let saved: unknown;
    let tab: unknown = null;
    try {
      saved = await api.viewState(MARGIN_KEY, ...vaultArg(vault));
      if (saved === null || saved === undefined) tab = await api.viewState("inspector.tab", ...vaultArg(vault));
    } catch {
      // Una lettura fallita non è una disposizione che manca: non si scrive
      // niente, e si riprova alla prossima barra o alla prossima scelta.
      state = "unread";
      return;
    }
    state = "ready";
    layout = saved === null || saved === undefined ? defaultLayout() : parseLayout(saved);
    legacy = typeof tab === "string" && tab.length > 0 ? tab : null;
    convert();
    const before = layout;
    for (const edit of pending) layout = edit(layout);
    pending = [];
    if (layout !== before) {
      legacy = null;
      save();
    }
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
    change(edit) {
      // Senza un vault la disposizione vive quanto la sua barra: un avviso
      // premuto dopo scriverebbe nel vault aperto nel frattempo.
      if (vault === undefined && bars.size === 0) return;
      const next = edit(layout);
      if (state !== "ready") pending.push(edit);
      else if (next !== layout) {
        legacy = null;
        save();
      }
      layout = next;
      redraw();
      if (state === "unread") void read();
    },
    attach(mounted, bar) {
      views = mounted;
      bars.add(bar);
      if (state === "unread") void read();
      else if (state === "ready") {
        convert();
        if (unsaved && timer === null) save();
      }
      return () => {
        bars.delete(bar);
        // Una scrittura in attesa parte adesso: la finestra può chiudersi.
        if (bars.size === 0 && timer !== null) writeNow();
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
