import { describe, expect, it, vi } from "vitest";
import { createDocImages, KEEP_MS, MAX_DECODED_BYTES, sniffImage, type DecodedImage, type ImageFormat } from "./images";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const emf = (): Uint8Array => {
  const bytes = new Uint8Array(48);
  bytes.set([0x01, 0, 0, 0]);
  bytes.set([0x20, 0x45, 0x4d, 0x46], 40);
  return bytes;
};
const text = (s: string): Uint8Array => new TextEncoder().encode(s);

/** Aspetta che le promesse in corso si chiudano. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function setup(parts: Record<string, Uint8Array | null | Error>, rendition?: (image: Uint8Array) => Promise<Uint8Array | null>) {
  const onReady = vi.fn();
  const closed: string[] = [];
  const bytes = vi.fn(async (part: string) => {
    const value = parts[part];
    if (value instanceof Error) throw value;
    return value ?? null;
  });
  const decode = vi.fn(async (_bytes: Uint8Array, format: ImageFormat): Promise<DecodedImage | null> => ({
    image: { format } as unknown as CanvasImageSource,
    close: () => closed.push(format),
  }));
  const images = createDocImages({ bytes, onReady, decode, ...(rendition ? { rendition } : {}) });
  return { images, onReady, bytes, decode, closed };
}

describe("le immagini delle pagine (T19)", () => {
  it("riconosce il formato dai byte, non dal nome", () => {
    expect(sniffImage(PNG)).toBe("png");
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpeg");
    expect(sniffImage(text("GIF89a"))).toBe("gif");
    expect(sniffImage(text("BM...."))).toBe("bmp");
    expect(sniffImage(text("RIFF\0\0\0\0WEBPVP8 "))).toBe("webp");
    expect(sniffImage(new Uint8Array([0x49, 0x49, 0x2a, 0]))).toBe("tiff");
    expect(sniffImage(new Uint8Array([0x4d, 0x4d, 0, 0x2a]))).toBe("tiff");
    expect(sniffImage(emf())).toBe("emf");
    expect(sniffImage(new Uint8Array([0xd7, 0xcd, 0xc6, 0x9a, 0, 0]))).toBe("wmf");
    expect(sniffImage(text('﻿  <?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe("svg");
    expect(sniffImage(text("<svg/>"))).toBe("svg");
    expect(sniffImage(text("<html><svg/></html>"))).toBe("unknown");
    expect(sniffImage(new Uint8Array())).toBe("unknown");
  });

  it("una parte si chiede una volta: in attesa, poi pronta, e la pagina si ridipinge", async () => {
    const { images, onReady, bytes, decode } = setup({ "word/media/a.png": PNG });
    expect(images.get("word/media/a.png")).toEqual({ kind: "pending" });
    expect(images.get("word/media/a.png")).toEqual({ kind: "pending" });
    await settled();
    expect(bytes).toHaveBeenCalledTimes(1);
    expect(decode).toHaveBeenCalledWith(PNG, "png");
    expect(images.get("word/media/a.png")).toMatchObject({ kind: "ready" });
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("parte assente, vuota, illeggibile o in errore: rotta, e la pagina si ridipinge lo stesso", async () => {
    const { images, onReady, decode } = setup({ vuota: new Uint8Array(), strana: text("ciao"), errore: new Error("letta male") });
    for (const part of ["manca", "vuota", "strana", "errore"]) images.get(part);
    await settled();
    for (const part of ["manca", "vuota", "strana", "errore"]) expect(images.get(part)).toEqual({ kind: "broken" });
    expect(decode).not.toHaveBeenCalled();
    expect(onReady).toHaveBeenCalledTimes(4);
  });

  it("EMF, WMF e TIFF passano dalla resa dell'host; senza resa sono rotti", async () => {
    const none = setup({ "a.emf": emf() });
    none.images.get("a.emf");
    await settled();
    expect(none.images.get("a.emf")).toEqual({ kind: "broken" });

    const rendition = vi.fn(async () => PNG);
    const some = setup({ "a.emf": emf() }, rendition);
    some.images.get("a.emf");
    await settled();
    // All'host vanno i byte dell'immagine, non il nome della parte.
    expect(rendition).toHaveBeenCalledWith(emf());
    expect(some.decode).toHaveBeenCalledWith(PNG, "png");
    expect(some.images.get("a.emf")).toMatchObject({ kind: "ready" });

    // Una resa che non è un PNG non si decodifica.
    const wrong = setup({ "a.emf": emf() }, async () => text("<svg/>"));
    wrong.images.get("a.emf");
    await settled();
    expect(wrong.images.get("a.emf")).toEqual({ kind: "broken" });
    expect(wrong.decode).not.toHaveBeenCalled();
  });

  it("riaperto il documento, rilegge ogni parte e intanto tiene a vista quella di prima", async () => {
    const parts: Record<string, Uint8Array | null | Error> = { "a.png": PNG, rotta: new Error("il motore è caduto") };
    const { images, onReady, bytes, closed } = setup(parts);
    images.get("a.png");
    images.get("rotta");
    await settled();
    const old = images.get("a.png");
    parts["a.png"] = text("GIF89a");
    parts.rotta = PNG;
    onReady.mockClear();
    images.renew();
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(images.get("a.png")).toBe(old);
    expect(images.get("a.png")).toBe(old);
    images.get("rotta");
    await settled();
    expect(images.get("a.png")).toEqual({ kind: "ready", image: { format: "gif" } });
    expect(images.get("rotta")).toMatchObject({ kind: "ready" });
    expect(bytes).toHaveBeenCalledTimes(4);
    expect(closed).toEqual(["png"]);
  });

  it("una lettura chiesta prima della riapertura non passa per quella nuova", async () => {
    const { images, closed, bytes, onReady } = setup({ "a.png": text("GIF89a") });
    // La prima lettura finisce dopo quella della riapertura: è l'ordine in cui
    // la vecchia immagine coprirebbe la nuova.
    let late!: (value: Uint8Array) => void;
    bytes.mockImplementationOnce(() => new Promise((resolve) => { late = resolve; }));
    images.get("a.png");
    images.renew();
    images.get("a.png");
    await settled();
    expect(images.get("a.png")).toEqual({ kind: "ready", image: { format: "gif" } });
    onReady.mockClear();
    late(PNG);
    await settled();
    expect(images.get("a.png")).toEqual({ kind: "ready", image: { format: "gif" } });
    expect(closed).toEqual(["png"]);
    expect(onReady).not.toHaveBeenCalled();
  });

  it("oltre il tetto di memoria lascia le immagini non chieste da più tempo, e le rilegge quando tornano", async () => {
    let now = 0;
    const closed: string[] = [];
    const onReady = vi.fn();
    const images = createDocImages({
      bytes: async (part) => (part === "rotta" ? null : new Uint8Array([...PNG, part.charCodeAt(0)])),
      onReady,
      now: () => now,
      decode: async (bytes) => {
        const part = String.fromCharCode(bytes[8]!);
        return { image: { part } as unknown as CanvasImageSource, bytes: MAX_DECODED_BYTES / 2, close: () => closed.push(part) };
      },
    });
    const ask = async (part: string): Promise<void> => {
      images.get(part);
      await settled();
    };
    await ask("rotta");
    await ask("a");
    await ask("b");
    // La pagina di «b» non si vede più, quella di «a» si ridipinge.
    now += KEEP_MS + 1;
    images.get("a");
    expect(closed).toEqual([]);
    await ask("c");
    expect(closed).toEqual(["b"]);
    expect(images.get("a")).toMatchObject({ kind: "ready" });
    expect(images.get("rotta")).toEqual({ kind: "broken" });
    // Tornata in vista: si rilegge. Le altre sono appena state chieste: restano, anche oltre il tetto.
    expect(images.get("b")).toEqual({ kind: "pending" });
    await settled();
    expect(images.get("b")).toMatchObject({ kind: "ready" });
    expect(closed).toEqual(["b"]);
    images.dispose();
    expect(closed.sort()).toEqual(["a", "b", "b", "c"]);
  });

  it("un'immagine lasciata mentre si rilegge non rientra quando la lettura arriva", async () => {
    const closed: string[] = [];
    let now = 0;
    let slow: Promise<void> | null = null;
    const images = createDocImages({
      bytes: async (part) => {
        if (part === "a") await slow;
        return new Uint8Array([...PNG, part.charCodeAt(0)]);
      },
      onReady: () => {},
      now: () => now,
      decode: async (bytes) => {
        const part = String.fromCharCode(bytes[8]!);
        return { image: { part } as unknown as CanvasImageSource, bytes: MAX_DECODED_BYTES / 2, close: () => closed.push(part) };
      },
    });
    const ask = async (part: string): Promise<void> => {
      images.get(part);
      await settled();
    };
    await ask("a");
    images.renew();
    let arrive!: () => void;
    slow = new Promise((resolve) => { arrive = resolve; });
    await ask("a");
    // La pagina di «a» esce di vista mentre la rilettura è in corso.
    now += KEEP_MS + 1;
    await ask("b");
    await ask("c");
    expect(closed).toEqual(["a"]);
    arrive();
    await settled();
    expect(closed).toEqual(["a", "a"]);
    expect(images.size()).toBe(2);
    expect(images.get("a")).toEqual({ kind: "pending" });
    await settled();
    expect(images.get("a")).toMatchObject({ kind: "ready" });
    images.dispose();
  });

  it("chiuso prima che arrivi, libera l'immagine e non ridipinge; chiuso dopo, libera tutto", async () => {
    const early = setup({ "a.png": PNG });
    early.images.get("a.png");
    early.images.dispose();
    await settled();
    expect(early.closed).toEqual(["png"]);
    expect(early.onReady).not.toHaveBeenCalled();
    expect(early.images.get("a.png")).toEqual({ kind: "broken" });

    const late = setup({ "a.png": PNG, "b.gif": text("GIF89a") });
    late.images.get("a.png");
    late.images.get("b.gif");
    await settled();
    late.images.dispose();
    expect(late.closed.sort()).toEqual(["gif", "png"]);
    expect(late.images.size()).toBe(0);
  });
});
