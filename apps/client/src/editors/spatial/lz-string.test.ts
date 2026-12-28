import { describe, expect, it } from "vitest";
import { exvParse, exvWrite } from "./exv-scene";
import { lzCompressToBase64, lzDecompressFromBase64, lzStringCodec } from "./lz-string";

// I vettori di compatibilità binaria di LZ-String 1.5.0 (`tests/lz-string-spec.js`,
// MIT, © 2013 pieroxy): la stessa uscita al carattere della libreria originale,
// quindi dei file scritti dal plugin Excalidraw di Obsidian.
const PLAIN = "During tattooing, ink is injected into the skin, initiating an immune response, and cells called \"macrophages\" move into the area and \"eat up\" the ink. The macrophages carry some of the ink to the body's lymph nodes, but some that are filled with ink stay put, embedded in the skin. That's what makes the tattoo visible under the skin. Dalhousie Uiversity's Alec Falkenham is developing a topical cream that works by targeting the macrophages that have remained at the site of the tattoo. New macrophages move in to consume the previously pigment-filled macrophages and then migrate to the lymph nodes, eventually taking all the dye with them. \"When comparing it to laser-based tattoo removal, in which you see the burns, the scarring, the blisters, in this case, we've designed a drug that doesn't really have much off-target effect,\" he said. \"We're not targeting any of the normal skin cells, so you won't see a lot of inflammation. In fact, based on the process that we're actually using, we don't think there will be any inflammation at all and it would actually be anti-inflammatory.";
const BASE64 = "CIVwTglgdg5gBAFwIYIQezdGAaO0DWeAznlAFYCmAxghQCanqIAWFcR+0u0ECEKWOEih4AtqJBQ2YCkQAOaKEQq5hDKhQA2mklSTb6cAESikVMGjnMkMWUbii0ANzbQmCVkJlIhUBkYoUOBA5ew9XKHwAOjgAFU9Tc0trW10kMDAAT3Y0UTY0ADMWCMJ3TwAjNDpMgHISTUzRKzgoKtlccpAEHLyWIPS2AogDBgB3XmZSQiJkbLku3ApRcvo6Q2hi9k4oGPiUOrhR627TfFlN5FQMOCcIIghyzTZJNbBNjmgY4H1mNBB7tgAVQgLjA9wQtRIAEEnlQ4AAxfRnKDWUTEOBrFyaSyCHzoOQQPSaODmQJojxBUZoMD4EjlbLIMC2PiwTaJCxWGznCndawuOAyUzQQxBcLsXj5Ipiy7oNAxAByFFGDjMHJS50c/I2TCoiiIIF6YrkMlufyIDTgBJgeSgCAAtEMRiqkpzUr4GOERKIIDAwCg2GU2A0mpNWmsiIsXLaQPoLchtvBY5tqmxxh5iqIYkYAOqsES6prpQS8RBoOCaJDKMB28qVwwy66C5z6bgiI6EyaZP7sCgBirgJS4MVEPQZLBDiqaO60MGtlh3El13CjCg1fnhn1SBg+OhgEDwHkYtCyKA1brebTZPlsCRUSaFAp2xnMuAUAoFagIbD2TxEJAQOgs2zVcZBaNBumfCgWUTKBskKTZWjAUxiQ+fMtB0XAiDLLsQEORQzx7NgfGxbp4OgAoK3EARFBiABJEQCjML84FrZQGEUTZjTQDQiBIQ8VxqUCmJjS9gnuWBlzYOh8Ig5gCGKUDxm0FiiNg0gKKQKi+A4/plLUPBuipEBNG3GgRItFZfD4O1yMo0x0CyKIgA";
const BASE64_OLD = "CIVwTglgdg5gBAFwIYIQezdGAaO0DWeAznlAFYCmAxghQCanqIAWFcR+0u0ECEKWOEih4AtqJBQ2YCkQAOaKEQq5hDKhQA2mklSTb6cAESikVMGjnMkMWUbii0ANzbQmCVkJlIhUBkYoUOBA5ew9XKHwAOjgAFU9Tc0trW10kMDAAT3Y0UTY0ADMWCMJ3TwAjNDpMgHISTUzRKzgoKtlccpAEHLyWIPS2AogDBgB3XmZSQiJkbLku3ApRcvo6Q2hi9k4oGPiUOrhR627TfFlN5FQMOCcIIghyzTZJNbBNjmgY4H1mNBB7tgAVQgLjA9wQtRIAEEnlQ4AAxfRnKDWUTEOBrFyaSyCHzoOQQPSaODmQJojxBUZoMD4EjlbLIMC2PiwTaJCxWGznCndawuOAyUzQQxBcLsXj5Ipiy7oNAxAByFFGDjMHJS50c/I2TCoiiIIF6YrkMlufyIDTgBJgeSgCAAtEMRiqkpzUr4GOERKIIDAwCg2GU2A0mpNWmsiIsXLaQPoLchtvBY5tqmxxh5iqIYkYAOqsES6prpQS8RBoOCaJDKMB28qVwwy66C5z6bgiI6EyaZP7sCgBirgJS4MVEPQZLBDiqaO60MGtlh3El13CjCg1fnhn1SBg+OhgEDwHkYtCyKA1brebTZPlsCRUSaFAp2xnMuAUAoFagIbD2TxEJAQOgs2zVcZBaNBumfCgWUTKBskKTZWjAUxiQ+fMtB0XAiDLLsQEORQzx7NgfGxbp4OgAoK3EARFBiABJEQCjML84FrZQGEUTZjTQDQiBIQ8VxqUCmJjS9gnuWBlzYOh8Ig5gCGKUDxm0FiiNg0gKKQKi+A4/plLUPBuipEBNG3GgRItFZfD4O1yMo0x0CyKIgAAA==";

describe("lz-string", () => {
  it("comprime come la libreria originale, al carattere", () => {
    expect(lzCompressToBase64(PLAIN)).toBe(BASE64);
  });

  it("legge la codifica attuale e quella vecchia", () => {
    expect(lzDecompressFromBase64(BASE64)).toBe(PLAIN);
    expect(lzDecompressFromBase64(BASE64_OLD)).toBe(PLAIN);
  });

  it("andata e ritorno su testi con accenti, simboli fuori dal piano base e controlli", () => {
    const testi = ["", "a", "aaaaabaaaaacaaaaadaaaaaeaaaaa", "Perché è così? 😀 中文 \u0000\uffff", "{\"type\":\"excalidraw\"}".repeat(300)];
    let tutti = "";
    for (let i = 32; i < 127; i++) tutti += String.fromCharCode(i);
    for (let i = 160; i < 55296; i += 7) tutti += String.fromCharCode(i);
    testi.push(tutti);
    for (const s of testi) expect(lzDecompressFromBase64(lzCompressToBase64(s))).toBe(s);
  });

  it("un testo che non è LZ-String non si legge", () => {
    expect(lzDecompressFromBase64("")).toBeNull();
    expect(lzStringCodec.decompress("")).toBeNull();
    expect(lzStringCodec.decompress("AAAA")).toBeNull();
  });

  it("un testo che aperto supera il tetto non si legge", () => {
    const data = lzCompressToBase64("a".repeat(100_000));
    expect(data.length).toBeLessThan(2_000);
    expect(lzDecompressFromBase64(data, 100_000)).toHaveLength(100_000);
    expect(lzDecompressFromBase64(data, 99_999)).toBeNull();
  });

  it("apre e riscrive un disegno compresso, a righe di 256 caratteri", () => {
    const scene = { type: "excalidraw", version: 2, elements: Array.from({ length: 80 }, (_, i) => ({ id: `e${i}`, type: "rectangle", x: i * 3, y: i * 7 })) };
    const data = lzCompressToBase64(JSON.stringify(scene, null, "\t"));
    let lines = "";
    for (let i = 0; i < data.length; i += 256) lines += `${data.slice(i, i + 256)}\n\n`;
    const fence = "```";
    const md = `---\nexcalidraw-plugin: parsed\n---\n# Excalidraw Data\n\n%%\n## Drawing\n${fence}compressed-json\n${lines.trim()}\n${fence}\n%%\n`;
    expect(exvParse(md)).toEqual({ ok: false, why: "compressed" });
    const f = exvParse(md, lzStringCodec);
    expect(f.ok).toBe(true);
    if (!f.ok) return;
    expect(f.compressed).toBe(true);
    expect(f.scene.elements).toHaveLength(80);
    expect(exvWrite(f, f.scene, lzStringCodec)).toBe(md);
    f.scene.elements[0].x = 999;
    const after = exvParse(exvWrite(f, f.scene, lzStringCodec), lzStringCodec);
    expect(after.ok && after.scene.elements[0].x).toBe(999);
  });
});
