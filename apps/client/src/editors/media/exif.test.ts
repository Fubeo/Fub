// I dati di scatto di una foto: si leggono dall'EXIF di un JPEG, di un PNG
// (`eXIf`) e di un WebP; un file senza, troncato o con conti assurdi non ne
// ha, e non fa cadere niente.
import { describe, expect, it } from "vitest";
import { readShotData } from "./exif";

type Entry = { tag: number; type: number; value: number[] | string };

/// Un TIFF little-endian con IFD0 e, se servono, un IFD Exif.
function tiff(ifd0: Entry[], exif: Entry[] = []): Uint8Array {
  const out: number[] = [0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0];
  const all = exif.length ? [...ifd0, { tag: 0x8769, type: 4, value: [0] }] : ifd0;
  const ifdSize = (n: number) => 2 + n * 12 + 4;
  const ifd0At = 8;
  const exifAt = ifd0At + ifdSize(all.length);
  let dataAt = exifAt + (exif.length ? ifdSize(exif.length) : 0);
  const data: number[] = [];
  const u16 = (a: number[], v: number) => a.push(v & 0xff, (v >> 8) & 0xff);
  const u32 = (a: number[], v: number) => a.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff);
  const write = (entries: Entry[], into: number[]) => {
    u16(into, entries.length);
    for (const e of entries) {
      u16(into, e.tag);
      u16(into, e.type);
      if (typeof e.value === "string") {
        const bytes = [...new TextEncoder().encode(e.value), 0];
        u32(into, bytes.length);
        if (bytes.length <= 4) { while (bytes.length < 4) bytes.push(0); into.push(...bytes); }
        else { u32(into, dataAt + data.length); data.push(...bytes); }
      } else if (e.type === 5) {
        u32(into, 1);
        u32(into, dataAt + data.length);
        u32(data, e.value[0]!);
        u32(data, e.value[1]!);
      } else if (e.tag === 0x8769) {
        u32(into, 1);
        u32(into, exifAt);
      } else if (e.type === 3) {
        u32(into, 1);
        u16(into, e.value[0]!);
        u16(into, 0);
      } else {
        u32(into, 1);
        u32(into, e.value[0]!);
      }
    }
    u32(into, 0);
  };
  const head: number[] = [];
  write(all, head);
  const exifPart: number[] = [];
  if (exif.length) write(exif, exifPart);
  dataAt = exifAt + exifPart.length;
  return new Uint8Array([...out, ...head, ...exifPart, ...data]);
}

function jpeg(body: Uint8Array): Uint8Array {
  const payload = [...new TextEncoder().encode("Exif"), 0, 0, ...body];
  const len = payload.length + 2;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 0xff, ...payload, 0xff, 0xd9]);
}

const SAMPLE = tiff(
  [
    { tag: 0x010f, type: 2, value: "FUJIFILM" },
    { tag: 0x0110, type: 2, value: "X-T5" },
    { tag: 0x013b, type: 2, value: "Ada" },
  ],
  [
    { tag: 0x829a, type: 5, value: [1, 60] },
    { tag: 0x829d, type: 5, value: [8, 1] },
    { tag: 0x8827, type: 3, value: [200] },
    { tag: 0x9003, type: 2, value: "2024:05:12 18:40:00" },
  ],
);

describe("readShotData", () => {
  it("legge macchina, esposizione, data e autore da un JPEG", () => {
    expect(readShotData(jpeg(SAMPLE))).toEqual({
      make: "FUJIFILM",
      model: "X-T5",
      artist: "Ada",
      exposure: [1, 60],
      fNumber: 8,
      iso: 200,
      taken: "2024:05:12 18:40:00",
    });
  });

  it("legge il blocco eXIf di un PNG", () => {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const len = SAMPLE.length;
    const chunk = [len >>> 24, (len >> 16) & 0xff, (len >> 8) & 0xff, len & 0xff, ...new TextEncoder().encode("eXIf"), ...SAMPLE, 0, 0, 0, 0];
    expect(readShotData(new Uint8Array([...sig, ...chunk]))?.model).toBe("X-T5");
  });

  it("non trova niente in un file senza EXIF, troncato o qualunque", () => {
    expect(readShotData(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBeNull();
    expect(readShotData(jpeg(SAMPLE).slice(0, 30))).toBeNull();
    expect(readShotData(new Uint8Array(0))).toBeNull();
    expect(readShotData(new TextEncoder().encode("ciao, non sono una foto"))).toBeNull();
  });
});
