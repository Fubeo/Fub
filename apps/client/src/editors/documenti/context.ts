// Il contesto delle parti del documento nuovo (piano dell'editor Word, T21):
// l'unico modo in cui le parti (`input`, `states`, `objects`, `bar`, `views`,
// `side`, `ink`, `proof`) si parlano e parlano alla shell. Nessuna parte
// importa un'altra parte: ognuna riceve questo contesto in `mount(ctx)` e
// torna il suo disposer.
//
// Dentro:
// - `doc`, la sessione del motore vista dal riquadro: ogni comando porta la
//   selezione di questo riquadro (ADR 0252);
// - `file`, il file del documento: si sta aprendo, è aperto o non si apre, che
//   cosa ne dice l'host, i suoi byte di adesso;
// - `pane`, ciò che è di questo riquadro soltanto: selezione, scorrimento,
//   fuoco;
// - `state`, lo stato condiviso delle parti (modo, aspetto, sola lettura, la
//   sezione aperta della barra, l'attrezzo, lo zoom, l'oggetto scelto…);
// - `pointer` e `keys`, chi prende un gesto: il puntatore per priorità (la
//   più alta che lo vuole lo tiene, le altre non lo vedono), la tastiera a
//   strati (Esc chiude il più alto);
// - `bus`, gli avvisi fra parti, con un elenco chiuso di eventi;
// - `offer`, ciò che le parti danno alla shell: azioni, menu, banda di stato,
//   pannelli, adattamento della carta e zone del giro di F6;
// - `signal`, lo smontaggio: chiude ogni rivendicazione, strato, ascolto e
//   offerta che una parte non ha chiuso da sé.
import type { Look } from "../../theme/content-look";
import type { PackageMeta } from "../../host/contract-documents";
import type { SurfaceEditorActions } from "../core/editor-actions";
import { MENU_RULE, type SurfaceClipboardOp, type SurfaceMenu, type SurfaceMenuEntry } from "../core/editor-menu";
import type { SurfacePanel, SurfacePaperFit, SurfacePoint, SurfaceStatusItem } from "../core/registry";
import type { DocCaretState, DocCommandOutcome, DocObjects, DocPageList, DocProofRects, DocProofText } from "./engine/client";
import type { DocCommandState, DocDrawing, DocFound, DocObject, DocObjectKind, DocObjectsAsk, DocPageSize, DocPos, DocProofRange, DocSelection, DocStory, DocWrap } from "./engine/protocol";
import type { Band } from "./paint/bands";
import type { Painter } from "./paint/tiles";

export type Disposer = () => void;

/** I modi del documento, come li scrive il DOM della cornice (`.dx[data-mode]`). */
export type DxMode = "pagina" | "scrittura" | "lettura";

/** Il documento al turno di un comando: qui i metodi di `doc` che aspettano la fila (`state`, `caret()`) non finirebbero mai. */
export interface DxTurn {
  /** Lo stato dei comandi `ids` alla selezione del riquadro (o a `of`), senza aspettare la fila. */
  state(ids: readonly string[], of?: DocSelection): Promise<DocCommandState>;
}

/**
 * Che cosa fare quando il comando arriva al suo turno, con la selezione che hanno lasciato quelli prima:
 * i parametri, `undefined` se non ne vuole, o `null` se non deve partire.
 */
export type DxDecide = (turn: DxTurn) => unknown;

type DxSelected = DocSelection | null | undefined;

/** Ciò che un comando può portare oltre ai parametri. */
export interface DxCommandExtra {
  /**
   * Una selezione diversa da quella del riquadro; gli altri oggetti scelti allora non vanno col comando.
   * Una funzione la cerca al turno: `undefined` lascia quella del riquadro, `null` salta il comando.
   */
  readonly selection?: DocSelection | (() => DxSelected | Promise<DxSelected>);
  /** Nello stesso passo di annullamento del comando prima. */
  readonly join?: boolean;
  /** La pagina dell'intestazione o del piè di pagina su cui si agisce, anche decisa al turno; senza, l'ultima (`hf`). */
  readonly page?: number | (() => number | undefined | Promise<number>);
  /** Dopo il comando la selezione del riquadro resta quella di prima: il vassoio cambia l'intestazione senza portarci il cursore. */
  readonly stay?: boolean;
  /** Tiene il suo posto nella fila, ma parte solo se questa promessa, di un comando prima di lui, dà vero. */
  readonly onlyIf?: Promise<boolean>;
  /**
   * I parametri scelti al turno, al posto di quelli dati: per un comando che dipende da dov'è la selezione,
   * o da un punto della carta. Con `null` il comando rifiuta come saltato (`skipped`), e non c'è niente da dire.
   */
  readonly decide?: DxDecide;
}

/** La sessione del motore vista da un riquadro. */
export interface DocumentHandle {
  /** Un comando del motore, con la selezione di questo riquadro e gli altri oggetti scelti (`pane.also()`). */
  cmd(command: string, params?: unknown, extra?: DxCommandExtra): Promise<DocCommandOutcome>;
  /**
   * Ci sono comandi o scelte non ancora finiti: ciò che si legge adesso (`pane.selection()`, lo stato del
   * vassoio) può essere vecchio. Chi decide da lì decide al turno (`DxCommandExtra.decide`).
   */
  busy(): boolean;
  /** Gli oggetti di una pagina, sotto un punto o a certe posizioni. */
  objects(ask: DocObjectsAsk): Promise<DocObjects>;
  /**
   * Mette un disegno di Fub alla selezione, o ne cambia uno; in fila coi comandi. Un disegno che si sta
   * ancora preparando tiene il suo posto nella fila: il riquadro che si chiude lo aspetta.
   */
  setDrawing(drawing: DocDrawing | Promise<DocDrawing>): Promise<DocCommandOutcome>;
  /** I byte di un'immagine o di un disegno del documento; `null` se il documento non l'ha. */
  media(key: string): Promise<Uint8Array | null>;
  display(page: number, band?: Band): Promise<DocPageList>;
  /**
   * La posizione di un punto: nel testo che si vede lì (il corpo, una casella, una nota), o con `header`
   * nell'intestazione o nel piè di pagina. Con `story` la lettera più vicina di quella storia soltanto.
   */
  hit(page: number, x: number, y: number, header?: boolean, story?: DocStory): Promise<DocPos | null>;
  /** Come `hit` nel testo, ma `null` se in quel punto non se ne vede: lì un doppio clic apre l'intestazione. */
  seen(page: number, x: number, y: number): Promise<DocPos | null>;
  /**
   * Il cursore e i rettangoli della selezione di questo riquadro. Con `of`
   * quelli di un altro tratto, e il riquadro resta com'è.
   */
  caret(of?: DocSelection): Promise<DocCaretState>;
  /** I paragrafi del corpo sulla pagina, per il correttore. */
  proofText(page: number): Promise<DocProofText>;
  /** I rettangoli dei pezzi da sottolineare sulla pagina, uno elenco per pezzo. */
  proofRects(page: number, ranges: readonly DocProofRange[]): Promise<DocProofRects>;
  /** Dove sta un testo in tutto il documento, senza spostare la selezione; `from` è da dove si comincia. */
  find(text: string, from: DocPos | null): Promise<DocFound>;
  /** Annulla (`-1`) o ripete (`1`) nel documento: la cronologia è del documento, non del riquadro. */
  undo(step: -1 | 1): Promise<DocCommandOutcome>;
  /**
   * Lo stato dei comandi `ids` alla selezione di questo riquadro: premuti,
   * spenti, coi loro valori (il vassoio, T27). Non cambia il documento.
   */
  state(ids: readonly string[], of?: DocSelection): Promise<DocCommandState>;
  /** Quante pagine ha adesso. */
  pageCount(): number;
  /**
   * Una lettura del motore che non tocca la selezione del riquadro (gli
   * elenchi delle revisioni e dei commenti, le informazioni del file): il
   * risultato del comando. Rifiuta se il documento non è ancora aperto.
   */
  query(command: string, params?: unknown): Promise<unknown>;
  /**
   * Lo stesso oggetto per tutti i riquadri che mostrano il documento: la
   * chiave di ciò che è uno per documento (il pennello di «Copia formato»).
   */
  readonly shared: object;
  /**
   * Il documento è cambiato, da questo riquadro o da un altro; `opened` se
   * il motore l'ha appena aperto (la prima volta, o di nuovo dopo un guasto
   * o una rilettura da fuori): ciò che si era detto al motore va ridetto.
   */
  subscribe(listener: (opened: boolean) => void): Disposer;
}

/** Il file si sta aprendo (finché la prima pagina non è dipinta), è aperto, o non si apre. */
export type DxFileStatus = "opening" | "open" | "failed";

/** Il file del documento, come lo vede un riquadro. */
export interface DxFile {
  /** L'id del documento nel vault: segue un cambio di nome. */
  id(): string;
  /** Il nome che si legge: l'ultima parte dell'id. */
  name(): string;
  /** Che cosa ne dice l'host (formato, sola lettura, parti non mostrate), o `null` prima della prima apertura. */
  meta(): PackageMeta | null;
  status(): DxFileStatus;
  /** Perché non si apre; `null` se si apre. */
  error(): unknown;
  /** Riprova ad aprirlo: com'è andata lo dice `subscribe`, questa promessa non rifiuta. */
  retry(): Promise<void>;
  /** Il pacchetto `.docx` del documento com'è adesso, con le modifiche non ancora salvate. */
  bytes(): Promise<Uint8Array>;
  /** Avvisa quando cambiano lo stato del file o ciò che l'host ne dice. */
  subscribe(listener: () => void): Disposer;
}

/** Una scelta ritrovata al suo turno, con gli altri oggetti scelti insieme. */
export interface DxSought {
  readonly selection: DocSelection;
  readonly also?: readonly DocPos[];
}

/** Ciò che è di questo riquadro soltanto. */
export interface PaneState {
  selection(): DocSelection | null;
  /** Gli altri oggetti scelti insieme a quello della selezione, che è il principale. */
  also(): readonly DocPos[];
  /**
   * Sceglie un altro tratto: subito, o al suo posto nella fila se ci sono comandi non finiti. Una funzione
   * riceve la selezione di quel momento; se la torna uguale non cambia niente. Parte da ciò che è scelto,
   * quindi cade con la scelta non ritrovata prima di lei (`seek`).
   */
  setSelection(selection: DocSelection | null | ((now: DocSelection | null) => DocSelection | null), also?: readonly DocPos[]): void;
  /**
   * Sceglie una cosa letta prima (un oggetto cliccato, un risultato, una revisione) che i comandi in fila
   * possono aver spostato: `find` la ritrova al turno, col documento di allora. Con `null` (non c'è più, o
   * non è certo quale sia) la scelta resta com'è, lo si dice, e i comandi già in fila che cambiano il
   * documento non partono, fino alla prossima scelta: chi li ha dati la credeva fatta. Con `undefined` la
   * scelta resta com'è, e basta. `relative`: `find` parte da ciò che è scelto, e cade anche lui se la scelta
   * prima non si è ritrovata. Dà se la scelta si è fatta.
   */
  seek(find: () => Promise<DxSought | null | undefined>, options?: { readonly relative?: boolean }): Promise<boolean>;
  /**
   * Il cursore e i rettangoli dell'ultima risposta del motore per questo
   * riquadro (un comando, `doc.caret()`); `null` dopo `setSelection`, finché
   * qualcuno non li richiede.
   */
  caret(): DocCaretState | null;
  /** Le misure della carta: i px CSS di un punto, dove comincia e quanto è larga e alta ogni pagina, in punti. */
  view(): PaneView;
  /** L'elemento che scorre (`.dx-scroll`). */
  readonly scroller: HTMLElement;
  focused(): boolean;
  /** Avvisa quando cambiano la selezione, il cursore o le misure della carta. */
  subscribe(listener: () => void): Disposer;
}

/** Le misure della carta di un riquadro. */
export interface PaneView {
  readonly u: number;
  readonly tops: readonly number[];
  readonly widths: readonly number[];
  readonly heights: readonly number[];
  /** Le misure intere di ogni pagina: margini, testo, intestazione e piè di pagina. */
  readonly pages?: readonly DocPageSize[];
}

/** Lo stato condiviso delle parti di un riquadro. */
export interface DxStateValue {
  readonly mode: DxMode;
  /** L'aspetto che la shell mostra (`look-*`), o `null` prima che lo dica. */
  readonly look: Look | null;
  readonly readonly: boolean;
  /** Il file non si apre: non c'è niente da cambiare, cercare o ingrandire. */
  readonly broken: boolean;
  /** La sezione aperta della barra. */
  readonly tab: string | null;
  /** Intestazione e piè di pagina in modifica. */
  readonly hf: boolean;
  /** L'attrezzo dell'inchiostro in mano, o `null` per scrivere. */
  readonly tool: string | null;
  /** Riproduci sta riscrivendo i segni (la parte «ink»): il vassoio accende la sua voce. Assente vale falso. */
  readonly inkPlay?: boolean;
  /** Dove sta l'astuccio dell'inchiostro. */
  readonly dock: "basso" | "sinistra" | "destra" | null;
  /** La scala della carta: 1 è il 100%. */
  readonly zoom: number;
  /** Lo zoom che si legge sul pulsante e nel suo riquadro: quello della carta, o in Scrittura quello del testo. */
  readonly zoomShown: number;
  /** L'inchiostro della carta: chiaro sulla carta bianca, scuro sulla carta adattata di notte. */
  readonly ink: "light" | "dark";
  readonly selectedObject: string | null;
  /** Che cosa è l'oggetto scelto (il primo, se sono più d'uno): la sezione «Oggetto» del vassoio ne prende le voci. */
  readonly chosen: DxChosen | null;
}

/** L'oggetto scelto come lo legge il vassoio; lo scrive la parte `objects`. */
export interface DxChosen {
  readonly kind: DocObjectKind;
  readonly wrap: DocWrap;
  /** Un disegno di Fub: si modifica accanto. */
  readonly drawing: boolean;
  /** Quanti oggetti sono scelti. */
  readonly count: number;
}

export interface DxState {
  get(): DxStateValue;
  /** Cambia i campi dati; avvisa soltanto se uno è cambiato davvero. */
  set(patch: Partial<DxStateValue>): void;
  subscribe(listener: (state: DxStateValue, previous: DxStateValue) => void): Disposer;
}

/**
 * L'attrezzo del lazo degli oggetti in `state.tool` (Alt e trascinare, «Scegli più oggetti»): lo prende la
 * parte degli oggetti. Il lazo dell'astuccio è un altro, `"lasso"`, della parte «ink»: prende i segni.
 */
export const DX_LASSO_TOOL = "riquadro";

/** Un gestore del puntatore: `true` se prende l'evento. */
export type PointerHandler = (event: PointerEvent) => boolean;

/** Le priorità del puntatore: l'inchiostro prima degli oggetti, poi la testata, poi il testo. */
export const POINTER_PRIORITY = { ink: 40, objects: 30, header: 20, text: 10 } as const;

export interface PointerRouter {
  /** Rivendica il puntatore con una priorità; a parità, vince chi ha rivendicato prima. */
  claim(priority: number, handler: PointerHandler): Disposer;
  /** Dà l'evento alle parti, dalla priorità più alta: la prima che lo prende lo tiene. */
  dispatch(event: PointerEvent): boolean;
}

/** Uno strato della tastiera: una finestrella, un menu, un modo di lavorare. */
export interface KeyLayer {
  /** Un tasto, Esc escluso: `true` se lo strato lo prende. */
  key?(event: KeyboardEvent): boolean;
  /** Esc: lo strato si chiude. */
  close(): void;
  /**
   * Un posto dove si scrive (una casella, l'intestazione), che vuole solo Esc: non è una cosa aperta sopra il
   * documento, e i tasti e le scorciatoie restano quelli del testo.
   */
  readonly place?: boolean;
}

export interface KeyRouter {
  /** Mette uno strato in cima; il disposer lo toglie senza chiamare `close`. */
  push(layer: KeyLayer): Disposer;
  /** Esc chiude lo strato più alto; gli altri tasti li prova dall'alto. `true` se qualcuno li ha presi. */
  dispatch(event: KeyboardEvent): boolean;
  /** Quante cose sono aperte sopra il documento; i posti dove si scrive (`place`) non contano. */
  depth(): number;
}

/** Gli avvisi fra parti: un elenco chiuso. Un evento nuovo si aggiunge qui, con il suo test. */
export interface DxBusEvents {
  readonly "drawing:new": undefined;
  readonly "drawing:open": { readonly id: string };
  /** Il modulo dell'equazione scelta (Invio o un doppio clic sull'oggetto): lo apre il vassoio. */
  readonly "equation:open": undefined;
  readonly "comment:new": undefined;
  /** Accende o spegne «Registra modifiche»: lo fa il pannello delle revisioni, che chiede prima chi firma (`side/index.ts`). */
  /** `from`: il pulsante che l'ha chiesto, a cui si ancora il modulo del nome. */
  readonly "track:set": { readonly on: boolean; readonly from?: HTMLElement };
  readonly "save-copy": undefined;
  /** La riga «Trova», con `replace` anche quella che sostituisce (`bar/find.ts`). */
  readonly "find:open": { readonly replace: boolean };
  /** Il riquadro dello zoom, sotto il pulsante che lo chiede (`views/zoom.ts`). */
  readonly "zoom:open": { readonly anchor: HTMLElement };
  /** Il testo alternativo dell'oggetto scelto, nel modulo della parte `objects`. */
  readonly "object:alt": undefined;
  /** Invio su un oggetto, visto al turno di chi scrive: si modifica, se si può. */
  readonly "object:open": { readonly object: DocObject };
  /** Toglie gli oggetti scelti (la parte `objects`, come Canc). */
  readonly "object:remove": undefined;
  /** Un gesto degli appunti scelto nel menu del tasto destro (`bar/context-menu.ts`): lo fa `input/clipboard.ts`. */
  readonly "clipboard:run": { readonly op: SurfaceClipboardOp };
  /**
   * Una scelta di testo fatta col mouse è finita: rilasciato, e tornato dal motore anche l'ultimo passo
   * (`input/clicks.ts`). `clicks`: quanti ravvicinati.
   */
  readonly "text:picked": { readonly clicks: number };
  readonly "ink:replay": undefined;
  readonly "ink:shapes": undefined;
  readonly "ink:auto": undefined;
  readonly "ink:hide": undefined;
}
export type DxBusEvent = keyof DxBusEvents;

export const DX_BUS_EVENTS: readonly DxBusEvent[] = [
  "drawing:new",
  "drawing:open",
  "equation:open",
  "comment:new",
  "track:set",
  "save-copy",
  "find:open",
  "zoom:open",
  "object:alt",
  "object:open",
  "object:remove",
  "clipboard:run",
  "text:picked",
  "ink:replay",
  "ink:shapes",
  "ink:auto",
  "ink:hide",
];

type BusArgs<K extends DxBusEvent> = DxBusEvents[K] extends undefined ? [] : [DxBusEvents[K]];

export interface DxBus {
  on<K extends DxBusEvent>(type: K, handler: (payload: DxBusEvents[K]) => void): Disposer;
  emit<K extends DxBusEvent>(type: K, ...payload: BusArgs<K>): void;
}

/** La parte di menu di una parte: la sua priorità e le sue voci per un punto. */
export interface DxMenuPart {
  readonly priority: number;
  menu(at: SurfacePoint | null): SurfaceMenu | null;
}

/** Ciò che una parte dà alla shell. Un solo `actions` e un solo `paperFit` per volta; il resto si somma. */
export interface DxOffer {
  actions(actions: SurfaceEditorActions): Disposer;
  menu(part: DxMenuPart): Disposer;
  status(items: () => readonly SurfaceStatusItem[]): Disposer;
  panel(panel: SurfacePanel): Disposer;
  paperFit(fit: SurfacePaperFit): Disposer;
  /** Come si apre la riga «Trova»: `false` se adesso non c'è niente da cercare. Una sola per volta. */
  find(open: () => boolean): Disposer;
  /** Una zona del giro di F6, al suo posto nell'ordine. */
  zone(el: HTMLElement, order: number): Disposer;
  /** Qualcosa che la shell legge è cambiato: avvisa chi la shell ha iscritto. */
  changed(): void;
}

/** Ciò che le parti chiedono alla shell. */
export interface DxShell {
  requestMode(id: string): void;
  requestLook(look: Look): void;
  showPanel(id: string): void;
}

export interface DxLayers {
  /** Il guscio del riquadro (`.dx`): il vassoio va per primo, sopra il corpo. */
  readonly root: HTMLElement;
  /** Sopra la carta, nella scala delle pagine (`.dx-over`). */
  readonly content: HTMLElement;
  /** Il margine dei segni a lato (`.dx-marks`). */
  readonly marks: HTMLElement;
  /** Il corpo dell'editor, per ciò che sta sopra lo scorrimento (`.dx-body`). */
  readonly chrome: HTMLElement;
  /** Il palco delle pagine (`.dx-stage`): i gesti del puntatore e la sua forma (`data-cur`). */
  readonly stage: HTMLElement;
  /** L'area di testo nascosta che tiene il fuoco: tastiera, IME, dettatura, appunti (`.dx-ime`). */
  readonly ime: HTMLTextAreaElement;
  /** La copia del testo per i lettori di schermo (`.dx-flow`). */
  readonly flow: HTMLElement;
  /** Le fasce sopra il corpo (`.dx-bands`): sola lettura, parti conservate. */
  readonly bands: HTMLElement;
  /** La frase del caricamento (in `.dx-load`). */
  readonly loading: HTMLElement;
}

export interface DxPartContext {
  readonly doc: DocumentHandle;
  readonly file: DxFile;
  readonly pane: PaneState;
  readonly painter: Painter;
  readonly layers: DxLayers;
  readonly state: DxState;
  readonly pointer: PointerRouter;
  readonly keys: KeyRouter;
  readonly bus: DxBus;
  readonly offer: DxOffer;
  readonly shell: DxShell;
  /**
   * Nella scheda di una nota: una colonna sola, senza vassoio, fasce,
   * suggerimenti, pannelli né astuccio. Assente vale falso.
   */
  readonly compact?: boolean;
  /** Esc senza niente da chiudere è di chi ospita il riquadro (la scheda), che ne esce. */
  readonly escapeLeaves?: boolean;
  /** Lo smontaggio. */
  readonly signal: AbortSignal;
}

/** Una parte: monta, e torna come smontarsi. */
export interface DxPart {
  readonly name: string;
  /** Solo in un riquadro intero: nella scheda di una nota non si monta. */
  readonly paneOnly?: boolean;
  mount(ctx: DxPartContext): Disposer;
}

/** Ciò che la superficie legge delle offerte delle parti, per la shell. */
export interface DxOffers {
  actions(): SurfaceEditorActions | null;
  menu(at: SurfacePoint | null): SurfaceMenu | null;
  status(): readonly SurfaceStatusItem[];
  panels(): readonly SurfacePanel[];
  paperFit(): SurfacePaperFit | null;
  /** Apre la riga «Trova»; `false` se nessuna parte la apre. */
  find(): boolean;
  zones(): readonly HTMLElement[];
  subscribe(listener: () => void): Disposer;
}

/** Le voci al più nel menu di un posto, e i gruppi (`editor-menu.ts`). */
export const MENU_MAX_ITEMS = 9;
export const MENU_MAX_GROUPS = 4;

export interface PartContextDeps {
  readonly doc: DocumentHandle;
  readonly file: DxFile;
  readonly pane: PaneState;
  readonly painter: Painter;
  readonly layers: DxLayers;
  readonly shell: DxShell;
  readonly initial: DxStateValue;
  readonly compact?: boolean;
  readonly escapeLeaves?: boolean;
  /** Un errore di programma detto in sviluppo; in produzione si avvisa e si va avanti. */
  readonly dev?: boolean;
}

export interface PartContextHandle {
  readonly context: DxPartContext;
  readonly offers: DxOffers;
  /** Monta le parti: una che lancia non ferma le altre; dà gli errori. */
  mountParts(parts: readonly DxPart[]): readonly { readonly part: string; readonly error: unknown }[];
  /** Smonta le parti (ogni disposer una volta sola) e chiude ciò che hanno lasciato aperto. */
  close(): void;
}

/** Un insieme di cose con un disposer che le toglie una volta sola. */
function registry<T>(signal: AbortSignal, onChange?: () => void): { add(item: T): Disposer; items(): T[] } {
  const items = new Set<{ readonly item: T }>();
  // Chiuso il contesto non resta niente, anche di chi non ha smontato.
  signal.addEventListener("abort", () => items.clear(), { once: true });
  return {
    add(item) {
      if (signal.aborted) return () => {};
      const entry = { item };
      items.add(entry);
      onChange?.();
      return () => {
        if (items.delete(entry)) onChange?.();
      };
    },
    items: () => [...items].map((entry) => entry.item),
  };
}

function groupsOf(entries: readonly SurfaceMenuEntry[] | undefined): SurfaceMenuEntry[][] {
  const groups: SurfaceMenuEntry[][] = [];
  let current: SurfaceMenuEntry[] = [];
  for (const entry of entries ?? []) {
    if (entry === MENU_RULE) {
      if (current.length > 0) groups.push(current);
      current = [];
    } else current.push(entry);
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

/**
 * Il menu composto dalle parti, dalla priorità più alta: il bersaglio della
 * prima che risponde, le voci di ognuna una dopo l'altra. Il primo livello
 * resta nei tetti (nove voci, quattro gruppi): i gruppi che non ci stanno
 * non si perdono, si trovano scrivendo (`searchable`). La mini-barra resta
 * spenta: è quella della barra (T27).
 */
export function composeMenu(parts: readonly DxMenuPart[], at: SurfacePoint | null): SurfaceMenu | null {
  const answers = [...parts]
    .map((part, index) => ({ part, index }))
    .sort((a, b) => b.part.priority - a.part.priority || a.index - b.index)
    .map(({ part }) => part.menu(at))
    .filter((menu): menu is SurfaceMenu => menu !== null);
  const first = answers[0];
  if (!first) return null;
  const groups = answers.flatMap((menu) => groupsOf(menu.context));
  const overflow: SurfaceMenuEntry[] = [];
  const count = (): number => groups.reduce((sum, group) => sum + group.length, 0);
  while (groups.length > MENU_MAX_GROUPS || count() > MENU_MAX_ITEMS) overflow.unshift(...groups.pop()!);
  const context = groups.flatMap((group, index) => (index === 0 ? group : [MENU_RULE, ...group]));
  const join = (pick: (menu: SurfaceMenu) => readonly SurfaceMenuEntry[] | undefined): SurfaceMenuEntry[] | undefined => {
    const all = answers.flatMap((menu) => pick(menu) ?? []);
    return all.length > 0 ? all : undefined;
  };
  const searchable = [...(join((menu) => menu.searchable) ?? []), ...overflow];
  const menu: SurfaceMenu = {
    target: first.target,
    ...(answers.find((each) => each.at)?.at ? { at: answers.find((each) => each.at)!.at } : {}),
    ...(context.length > 0 ? { context } : {}),
    ...(answers.find((each) => each.clipboard) ? { clipboard: answers.find((each) => each.clipboard)!.clipboard } : {}),
    ...(join((each) => each.format) ? { format: join((each) => each.format) } : {}),
    ...(join((each) => each.transform) ? { transform: join((each) => each.transform) } : {}),
    ...(join((each) => each.edit) ? { edit: join((each) => each.edit) } : {}),
    ...(join((each) => each.insert) ? { insert: join((each) => each.insert) } : {}),
    ...(answers.some((each) => each.commands) ? { commands: true } : {}),
    ...(answers.find((each) => each.note) ? { note: answers.find((each) => each.note)!.note } : {}),
    ...(join((each) => each.tail) ? { tail: join((each) => each.tail) } : {}),
    ...(searchable.length > 0 ? { searchable } : {}),
    miniBar: false,
  };
  return menu;
}

function createState(initial: DxStateValue, signal: AbortSignal): DxState {
  let value = initial;
  const listeners = registry<(state: DxStateValue, previous: DxStateValue) => void>(signal);
  return {
    get: () => value,
    set(patch) {
      const keys = Object.keys(patch) as (keyof DxStateValue)[];
      if (!keys.some((key) => patch[key] !== undefined && !Object.is(patch[key], value[key]))) return;
      const previous = value;
      value = { ...value, ...Object.fromEntries(keys.filter((key) => patch[key] !== undefined).map((key) => [key, patch[key]])) };
      for (const listener of listeners.items()) listener(value, previous);
    },
    subscribe: (listener) => listeners.add(listener),
  };
}

function createPointer(signal: AbortSignal): PointerRouter {
  let order = 0;
  const claims = registry<{ readonly priority: number; readonly order: number; readonly handler: PointerHandler }>(signal);
  return {
    claim: (priority, handler) => claims.add({ priority, order: order++, handler }),
    dispatch(event) {
      const sorted = claims.items().sort((a, b) => b.priority - a.priority || a.order - b.order);
      return sorted.some((claim) => claim.handler(event));
    },
  };
}

function createKeys(signal: AbortSignal): KeyRouter {
  const stack: { readonly layer: KeyLayer }[] = [];
  const remove = (entry: { readonly layer: KeyLayer }): boolean => {
    const at = stack.indexOf(entry);
    if (at < 0) return false;
    stack.splice(at, 1);
    return true;
  };
  signal.addEventListener("abort", () => {
    stack.length = 0;
  }, { once: true });
  return {
    push(layer) {
      if (signal.aborted) return () => {};
      const entry = { layer };
      stack.push(entry);
      return () => {
        remove(entry);
      };
    },
    dispatch(event) {
      if (event.key === "Escape") {
        const top = stack[stack.length - 1];
        if (!top) return false;
        remove(top);
        top.layer.close();
        return true;
      }
      for (let i = stack.length - 1; i >= 0; i--) if (stack[i]!.layer.key?.(event) === true) return true;
      return false;
    },
    depth: () => stack.filter(({ layer }) => !layer.place).length,
  };
}

function createBus(signal: AbortSignal, refuse: (message: string) => void): DxBus {
  const handlers = new Map<DxBusEvent, ReturnType<typeof registry<(payload: unknown) => void>>>();
  const known = (type: string): type is DxBusEvent => (DX_BUS_EVENTS as readonly string[]).includes(type);
  return {
    on(type, handler) {
      if (!known(type)) {
        refuse(`documenti: evento del bus sconosciuto «${type}»`);
        return () => {};
      }
      let list = handlers.get(type);
      if (!list) handlers.set(type, (list = registry(signal)));
      return list.add(handler as (payload: unknown) => void);
    },
    emit(type, ...payload) {
      if (!known(type)) {
        refuse(`documenti: evento del bus sconosciuto «${type}»`);
        return;
      }
      if (signal.aborted) return;
      for (const handler of handlers.get(type)?.items() ?? []) handler(payload[0]);
    },
  };
}

export function createPartContext(deps: PartContextDeps): PartContextHandle {
  const life = new AbortController();
  const signal = life.signal;
  const dev = deps.dev ?? import.meta.env.DEV;
  const refuse = (message: string): void => {
    if (dev) throw new Error(message);
    console.warn(message);
  };
  const shellListeners = registry<() => void>(signal);
  const changed = (): void => {
    if (signal.aborted) return;
    for (const listener of shellListeners.items()) listener();
  };
  const menus = registry<DxMenuPart>(signal, changed);
  const statuses = registry<() => readonly SurfaceStatusItem[]>(signal, changed);
  const panels = registry<SurfacePanel>(signal, changed);
  const zones = registry<{ readonly el: HTMLElement; readonly order: number }>(signal, changed);
  /** Un'offerta che c'è una volta sola: la seconda, finché c'è la prima, è un errore. */
  const single = <T>(name: string): { set(value: T): Disposer; get(): T | null } => {
    let current: { readonly value: T } | null = null;
    signal.addEventListener("abort", () => {
      current = null;
    }, { once: true });
    return {
      set(value) {
        if (signal.aborted) return () => {};
        if (current) {
          refuse(`documenti: una seconda offerta «${name}» mentre c'è la prima`);
          return () => {};
        }
        const entry = { value };
        current = entry;
        changed();
        return () => {
          if (current !== entry) return;
          current = null;
          changed();
        };
      },
      get: () => current?.value ?? null,
    };
  };
  const actions = single<SurfaceEditorActions>("actions");
  const paperFit = single<SurfacePaperFit>("paperFit");
  const find = single<() => boolean>("find");
  const context: DxPartContext = {
    doc: deps.doc,
    file: deps.file,
    pane: deps.pane,
    painter: deps.painter,
    layers: deps.layers,
    state: createState(deps.initial, signal),
    pointer: createPointer(signal),
    keys: createKeys(signal),
    bus: createBus(signal, refuse),
    offer: {
      actions: (value) => actions.set(value),
      menu: (part) => menus.add(part),
      status: (items) => statuses.add(items),
      panel: (panel) => panels.add(panel),
      paperFit: (fit) => paperFit.set(fit),
      find: (open) => find.set(open),
      zone: (el, order) => zones.add({ el, order }),
      changed,
    },
    shell: deps.shell,
    ...(deps.compact ? { compact: true } : {}),
    ...(deps.escapeLeaves ? { escapeLeaves: true } : {}),
    signal,
  };
  const offers: DxOffers = {
    actions: () => actions.get(),
    menu: (at) => composeMenu(menus.items(), at),
    status: () => statuses.items().flatMap((items) => items()),
    panels: () => panels.items(),
    paperFit: () => paperFit.get(),
    find: () => find.get()?.() ?? false,
    zones: () => zones.items().map((zone, index) => ({ ...zone, index })).sort((a, b) => a.order - b.order || a.index - b.index).map((zone) => zone.el),
    subscribe: (listener) => shellListeners.add(listener),
  };
  const mounted: { readonly part: string; dispose: Disposer | null }[] = [];
  return {
    context,
    offers,
    mountParts(parts) {
      const errors: { readonly part: string; readonly error: unknown }[] = [];
      for (const part of parts) {
        if (part.paneOnly && deps.compact) continue;
        try {
          mounted.push({ part: part.name, dispose: part.mount(context) });
        } catch (error) {
          errors.push({ part: part.name, error });
        }
      }
      return errors;
    },
    close() {
      if (signal.aborted) return;
      for (const entry of mounted.splice(0).reverse()) {
        const dispose = entry.dispose;
        entry.dispose = null;
        try {
          dispose?.();
        } catch (error) {
          console.error(`documenti: la parte «${entry.part}» non si è smontata`, error);
        }
      }
      life.abort();
    },
  };
}
