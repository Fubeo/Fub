// La porta per scrivere dentro le schede della lavagna (N6 T40).
//
// Chi scrive dentro una scheda usa l'editor vero del file, sulla stessa
// `DocumentSession` di un riquadro: la sessione si prende con `retain`, la
// superficie la sceglie il `DocumentSurfaceRegistry` della finestra per
// `format_id` e `source_kind`, come per un riquadro, e si attacca con
// `attachSurface`. Bozze, conflitti e salvataggio restano della sessione;
// cursore, scorrimento e annulla della superficie (A-21). La tela non vede
// niente di tutto questo: riceve la porta (`CardEditorPort`, in
// `editors/core/cards/contract.ts`) e non importa nessun editor. Il testo di una
// scheda di testo, che sta nel `.canvas` e non in un file, si scrive con
// l'editor delle note in Live senza sessione (`openText`, T43).
//
// Un documento a pacchetto (`.docx`, `packageFormatOf`) non ha una sessione di
// testo: la sua superficie tiene lei il documento (`EditorSurface.holding`), in
// prestito dalla sessione del pacchetto, come in un riquadro. Qui non si legge
// né si attacca niente; stato, salvataggio, conflitto ed eventi vengono dalla
// stessa collezione.
//
// La pagina di riferimento è `docs/reference/canvas-cards.md`, sezione
// «Scrivere dentro una scheda».

import { commitBuffer, commitLeaving, Leaving } from "../../../state/document-session-held";
import type { RefusedText } from "../../../state/document-session-contract";
import type {
  CardEditor,
  CardEditorContext,
  CardEditorOptions,
  CardEditorPort,
  CardEditorState,
  CardTextEditor,
  CardTextOptions,
} from "./contract";
import type { EditorSurface, SurfaceActiveCell, SurfaceMode, SurfaceRequest } from "../registry";
import { rebaseStaleChange, type EditorChange } from "../text-operation";
import type { SyntaxForm } from "../../../host/contract";
import type { Theme } from "../../../theme/theme";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { packageFormatOf } from "../../documenti/package-format";
import { cardStopped, cardWriting } from "../../../state/card-writes";
import type {
  CloseResult,
  DetachSurface,
  DocumentSessionCollection,
  DocumentSurfaceUpdate,
} from "../../../state/document-session";

/// Ciò che la porta usa della collezione delle sessioni: la stessa di ogni
/// riquadro della finestra.
export type CardEditorSessions = Pick<
  DocumentSessionCollection,
  | "retain"
  | "readForSurface"
  | "get"
  | "text"
  | "attachSurface"
  | "acceptSurfaceChange"
  | "saveState"
  | "subscribe"
  | "flush"
  | "release"
>;

/// Ciò che la porta usa del registro delle superfici della finestra.
export type CardEditorSurfaces = Pick<
  import("../registry").DocumentSurfaceRegistry,
  "resolve" | "isLoaded" | "load" | "mount"
>;

export interface CardEditorDeps {
  readonly sessions: CardEditorSessions;
  /// Il registro della finestra; `null` finché la shell non l'ha costruito.
  readonly surfaces: () => CardEditorSurfaces | null;
  /// Perché la finestra tiene fermo il documento: la chiusura in corso, una
  /// cancellazione in sospeso, il prestito a un'app (la stessa regola dei
  /// riquadri).
  readonly held: (path: string) => boolean;
  /// Perché `held` dice sì, con le parole di un riquadro (T96).
  readonly heldWhy?: (path: string) => string | null;
  /// Se un riquadro mostra il documento: allora la sua sessione resta.
  readonly shownInPane: (path: string) => boolean;
  /// La luce di adesso, per la superficie che nasce.
  readonly theme?: () => Theme | null;
  /// Le forme di sintassi del documento, come per un riquadro.
  readonly forms?: (path: string) => Promise<readonly SyntaxForm[]>;
  /// La barra di formato della superficie, come quella di un riquadro ma
  /// senza Annulla e Ripeti (T41); vive quanto `life`. Assente: niente barra.
  readonly toolbar?: (surface: EditorSurface, life: Lifetime) => HTMLElement | null;
  /// Disegna in `box` la scelta del conflitto del documento `path`, quella di
  /// un riquadro (T41), o lo svuota e lo nasconde se non c'è conflitto.
  readonly conflict?: (box: HTMLElement, path: string) => void;
  /// Disegna in `box` gli avvisi del documento `path()` (sempre il nome di
  /// adesso), quelli di un riquadro con le loro azioni: la bozza ritrovata, il
  /// salvataggio fallito, la sola lettura col suo perché (T96). Li ridisegna
  /// da sé quando un avviso si chiude altrove; `drawn` arriva dopo ogni
  /// disegno.
  readonly notices?: (box: HTMLElement, path: () => string, drawn: () => void) => CardNotices;
  /// L'ultima scheda ha lasciato il documento, nessun riquadro lo mostra, e la
  /// sessione non si è potuta salvare (`release` → `unsaved`): la bozza è
  /// scritta, ma la sessione è l'unica copia viva del lavoro. La shell chiede
  /// come dopo la chiusura di un riquadro (`keepOrDiscardUnsaved`, T102):
  /// tenerla, riaprendo la nota, o scartarla. Assente: la sessione resta
  /// aperta con la sua bozza.
  readonly unsaved?: (path: string) => Promise<void>;
  /// La scheda si è chiusa con `text` scritto e rifiutato (`text` è `null` se
  /// non si sa quale): il suo campo non c'è più, e l'avviso lo ridice.
  readonly refused?: (path: string, text: string | null, reason: string) => void;
}

/// Gli avvisi disegnati dentro una scheda (`CardEditorDeps.notices`).
export interface CardNotices {
  /// Li ridisegna: lo stato della sessione o la sola lettura sono cambiati.
  redraw(): void;
  /// Smette di disegnarli: la scheda non scrive più.
  dispose(): void;
}

/// La porta, più ciò che la shell le chiede per tenerla al passo.
export interface CardEditorHub extends CardEditorPort {
  /// La shell la dà sempre: l'editor delle note sopra il testo di una scheda
  /// di testo (T43).
  openText(host: HTMLElement, text: string, options: CardTextOptions): Promise<CardTextEditor | null>;
  /// Una modifica arrivata da una superficie: `true` se è di una scheda (e
  /// allora la porta l'ha già portata alla sessione).
  written(surfaceId: string, change: EditorChange): boolean;
  /// Una superficie di scheda che non regge più il testo: resta ferma in sola
  /// lettura. `true` se era di una scheda.
  failed(surfaceId: string, error: unknown): boolean;
  /// Se qualche scheda scrive adesso nel documento `path`.
  holds(path: string): boolean;
  /// Un documento ha cambiato nome: le prenotazioni seguono le sessioni, non i
  /// nomi (T96).
  renamed(): void;
  /// Rilegge la sola lettura della finestra (`held`) per ogni scheda aperta.
  refreshReadOnly(): void;
  /// La luce nuova, per ogni scheda aperta.
  setTheme(theme: Theme): void;
  /// Smonta ogni editor aperto: la shell se ne va.
  destroyAll(): void;
}

/// Il prefisso delle identità delle superfici di scheda: un riquadro non lo
/// usa mai, così una modifica sa a chi tornare.
const CARD_SURFACE_PREFIX = "card-editor:";

/// Un editor montato in una scheda, dalla nascita allo smontaggio.
interface OpenCardEditor {
  readonly surfaceId: string;
  readonly surface: EditorSurface;
  /// Il corpo della scheda in cui è montato.
  readonly host: HTMLElement;
  /// Smette di ascoltare gli eventi della sessione.
  unsubscribe: () => void;
  /// Il documento adesso, com'è chiamato da chi lo tiene: la sessione di testo,
  /// o la superficie di un pacchetto. Segue le rinomine.
  readonly id: () => string;
  readonly options: CardEditorOptions;
  readonly listeners: Set<(state: CardEditorState) => void>;
  readonly teardowns: (() => void)[];
  /// La prenotazione della sessione e il nome su cui è presa: dopo una
  /// rinomina si riprende sul nome nuovo (T96).
  retained: { readonly path: string; readonly release: () => void };
  /// La scelta del conflitto in cima alla scheda (T41), se la shell la disegna.
  readonly notice: HTMLElement | null;
  /// Gli avvisi di un riquadro, sotto il conflitto (T96), se la shell li disegna.
  readonly noticeBox: HTMLElement | null;
  notices: CardNotices | null;
  /// La barra di formato, nata alla prima richiesta, e la sua vita.
  toolbar: { readonly element: HTMLElement | null; readonly life: Lifetime } | null;
  /// La sessione si è chiusa sotto l'editor, o la superficie ha ceduto.
  stopped: boolean;
  /// La sessione si è chiusa sotto l'editor (il file tolto).
  closed: boolean;
  /// La scheda l'ha lasciato: per lei non c'è più.
  destroyed: boolean;
  /// Anche la superficie è smontata. Fra `destroyed` e questo finisce di
  /// scrivere, fuori dalla scheda.
  gone: boolean;
  /// Da quando la scheda si chiude: che cosa le resta da scrivere.
  leaving: Leaving | null;
  /// La stacca dalla sessione, che dice se le resta da scrivere.
  readonly detach: DetachSurface;
  last: CardEditorState;
}

/// Il formato e la modalità dell'editor sopra il testo di una scheda di testo
/// (T43): l'editor delle note, in Live.
const TEXT_CARD_FORMAT = "markdown";
const TEXT_CARD_MODE = "live_preview";
const UTF8 = new TextEncoder();

/// L'editor delle note montato sopra il testo di una scheda di testo (T43).
interface OpenTextEditor {
  readonly surfaceId: string;
  readonly host: HTMLElement;
  readonly surface: EditorSurface;
  /// Il testo dell'editor quando si è smontato (prima: quello di partenza).
  last: string;
  readonly options: CardTextOptions;
  /// La superficie ha ceduto: resta ferma in sola lettura, e niente più arriva
  /// a `onText`.
  stopped: boolean;
  destroyed: boolean;
}

export function createCardEditorPort(deps: CardEditorDeps): CardEditorHub {
  const sessions = deps.sessions;
  const open = new Map<string, OpenCardEditor>();
  /// Gli editor sopra il testo delle schede di testo, per identità della
  /// superficie: le loro battute vanno a `onText`, non a una sessione.
  const texts = new Map<string, OpenTextEditor>();
  let next = 0;

  /// Il documento dell'editor adesso: la sessione segue le rinomine.
  const docOf = (editor: OpenCardEditor): string => editor.id();

  /// La sola lettura che viene da fuori: la superficie la riceve con
  /// `setReadOnly`. Quella del file di un pacchetto la sa già lei.
  function heldStill(editor: OpenCardEditor): boolean {
    return editor.options.readOnly || editor.stopped || deps.held(docOf(editor));
  }

  function readOnly(editor: OpenCardEditor): boolean {
    return heldStill(editor) || (editor.surface.holding?.readOnlyWhy() ?? null) !== null;
  }

  /// Lo stato del salvataggio è quello della sessione, lo stesso che la
  /// testata di un riquadro dice (`saveState`, `saveStateKey`): nessuna
  /// regola qui.
  function stateOf(editor: OpenCardEditor): CardEditorState {
    if (readOnly(editor)) return "readonly";
    return sessions.saveState(docOf(editor)) ?? "salvato";
  }

  function readOnlyWhy(editor: OpenCardEditor): string | null {
    if (editor.destroyed || !readOnly(editor) || editor.options.readOnly) return null;
    try {
      return deps.heldWhy?.(docOf(editor)) ?? editor.surface.holding?.readOnlyWhy() ?? null;
    } catch (error) {
      console.error(error);
      return null;
    }
  }

  /// La prenotazione segue la sessione: dopo una rinomina si prende sul nome
  /// nuovo, poi si lascia quella sul nome vecchio, così nessun momento resta
  /// senza (un riquadro chiuso sul nome nuovo non chiude la sessione).
  function follow(editor: OpenCardEditor): void {
    const path = docOf(editor);
    if (editor.gone || editor.retained.path === path) return;
    const previous = editor.retained;
    editor.retained = { path, release: sessions.retain(path) };
    previous.release();
  }

  /// Il corpo della scheda sa se c'è un avviso in cima (`data-card-notice`).
  function markNotices(editor: OpenCardEditor): void {
    const host = (editor.notice ?? editor.noticeBox)?.parentElement;
    if (!host) return;
    const shown = (editor.notice !== null && !editor.notice.hidden) || (editor.noticeBox !== null && !editor.noticeBox.hidden);
    host.toggleAttribute("data-card-notice", shown);
  }

  /// La scelta del conflitto, ridisegnata quando il conflitto comincia o
  /// finisce: c'è finché la sessione è in conflitto.
  function drawNotice(editor: OpenCardEditor): void {
    const box = editor.notice;
    if (!box || !deps.conflict) return;
    try {
      deps.conflict(box, docOf(editor));
    } catch (error) {
      console.error(error);
      box.hidden = true;
    }
    markNotices(editor);
  }

  function redrawNotices(editor: OpenCardEditor): void {
    try {
      editor.notices?.redraw();
    } catch (error) {
      console.error(error);
    }
  }

  function announce(editor: OpenCardEditor): void {
    follow(editor);
    if (editor.destroyed) return;
    // Gli avvisi dipendono dalla sessione e dalla sola lettura, non solo dallo
    // stato: si ridisegnano a ogni evento (lo stesso disegno non tocca il DOM).
    redrawNotices(editor);
    const state = stateOf(editor);
    if (state !== editor.last && (state === "conflitto" || editor.last === "conflitto")) drawNotice(editor);
    if (state === editor.last) return;
    editor.last = state;
    for (const listener of [...editor.listeners]) {
      try {
        listener(state);
      } catch (error) {
        console.error(error);
      }
    }
  }

  function applyReadOnly(editor: OpenCardEditor): void {
    try {
      editor.surface.setReadOnly?.(heldStill(editor));
    } catch (error) {
      console.error(error);
    }
    announce(editor);
  }

  /// La superficie non segue più la sessione: resta a mostrare ciò che ha, in
  /// sola lettura, perché nessuna battuta finisca dove non si salva.
  function stop(editor: OpenCardEditor): void {
    if (editor.stopped) return;
    editor.stopped = true;
    applyReadOnly(editor);
  }

  /// La sessione si è chiusa sotto l'editor: si ferma, e la scheda lo sa
  /// (`closed()`) prima di sentire lo stato.
  function close(editor: OpenCardEditor): void {
    editor.closed = true;
    stop(editor);
  }

  /// Il dato autorevole della sessione: entra con `syncDoc`, fuori dall'annulla
  /// della superficie (un cambio venuto da un riquadro non si annulla qui).
  function sync(editor: OpenCardEditor, update: DocumentSurfaceUpdate): void {
    if (editor.gone) return;
    try {
      editor.surface.buffer?.syncDoc(
        update.kind === "operation" ? { text: update.text, operation: update.operation } : update.text,
      );
    } catch (error) {
      console.error(error);
      stop(editor);
    }
  }

  /// Dopo che una scheda ha lasciato il documento: se nessun riquadro e
  /// nessun'altra scheda lo tiene, la sessione decide da sé se chiudersi.
  /// Salva e chiude; se non può salvare (un conflitto, un disco che rifiuta)
  /// resta aperta con la sua bozza e la shell chiede che farne, come dopo la
  /// chiusura di un riquadro (`unsaved`, T102): mai testo perso in silenzio.
  /// Senza `ask` (la shell che se ne va, `destroyAll`) non si chiede: la
  /// bozza è già scritta, e la chiusura della finestra ha la sua domanda.
  async function settle(path: string, ask = true): Promise<void> {
    if (!unwatched(path)) return;
    let outcome: CloseResult;
    try {
      outcome = await sessions.release(path);
    } catch (error) {
      console.error(error);
      return;
    }
    // Nel frattempo un riquadro o una scheda può averla ripresa: allora la
    // sessione è di nuovo guardata, e la domanda non serve.
    if (outcome.kind !== "unsaved" || !ask || !deps.unsaved || !unwatched(path)) return;
    try {
      await deps.unsaved(path);
    } catch (error) {
      console.error(error);
    }
  }

  /// Se nessun riquadro e nessuna scheda tiene il documento `path`.
  function unwatched(path: string): boolean {
    return !deps.shownInPane(path) && !holds(path);
  }

  function holds(path: string): boolean {
    for (const editor of open.values()) if (docOf(editor) === path) return true;
    return false;
  }

  /// La scheda lascia l'editor. Il testo che la superficie tiene ancora va alla
  /// sessione prima di staccarsi, come per un riquadro; se le resta da scrivere
  /// (la cella che l'host sta provando) la scheda si libera subito, e la
  /// superficie finisce fuori da lei, tenendo la sessione. Senza `ask` (la
  /// shell che se ne va) non si aspetta.
  function destroy(editor: OpenCardEditor, ask = true): void {
    if (editor.destroyed) {
      if (!ask) finish(editor, ask);
      return;
    }
    const say = ({ reason, text }: RefusedText): void => deps.refused?.(docOf(editor), text, reason);
    const leaving = ask && !editor.stopped
      ? new Leaving(editor.surface.buffer, () => editor.detach(true), say, () => leftBehind(editor))
      : null;
    if (!leaving && !editor.stopped) void commitLeaving(editor.surface.buffer);
    editor.leaving = leaving;
    editor.destroyed = true;
    cardStopped(editor);
    editor.listeners.clear();
    const teardowns = editor.teardowns.splice(0);
    for (let i = teardowns.length - 1; i >= 0; i--) {
      try {
        teardowns[i]!();
      } catch (error) {
        console.error(error);
      }
    }
    const { host } = editor;
    if (leaving?.held) document.createElement("div").append(...host.childNodes);
    else finish(editor, ask);
    host.replaceChildren();
    delete host.dataset.cardEditor;
    host.removeAttribute("data-card-notice");
  }

  /// La superficie, già fuori dalla scheda, ha finito o ha un testo rifiutato che
  /// tiene ancora (una formula che non si legge). Non ha più una cella dove
  /// correggerlo: si dice, e si lascia.
  function leftBehind(editor: OpenCardEditor): void {
    if (editor.gone) return;
    const { leaving } = editor;
    const refused = leaving?.refused;
    if (leaving?.held && !refused) return;
    if (refused) leaving.say(refused);
    leaving?.end();
    finish(editor, true);
  }

  /// Smonta la superficie e lascia la sessione, che decide se chiudersi.
  function finish(editor: OpenCardEditor, ask: boolean): void {
    if (editor.gone) return;
    editor.gone = true;
    if (!ask) editor.leaving?.end();
    open.delete(editor.surfaceId);
    for (const step of [editor.unsubscribe, () => void editor.detach(), () => editor.surface.destroy(), () => editor.retained.release()]) {
      try {
        step();
      } catch (error) {
        console.error(error);
      }
    }
    void settle(docOf(editor), ask);
  }

  function handle(editor: OpenCardEditor): CardEditor {
    return {
      focus: () => {
        if (!editor.destroyed) editor.surface.focus?.();
      },
      focusAtPoint: (point) => {
        if (editor.destroyed || !editor.surface.caretAt?.(point)) return false;
        editor.surface.focus?.();
        return true;
      },
      leave: async () => {
        if (editor.destroyed || editor.stopped) return;
        try {
          await commitLeaving(editor.surface.buffer);
          await sessions.flush(docOf(editor));
        } catch (error) {
          console.error(error);
        }
        announce(editor);
      },
      state: () => (editor.destroyed ? "readonly" : stateOf(editor)),
      readOnlyWhy: () => readOnlyWhy(editor),
      closed: () => editor.closed,
      onState: (listener) => {
        if (editor.destroyed) return () => {};
        editor.listeners.add(listener);
        return () => {
          editor.listeners.delete(listener);
        };
      },
      toolbar: () => {
        if (editor.destroyed || !deps.toolbar) return null;
        if (!editor.toolbar) {
          const life = openLifetime();
          let element: HTMLElement | null = null;
          try {
            element = deps.toolbar(editor.surface, life);
          } catch (error) {
            console.error(error);
          }
          editor.toolbar = { element, life };
          editor.teardowns.push(() => {
            life.close();
            element?.remove();
          });
        }
        return editor.toolbar.element;
      },
      context: () => (editor.destroyed ? null : contextOf(editor.surface)),
      onContext: (listener) => {
        const source = editor.surface.activeCell;
        if (editor.destroyed || !source) return () => {};
        // La superficie avvisa a ogni cambio possibile: qui arriva soltanto
        // quando la cella o il suo contenuto sono davvero diversi.
        let last = contextOf(editor.surface);
        const stop = source.subscribe(() => {
          if (editor.destroyed) return;
          const next = contextOf(editor.surface);
          if (next?.cell === last?.cell && next?.formula === last?.formula && next?.sheet === last?.sheet && next?.range === last?.range) return;
          last = next;
          listener(next);
        });
        editor.teardowns.push(stop);
        return stop;
      },
      select: (sheet, cell) => !editor.destroyed && (editor.surface.activeCell?.select?.(sheet, cell) ?? false),
      openCell: (sheet, cell) => !editor.destroyed && (editor.surface.activeCell?.openCell?.(sheet, cell) ?? false),
      surface: () => (editor.destroyed ? null : editor.surface),
      destroy: (options) => destroy(editor, options?.quiet !== true),
    };
  }

  async function openEditor(path: string, host: HTMLElement, options: CardEditorOptions): Promise<CardEditor | null> {
    const life = options.lifetime;
    if (life.closed) return null;
    const surfaces = deps.surfaces();
    if (!surfaces) return null;
    // La prenotazione tiene la sessione mentre la scheda la legge e per tutta
    // la vita dell'editor: un riquadro che si chiude non la chiude sotto. Dopo
    // il montaggio la tiene l'editor (`retained`), che la sposta col nome.
    const releaseIntent = sessions.retain(path);
    let mounted: EditorSurface | null = null;
    let detach: DetachSurface | null = null;
    const giveUp = (): null => {
      detach?.();
      if (mounted) {
        try {
          mounted.destroy();
        } catch (error) {
          console.error(error);
        }
        host.replaceChildren();
      }
      delete host.dataset.cardEditor;
      releaseIntent();
      void settle(path);
      return null;
    };
    try {
      const packaged = packageFormatOf(path);
      const [source, forms] = await Promise.all([
        packaged === null ? sessions.readForSurface(path) : null,
        deps.forms ? deps.forms(path).catch(() => [] as readonly SyntaxForm[]) : Promise.resolve([] as readonly SyntaxForm[]),
      ]);
      if (life.closed) return giveUp();
      // La lettura non è diventata una sessione (un vault cambiato, una
      // rinomina in corso, una cancellazione): niente su cui scrivere.
      // Un pacchetto non ne ha una: lo tiene la superficie.
      const session = source === null ? null : sessions.get(path);
      const lost = (): boolean =>
        source !== null && (!session || sessions.get(path) !== session || session.snapshot().lifecycle !== "open");
      if (lost()) return giveUp();
      const formatId = source?.formatId ?? packaged;
      const request: SurfaceRequest = { formatId, sourceKind: source?.sourceKind ?? "bytes", documentId: path };
      // Il registro ripiega sulla superficie d'errore per ciò che non sa
      // mostrare: per una scheda vuol dire «nessun editor».
      const resolved = surfaces.resolve(request);
      if (!resolved || resolved.family === "error") return giveUp();
      if (!surfaces.isLoaded(request)) {
        await surfaces.load(request);
        if (life.closed) return giveUp();
      }
      if (lost()) return giveUp();
      const surfaceId = `${CARD_SURFACE_PREFIX}${++next}`;
      host.dataset.cardEditor = options.compact ? "compact" : "full";
      const surface = surfaces.mount(request, {
        paneId: surfaceId,
        documentId: path,
        parent: host,
        ...(options.compact ? { compact: true } : {}),
        // Esc è della scheda: ne esce (canvas-input.md).
        escapeLeaves: true,
        // Il documento del riquadro è la lavagna, non questo (il «/»).
        hosted: true,
        formatId,
        ...(source?.revision !== undefined ? { revision: source.revision } : {}),
      });
      mounted = surface;
      const buffer = source === null ? undefined : surface.buffer;
      const holding = source === null ? surface.holding : undefined;
      // Una superficie che non tiene né il testo né il documento (un visore)
      // non è un editor.
      if (!buffer && !holding) return giveUp();
      // L'editor di una scheda serve a scrivere: la predefinita se è una
      // scrittura, altrimenti la prima scrittura (un disegno si apre in
      // Visualizzazione nel riquadro, ma in Modifica nella sua scheda).
      const writing = (candidate: SurfaceMode): boolean => candidate.contextMode !== "reading";
      const mode = surface.modes.find((candidate) => candidate.id === surface.defaultMode && writing(candidate))
        ?? surface.modes.find(writing)
        ?? surface.modes[0];
      if (mode) surface.setMode(mode.id);
      const theme = deps.theme?.();
      if (theme) surface.setTheme?.(theme);
      surface.setSyntaxForms?.(forms);
      // Il testo da montare si prende adesso, dopo le attese: un riquadro può
      // averlo cambiato nel frattempo.
      const text = source === null ? null : sessions.text(path) ?? source.text;
      if (text !== null) buffer?.setDoc(text);
      // Con `Nota#Titolo` la nota intera, vista dal titolo (T41).
      const offset = text !== null && options.heading ? headingOffset(text, options.heading) : null;
      if (offset !== null) {
        try {
          surface.reveal?.({ span: { start: offset, end: offset } });
        } catch (error) {
          console.error(error);
        }
      }
      // In cima alla scheda, sopra l'editor, come in un riquadro: la scelta
      // del conflitto, poi gli avvisi della nota.
      let noticeBox: HTMLElement | null = null;
      if (deps.notices) {
        noticeBox = document.createElement("div");
        noticeBox.className = "sheet-notices";
        noticeBox.hidden = true;
        host.prepend(noticeBox);
      }
      let notice: HTMLElement | null = null;
      if (deps.conflict) {
        notice = document.createElement("div");
        notice.hidden = true;
        host.prepend(notice);
      }
      const editor: OpenCardEditor = {
        surfaceId,
        surface,
        id: () => holding?.id() ?? session?.id ?? path,
        options,
        listeners: new Set(),
        teardowns: [],
        retained: { path, release: releaseIntent },
        notice,
        noticeBox,
        notices: null,
        toolbar: null,
        stopped: false,
        closed: false,
        destroyed: false,
        gone: false,
        leaving: null,
        host,
        unsubscribe: () => {},
        detach: (wait) => detach?.(wait),
        last: "salvato",
      };
      if (holding) {
        const unsubscribeDocument = holding.subscribe(() => {
          if (editor.destroyed) return;
          if (holding.closed() && !editor.closed) close(editor);
          else announce(editor);
        });
        detach = unsubscribeDocument;
      } else if (buffer) {
        detach = sessions.attachSurface(path, {
          id: surfaceId,
          sync: (update) => sync(editor, update),
          closed: () => close(editor),
          pendingText: buffer.pendingText ? () => buffer.pendingText?.() ?? null : undefined,
          commitPending: buffer.commitPending ? (keepOpen) => commitBuffer(buffer, keepOpen) : undefined,
          watchPending: buffer.watchPending ? (listener) => buffer.watchPending!(listener) : undefined,
          inFlight: buffer.inFlight,
        });
      }
      // Lo stato si rilegge a ogni evento della sessione del documento.
      const unsubscribe = sessions.subscribe((event) => {
        if (event.id === docOf(editor)) announce(editor);
      });
      editor.unsubscribe = unsubscribe;
      open.set(surfaceId, editor);
      cardWriting(editor);
      if (noticeBox && deps.notices) {
        try {
          const notices = deps.notices(noticeBox, () => docOf(editor), () => markNotices(editor));
          editor.notices = notices;
          editor.teardowns.push(() => notices.dispose());
        } catch (error) {
          console.error(error);
        }
      }
      editor.last = stateOf(editor);
      editor.surface.setReadOnly?.(heldStill(editor));
      if (editor.last === "conflitto") drawNotice(editor);
      life.add(() => destroy(editor));
      return handle(editor);
    } catch (error) {
      console.error(error);
      return giveUp();
    }
  }

  function destroyText(editor: OpenTextEditor): void {
    if (editor.destroyed) return;
    // Il testo che la superficie tiene ancora (una composizione a metà) va a
    // `onText` prima di staccarsi, come per una scheda di file (`destroy`):
    // `written` lo porta finché l'editor non è segnato come smontato.
    if (!editor.stopped) {
      void commitLeaving(editor.surface.buffer);
    }
    try {
      editor.last = editor.surface.buffer?.getDoc() ?? editor.last;
    } catch (error) {
      console.error(error);
    }
    editor.destroyed = true;
    texts.delete(editor.surfaceId);
    try {
      editor.surface.destroy();
    } catch (error) {
      console.error(error);
    } finally {
      editor.host.replaceChildren();
      delete editor.host.dataset.cardEditor;
    }
  }

  /// Il testo di una scheda di testo nell'editor delle note in Live (T43). Il
  /// testo sta nel `.canvas`, non in un file: nessuna sessione, nessuna
  /// prenotazione, nessuna bozza qui. Ogni battuta va a `onText` col testo
  /// intero, e chi apre la registra dove il testo vive. L'annulla è della
  /// superficie, come per una nota.
  async function openTextEditor(host: HTMLElement, text: string, options: CardTextOptions): Promise<CardTextEditor | null> {
    const life = options.lifetime;
    if (life.closed) return null;
    const surfaces = deps.surfaces();
    if (!surfaces) return null;
    const request: SurfaceRequest = { formatId: TEXT_CARD_FORMAT, sourceKind: "text" };
    let mounted: EditorSurface | null = null;
    const giveUp = (): null => {
      if (mounted) {
        try {
          mounted.destroy();
        } catch (error) {
          console.error(error);
        }
        host.replaceChildren();
      }
      delete host.dataset.cardEditor;
      return null;
    };
    try {
      const resolved = surfaces.resolve(request);
      if (!resolved || resolved.family === "error") return null;
      if (!surfaces.isLoaded(request)) {
        await surfaces.load(request);
        if (life.closed) return null;
      }
      const surfaceId = `${CARD_SURFACE_PREFIX}${++next}`;
      host.dataset.cardEditor = "compact";
      const surface = surfaces.mount(request, {
        paneId: surfaceId,
        // Un nome nella cartella della lavagna che nessuna sessione porta: i
        // link relativi partono da lì, e l'editor non si lega alla sessione
        // della lavagna (le sue risorse leggerebbero il JSON del `.canvas`).
        documentId: `${options.documentId}#${surfaceId}`,
        parent: host,
        compact: true,
        escapeLeaves: true,
        // Il testo della scheda non è una pagina: solo il corpo (IMP-044).
        pageless: true,
        hosted: true,
        formatId: TEXT_CARD_FORMAT,
      });
      mounted = surface;
      const buffer = surface.buffer;
      const live = surface.modes.find((mode) => mode.id === TEXT_CARD_MODE);
      // Un editor che non tiene il testo, o senza Live, non è quello delle note.
      if (!buffer || !live) return giveUp();
      surface.setMode(live.id);
      const theme = deps.theme?.();
      if (theme) surface.setTheme?.(theme);
      surface.setSyntaxForms?.(options.forms ?? []);
      buffer.setDoc(text);
      // Ciò che l'editor non terrebbe byte per byte (i terminatori misti, un
      // CR da solo) resta al campo semplice: un testo che non si tocca non
      // deve cambiare, e uno che si tocca non deve cambiare altrove.
      if (buffer.getDoc() !== text) return giveUp();
      surface.setReadOnly?.(options.readOnly);
      const editor: OpenTextEditor = { surfaceId, host, surface, options, last: text, stopped: false, destroyed: false };
      texts.set(surfaceId, editor);
      const destroy = (): void => destroyText(editor);
      life.add(destroy);
      return {
        focus: (at) => {
          if (editor.destroyed) return;
          const current = buffer.getDoc();
          const end = at === undefined ? current.length : Math.max(0, Math.min(at, current.length));
          const offset = UTF8.encode(current.slice(0, end)).length;
          try {
            surface.reveal?.({ span: { start: offset, end: offset } });
          } catch (error) {
            console.error(error);
          }
          surface.focus?.();
        },
        focusAtPoint: (point) => {
          if (editor.destroyed || !surface.caretAt?.(point)) return false;
          surface.focus?.();
          return true;
        },
        text: () => (editor.destroyed ? editor.last : buffer.getDoc()),
        destroy,
      };
    } catch (error) {
      console.error(error);
      return giveUp();
    }
  }

  return {
    open: openEditor,
    openText: openTextEditor,
    written(surfaceId, change) {
      const text = texts.get(surfaceId);
      if (text) {
        if (!text.stopped && !text.destroyed) {
          try {
            text.options.onText(change.text);
          } catch (error) {
            console.error(error);
          }
        }
        return true;
      }
      const editor = open.get(surfaceId);
      if (!editor) return surfaceId.startsWith(CARD_SURFACE_PREFIX);
      if (editor.stopped) return true;
      const doc = docOf(editor);
      const outcome = sessions.acceptSurfaceChange(doc, surfaceId, change);
      if (outcome.kind === "untracked") {
        stop(editor);
        return true;
      }
      if (outcome.kind === "realigned") {
        // La superficie era indietro: la battuta si ribasa sul testo
        // autorevole, come in un riquadro; se non regge vince il testo
        // autorevole.
        const rebased = rebaseStaleChange(outcome.text, change, (text) => editor.surface.buffer?.reads?.(text) ?? true);
        if (rebased && sessions.acceptSurfaceChange(doc, surfaceId, rebased).kind === "accepted") {
          sync(editor, { kind: "operation", text: rebased.text, operation: rebased.catchUp });
        } else {
          sync(editor, { kind: "text", text: outcome.text });
        }
      }
      announce(editor);
      return true;
    },
    failed(surfaceId, error) {
      const text = texts.get(surfaceId);
      if (text) {
        // Ciò che è già arrivato a `onText` resta; la superficie si ferma.
        console.error(error);
        text.stopped = true;
        try {
          text.surface.setReadOnly?.(true);
        } catch (failure) {
          console.error(failure);
        }
        return true;
      }
      const editor = open.get(surfaceId);
      if (!editor) return surfaceId.startsWith(CARD_SURFACE_PREFIX);
      console.error(error);
      stop(editor);
      return true;
    },
    holds,
    renamed() {
      for (const editor of [...open.values()]) follow(editor);
    },
    refreshReadOnly() {
      for (const editor of [...open.values()]) applyReadOnly(editor);
    },
    setTheme(theme) {
      for (const editor of [...open.values(), ...texts.values()]) {
        try {
          editor.surface.setTheme?.(theme);
        } catch (error) {
          console.error(error);
        }
      }
    },
    destroyAll() {
      for (const editor of [...open.values()]) destroy(editor, false);
      for (const editor of [...texts.values()]) destroyText(editor);
    },
  };
}

/// Il byte (UTF-8) dove comincia la riga del titolo `heading` di un testo
/// Markdown: il primo titolo `#` con quel testo, fuori dai blocchi di codice;
/// `null` se non c'è. Serve a mostrare `Nota#Titolo` dal suo titolo (T41).
export function headingOffset(text: string, heading: string): number | null {
  const wanted = heading.trim().toLowerCase();
  if (wanted === "") return null;
  const encoder = new TextEncoder();
  let bytes = 0;
  let fence: string | null = null;
  for (const line of text.split(/(?<=\n)/)) {
    const bare = line.replace(/\r?\n$/, "");
    const opening = /^ {0,3}(`{3,}|~{3,})/.exec(bare);
    if (fence !== null) {
      if (opening && opening[1]!.startsWith(fence)) fence = null;
    } else if (opening) {
      fence = opening[1]!;
    } else {
      const match = /^ {0,3}#{1,6}(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/.exec(bare);
      if (match && (match[1] ?? "").trim().toLowerCase() === wanted) return bytes;
    }
    bytes += encoder.encode(line).length;
  }
  return null;
}

/// Il contesto di ciò che si scrive in una scheda (T42): la cella attiva della
/// superficie e il suo contenuto com'è scritto, se la superficie ne ha una
/// (un foglio, `EditorSurface.activeCell`).
function contextOf(surface: EditorSurface): CardEditorContext | null {
  let cell: SurfaceActiveCell | null = null;
  try {
    cell = surface.activeCell?.read() ?? null;
  } catch (error) {
    console.error(error);
  }
  if (cell === null) return null;
  return {
    cell: cell.name,
    formula: cell.formula,
    ...(cell.sheet === undefined ? {} : { sheet: cell.sheet }),
    ...(cell.range === undefined ? {} : { range: cell.range }),
  };
}
