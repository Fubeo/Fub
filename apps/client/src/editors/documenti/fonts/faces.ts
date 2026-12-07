// Registro dei `FontFace` del documento per `(famiglia, grassetto, corsivo, byte)`
// (Piano 7 T19): gli stessi byte producono un solo nome interno e una sola
// registrazione, e `dispose()` rimuove tutti i font caricati.

export interface DocFontKey {
  readonly family: string;
  readonly bold: boolean;
  readonly italic: boolean;
}

export interface FontFaceLike {
  readonly family: string;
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
}

export interface DocFontRegistry {
  register(key: DocFontKey, bytes: Uint8Array): Promise<string>;
  resolve(key: DocFontKey): string | null;
  size(): number;
  dispose(): void;
}

function fnv1aHex(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i]!;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function styleKey(key: DocFontKey): string {
  return `${key.family.trim().toLowerCase()}|${key.bold ? "700" : "400"}|${key.italic ? "italic" : "normal"}`;
}

function defaultCreateFace(
  internalName: string,
  bytes: Uint8Array,
  descriptors: { readonly weight: string; readonly style: string },
): FontFaceLike {
  const Ctor = globalThis.FontFace;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Ctor(internalName, copy.buffer, {
    weight: descriptors.weight,
    style: descriptors.style,
  }) as unknown as FontFaceLike;
}

export function createDocFontRegistry(opts: DocFontRegistryOptions = {}): DocFontRegistry {
  const createFace = opts.createFace ?? defaultCreateFace;
  const fontSet: FontFaceSetLike | null =
    opts.fontSet !== undefined
      ? opts.fontSet
      : typeof document !== "undefined" && "fonts" in document
        ? (document.fonts as unknown as FontFaceSetLike)
        : null;

  const byHash = new Map<string, { readonly internalName: string; readonly face: FontFaceLike }>();
  const byStyle = new Map<string, string>();
  const inFlight = new Map<string, Promise<string>>();
  let disposed = false;

  const register = async (key: DocFontKey, bytes: Uint8Array): Promise<string> => {
    if (disposed) throw new Error("font registry is disposed");
    const sk = styleKey(key);
    const hash = `${sk}|${bytes.byteLength}|${fnv1aHex(bytes)}`;

    const existing = byHash.get(hash);
    if (existing) {
      byStyle.set(sk, existing.internalName);
      return existing.internalName;
    }

    const pending = inFlight.get(hash);
    if (pending) return pending;

    const internalName = `fub-doc-${fnv1aHex(new TextEncoder().encode(hash))}`;
    const weight = key.bold ? "700" : "400";
    const style = key.italic ? "italic" : "normal";

    const work = (async () => {
      const face = createFace(internalName, bytes, { weight, style });
      const loaded = await face.load();
      if (disposed) return internalName;
      fontSet?.add(loaded);
      byHash.set(hash, { internalName, face: loaded });
      byStyle.set(sk, internalName);
      return internalName;
    })().finally(() => {
      inFlight.delete(hash);
    });

    inFlight.set(hash, work);
    return work;
  };

  return {
    register,
    resolve: (key) => byStyle.get(styleKey(key)) ?? null,
    size: () => byHash.size,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const entry of byHash.values()) {
        fontSet?.delete(entry.face);
      }
      byHash.clear();
      byStyle.clear();
      inFlight.clear();
    },
  };
}
