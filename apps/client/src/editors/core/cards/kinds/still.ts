// L'immagine ferma di una scheda, una volta sola per le immagini (`image.ts`)
// e per le anteprime delle app Craft (`craft.ts`): si fa dal blob larga al più
// il doppio della scheda, si dipinge in un `<canvas>`, va nella cache e ne
// torna, e dice la proporzione di ciò che si vede.

import { closeSnapshot } from "../../../canvas/card-cache";
import { snapshotPart, type CardContext, type CardSnapshot } from "../contract";

/// Quante volte la larghezza della scheda può essere larga l'immagine ferma.
const DENSITY = 2;

/// Ciò che una specie dice della sua immagine ferma.
export interface CardStillOptions {
  /// Il prefisso della parte in cache: che cosa dell'immagine si vede.
  readonly prefix: string;
  /// Il nome per il lettore di schermo.
  readonly label: string;
  /// Mette `canvas` nella scheda, al posto di ciò che c'era.
  show(canvas: HTMLCanvasElement): void;
}

/// L'immagine ferma che la scheda mostra, se ne mostra una.
export class CardStill {
  readonly #context: CardContext;
  readonly #options: CardStillOptions;
  #painted: string | null = null;
  #aspect: number | null = null;

  constructor(context: CardContext, options: CardStillOptions) {
    this.#context = context;
    this.#options = options;
  }

  /// La parte dipinta ora nella scheda, se c'è.
  get painted(): string | null {
    return this.#painted;
  }

  /// La proporzione di ciò che si vede; `null` se non si vede un'immagine.
  get aspect(): number | null {
    return this.#aspect;
  }

  /// La parte che serve alla misura di adesso.
  part(): string {
    return snapshotPart(this.#options.prefix, this.#context.size().width * DENSITY);
  }

  /// La scheda non mostra più l'immagine ferma, o quella che mostra è vecchia.
  forget(): void {
    this.#painted = null;
  }

  /// Tiene la proporzione di ciò che si vede; se è cambiata, la tela ridisegna
  /// l'inchiostro della scheda.
  seeAspect(next: number | null): void {
    const value = next !== null && Number.isFinite(next) && next > 0 ? next : null;
    if (value === this.#aspect) return;
    this.#aspect = value;
    if (!this.#context.lifetime.closed) this.#context.contentShown?.();
  }

  /// L'immagine in cache per la misura di adesso, se c'è e si dipinge.
  fromCache(): boolean {
    const key = this.part();
    if (this.#painted === key) return true;
    const cached = this.#context.snapshots.get(this.#context.path, key);
    return cached !== undefined && this.#paint(key, cached);
  }

  /// Dipinge `snapshot` e la dà alla cache; `false`, e la chiude, se non si
  /// dipinge.
  keep(key: string, snapshot: CardSnapshot): boolean {
    // Prima si dipinge, poi si dà alla cache: un'immagine più grande del suo
    // tetto la cache la chiude subito, e la scheda l'ha già copiata.
    if (!this.#paint(key, snapshot)) {
      closeSnapshot(snapshot);
      return false;
    }
    this.#context.snapshots.put(this.#context.path, key, snapshot);
    return true;
  }

  #paint(key: string, { bitmap, aspect }: CardSnapshot): boolean {
    const canvas = document.createElement("canvas");
    canvas.className = "canvas-card-picture";
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const drawing = canvas.getContext("2d");
    if (!drawing) return false;
    drawing.drawImage(bitmap, 0, 0);
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", this.#options.label);
    this.#options.show(canvas);
    this.#painted = key;
    // Il canvas sta intero nella scheda (`object-fit: contain`): vale la sua
    // proporzione, o quella scritta con l'immagine ferma.
    this.seeAspect(aspect ?? bitmap.width / bitmap.height);
    return true;
  }
}

/// La larghezza della parte: `whole@640` → 640.
export function partWidth(part: string): number {
  return Number(part.slice(part.lastIndexOf("@") + 1));
}

/// L'immagine ferma di un raster largo `natural` (`null` se non si sa), larga
/// al più `target`, con una sola decodifica. `url` dà l'URL di `blob`, e serve
/// solo al motore senza `createImageBitmap`.
export async function rasterize(blob: Blob, natural: number | null, target: number, url: () => string): Promise<CardSnapshot> {
  const create = (globalThis as { createImageBitmap?: typeof createImageBitmap }).createImageBitmap;
  if (typeof create !== "function") {
    const { picture, width, height } = await decodeByElement(url());
    return canvasSnapshot(picture, width, height, target);
  }
  if (natural !== null && natural <= target) return bitmapSnapshot(await create(blob));
  if (natural !== null) {
    const bitmap = await create(blob, { resizeWidth: target, resizeQuality: "high" });
    if (bitmap.width === target) return bitmapSnapshot(bitmap);
    // Il motore non ha ridotto: si riduce una volta in un canvas.
    try {
      return canvasSnapshot(bitmap, bitmap.width, bitmap.height, target);
    } finally {
      bitmap.close();
    }
  }
  // Larghezza ignota: si decodifica una volta, poi si riduce se serve.
  const whole = await create(blob);
  if (whole.width <= target) return bitmapSnapshot(whole);
  try {
    const bitmap = await create(whole, { resizeWidth: target, resizeQuality: "high" });
    if (bitmap.width === target) return bitmapSnapshot(bitmap);
    bitmap.close();
    return canvasSnapshot(whole, whole.width, whole.height, target);
  } finally {
    whole.close();
  }
}

/// Senza `createImageBitmap`: l'immagine si decodifica in un `<img>` mai messo
/// nel DOM.
export async function decodeByElement(url: string): Promise<{ picture: HTMLImageElement; width: number; height: number }> {
  const picture = document.createElement("img");
  picture.decoding = "async";
  picture.src = url;
  await picture.decode();
  const width = picture.naturalWidth;
  const height = picture.naturalHeight;
  if (!(width > 0) || !(height > 0)) throw new Error(`image ${url} decoded without a size`);
  return { picture, width, height };
}

/// Un canvas largo al più `target` (o proprio `target` se `fit`, per un SVG
/// che non ha una risoluzione sua), con le proporzioni della sorgente.
export function canvasSnapshot(source: CanvasImageSource, width: number, height: number, target: number, fit = false): CardSnapshot {
  const scale = fit ? target / width : Math.min(1, target / width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const drawing = canvas.getContext("2d");
  if (!drawing) throw new Error("card picture canvas has no 2d context");
  drawing.drawImage(source, 0, 0, canvas.width, canvas.height);
  return { bitmap: canvas, bytes: canvas.width * canvas.height * 4 };
}

function bitmapSnapshot(bitmap: ImageBitmap): CardSnapshot {
  return { bitmap, bytes: bitmap.width * bitmap.height * 4 };
}
