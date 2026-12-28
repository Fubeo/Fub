// Le immagini delle pagine (piano dell'editor Word, T19): la lista del ponte
// nomina una parte del pacchetto (`m`), e qui quella parte diventa qualcosa
// che Canvas2D sa dipingere. PNG, JPEG, GIF, BMP e WebP li decodifica
// `createImageBitmap`; un SVG passa da un `<img>` (che non esegue script né
// carica altro); TIFF, EMF e WMF li rende l'host (`rendition.ts`). Ciò che non
// si legge è «rotto»: la pagina ci dipinge una cornice al suo posto.
//
// Una parte si chiede una volta sola: mentre arriva è «in attesa» e la pagina
// non dipinge niente; quando è pronta, o rotta, `onReady` fa ridipingere.
//
// Le decodificate stanno entro un tetto di memoria: oltre, si lasciano quelle
// che nessuna pagina chiede da più tempo, e si rileggono quando la loro pagina
// torna in vista.

import { renditionOf, type Rendition } from "./rendition";

/** Lo stato di un'immagine per il pittore. */
export type ImageState =
  | { readonly kind: "ready"; readonly image: CanvasImageSource }
  | { readonly kind: "pending" }
  | { readonly kind: "broken" };

/** Che cosa sono i byte di un'immagine, dalla loro firma. */
export type ImageFormat = "png" | "jpeg" | "gif" | "bmp" | "webp" | "svg" | "tiff" | "emf" | "wmf" | "unknown";

/** La parte più grande che si prova a decodificare. */
export const MAX_IMAGE_BYTES = 64 * 1024 * 1024;

/** La memoria delle immagini decodificate di un documento (una foto da 12 milioni di pixel ne prende 48 MB). */
export const MAX_DECODED_BYTES = 256 * 1024 * 1024;

/**
 * Quando ne arriva una, quelle chieste insieme a lei, o al più così tanto
 * prima, non si lasciano neanche oltre il tetto: sono delle pagine che si
 * stanno dipingendo, e si rileggerebbero subito, in cerchio.
 */
export const KEEP_MS = 5000;

const MIME: Readonly<Partial<Record<ImageFormat, string>>> = {
  png: "image/png",
  jpeg: "image/jpeg",
  gif: "image/gif",
  bmp: "image/bmp",
  webp: "image/webp",
};

function startsWith(bytes: Uint8Array, sig: readonly number[], at = 0): boolean {
  return bytes.length >= at + sig.length && sig.every((b, i) => bytes[at + i] === b);
}

/** Il formato dai primi byte, senza fidarsi del nome della parte. */
export function sniffImage(bytes: Uint8Array): ImageFormat {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return "png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "jpeg";
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return "gif";
  if (startsWith(bytes, [0x42, 0x4d])) return "bmp";
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "webp";
  if (startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) || startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a])) return "tiff";
  // EMF: il record d'inizio (tipo 1) e la firma « EMF» a 40 byte.
  if (startsWith(bytes, [0x01, 0x00, 0x00, 0x00]) && startsWith(bytes, [0x20, 0x45, 0x4d, 0x46], 40)) return "emf";
  // WMF: l'intestazione «piazzabile» o quella semplice (in memoria o su disco).
  if (startsWith(bytes, [0xd7, 0xcd, 0xc6, 0x9a]) || startsWith(bytes, [0x01, 0x00, 0x09, 0x00]) || startsWith(bytes, [0x02, 0x00, 0x09, 0x00])) {
    return "wmf";
  }
  const head = new TextDecoder().decode(bytes.subarray(0, 512)).replace(/^﻿/, "").trimStart();
  // La radice `svg`, dopo il prologo, una dichiarazione o un commento.
  if (/^<svg[\s/>]/.test(head) || (/^<[?!]/.test(head) && /<svg[\s/>]/.test(head))) return "svg";
  return "unknown";
}

/** Un'immagine decodificata, con ciò che la libera. */
export interface DecodedImage {
  readonly image: CanvasImageSource;
  /** La memoria che prende; senza, non conta per il tetto. */
  readonly bytes?: number;
  close(): void;
}

/** La decodifica di serie: `createImageBitmap`, o un `<img>` per gli SVG. */
export async function decodeImage(bytes: Uint8Array, format: ImageFormat): Promise<DecodedImage | null> {
  const copy = new Uint8Array(bytes);
  if (format === "svg") {
    const url = URL.createObjectURL(new Blob([copy], { type: "image/svg+xml" }));
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      URL.revokeObjectURL(url);
      return null;
    }
    return { image: img, bytes: bytes.length, close: () => URL.revokeObjectURL(url) };
  }
  const mime = MIME[format];
  if (mime === undefined) return null;
  const bitmap = await createImageBitmap(new Blob([copy], { type: mime }));
  return { image: bitmap, bytes: bitmap.width * bitmap.height * 4, close: () => bitmap.close() };
}

export interface DocImagesOptions {
  /** I byte di una parte del pacchetto, o `null` se non c'è. */
  readonly bytes: (part: string) => Promise<Uint8Array | null>;
  /** Quando un'immagine è pronta o rotta: la pagina si ridipinge. */
  readonly onReady: () => void;
  readonly decode?: (bytes: Uint8Array, format: ImageFormat) => Promise<DecodedImage | null>;
  readonly rendition?: Rendition;
  /** L'ora in millisecondi, per le prove. */
  readonly now?: () => number;
}

export interface DocImages {
  /** Lo stato della parte `part`; la prima volta comincia a leggerla. */
  get(part: string): ImageState;
  /**
   * Il documento si è riaperto: una parte con lo stesso nome può avere altri
   * byte, e una rotta può tornare a leggersi. Ognuna si rilegge quando la si
   * chiede, e quella di prima resta a vista finché arriva la nuova.
   */
  renew(): void;
  /** Quante parti conosce. */
  size(): number;
  dispose(): void;
}

const PENDING: ImageState = { kind: "pending" };
const BROKEN: ImageState = { kind: "broken" };

export function createDocImages(options: DocImagesOptions): DocImages {
  const decode = options.decode ?? decodeImage;
  const rendition = options.rendition ?? renditionOf;
  const now = options.now ?? (() => performance.now());
  const states = new Map<string, ImageState>();
  /** Quando ogni parte si è chiesta l'ultima volta, dalla più vecchia. */
  const asks = new Map<string, number>();
  const decoded = new Map<string, DecodedImage>();
  /** Le parti lette da quando il documento si è (ri)aperto. */
  let fresh = new Set<string>();
  let disposed = false;

  const load = async (part: string): Promise<DecodedImage | null> => {
    const bytes = await options.bytes(part);
    if (bytes === null || bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) return null;
    const format = sniffImage(bytes);
    if (format === "tiff" || format === "emf" || format === "wmf") {
      const png = await rendition(bytes);
      return png === null || sniffImage(png) !== "png" ? null : decode(png, "png");
    }
    return format === "unknown" ? null : decode(bytes, format);
  };

  const settle = (part: string, asked: Set<string>, at: number, image: DecodedImage | null): void => {
    // Chiesta prima di una riapertura: la risposta è del documento di prima.
    // Lasciata intanto da `trim`: nessuno la guarda, e se torna si rilegge.
    if (disposed || asked !== fresh || !asks.has(part)) {
      image?.close();
      return;
    }
    const before = decoded.get(part);
    decoded.delete(part);
    if (image === null) states.set(part, BROKEN);
    else {
      decoded.set(part, image);
      states.set(part, { kind: "ready", image: image.image });
    }
    options.onReady();
    before?.close();
    trim(at - KEEP_MS);
  };

  /**
   * Lascia le immagini che nessuno chiede da prima di `before`, dalla più
   * vecchia, finché si torna sotto il tetto.
   */
  const trim = (before: number): void => {
    let held = 0;
    for (const image of decoded.values()) held += image.bytes ?? 0;
    for (const [part, at] of [...asks]) {
      if (held <= MAX_DECODED_BYTES || at > before) return;
      const image = decoded.get(part);
      if (image === undefined) continue;
      held -= image.bytes ?? 0;
      image.close();
      for (const map of [decoded, states, asks]) map.delete(part);
      fresh.delete(part);
    }
  };

  return {
    get(part) {
      const known = states.get(part);
      if (disposed) return BROKEN;
      asks.delete(part);
      const at = now();
      asks.set(part, at);
      if (known !== undefined && fresh.has(part)) return known;
      const asked = fresh;
      asked.add(part);
      load(part).then(
        (image) => settle(part, asked, at, image),
        () => settle(part, asked, at, null),
      );
      if (known !== undefined) return known;
      states.set(part, PENDING);
      return PENDING;
    },
    renew() {
      if (disposed || states.size === 0) return;
      fresh = new Set();
      options.onReady();
    },
    size: () => states.size,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const image of decoded.values()) image.close();
      decoded.clear();
      states.clear();
      asks.clear();
    },
  };
}
