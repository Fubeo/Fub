// Le immagini che la WebView non decodifica (TIFF, EMF, WMF), rese in PNG
// (piano dell'editor Word, T19). Le rende l'host, che ha i loro motori: il
// comando arriva con T22. Fino ad allora non c'è resa, e la pagina mostra al
// posto dell'immagine la cornice «Immagine non mostrata» (`images.ts`).

/** I byte PNG della parte immagine `part` del documento aperto, o `null`. */
export type Rendition = (part: string) => Promise<Uint8Array | null>;

/** Nessuna resa, finché l'host non ne dà una. */
export const renditionOf: Rendition = () => Promise.resolve(null);
