// Il protocollo tipato fra la finestra e il worker del motore dei documenti
// (piano dell'editor Word, T17). Le forme sono quelle del ponte
// (`crates/fub-docx-wasm/src/api.rs`), tradotte da `worker-core.ts`: chi sta
// nella finestra non vede mai il JSON del modulo.

import type { PageDisplay } from "./display";

/** Le opzioni di un'apertura: l'ora e il fuso dell'host, la lingua e chi scrive. */
export interface DocOpenOptions {
  /** I millisecondi dall'epoca: il motore nel browser non ha un orologio suo. */
  readonly nowMs?: number;
  /** Lo scarto del fuso dall'UTC, in secondi. */
  readonly offsetSecs?: number;
  /** La lingua di scrittura, BCP 47. */
  readonly lang?: string;
  /** Chi scrive, per le revisioni e i commenti. */
  readonly author?: string;
  readonly initials?: string;
}

/** La storia di una posizione: il corpo o una parte (intestazione, nota…). */
export type DocStory = "body" | { readonly part: number };

/** Una posizione del motore: la storia, il cammino nell'albero e lo scarto. */
export interface DocPos {
  readonly story: DocStory;
  readonly path: readonly number[];
  readonly off: number;
}

export interface DocSelection {
  readonly anchor: DocPos;
  readonly focus: DocPos;
  /**
   * Il nome delle celle scelte per intero, dato dal motore: si tiene con la
   * selezione e si rimanda com'è. Senza, gli stessi estremi sono testo.
   */
  readonly cells?: string;
  /**
   * Il nome della casella, della nota o dell'intestazione del cursore, dato dal motore: si tiene e si rimanda
   * com'è. Il numero (`DocStory`) può passare a un'altra; il nome no.
   */
  readonly storyName?: string;
  /**
   * Il nome di questo posto nel testo, dato dal motore: si tiene e si rimanda com'è. Se un altro riquadro
   * ha scritto prima di lui, il motore lo ritrova dove il testo l'ha portato. Vale solo con questi estremi.
   */
  readonly place?: string;
}

/** Il cursore nella pagina, in punti. */
export interface DocCaret {
  readonly page: number;
  readonly x: number;
  readonly top: number;
  readonly height: number;
  readonly width: number;
}

/** L'intestazione o il piè di pagina di una pagina. */
export interface DocPageBand {
  /** La parte che la pagina mostra, o `null` se non ne ha. */
  readonly story: number | null;
  /** Da dove a dove arriva, in punti dalla cima della pagina; senza, il posto di una riga. */
  readonly y: readonly [number, number];
}

/** Le misure di una pagina, in punti. */
export interface DocPageSize {
  readonly widthPt: number;
  readonly heightPt: number;
  /** La sezione della pagina, da zero. */
  readonly section: number;
  /** I margini della sezione: sopra, destra, sotto, sinistra. */
  readonly margins: readonly [number, number, number, number];
  /** Da dove a dove va il testo: un'intestazione alta lo spinge giù. */
  readonly body: readonly [number, number];
  readonly header: DocPageBand;
  readonly footer: DocPageBand;
}

/** Il paragrafo del cursore, per il vassoio. */
export interface DocParaState {
  readonly align: "left" | "center" | "right" | "justify";
  /** L'elenco del paragrafo, o `null` se non ne ha. */
  readonly list: "bullet" | "number" | null;
  readonly level: number;
  /** Il rientro sinistro, in punti. */
  readonly indent: number;
  /** L'interlinea come multiplo della singola, o `null` se è fissata in punti. */
  readonly lineSpacing: number | null;
}

/** La carta della sezione del cursore. */
export interface DocPageState {
  /** Il nome del formato come lo dà il motore (`A4`, `Letter`…), o `null` se non è uno dei soliti. */
  readonly paper: string | null;
  readonly landscape: boolean;
  /** Il gruppo di margini che corrisponde (`normal`, `narrow`…), o `null` se sono di misura libera. */
  readonly margins: string | null;
  /**
   * L'intestazione della sezione del cursore: `null` se non c'è; `text` è il
   * suo testo quando è semplice (un paragrafo senza formato suo né oggetti),
   * altrimenti `null`: allora si modifica sulla pagina.
   */
  readonly header: DocBandState | null;
  readonly footer: DocBandState | null;
  /** Il numero di pagina nel piè: com'è fatto dalla galleria, `other` se scritto a mano. */
  readonly number: "none" | "center" | "right" | "of" | "other";
  /** Quante sezioni ha il documento. */
  readonly sections: number;
}

/** Un'intestazione o un piè di pagina accesi. */
export interface DocBandState {
  readonly text: string | null;
}

/** Un link del testo: l'indirizzo com'è scritto nel file e tutto il suo tratto. */
export interface DocLink {
  readonly url: string;
  readonly start: DocPos;
  readonly end: DocPos;
}

/**
 * Lo stato dei comandi alla selezione di un riquadro (`fub_state`): ciò che il
 * vassoio mostra premuto, spento o col suo valore.
 */
export interface DocCommandState {
  /**
   * Il formato dei caratteri come lo dà il motore (`format.state`): `bold`,
   * `italic`, `underline`, `strike`, `font`, `size`, `color`, `highlight`,
   * `styleName`… Un valore misto nella selezione è `null`.
   */
  readonly format: Readonly<Record<string, unknown>>;
  /** Il paragrafo del cursore, o `null` dove non ce n'è uno. */
  readonly para: DocParaState | null;
  readonly undo: boolean;
  readonly redo: boolean;
  /** «Registra le modifiche» è acceso. */
  readonly track: boolean;
  /** Il cursore è in una cella. */
  readonly table: boolean;
  /** Che cosa si può fare con le celle scelte; `null` fuori da una tabella. */
  readonly cells: DocCellsState | null;
  readonly page: DocPageState;
  /** Quante revisioni ci sono nel corpo. */
  readonly changes: number;
  /** La selezione sta su una revisione del corpo. */
  readonly change: boolean;
  /** La selezione non è vuota. */
  readonly selection: boolean;
  /** Il testo scelto, se è un pezzo corto (meno di 60 caratteri) di un paragrafo solo e senza oggetti. */
  readonly selected: string | null;
  /** Nella selezione non c'è testo: niente, soli spazi, soli oggetti. */
  readonly blank: boolean;
  /** Il link sotto il cursore, o `null`. */
  readonly link: DocLink | null;
  /** Fra gli id chiesti, quelli che il motore non farebbe partire adesso. */
  readonly disabled: readonly string[];
  /** L'inchiostro del documento: se ci sono tratti a mano, e se sono nascosti (`review.hideInk`). */
  readonly ink: DocInkState;
  readonly revision: number;
}

/** Le celle scelte, o quella del cursore: dove possono andare le loro righe e colonne, e se si uniscono o si dividono. */
export interface DocCellsState {
  /** Sono almeno due, e fanno un rettangolo della tabella. */
  readonly merge: boolean;
  /** Le righe salgono o scendono di un posto. */
  readonly up: boolean;
  readonly down: boolean;
  /** Le colonne vanno di un posto a sinistra o a destra. */
  readonly left: boolean;
  readonly right: boolean;
  /** Una cella sola, che si divide in due righe. */
  readonly halve: boolean;
  /** Si dividono: la scelta sta tutta in questa tabella. */
  readonly split: boolean;
}

/** I tratti a mano del documento, come li conta il ponte. */
export interface DocInkState {
  readonly any: boolean;
  readonly hidden: boolean;
  /** «Forma automatica»: un tratto che somiglia a una forma la diventa appena scritto. */
  readonly auto: boolean;
}

/** Un tratto a mano come lo legge il ponte (`ink_json` di `objects.rs`): i percorsi in punti della pagina, già ruotati. */
export interface DocInk {
  /** L'ordine in cui è nato, per Riproduci; `null` nei tratti di un altro programma. */
  readonly order: number | null;
  readonly tool: "pen" | "pencil" | "highlighter";
  /** `RRGGBB` senza `#`, o `null` per il nero. */
  readonly color: string | null;
  readonly width: number;
  readonly paths: readonly (readonly (readonly [number, number])[])[];
}

/**
 * Un paragrafo del corpo per il correttore di Fub (`proof.rs` del ponte). Gli
 * scarti sono byte UTF-8 nel testo del paragrafo, come `DocPos.off`.
 */
export interface DocProofPara {
  readonly path: readonly number[];
  /** Il testo; oggetti e testo cancellato con le revisioni sono U+0001. */
  readonly text: string;
  /** La lingua (BCP 47) del primo pezzo da controllare, o `null`. */
  readonly lang: string | null;
  /** Una voce d'elenco: la prima parola non chiede la maiuscola. */
  readonly list: boolean;
  /** I pezzi da non controllare, `[inizio, fine)`: testo nascosto, collegamenti, «non controllare». */
  readonly skip: readonly (readonly [number, number])[];
}

/** Un pezzo di un paragrafo del corpo da sottolineare, in byte. */
export interface DocProofRange {
  readonly path: readonly number[];
  readonly start: number;
  readonly end: number;
}

/** Un rettangolo nella pagina chiesta, in punti. */
export interface DocProofRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/**
 * Un rettangolo della selezione nella sua pagina, in punti: quelli che il
 * riquadro colora. Vuoti quando la selezione è un cursore.
 */
export interface DocRect {
  readonly page: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Che cos'è un oggetto della pagina. `text` è una casella di testo, `graphic` un grafico o uno SmartArt. */
export type DocObjectKind = "image" | "shape" | "text" | "group" | "graphic" | "equation";

/** Come il testo gira intorno a un oggetto; `inline` sta nella riga come una lettera. */
export type DocWrap = "inline" | "square" | "tight" | "through" | "topAndBottom" | "behindText" | "inFrontOfText";

/**
 * Un oggetto di una pagina: il rettangolo senza la rotazione, in punti, e che
 * cosa se ne può fare (`Docs::objects` di `objects.rs`).
 */
export interface DocObject {
  readonly page: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** I gradi di rotazione intorno al centro, in senso orario. */
  readonly deg: number;
  readonly flipH: boolean;
  readonly flipV: boolean;
  /** Dove sta nel testo: la posizione del suo segno. */
  readonly pos: DocPos;
  readonly wrap: DocWrap;
  readonly kind: DocObjectKind;
  /** Si sposta da sé nella pagina; falso dentro una tabella, e per i grafici e le formule. */
  readonly movable: boolean;
  readonly resizable: boolean;
  /** Il lato più piccolo che il motore accetta, in punti. */
  readonly min: number;
  /** Dentro si scrive: si prende dal bordo. */
  readonly textBox: boolean;
  /** Le caselle di testo di un gruppo sulla pagina, come `[x, y, w, h]`: anche lì si scrive. Diritte come si vedono, anche in un gruppo ruotato. */
  readonly boxes: readonly (readonly [number, number, number, number])[];
  /** Le storie (`DocPos.story.part`) che l'oggetto mostra: la sua, o quelle delle `boxes` nello stesso ordine. */
  readonly parts: readonly number[];
  /** Sta nell'intestazione o nel piè di pagina: si prende mentre si scrivono loro. */
  readonly hf: boolean;
  /** La chiave del disegno di Fub (i suoi byte con `media`), o `null`. */
  readonly svg: string | null;
  readonly alt: string;
  /** Il tratto, se l'oggetto è inchiostro; `null` per gli altri. */
  readonly ink: DocInk | null;
}

/** Quali oggetti si chiedono: quello sotto un punto, quelli a queste posizioni, o tutti quelli di una pagina. */
export type DocObjectsAsk =
  | {
      readonly at: {
        readonly page: number;
        readonly x: number;
        readonly y: number;
        /** Quanto vicino al bordo conta ancora come bordo, in punti. */
        readonly edge: number;
        readonly story?: DocStory;
      };
    }
  | { readonly pos: readonly DocPos[] }
  | { readonly page: number };

/** Un disegno da mettere nel documento. */
export interface DocDrawing {
  /** Il disegno da cambiare, col posto e la chiave che aveva; senza, ne entra uno nuovo. */
  readonly of?: { readonly pos: DocPos; readonly svg: string };
  readonly svg: string;
  /** Il PNG per chi non legge l'SVG, in base64. */
  readonly png: string;
  /** La misura di un disegno nuovo, in punti. */
  readonly w?: number;
  readonly h?: number;
  readonly alt?: string;
}

/** Un carattere che il documento chiede e che manca. */
export interface DocFontNeed {
  readonly font: string;
  /**
   * Le famiglie con cui il motore lo mostra intanto: il sostituto, e quelle
   * di ripiego per le lettere che il sostituto non ha.
   */
  readonly shownAs: readonly string[];
  /** Se quello che lo sostituisce ha le stesse misure. */
  readonly metricCompatible: boolean;
}

/** Gli errori del ponte, parole stabili (`api.rs`, `Failure`). */
export type DocEngineErrorCode =
  | "request"
  | "limit"
  | "handle"
  | "locked"
  | "unreadable"
  | "command"
  | "params"
  | "disabled"
  | "failed"
  | "page"
  /** Le celle scelte non si ritrovano: il comando non è partito, la selezione è un cursore. */
  | "cells"
  /** La casella, la nota o l'intestazione dove stava la selezione non c'è più: il comando non è partito, il cursore è dov'era lei. */
  | "story";

/**
 * Gli errori del worker: quelli del ponte, più il modulo che non si carica
 * (`load_failed`), la trappola del WebAssembly che lo rende inservibile
 * (`trap`), una risposta del ponte di forma inattesa (`invalid_reply`) e il
 * client smontato (`closed`).
 */
export type DocWorkerErrorCode = DocEngineErrorCode | "load_failed" | "trap" | "invalid_reply" | "closed";

export interface DocWorkerError {
  readonly code: DocWorkerErrorCode;
  readonly message: string;
}

export type DocWorkerRequest =
  | { readonly type: "open"; readonly bytes: Uint8Array; readonly options: DocOpenOptions }
  | { readonly type: "addFont"; readonly bytes: Uint8Array }
  | {
      readonly type: "cmd";
      readonly docId: number;
      /** La selezione del riquadro che manda il comando, o `null` per tenere quella del documento. */
      readonly selection: DocSelection | null;
      readonly command: string;
      readonly params?: unknown;
      /** Il riquadro che manda il comando. */
      readonly pane?: string;
      /** Gli altri oggetti scelti nel riquadro insieme a quello della selezione. */
      readonly also?: readonly DocPos[];
      /** Il comando sta nel passo di annullamento di quello prima. */
      readonly join?: boolean;
      /** La pagina su cui il riquadro scrive nell'intestazione o nel piè di pagina: la stessa parte sta su molte. */
      readonly page?: number;
      /** Dopo il comando la selezione torna quella di prima (il vassoio cambia l'intestazione senza entrarci). */
      readonly stay?: boolean;
    }
  | { readonly type: "objects"; readonly docId: number; readonly ask: DocObjectsAsk }
  /** Mette o cambia un disegno di Fub; risponde come `cmd`, col suo posto in `result.pos`. */
  | {
      readonly type: "setDrawing";
      readonly docId: number;
      readonly selection: DocSelection | null;
      readonly drawing: DocDrawing;
    }
  /** La lista di una pagina, o della sua fascia `band` in punti. I comandi dopo dicono se è cambiata, salvo `watch` falso. */
  | { readonly type: "display"; readonly docId: number; readonly page: number; readonly band?: readonly [number, number]; readonly watch?: false }
  | { readonly type: "pageSize"; readonly docId: number; readonly page: number }
  | { readonly type: "hit"; readonly docId: number; readonly page: number; readonly x: number; readonly y: number; /** Nell'intestazione o nel piè di pagina, invece che nel testo che si vede lì. */ readonly header?: boolean; /** Soltanto in questa storia: la sua lettera più vicina. */ readonly story?: DocStory; /** Nel testo, ma `null` se il punto non è su una riga o dentro una casella che si vede lì. */ readonly seen?: true }
  /** Il cursore della selezione di un riquadro, o di quella del documento con `null`. */
  | { readonly type: "caret"; readonly docId: number; readonly selection: DocSelection | null; /** Come in `cmd`. */ readonly page?: number; /** Il riquadro che chiede: la risposta dà un nome al suo posto. */ readonly pane?: string }
  /** Lo stato dei comandi `ids` alla selezione del riquadro (o a quella del documento). */
  | {
      readonly type: "state";
      readonly docId: number;
      readonly selection: DocSelection | null;
      readonly ids: readonly string[];
    }
  /** Il testo scelto per intero (`fub_selected_text`); `null` senza una scelta o se è più lungo di 1 MiB. */
  | { readonly type: "selectedText"; readonly docId: number; readonly selection: DocSelection }
  /** Le parole della selezione, o di tutto il documento con `null`: senza toccare il motore (`fub_count_words`). */
  | { readonly type: "countWords"; readonly docId: number; readonly selection: DocSelection | null }
  /** I paragrafi del corpo sulla pagina, per il correttore. */
  | { readonly type: "proofText"; readonly docId: number; readonly page: number }
  /** I rettangoli dei pezzi sulla pagina, uno elenco per pezzo. */
  | {
      readonly type: "proofRects";
      readonly docId: number;
      readonly page: number;
      readonly ranges: readonly DocProofRange[];
    }
  /** Dove sta un testo, dal punto `from` (senza, dal primo). */
  | { readonly type: "find"; readonly docId: number; readonly text: string; readonly from: DocPos | null }
  | { readonly type: "serialize"; readonly docId: number }
  | { readonly type: "fontsNeeded"; readonly docId: number }
  /** Rifà l'impaginazione dopo nuovi caratteri (`addFont`). */
  | { readonly type: "relayout"; readonly docId: number }
  /** I byte della faccia `fi` di una lista, per il `FontFace` della finestra. */
  | { readonly type: "face"; readonly faceId: number }
  | { readonly type: "media"; readonly docId: number; readonly key: string }
  | { readonly type: "close"; readonly docId: number };

/** Una lista seguita (`display` con `watch`): la pagina, e la fascia se non era intera. */
export type DocCheckedList = readonly [page: number] | readonly [page: number, from: number, to: number];

/**
 * Le risposte. `revision` conta i comandi che hanno cambiato il documento: una
 * pagina con una revisione più vecchia di quella già nota è superata, e chi la
 * riceve non la dipinge sopra una più nuova.
 */
export type DocWorkerResult =
  | { readonly type: "open"; readonly docId: number; readonly pageCount: number }
  | { readonly type: "addFont"; readonly faces: number }
  | {
      readonly type: "cmd";
      readonly result: unknown;
      readonly pageCount: number;
      readonly dirtyPages: readonly number[];
      /** Le liste che `dirtyPages` ha guardato; senza, le pagine non sono cambiate. */
      readonly checked?: readonly DocCheckedList[];
      readonly selection: DocSelection;
      readonly caret: DocCaret | null;
      readonly rects: readonly DocRect[];
      /** Gli altri oggetti che restano scelti. */
      readonly also: readonly DocPos[];
      readonly revision: number;
      /** L'impronta delle misure delle pagine (`pageSize`): cambia con loro. */
      readonly geometry: string;
      /** Da dove il comando è partito, se un altro riquadro aveva spostato il posto di chi lo manda. */
      readonly from?: DocSelection;
    }
  /** Nello stesso ordine della domanda, `null` dove non c'è niente; per una pagina, il più in alto per primo. */
  | { readonly type: "objects"; readonly objects: readonly (DocObject | null)[]; readonly revision: number }
  | { readonly type: "display"; readonly page: number; readonly revision: number; readonly list: PageDisplay }
  | ({ readonly type: "pageSize" } & DocPageSize)
  | { readonly type: "hit"; readonly pos: DocPos | null }
  | {
      readonly type: "caret";
      readonly caret: DocCaret | null;
      readonly rects: readonly DocRect[];
      readonly selection: DocSelection;
    }
  | { readonly type: "state"; readonly state: DocCommandState }
  | { readonly type: "selectedText"; readonly text: string | null; readonly revision: number }
  | { readonly type: "countWords"; readonly words: number; readonly revision: number }
  | { readonly type: "proofText"; readonly paras: readonly DocProofPara[]; readonly revision: number }
  | { readonly type: "proofRects"; readonly rects: readonly (readonly DocProofRect[])[]; readonly revision: number }
  | ({ readonly type: "find" } & DocFound)
  | { readonly type: "serialize"; readonly bytes: Uint8Array; readonly elapsedMs: number }
  | { readonly type: "fontsNeeded"; readonly fonts: readonly DocFontNeed[] }
  | {
      readonly type: "relayout";
      readonly pageCount: number;
      readonly dirtyPages: readonly number[];
      readonly revision: number;
    }
  | { readonly type: "face"; readonly bytes: Uint8Array }
  | { readonly type: "media"; readonly bytes: Uint8Array }
  | { readonly type: "close"; readonly closed: true };

/** Un risultato della ricerca, coi suoi rettangoli in punti. */
export interface DocHit {
  readonly start: DocPos;
  readonly end: DocPos;
  readonly rects: readonly DocRect[];
}

/** Dove sta un testo nel documento (`fub_find`). */
export interface DocFound {
  /** In ordine di lettura; il ponte ne dà al più mille. */
  readonly hits: readonly DocHit[];
  /** Quanti sono in tutto: quelli che «Tutte» sostituisce. */
  readonly total: number;
  /** L'indice in `hits` del primo da dove si è chiesto; `null` senza risultati. */
  readonly next: number | null;
  readonly revision: number;
}

/** Una chiamata della finestra: `id` lega la risposta alla domanda. */
export interface DocWorkerEnvelope {
  readonly kind: "call";
  readonly id: number;
  readonly request: DocWorkerRequest;
}

export type DocWorkerReply =
  | { readonly kind: "reply"; readonly id: number; readonly ok: true; readonly result: DocWorkerResult }
  | { readonly kind: "reply"; readonly id: number; readonly ok: false; readonly error: DocWorkerError };

/**
 * Il modulo compilato, dalla finestra al worker: appena nasce, se un worker di
 * prima l'ha già compilato (`compiled`), oppure quando il worker non riesce a
 * compilarlo da sé (la CSP di WebKitGTK) e lo chiede con `needModule`.
 */
export type DocModuleMessage =
  | { readonly kind: "module"; readonly module: WebAssembly.Module }
  | { readonly kind: "moduleFailed"; readonly message: string };

/** Che cosa la finestra manda al worker. */
export type DocWorkerInbound = DocWorkerEnvelope | DocModuleMessage;

/** Che cosa il worker manda alla finestra. */
export type DocWorkerOutbound =
  | DocWorkerReply
  /** Il modulo compilato qui, da dare ai worker che verranno. */
  | { readonly kind: "compiled"; readonly module: WebAssembly.Module }
  | { readonly kind: "needModule"; readonly reason: string; readonly bytes: ArrayBuffer };

/** Il worker visto dal client: uno vero (`load.ts`) o quello finto delle prove. */
export interface DocWorkerPort {
  post(envelope: DocWorkerEnvelope, transfer?: Transferable[]): void;
  onMessage(handler: (reply: DocWorkerReply) => void): () => void;
  /** Il worker è caduto: non risponderà più. */
  onError(handler: (error: Error) => void): () => void;
  terminate(): void;
}
