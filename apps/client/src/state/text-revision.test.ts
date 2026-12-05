// L'impronta di un testo deve essere quella del kernel (`Revision::of`): una
// che sbaglia non perde niente, ma rende inutile il campo `saving` delle bozze.
import { describe, expect, it } from "vitest";

import { textRevision } from "./text-revision";

async function reference(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return `sha256:${Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

describe("textRevision", () => {
  it("dà i vettori noti di SHA-256 col prefisso del kernel", () => {
    expect(textRevision("")).toBe("sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(textRevision("abc")).toBe("sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("combacia con SHA-256 sui byte UTF-8 a ogni lunghezza intorno ai blocchi", async () => {
    const texts: string[] = [];
    for (let n = 0; n < 200; n++) texts.push("à€😀\r\n".repeat(n).slice(0, n));
    texts.push("﻿# Titolo\r\nriga con accenti: è, ù, ñ\n", "x".repeat(100_000));
    for (const text of texts) expect(textRevision(text)).toBe(await reference(text));
  });
});
