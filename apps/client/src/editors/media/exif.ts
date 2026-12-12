// I dati di scatto di una foto, letti dall'EXIF dei suoi byte: macchina,
// obiettivo, esposizione, data e autore, per il riquadro «Dettagli» della
// barra destra (`panels.ts`).
//
// Si legge solo quello che il riquadro mostra, e solo da dove sta di solito:
// il segmento `APP1` di un JPEG, il blocco `eXIf` di un PNG, il pezzo `EXIF`
// di un WebP. Un file storto, troncato o con puntatori fuori dai byte non
// rompe niente: la lettura si ferma e dice ciò che ha trovato fin lì.

export interface ShotData {
  readonly make?: string;
  readonly model?: string;
  readonly lens?: string;
  /// Il diaframma, come numero: 8 per f/8.
  readonly fNumber?: number;
  /// Il tempo come frazione [numeratore, denominatore]: [1, 60] è 1/60 s.
  readonly exposure?: readonly [number, number];
  readonly iso?: number;
  /// La data dello scatto com'è scritta nel file: `AAAA:MM:GG hh:mm:ss`.
  readonly taken?: string;
  readonly artist?: string;
}

const TAG = {
  make: 0x010f,
  model: 0x0110,
  dateTime: 0x0132,
  artist: 0x013b,
  exifIfd: 0x8769,
  exposure: 0x829a,
  fNumber: 0x829d,
  iso: 0x8827,
  taken: 0x9003,
  lens: 0xa434,
} as const;

/// Quante voci di una cartella si leggono al più: un file vero ne ha qualche
/// decina, uno storto non deve far girare a vuoto.
const MAX_ENTRIES = 512;

/// I dati di scatto dei byte di un'immagine, o `null` se non ne porta.
export function readShotData(bytes: Uint8Array): ShotData | null {
  const tiff = tiffBlock(bytes);
  if (!tiff) return null;
  try {
    const data = readTiff(tiff);
    return Object.keys(data).length > 0 ? data : null;
  } catch {
    return null;
  }
}

/// Il blocco TIFF dell'EXIF, dove il formato lo mette.
function tiffBlock(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) return jpegExif(bytes);
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return pngExif(bytes);
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return webpExif(bytes);
  return null;
}

function jpegExif(bytes: Uint8Array): Uint8Array | null {
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1]!;
    // L'inizio dell'immagine vera: l'EXIF, se c'era, è già passato.
    if (marker === 0xda || marker === 0xd9) return null;
    const length = (bytes[at + 2]! << 8) | bytes[at + 3]!;
    if (length < 2) return null;
    const body = at + 4;
    const end = at + 2 + length;
    if (end > bytes.length) return null;
    if (marker === 0xe1 && end - body > 6 && ascii(bytes, body, 6) === "Exif\0\0") return bytes.subarray(body + 6, end);
    at = end;
  }
  return null;
}

function pngExif(bytes: Uint8Array): Uint8Array | null {
  let at = 8;
  while (at + 12 <= bytes.length) {
    const length = u32(bytes, at, false);
    const type = ascii(bytes, at + 4, 4);
    const body = at + 8;
    if (body + length > bytes.length) return null;
    if (type === "eXIf") return bytes.subarray(body, body + length);
    if (type === "IDAT" || type === "IEND") return null;
    at = body + length + 4;
  }
  return null;
}

function webpExif(bytes: Uint8Array): Uint8Array | null {
  let at = 12;
  while (at + 8 <= bytes.length) {
    const type = ascii(bytes, at, 4);
    const length = u32(bytes, at + 4, true);
    const body = at + 8;
    if (body + length > bytes.length) return null;
    if (type === "EXIF") {
      const chunk = bytes.subarray(body, body + length);
      // Alcuni scrittori lasciano davanti l'intestazione del JPEG.
      return ascii(chunk, 0, 6) === "Exif\0\0" ? chunk.subarray(6) : chunk;
    }
    at = body + length + (length & 1);
  }
  return null;
}

interface Entry {
  readonly type: number;
  readonly count: number;
  /// Dove stanno i valori: dentro la voce se ci stanno in 4 byte, se no al
  /// puntatore.
  readonly at: number;
}

function readTiff(tiff: Uint8Array): ShotData {
  if (tiff.length < 8) return {};
  const order = ascii(tiff, 0, 2);
  if (order !== "II" && order !== "MM") return {};
  const little = order === "II";
  if (u16(tiff, 2, little) !== 42) return {};
  const ifd0 = entries(tiff, u32(tiff, 4, little), little);
  const exifAt = ifd0.get(TAG.exifIfd);
  const exif = exifAt ? entries(tiff, u32(tiff, exifAt.at, little), little) : new Map<number, Entry>();
  const text = (entry: Entry | undefined): string | undefined => (entry ? asciiValue(tiff, entry) : undefined);
  const out: { -readonly [K in keyof ShotData]: ShotData[K] } = {};
  const make = text(ifd0.get(TAG.make));
  if (make) out.make = make;
  const model = text(ifd0.get(TAG.model));
  if (model) out.model = model;
  const lens = text(exif.get(TAG.lens));
  if (lens) out.lens = lens;
  const fNumber = rational(tiff, exif.get(TAG.fNumber), little);
  if (fNumber && fNumber[1] !== 0 && fNumber[0] > 0) out.fNumber = fNumber[0] / fNumber[1];
  const exposure = rational(tiff, exif.get(TAG.exposure), little);
  if (exposure && exposure[0] > 0 && exposure[1] > 0) out.exposure = exposure;
  const iso = short(tiff, exif.get(TAG.iso), little);
  if (iso) out.iso = iso;
  const taken = text(exif.get(TAG.taken)) ?? text(ifd0.get(TAG.dateTime));
  if (taken) out.taken = taken;
  const artist = text(ifd0.get(TAG.artist));
  if (artist) out.artist = artist;
  return out;
}

const SIZE: Readonly<Record<number, number>> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

function entries(tiff: Uint8Array, offset: number, little: boolean): Map<number, Entry> {
  const out = new Map<number, Entry>();
  if (offset < 8 || offset + 2 > tiff.length) return out;
  const n = Math.min(u16(tiff, offset, little), MAX_ENTRIES);
  for (let i = 0; i < n; i++) {
    const at = offset + 2 + i * 12;
    if (at + 12 > tiff.length) break;
    const tag = u16(tiff, at, little);
    const type = u16(tiff, at + 2, little);
    const count = u32(tiff, at + 4, little);
    const size = (SIZE[type] ?? 0) * count;
    if (size === 0) continue;
    const valueAt = size <= 4 ? at + 8 : u32(tiff, at + 8, little);
    if (valueAt + size > tiff.length) continue;
    out.set(tag, { type, count, at: valueAt });
  }
  return out;
}

function asciiValue(tiff: Uint8Array, entry: Entry): string | undefined {
  if (entry.type !== 2) return undefined;
  const raw = tiff.subarray(entry.at, entry.at + entry.count);
  const stop = raw.indexOf(0);
  const text = new TextDecoder("utf-8", { fatal: false }).decode(stop >= 0 ? raw.subarray(0, stop) : raw);
  // Qualche macchina riempie i campi vuoti di spazi.
  const clean = text.replace(/[\u0000-\u001f]/g, "").trim();
  return clean === "" ? undefined : clean;
}

function rational(tiff: Uint8Array, entry: Entry | undefined, little: boolean): [number, number] | undefined {
  if (!entry || (entry.type !== 5 && entry.type !== 10)) return undefined;
  return [u32(tiff, entry.at, little), u32(tiff, entry.at + 4, little)];
}

function short(tiff: Uint8Array, entry: Entry | undefined, little: boolean): number | undefined {
  if (!entry) return undefined;
  if (entry.type === 3) return u16(tiff, entry.at, little);
  if (entry.type === 4) return u32(tiff, entry.at, little);
  return undefined;
}

function u16(b: Uint8Array, at: number, little: boolean): number {
  return little ? b[at]! | (b[at + 1]! << 8) : (b[at]! << 8) | b[at + 1]!;
}

function u32(b: Uint8Array, at: number, little: boolean): number {
  return little
    ? (b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16) | (b[at + 3]! << 24)) >>> 0
    : ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;
}

function ascii(b: Uint8Array, at: number, length: number): string {
  let out = "";
  for (let i = at; i < at + length && i < b.length; i++) out += String.fromCharCode(b[i]!);
  return out;
}
