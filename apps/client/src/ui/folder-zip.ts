// Una cartella trascinata nella finestra di importazione diventa un archivio
// ZIP senza compressione, che poi passa dal cammino degli ZIP (`zip-parts.ts`).
// La cartella la cammina `readDropped` (`vault-transfer.ts`); qui si scrive lo ZIP a mano. I file restano i Blob
// originali, senza copie, e il CRC si legge a pezzi dallo stream: un file
// grande non sta mai intero in memoria.

/// Un file della cartella, col path relativo che comincia dal nome della cartella: "Export/Letture/a.md".
export interface FolderFile {
  readonly path: string;
  readonly file: Blob;
  readonly lastModified?: number;
}

/// Quale tetto la cartella supera.
export class FolderLimitError extends Error {
  constructor(readonly limit: "files" | "bytes") {
    super(`folder limit: ${limit}`);
    this.name = "FolderLimitError";
  }
}

/// I tetti del cammino e dell'archivio.
export interface FolderLimits {
  readonly files: number;
  readonly bytes: number;
}

export const FOLDER_LIMITS: FolderLimits = { files: 50_000, bytes: 0xffff_0000 };

/// Lo ZIP senza ZIP64 ha offset e dimensioni a 32 bit: oltre, si rompe.
const ZIP32_LIMIT = 0xffff_ffff;
const LOCAL_HEADER_SIZE = 30;
const CENTRAL_HEADER_SIZE = 46;
const EOCD_SIZE = 22;
const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const EOCD_SIGNATURE = 0x06054b50;
/// Versione richiesta e usata: 2.0 (valore 20), basta per uno ZIP senza compressione.
const VERSION = 20;
/// Bit 11 dei flag: i nomi sono UTF-8.
const UTF8_NAMES = 0x0800;
/// 1980-01-01: la data più vecchia che il formato DOS sa scrivere.
const DOS_FIRST_DATE = 0x0021;

/// La tabella del CRC-32, calcolata una volta sola.
const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index++) {
    let value = index;
    for (let bit = 0; bit < 8; bit++) value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[index] = value;
  }
  return table;
})();

/// CRC-32 dello ZIP (polinomio 0xedb88320), con tabella precalcolata; `seed` permette di continuare su più pezzi.
export function crc32(bytes: Uint8Array, seed = 0): number {
  // Il seme è il CRC dei pezzi già letti: si riparte dallo stato interno, che ne è il complemento.
  let crc = ~seed;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return ~crc >>> 0;
}

/// Impacchetta i file in un archivio ZIP senza compressione. L'ordine è quello
/// dato: chi vuole un archivio ordinato lo ordina prima.
export async function zipFolder(files: readonly FolderFile[], limits: FolderLimits = FOLDER_LIMITS): Promise<Blob> {
  if (files.length > 0xffff || files.length > limits.files) throw new FolderLimitError("files");
  const encoder = new TextEncoder();
  const names = files.map((item) => encoder.encode(item.path));
  // Il peso si conosce dalle dimensioni dei Blob: si controlla prima di leggere un byte.
  const maxBytes = Math.min(limits.bytes, ZIP32_LIMIT);
  let archiveSize = EOCD_SIZE;
  let directorySize = 0;
  for (const [index, item] of files.entries()) {
    const nameLength = names[index].length;
    if (nameLength > 0xffff) throw new Error(`nome troppo lungo per lo ZIP: ${item.path}`);
    directorySize += CENTRAL_HEADER_SIZE + nameLength;
    archiveSize += LOCAL_HEADER_SIZE + nameLength + item.file.size + CENTRAL_HEADER_SIZE + nameLength;
    if (archiveSize > maxBytes) throw new FolderLimitError("bytes");
  }
  // Il CRC va nell'intestazione locale, prima dei dati: si legge ogni file una volta.
  const crcs: number[] = [];
  for (const item of files) crcs.push(await crcOf(item.file));

  const parts: BlobPart[] = [];
  const directory = new Uint8Array(directorySize);
  const directoryView = new DataView(directory.buffer);
  // Prima di ogni voce, `offset` è dove comincia la sua intestazione locale.
  let offset = 0;
  let at = 0;
  for (const [index, item] of files.entries()) {
    const name = names[index];
    const size = item.file.size;
    const crc = crcs[index];
    const { time, date } = dosTimeDate(item.lastModified);

    const header = new Uint8Array(LOCAL_HEADER_SIZE + name.length);
    const headerView = new DataView(header.buffer);
    headerView.setUint32(0, LOCAL_SIGNATURE, true);
    headerView.setUint16(4, VERSION, true);
    headerView.setUint16(6, UTF8_NAMES, true);
    // Il metodo (a 8) resta zero: nessuna compressione.
    headerView.setUint16(10, time, true);
    headerView.setUint16(12, date, true);
    headerView.setUint32(14, crc, true);
    headerView.setUint32(18, size, true);
    headerView.setUint32(22, size, true);
    headerView.setUint16(26, name.length, true);
    // Il campo esteso (a 28) resta zero.
    header.set(name, LOCAL_HEADER_SIZE);
    parts.push(header, item.file);

    directoryView.setUint32(at, CENTRAL_SIGNATURE, true);
    directoryView.setUint16(at + 4, VERSION, true);
    directoryView.setUint16(at + 6, VERSION, true);
    directoryView.setUint16(at + 8, UTF8_NAMES, true);
    directoryView.setUint16(at + 10, 0, true);
    directoryView.setUint16(at + 12, time, true);
    directoryView.setUint16(at + 14, date, true);
    directoryView.setUint32(at + 16, crc, true);
    directoryView.setUint32(at + 20, size, true);
    directoryView.setUint32(at + 24, size, true);
    directoryView.setUint16(at + 28, name.length, true);
    // Campo esteso, commento, disco e attributi restano zero.
    directoryView.setUint32(at + 42, offset, true);
    directory.set(name, at + CENTRAL_HEADER_SIZE);
    at += CENTRAL_HEADER_SIZE + name.length;

    offset += header.length + size;
  }

  // Dopo l'ultima voce, `offset` è dove comincia la directory.
  const end = new Uint8Array(EOCD_SIZE);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, EOCD_SIGNATURE, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, directorySize, true);
  endView.setUint32(16, offset, true);
  parts.push(directory, end);
  return new Blob(parts, { type: "application/zip" });
}

/// Il CRC di un Blob, letto a pezzi dallo stream.
async function crcOf(blob: Blob): Promise<number> {
  const reader = blob.stream().getReader();
  let crc = 0;
  let chunk = await reader.read();
  while (!chunk.done) {
    crc = crc32(chunk.value, crc);
    chunk = await reader.read();
  }
  return crc;
}

/// Ora e data DOS di un istante, in ora locale. Senza data, o prima del 1980,
/// vale il 1980-01-01 alle 00:00.
function dosTimeDate(lastModified: number | undefined): { time: number; date: number } {
  const when = new Date(lastModified ?? Number.NaN);
  const year = when.getFullYear();
  if (!(year >= 1980)) return { time: 0, date: DOS_FIRST_DATE };
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  // Il campo dell'anno arriva al 2107: oltre, si ferma lì.
  const date = ((Math.min(year, 2107) - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  return { time, date };
}
