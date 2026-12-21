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
import type { PackageEngine } from "../../../state/document-session-package";
import { createFontBroker, type FontBroker, type FontBrokerDeps } from "../fonts/broker";
import type { SystemFonts } from "../fonts/system";
import { createDocImages, type DocImages } from "../paint/images";
import type { Rendition } from "../paint/rendition";
import { createDocWorkerClient, type DocCommandExtra, type DocCommandOutcome, type DocWorkerClient } from "./client";
import type { DocDrawing, DocSelection, DocWorkerPort } from "./protocol";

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

/** Un riquadro che mostra il documento, e se è in Lettura. */
export interface DocViewer {
  reading(on: boolean): void;
  close(): void;
}

export class DocEngine implements PackageEngine {
  readonly client: DocWorkerClient;
  readonly broker: FontBroker;
  readonly images: DocImages;
  readonly #now: () => Date;
  readonly #listeners = new Set<() => void>();
  /** I riquadri che mostrano il documento: `true` chi è in Lettura. */
  readonly #viewers = new Map<symbol, boolean>();
  readonly #relaid = new Set<(outcome: DocCommandOutcome) => void>();
  /** Se l'impaginazione del motore è senza i segni di revisione. */
  #clean = false;
  #dressing: Promise<void> = Promise.resolve();
  #docId: number | null = null;
  #pageCount = 0;
  /** La revisione del motore all'apertura, e quella dell'ultimo comando. */
  #openedAt = 0;
  #revision = 0;
  #opening = 0;
  #disposed = false;

  constructor(deps: DocEngineDeps) {
    this.#now = deps.now ?? (() => new Date());
    this.client = createDocWorkerClient(deps.port, {
      onCrash: (crash) => {
        console.warn(`documenti: il motore è caduto (${crash.reason}): ${crash.message}`);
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

  /** Il documento aperto nel worker, `null` prima dell'apertura o dopo un guasto. */
  get docId(): number | null {
    return this.#docId;
  }

  get pageCount(): number {
    return this.#pageCount;
  }

  /** Qualcosa da annullare: un comando ha cambiato il documento da quando è aperto. */
  get edited(): boolean {
    return this.#revision > this.#openedAt;
  }

  async open(bytes: Uint8Array, meta: PackageMeta): Promise<void> {
    const mine = ++this.#opening;
    const previous = this.#docId;
    this.#docId = null;
    if (previous !== null) void this.client.close(previous).catch(() => {});
    const now = this.#now();
    const opened = await this.client.open(bytes, {
      nowMs: now.getTime(),
      offsetSecs: -now.getTimezoneOffset() * 60,
      ...(meta.lang ? { lang: meta.lang } : {}),
    });
    // I caratteri che il documento chiede: se ne è arrivato qualcuno, il
    // motore ha già rifatto l'impaginazione una volta.
    const relaid = await this.broker.fill(opened.docId);
    if (mine !== this.#opening || this.#disposed) {
      void this.client.close(opened.docId).catch(() => {});
      throw new Error("documenti: un'apertura più nuova ha preso il posto di questa");
    }
    this.#docId = opened.docId;
    this.#pageCount = relaid?.pageCount ?? opened.pageCount;
    this.#openedAt = this.#revision = relaid?.revision ?? 0;
    // Un documento appena aperto ha i segni: in Lettura si tolgono prima che
    // i riquadri ne chiedano le misure.
    this.#clean = false;
    await this.#dressRevisions();
  }

  /**
   * Un riquadro che mostra il documento. I segni di revisione sono
   * dell'impaginazione, una per tutti i riquadri: spariscono quando sono tutti
   * in Lettura. Accanto a uno in cui si scrive restano, perché lì una
   * cancellatura nascosta starebbe sotto il cursore senza vedersi.
   */
  viewer(): DocViewer {
    const me = Symbol("riquadro");
    this.#viewers.set(me, false);
    // Il modo arriva subito dopo la superficie: si decide quando c'è.
    const decide = (): void => {
      this.#dressing = Promise.resolve().then(() => this.#dressRevisions());
    };
    decide();
    return {
      reading: (on) => {
        if (!this.#viewers.has(me) || this.#viewers.get(me) === on) return;
        this.#viewers.set(me, on);
        decide();
      },
      close: () => {
        if (this.#viewers.delete(me)) decide();
      },
    };
  }

  /** I segni sono come li vogliono i riquadri: da qui le pagine si possono misurare. */
  dressed(): Promise<void> {
    return this.#dressing;
  }

  /** L'impaginazione è cambiata senza che il documento cambi: le pagine da rileggere. */
  onRelaid(listener: (outcome: DocCommandOutcome) => void): () => void {
    this.#relaid.add(listener);
    return () => this.#relaid.delete(listener);
  }

  async #dressRevisions(): Promise<void> {
    const docId = this.#docId;
    // Senza riquadri il documento si sta chiudendo: resta com'è.
    if (docId === null || this.#disposed || this.#viewers.size === 0) return;
    const clean = [...this.#viewers.values()].every(Boolean);
    if (clean === this.#clean) return;
    this.#clean = clean;
    try {
      const { outcome } = await this.cmd(null, "review.markup", { value: clean ? "noMarkup" : "allMarkup" });
      if (docId !== this.#docId) return;
      for (const listener of [...this.#relaid]) listener(outcome);
    } catch (error) {
      if (docId !== this.#docId || this.#disposed) return;
      this.#clean = !clean;
      console.warn("documenti: i segni di revisione non sono cambiati", error);
    }
  }

  serialize(): Promise<{ readonly bytes: Uint8Array; readonly elapsedMs: number }> {
    return this.client.serialize(this.#require());
  }

  /**
   * Un comando con la selezione del riquadro che lo manda. `changed`: il
   * comando ha cambiato il documento. Le risposte arrivano nell'ordine delle
   * domande (una coda per documento nel client), e la revisione si confronta
   * con quella dell'ultimo comando di qualunque riquadro.
   */
  async cmd(selection: DocSelection | null, command: string, params?: unknown, extra?: DocCommandExtra): Promise<DocChange> {
    const docId = this.#require();
    return this.#settle(docId, this.client.cmd(docId, selection, command, params, extra));
  }

  /** Un disegno di Fub messo alla selezione o cambiato, come un comando. */
  async setDrawing(selection: DocSelection | null, drawing: DocDrawing): Promise<DocChange> {
    const docId = this.#require();
    return this.#settle(docId, this.client.setDrawing(docId, selection, drawing));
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
    if (this.#docId === null) throw new Error("documenti: il documento non è aperto nel motore");
    return this.#docId;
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
