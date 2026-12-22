// Il registro dei `FontFace` delle facce del motore dei documenti (piano
// dell'editor Word, T19). Ogni faccia che una lista nomina (`fi`) diventa un
// `FontFace` fatto dai byte che il worker dà per lei, col peso e lo stile della
// faccia: la finestra scrive con le stesse lettere che il motore ha misurato.
// Gli stessi byte con lo stesso peso e stile fanno un solo `FontFace` e un solo
// nome, anche sotto numeri diversi (due worker, una faccia vista di nuovo), e
// `dispose()` li toglie tutti.

import { readyFace } from "../../../ui/font-face";

/** Il peso e lo stile di una faccia, come il motore li dice nella lista. */
export interface DocFaceStyle {
  readonly weight: number;
  readonly italic: boolean;
}

export interface FontFaceLike {
  readonly family: string;
  /** Lo stato del `FontFace`; vedi `readyFace`. */
  readonly status?: FontFaceLoadStatus;
  load(): Promise<FontFaceLike>;
}

export interface FontFaceSetLike {
  add(face: FontFaceLike): unknown;
  delete(face: FontFaceLike): unknown;
}

export interface DocFontRegistryOptions {
  readonly createFace?: (
    internalName: string,
    bytes: Uint8Array,
    descriptors: { readonly weight: string; readonly style: string },
  ) => FontFaceLike;
  readonly fontSet?: FontFaceSetLike | null;
  /** L'impronta dei byte; di serie SHA-256 (`crypto.subtle`). */
  readonly digest?: (bytes: Uint8Array) => Promise<string>;
}

export interface DocFontRegistry {
  /**
   * Il nome interno della faccia `faceId`, quando il suo `FontFace` si è
   * caricato. Rifiuta se i byte non sono un carattere che il browser legge.
   */
  register(faceId: number, bytes: Uint8Array, style: DocFaceStyle): Promise<string>;
  /** Il nome della faccia, o `null` se non è (ancora) pronta. */
  resolve(faceId: number): string | null;
  /**
   * Dimentica i numeri, che un worker nuovo ridà da capo; i `FontFace`
   * restano e si ritrovano dai byte. Una registrazione ancora in corso non
   * lega più il suo numero.
   */
  forgetIds(): void;
  size(): number;
  dispose(): void;
}

/** Il peso che la faccia dichiara e che la tela chiede: lo stesso numero, così il browser non ingrossa niente. */
export function faceWeight(weight: number): number {
  return Number.isFinite(weight) ? Math.round(Math.min(1000, Math.max(1, weight))) : 400;
}

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** FNV-1a a 32 bit, con la lunghezza: solo dove `crypto.subtle` non c'è. */
function fnv(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i]!;
    h = Math.imul(h, 0x01000193);
  }
  return `${bytes.length.toString(16)}${(h >>> 0).toString(16).padStart(8, "0")}`;
}

async function defaultDigest(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return fnv(bytes);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return hex(await subtle.digest("SHA-256", copy.buffer)).slice(0, 32);
}

function defaultCreateFace(
  internalName: string,
  bytes: Uint8Array,
  descriptors: { readonly weight: string; readonly style: string },
): FontFaceLike {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new FontFace(internalName, copy.buffer, descriptors) as unknown as FontFaceLike;
}

export function createDocFontRegistry(opts: DocFontRegistryOptions = {}): DocFontRegistry {
  const createFace = opts.createFace ?? defaultCreateFace;
  const digest = opts.digest ?? defaultDigest;
  const fontSet: FontFaceSetLike | null =
    opts.fontSet !== undefined
      ? opts.fontSet
      : typeof document !== "undefined" && "fonts" in document
        ? (document.fonts as unknown as FontFaceSetLike)
        : null;

  /** I `FontFace` caricati (o in carica), per byte, peso e stile. */
  const faces = new Map<string, Promise<{ readonly name: string; readonly face: FontFaceLike }>>();
  const loaded = new Set<FontFaceLike>();
  const byId = new Map<number, string>();
  /** Cresce a ogni `forgetIds`: una registrazione nata prima non lega il suo numero. */
  let epoch = 0;
  let disposed = false;

  const faceFor = (key: string, name: string, bytes: Uint8Array, weight: number, italic: boolean) => {
    let found = faces.get(key);
    if (!found) {
      found = (async () => {
        const face = await readyFace(createFace(name, bytes, { weight: String(weight), style: italic ? "italic" : "normal" }));
        if (disposed) throw new Error("font registry is disposed");
        fontSet?.add(face);
        loaded.add(face);
        return { name, face };
      })();
      // Un `FontFace` che non si carica non resta: un'altra volta si riprova.
      found.catch(() => {
        if (faces.get(key) === found) faces.delete(key);
      });
      faces.set(key, found);
    }
    return found;
  };

  return {
    async register(faceId, bytes, style) {
      if (disposed) throw new Error("font registry is disposed");
      const born = epoch;
      const weight = faceWeight(style.weight);
      const print = await digest(bytes);
      const name = `fub-doc-${print.slice(0, 16)}-${weight}${style.italic ? "i" : ""}`;
      const { name: ready } = await faceFor(`${print}|${weight}|${style.italic}`, name, bytes, weight, style.italic);
      if (!disposed && born === epoch) byId.set(faceId, ready);
      return ready;
    },
    resolve: (faceId) => byId.get(faceId) ?? null,
    forgetIds() {
      epoch += 1;
      byId.clear();
    },
    size: () => loaded.size,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const face of loaded) fontSet?.delete(face);
      loaded.clear();
      faces.clear();
      byId.clear();
    },
  };
}
