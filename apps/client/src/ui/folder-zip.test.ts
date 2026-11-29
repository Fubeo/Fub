import { describe, expect, it } from "vitest";
import { crc32 as referenceCrc32 } from "../__fixtures__/zip";
import { buildPart, readDirectory } from "./zip-parts";
import { crc32, FOLDER_LIMITS, FolderLimitError, zipFolder, type FolderFile } from "./folder-zip";

const text = (value: string) => new TextEncoder().encode(value);

/// Byte pseudo-casuali ma sempre uguali (un generatore lineare): il test resta riproducibile.
function pseudoRandom(length: number, seed: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(length);
  let state = seed;
  for (let index = 0; index < length; index++) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    out[index] = state >>> 16;
  }
  return out;
}

/// I tre file della cartella di prova, nell'ordine in cui li passa la cartella.
const names = ["Export/a.md", "Export/sub/è b.md", "Export/c.csv"];
const bodies = [text("ciao"), pseudoRandom(70_000, 7), text("x,y\n1,2\n")];
const sample = (): FolderFile[] => names.map((path, index) => ({ path, file: new Blob([bodies[index]]) }));

/// Il limite che un'operazione supera: undefined se va a buon fine, altrimenti
/// dev'essere un FolderLimitError.
async function limitOf(work: Promise<unknown>): Promise<string | undefined> {
  const error = await work.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  if (error === undefined) return undefined;
  expect(error).toBeInstanceOf(FolderLimitError);
  return error instanceof FolderLimitError ? error.limit : undefined;
}

describe("una cartella diventa uno ZIP senza compressione", () => {
  it("un archivio di tre file torna identico: ordine, nomi, CRC, intestazioni e byte", async () => {
    const archive = await zipFolder(sample());
    const entries = await readDirectory(archive);
    expect(entries.map((entry) => entry.name)).toEqual(names);
    for (const [index, entry] of entries.entries()) {
      const body = bodies[index];
      expect(entry.method).toBe(0);
      expect(entry.flags & 0x0800).toBe(0x0800);
      expect(entry.size).toBe(body.length);
      expect(entry.compressed).toBe(body.length);
      expect(entry.crc).toBe(referenceCrc32(body));
      // L'intestazione locale dice le stesse cose della directory.
      const local = new DataView(await archive.slice(entry.offset, entry.offset + 30).arrayBuffer());
      expect(local.getUint32(0, true)).toBe(0x04034b50);
      expect(local.getUint16(4, true)).toBe(20);
      expect(local.getUint16(6, true)).toBe(0x0800);
      expect(local.getUint32(14, true)).toBe(entry.crc);
      expect(local.getUint32(18, true)).toBe(body.length);
      expect(local.getUint32(22, true)).toBe(body.length);
      expect(local.getUint16(26, true)).toBe(entry.nameBytes.length);
      expect(local.getUint16(28, true)).toBe(0);
      // I dati stanno subito dopo il nome, e sono i byte originali.
      const start = entry.offset + 30 + entry.nameBytes.length;
      expect(new Uint8Array(await archive.slice(start, start + entry.size).arrayBuffer())).toEqual(body);
    }
  });

  it("buildPart riscrive le voci, e readDirectory le rilegge con gli stessi nomi e dimensioni", async () => {
    const archive = await zipFolder(sample());
    const entries = await readDirectory(archive);
    const again = await readDirectory(new Blob([await buildPart(archive, entries)]));
    expect(again.map((entry) => [entry.name, entry.size])).toEqual(entries.map((entry) => [entry.name, entry.size]));
  });

  it("il CRC-32 è quello dello ZIP, e continua su più pezzi", () => {
    expect(crc32(text("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0);
    const whole = pseudoRandom(1_000, 3);
    expect(crc32(whole.subarray(333), crc32(whole.subarray(0, 333)))).toBe(crc32(whole));
    expect(crc32(whole)).toBe(referenceCrc32(whole));
  });

  it("senza file lo ZIP è vuoto, di 22 byte, e si rilegge senza voci", async () => {
    const archive = await zipFolder([]);
    expect(archive.size).toBe(22);
    expect(archive.type).toBe("application/zip");
    expect(await readDirectory(archive)).toEqual([]);
  });

  it("oltre il tetto dei byte o dei file la cartella si rifiuta, col limite superato", async () => {
    // Fine archivio (22) + intestazione (30) + nome (13) + dati (200) + voce della directory (46 + 13): 324 byte.
    const big: FolderFile[] = [{ path: "Export/big.md", file: new Blob([new Uint8Array(200)]) }];
    expect((await zipFolder(big)).size).toBe(324);
    expect(await limitOf(zipFolder(big, { files: 10, bytes: 324 }))).toBeUndefined();
    expect(await limitOf(zipFolder(big, { files: 10, bytes: 323 }))).toBe("bytes");
    expect(await limitOf(zipFolder(big, { files: 10, bytes: 100 }))).toBe("bytes");
    expect(await limitOf(zipFolder(sample(), { files: 2, bytes: FOLDER_LIMITS.bytes }))).toBe("files");
  });

  it("data e ora DOS vengono da lastModified in ora locale, o dal 1980-01-01 senza data", async () => {
    const archive = await zipFolder([
      { path: "Export/data.md", file: new Blob([text("a")]), lastModified: new Date(2024, 4, 17, 13, 45, 30).getTime() },
      { path: "Export/senza.md", file: new Blob([text("b")]) },
      { path: "Export/prima.md", file: new Blob([text("c")]), lastModified: new Date(1975, 0, 1).getTime() },
    ]);
    const entries = await readDirectory(archive);
    expect(entries.map((entry) => [entry.time, entry.date])).toEqual([
      [(13 << 11) | (45 << 5) | 15, ((2024 - 1980) << 9) | (5 << 5) | 17],
      [0, 0x0021],
      [0, 0x0021],
    ]);
  });
});
