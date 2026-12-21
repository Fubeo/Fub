// Ciò che la shell dà alle parti dell'editor dei documenti per uscire dal file: le immagini e i disegni
// del vault, le note e le pagine web dei link. Ogni porta è facoltativa: senza, la voce che la usa non c'è.

/** Le immagini del vault. */
export interface DocImagePort {
  /** Chiede un'immagine a chi usa Fub: il suo id, o `null`. */
  pick(from: string): Promise<string | null>;
  /** I byte dell'immagine a cui porta `path` da `from`; `null` se non c'è o pesa più di `limit`. */
  read(path: string, from: string, limit?: number): Promise<Blob | null>;
}

export interface VaultDrawing {
  readonly id: string;
  readonly name: string;
}

/** I disegni SVG del vault. */
export interface DocDrawingPort {
  /** Tutti, il più recente per primo. */
  list(): Promise<readonly VaultDrawing[]>;
  /** Li fa scegliere in un elenco che si filtra; `null` se non se ne sceglie nessuno. */
  pick(): Promise<string | null>;
}

/** La nota a cui porta un link: come l'ha scritta chi l'ha messo. */
export interface NoteLink {
  readonly page: string;
  readonly heading: string | null;
  readonly block: string | null;
  /** Lo stesso indirizzo letto come percorso di un file. */
  readonly path: string;
}

/** Dove porta un link del documento. */
export interface DocLinkPort {
  /** Apre la nota accanto e la crea se non c'è: dice se è nata adesso. */
  openNote(link: NoteLink, from: string): Promise<boolean>;
  /** Apre una pagina web, o un messaggio di posta, fuori dal documento. */
  openWeb(url: string): void;
}

export interface DocShellPorts {
  readonly images?: DocImagePort;
  readonly drawings?: DocDrawingPort;
  readonly links?: DocLinkPort;
}
