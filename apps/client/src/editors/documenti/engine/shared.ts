// Il motore di un documento, uno per documento e condiviso dai riquadri che
// lo mostrano (piano dell'editor Word, T21b; ADR 0252, 0255): il worker, il
// documento aperto dentro di lui, i caratteri e le immagini. Un guasto del
// WebAssembly ferma questo documento e nessun altro.
//
// La sessione del pacchetto (`state/document-session-package.ts`) lo apre, lo
// serializza per salvare e lo chiude; i riquadri ci mandano i comandi, ognuno
// con la sua selezione, e chiedono pagine, misure e punti. Una sola storia
// dell'annulla, quella del motore, per tutti i riquadri.
import type { PackageMeta } from "../../../host/contract-documents";
import type { PackageEngine, PackageReopened } from "../../../state/document-session-package";
import { createFontBroker, type FontBroker, type FontBrokerDeps } from "../fonts/broker";
import type { SystemFonts } from "../fonts/system";
import { createDocImages, type DocImages } from "../paint/images";
import type { Rendition } from "../paint/rendition";
import { createDocWorkerClient, type DocCommandExtra, type DocCommandOutcome, type DocWorkerClient } from "./client";
import type { DocDrawing, DocSelection, DocWorkerPort } from "./protocol";
import { sameEnds, TypedLog, unplaced, type TypedCommand, type TypedSince } from "./typed";

export interface DocEngineDeps {
  /** Il worker del motore (`load.ts`). */
  readonly port: () => DocWorkerPort;
  /** Il worker è caduto: la sessione riapre il documento. */
  readonly crashed: () => void;
  readonly system?: SystemFonts;
  /** Per le prove: i gemelli metrici e il registro delle facce. */
  readonly fonts?: Pick<FontBrokerDeps, "twins" | "registry">;
  readonly rendition?: Rendition;
  readonly now?: () => Date;
}

/** La risposta di un comando, e se ha cambiato il documento. */
export interface DocChange {
  readonly outcome: DocCommandOutcome;
  readonly changed: boolean;
}

/** Un riquadro che mostra il documento: se è in Lettura, e in Scrittura con quale colonna. */
export interface DocViewer {
  reading(on: boolean): void;
  /** In Scrittura la colonna di testo più larga che il riquadro concede, in punti; `null` negli altri modi. */
  writing(column: number | null): void;
  close(): void;
}

/** Come un riquadro mostra il documento. */
interface ViewerState {
  reading: boolean;
  writing: number | null;
}

const notOpen = (): Error => new Error("documenti: il documento non è aperto nel motore");

export class DocEngine implements PackageEngine {
  readonly client: DocWorkerClient;
  readonly broker: FontBroker;
  readonly images: DocImages;
  readonly #now: () => Date;
  readonly #listeners = new Set<() => void>();
  /** I riquadri che mostrano il documento, e come. */
  readonly #viewers = new Map<symbol, ViewerState>();
  readonly #relaid = new Set<(outcome: DocCommandOutcome) => void>();
  /** Se l'impaginazione del motore è senza i segni di revisione. */
  #clean = false;
  /** La colonna della vista Web del motore (Scrittura), `null` nella vista impaginata. */
  #web: number | null = null;
  #dressing: Promise<void> = Promise.resolve();
  /** Un giro di `#dress` è già in fila: leggerà lo stato di quando parte. */
  #dressQueued = false;
  #docId: number | null = null;
  #pageCount = 0;
  /** La revisione del motore all'apertura, e quella dell'ultimo comando. */
  #openedAt = 0;
  #revision = 0;
  #opening = 0;
  /** Il documento è aperto ma la vista non è ancora quella dei riquadri: per loro non c'è ancora (`#open`). */
  #settling = false;
  /** Quante volte il worker è caduto: chi apre confronta, perché non ogni richiesta fallita gli arriva. */
  #crashes = 0;
  #disposed = false;
  /** La battitura dopo l'ultima copia, e quella che il motore caduto aveva. */
  readonly #typed = new TypedLog();
  #fallen: TypedSince | null = null;
  /** Il nome di chi firma: è del motore e non del file, e un motore nuovo non l'ha. */
  #author: unknown = undefined;

  constructor(deps: DocEngineDeps) {
    this.#now = deps.now ?? (() => new Date());
    this.client = createDocWorkerClient(deps.port, {
      onCrash: (crash) => {
        console.warn(`documenti: il motore è caduto (${crash.reason}): ${crash.message}`);
        this.#crashes += 1;
        if (this.#docId !== null) this.#fallen = this.#typed.since();
        this.#docId = null;
        if (!this.#disposed) deps.crashed();
      },
    });
    this.images = createDocImages({
      bytes: (key) => (this.#docId === null ? Promise.resolve(null) : this.client.media(this.#docId, key)),
      onReady: () => this.#tell(),
      ...(deps.rendition ? { rendition: deps.rendition } : {}),
    });
    this.broker = createFontBroker({
      client: this.client,
      onFaces: () => this.#tell(),
      ...(deps.system ? { system: deps.system } : {}),
      ...deps.fonts,
    });
  }

  /** Il documento pronto per i riquadri, `null` finché si apre o dopo un guasto. */
  get docId(): number | null {
    return this.#settling ? null : this.#docId;
  }

  get pageCount(): number {
    return this.#pageCount;
  }

  /** Qualcosa da annullare: un comando ha cambiato il documento da quando è aperto. */
  get edited(): boolean {
    return this.#revision > this.#openedAt;
  }

  /** Il numero dell'ultima copia: i byte da cui il documento si è aperto, o l'ultima serializzazione. */
  get copy(): number {
    return this.#typed.copy;
  }

  async open(bytes: Uint8Array, meta: PackageMeta): Promise<void> {
    await this.#open(bytes, meta, []);
  }

  /**
   * Dopo un guasto riapre `bytes`, che sono la copia numero `copy`, e ci ridà la
   * battitura che il motore caduto aveva già eseguito dopo quella copia. Il
   * comando rimasto senza risposta no: può essere lui ad averlo fatto cadere. Se
   * qualcosa non torna uguale, o il motore cade di nuovo, si riapre la copia e
   * basta: una volta sola, mai del testo in un posto diverso.
   */
  async reopen(bytes: Uint8Array, meta: PackageMeta, copy: number): Promise<PackageReopened> {
    const fallen = this.#fallen;
    this.#fallen = null;
    const since = fallen?.copy === copy ? fallen : null;
    if (since && since.commands.length > 0) {
      const turn = this.#opening + 1;
      try {
        await this.#open(bytes, meta, since.commands);
        return { changed: true, whole: since.whole };
      } catch (error) {
        if (turn !== this.#opening || this.#disposed) throw error;
        this.#fallen = null;
        console.warn("documenti: la battitura dopo l'ultima copia non si è potuta ridare", error);
      }
    }
    await this.#open(bytes, meta, []);
    return { changed: false, whole: since !== null && since.whole && since.commands.length === 0 };
  }

  /** Ridà `commands` al documento appena aperto; ognuno deve lasciare la selezione che aveva lasciato. */
  async #redo(docId: number, commands: readonly TypedCommand[]): Promise<DocCommandOutcome | null> {
    if (commands.length > 0 && this.#author !== undefined) {
      await this.client.cmd(docId, null, "file.setAuthor", this.#author).catch(() => {});
    }
    let last: DocCommandOutcome | null = null;
    for (const { selection, command, params, extra, after } of commands) {
      const outcome = await this.client.cmd(docId, selection, command, params, extra);
      if (!sameEnds(outcome.selection, after)) throw new Error(`documenti: ${command} non ha lasciato il cursore dov'era`);
      last = outcome;
    }
    return last;
  }

  async #open(bytes: Uint8Array, meta: PackageMeta, redo: readonly TypedCommand[]): Promise<void> {
    const mine = ++this.#opening;
    const previous = this.#docId;
    this.#docId = null;
    if (previous !== null) void this.client.close(previous).catch(() => {});
    const crashes = this.#crashes;
    const now = this.#now();
    const opened = await this.client.open(bytes, {
      nowMs: now.getTime(),
      offsetSecs: -now.getTimezoneOffset() * 60,
      ...(meta.lang ? { lang: meta.lang } : {}),
    });
    // I caratteri che il documento chiede: se ne è arrivato qualcuno, il
    // motore ha già rifatto l'impaginazione una volta.
    const relaid = await this.broker.fill(opened.docId);
    // Prima che il documento sia di qualcuno: un tasto nuovo aspetta che la
    // battitura di prima sia al suo posto.
    let redone: DocCommandOutcome | null;
    try {
      redone = await this.#redo(opened.docId, redo);
    } catch (error) {
      void this.client.close(opened.docId).catch(() => {});
      throw error;
    }
    if (mine !== this.#opening || this.#disposed) {
      void this.client.close(opened.docId).catch(() => {});
      throw new Error("documenti: un'apertura più nuova ha preso il posto di questa");
    }
    // La ricerca dei caratteri va avanti anche se uno non si carica, e così non
    // dice nemmeno che il worker è caduto: quel documento non c'è più.
    if (crashes !== this.#crashes) throw new Error("documenti: il motore si è fermato mentre apriva");
    this.#docId = opened.docId;
    this.#pageCount = redone?.pageCount ?? relaid?.pageCount ?? opened.pageCount;
    this.#openedAt = relaid?.revision ?? 0;
    this.#revision = redone?.revision ?? this.#openedAt;
    this.#typed.opened(redone !== null);
    // Un documento appena aperto ha i segni ed è impaginato: in Lettura i
    // segni si tolgono, in Scrittura si passa alla vista Web, prima che i
    // riquadri ne chiedano le misure. Finché non è fatto un tasto rifiuta come
    // durante l'apertura: il riquadro ha ancora la selezione di prima, e saprà
    // da dove ripartire solo quando la sessione dice che il documento è suo.
    this.#clean = false;
    this.#web = null;
    this.#settling = true;
    try {
      await this.#dress();
    } finally {
      if (mine === this.#opening) this.#settling = false;
    }
    // `#dress` non si lamenta: chi apre deve sapere che il motore è caduto lì.
    if (this.#docId !== opened.docId) throw new Error("documenti: il motore si è fermato mentre preparava la vista");
    this.images.renew();
  }

  /**
   * Un riquadro che mostra il documento. I segni di revisione e la vista sono
   * dell'impaginazione, una per tutti i riquadri. I segni spariscono quando
   * sono tutti in Lettura: accanto a uno in cui si scrive restano, perché lì
   * una cancellatura nascosta starebbe sotto il cursore senza vedersi. La
   * vista Web (Scrittura, la colonna sul riquadro) quando sono tutti in
   * Scrittura, con la colonna del più stretto; accanto a una pagina stampata
   * resta l'impaginazione, e in Scrittura la carta si stringe (`writingZoom`).
   */
  viewer(): DocViewer {
    const me = Symbol("riquadro");
    this.#viewers.set(me, { reading: false, writing: null });
    // Il modo arriva subito dopo la superficie: si decide quando c'è.
    const decide = (): void => {
      if (this.#dressQueued) return;
      this.#dressQueued = true;
      this.#dressing = this.#dressing.then(() => {
        this.#dressQueued = false;
        return this.#dress();
      });
    };
    decide();
    const change = (patch: Partial<ViewerState>): void => {
      const now = this.#viewers.get(me);
      if (!now) return;
      const next = { ...now, ...patch };
      if (next.reading === now.reading && next.writing === now.writing) return;
      this.#viewers.set(me, next);
      decide();
    };
    return {
      reading: (on) => change({ reading: on }),
      writing: (column) => change({ writing: column !== null && Number.isFinite(column) && column > 0 ? Math.round(column) : null }),
      close: () => {
        if (this.#viewers.delete(me)) decide();
      },
    };
  }

  /** I segni e la vista sono come li vogliono i riquadri: da qui le pagine si possono misurare. */
  dressed(): Promise<void> {
    return this.#dressing;
  }

  /** L'impaginazione è cambiata senza che il documento cambi: le pagine da rileggere. */
  onRelaid(listener: (outcome: DocCommandOutcome) => void): () => void {
    this.#relaid.add(listener);
    return () => this.#relaid.delete(listener);
  }

  /** Mentre si apre no: i riquadri rileggono tutto quando il documento è loro. */
  #tellRelaid(outcome: DocCommandOutcome): void {
    if (this.#settling) return;
    for (const listener of [...this.#relaid]) listener(outcome);
  }

  /** I segni di revisione, poi la vista, come li vogliono i riquadri ora. */
  async #dress(): Promise<void> {
    await this.#dressRevisions();
    await this.#dressView();
  }

  async #dressRevisions(): Promise<void> {
    const docId = this.#docId;
    // Senza riquadri il documento si sta chiudendo: resta com'è.
    if (docId === null || this.#disposed || this.#viewers.size === 0) return;
    const clean = [...this.#viewers.values()].every((v) => v.reading);
    if (clean === this.#clean) return;
    this.#clean = clean;
    try {
      const { outcome } = await this.cmd(null, "review.markup", { value: clean ? "noMarkup" : "allMarkup" });
      if (docId !== this.#docId) return;
      this.#tellRelaid(outcome);
    } catch (error) {
      if (docId !== this.#docId || this.#disposed) return;
      this.#clean = !clean;
      console.warn("documenti: i segni di revisione non sono cambiati", error);
    }
  }

  async #dressView(): Promise<void> {
    const docId = this.#docId;
    if (docId === null || this.#disposed || this.#viewers.size === 0) return;
    const columns = [...this.#viewers.values()].map((v) => v.writing);
    const web = columns.every((c) => c !== null) ? Math.min(...(columns as number[])) : null;
    if (web === this.#web) return;
    const was = this.#web;
    this.#web = web;
    try {
      const { outcome } = web === null
        ? await this.cmd(null, "view.printLayout")
        : await this.cmd(null, "view.webLayout", { width: web });
      if (docId !== this.#docId) return;
      this.#tellRelaid(outcome);
    } catch (error) {
      if (docId !== this.#docId || this.#disposed) return;
      this.#web = was;
      console.warn("documenti: la vista del documento non è cambiata", error);
    }
  }

  /** I byte da scrivere, e il loro numero di copia: da qui si conta la battitura da ridare dopo un guasto. */
  async serialize(): Promise<{ readonly bytes: Uint8Array; readonly elapsedMs: number; readonly copy: number }> {
    const docId = this.#require();
    const out = await this.client.serialize(docId);
    if (docId !== this.#docId) throw new Error("documenti: il documento si è riaperto intanto");
    return { ...out, copy: this.#typed.copied() };
  }

  /**
   * Un comando con la selezione del riquadro che lo manda. `changed`: il
   * comando ha cambiato il documento. Le risposte arrivano nell'ordine delle
   * domande (una coda per documento nel client), e la revisione si confronta
   * con quella dell'ultimo comando di qualunque riquadro. Senza `pane` è il
   * motore che se lo manda da sé, anche mentre prepara la vista.
   */
  async cmd(selection: DocSelection | null, command: string, params?: unknown, extra?: DocCommandExtra): Promise<DocChange> {
    const docId = extra?.pane === undefined ? this.#docId : this.docId;
    if (docId === null) throw notOpen();
    const change = await this.#settle(docId, this.client.cmd(docId, selection, command, params, extra));
    if (docId === this.#docId) {
      if (command === "file.setAuthor") this.#author = params;
      // Ridato dopo un guasto, parte da dove era partito: i nomi dei posti sono del motore di prima.
      const from = selection && unplaced(change.outcome.from ?? selection);
      this.#typed.ran(from, command, params, extra, change.outcome.selection, change.changed);
    }
    return change;
  }

  /** Un disegno di Fub messo alla selezione o cambiato, come un comando. */
  async setDrawing(selection: DocSelection | null, drawing: DocDrawing): Promise<DocChange> {
    const docId = this.#require();
    const change = await this.#settle(docId, this.client.setDrawing(docId, selection, drawing));
    this.#typed.stop();
    return change;
  }

  async #settle(docId: number, reply: Promise<DocCommandOutcome>): Promise<DocChange> {
    const outcome = await reply;
    if (docId !== this.#docId) return { outcome, changed: false };
    const changed = outcome.revision > this.#revision;
    this.#pageCount = outcome.pageCount;
    if (changed) this.#revision = outcome.revision;
    return { outcome, changed };
  }

  /** Caratteri o immagini nuovi: i riquadri ridipingono. */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #tell(): void {
    for (const listener of [...this.#listeners]) listener();
  }

  #require(): number {
    const docId = this.docId;
    if (docId === null) throw notOpen();
    return docId;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#listeners.clear();
    this.#relaid.clear();
    this.#viewers.clear();
    if (this.#docId !== null) void this.client.close(this.#docId).catch(() => {});
    this.#docId = null;
    this.client.dispose();
    this.broker.dispose();
    this.images.dispose();
  }
}
