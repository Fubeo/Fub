// LZ-String in base64: il formato del blocco `compressed-json` dei file
// `.excalidraw.md` (il plugin Excalidraw di Obsidian usa `compressToBase64` e
// `decompressFromBase64` di LZ-String).
//
// Riscrittura dell'algoritmo di LZ-String 1.5.0 (MIT, © 2013 pieroxy; avviso in
// THIRD_PARTY_NOTICES.md), presa dal simulatore (`obs-excalidraw.js`) e tipata.
// Le prove la confrontano con la libreria originale su testi a caso: stesse
// uscite al carattere, in tutte e due le direzioni.
import type { ExvCodec } from "./exv-scene";

const KEY = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
const INDEX: ReadonlyMap<string, number> = new Map([...KEY].map((ch, i) => [ch, i]));

function compress(str: string, bits: number, out: (v: number) => string): string {
  const dict = new Map<string, number>();
  const fresh = new Set<string>();
  const res: string[] = [];
  let w = "";
  let enlargeIn = 2;
  let size = 3;
  let nb = 2;
  let val = 0;
  let pos = 0;
  const put = (v: number, n: number): void => {
    for (let i = 0; i < n; i++) {
      val = (val << 1) | (v & 1);
      if (pos === bits - 1) {
        pos = 0;
        res.push(out(val));
        val = 0;
      } else pos++;
      v >>= 1;
    }
  };
  const grow = (): void => {
    if (--enlargeIn === 0) {
      enlargeIn = 2 ** nb;
      nb++;
    }
  };
  const emit = (): void => {
    if (fresh.has(w)) {
      // Un carattere mai visto: prima il segnale (0 = 8 bit, 1 = 16 bit), poi il codice.
      const c = w.charCodeAt(0);
      if (c < 256) {
        put(0, nb);
        put(c, 8);
      } else {
        put(1, nb);
        put(c, 16);
      }
      grow();
      fresh.delete(w);
    } else put(dict.get(w)!, nb);
    grow();
  };
  // Per unità UTF-16, come `charAt` nell'originale.
  for (let i = 0; i < str.length; i++) {
    const ch = str.charAt(i);
    if (!dict.has(ch)) {
      dict.set(ch, size++);
      fresh.add(ch);
    }
    const wc = w + ch;
    if (dict.has(wc)) w = wc;
    else {
      emit();
      dict.set(wc, size++);
      w = ch;
    }
  }
  if (w !== "") emit();
  put(2, nb); // fine del flusso
  for (;;) {
    val <<= 1;
    if (pos === bits - 1) {
      res.push(out(val));
      break;
    }
    pos++;
  }
  return res.join("");
}

/** Quanti caratteri si aprono al massimo: ogni codice può valere più di quello prima, e un file
 *  piccolo può descriverne miliardi. Un disegno vero ne ha qualche milione. */
const MAX_OUTPUT = 64 * 1024 * 1024;

function decompress(length: number, reset: number, next: (i: number) => number, limit: number): string | null {
  const dict: string[] = [];
  const res: string[] = [];
  let enlargeIn = 4;
  let size = 4;
  let nb = 3;
  let val = next(0);
  let pos = reset;
  let index = 1;
  const read = (n: number): number => {
    let b = 0;
    let p = 1;
    const max = 2 ** n;
    while (p !== max) {
      const bit = val & pos;
      pos >>= 1;
      if (pos === 0) {
        pos = reset;
        val = next(index++);
      }
      b |= (bit > 0 ? 1 : 0) * p;
      p <<= 1;
    }
    return b;
  };
  let c: string;
  switch (read(2)) {
    case 0:
      c = String.fromCharCode(read(8));
      break;
    case 1:
      c = String.fromCharCode(read(16));
      break;
    case 2:
      return "";
    default:
      return null;
  }
  dict[3] = c;
  let w = c;
  let written = 1;
  res.push(c);
  for (;;) {
    if (index > length) return "";
    let k = read(nb);
    if (k === 0 || k === 1) {
      dict[size++] = String.fromCharCode(read(k ? 16 : 8));
      k = size - 1;
      enlargeIn--;
    } else if (k === 2) return res.join("");
    if (enlargeIn === 0) {
      enlargeIn = 2 ** nb;
      nb++;
    }
    let e: string;
    if (dict[k]) e = dict[k];
    else if (k === size) e = w + w.charAt(0);
    else return null;
    written += e.length;
    if (written > limit) return null;
    res.push(e);
    dict[size++] = w + e.charAt(0);
    enlargeIn--;
    w = e;
    if (enlargeIn === 0) {
      enlargeIn = 2 ** nb;
      nb++;
    }
  }
}

/** Come `LZString.compressToBase64`. */
export function lzCompressToBase64(s: string): string {
  const r = compress(s, 6, (v) => KEY.charAt(v));
  return r + ["", "===", "==", "="][r.length % 4];
}

/** Come `LZString.decompressFromBase64`: `null` o `""` se il testo non si legge, o se aperto supera `limit` caratteri. */
export function lzDecompressFromBase64(s: string, limit = MAX_OUTPUT): string | null {
  if (s === "") return null;
  return decompress(s.length, 32, (i) => INDEX.get(s.charAt(i)) ?? 0, limit);
}

/** Il codec del blocco `compressed-json`: una scena vuota o illeggibile è `null`. */
export const lzStringCodec: ExvCodec = {
  decompress: (data) => lzDecompressFromBase64(data) || null,
  compress: (json) => lzCompressToBase64(json),
};
