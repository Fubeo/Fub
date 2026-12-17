// Le immagini che la WebView non decodifica (TIFF, EMF, WMF), rese in PNG
// (piano dell'editor Word, T19 e T22). Le rende l'host, che ha il lettore dei
// metafile e il decodificatore dei TIFF di WordCraft: la pagina gli manda i
// byte dell'immagine, già letti dal pacchetto, e l'host ricorda le rese per
// impronta del contenuto (`api.readRendition`, `read_document_rendition`).
// Senza resa la pagina mostra al posto dell'immagine la cornice «Immagine non
// mostrata» (`images.ts`).

import type { DocumentAssetPort } from "../../../host/contract-documents";

/** I byte PNG dell'immagine `image` (un TIFF, un EMF o un WMF), o `null`. */
export type Rendition = (image: Uint8Array) => Promise<Uint8Array | null>;

/** Nessuna resa: dove non c'è un host che le fa (le prove, il banco). */
export const renditionOf: Rendition = () => Promise.resolve(null);

/** Le rese dell'host, dalla sua porta delle risorse dei documenti. */
export function hostRendition(port: Pick<DocumentAssetPort, "readRendition">): Rendition {
  return (image) => port.readRendition(image);
}
