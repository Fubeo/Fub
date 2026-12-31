// I gesti dell'app vera (`gesti.mjs`): l'elenco, la scelta di alcuni e le
// attese. I gesti veri girano sul PC delle prove, non qui.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { GESTURES, NOTES, chosen, until, wants } from "./gesti.mjs";
import { CORPUS } from "./giro.mjs";

const repo = join(import.meta.dirname, "../../../..");
const ids = (list) => list.map((g) => g.id);

describe("i gesti dell'app vera", () => {
  it("ogni gesto ha un nome solo e dipende da uno che viene prima", () => {
    expect(new Set(ids(GESTURES)).size).toBe(GESTURES.length);
    GESTURES.forEach((gesture, i) => {
      if (gesture.needs) expect(ids(GESTURES.slice(0, i)), gesture.id).toContain(gesture.needs);
    });
  });

  it("ogni file che un gesto apre c'è, fra le note o nel corpus", () => {
    const opened = GESTURES.flatMap((g) => [...String(g.run).matchAll(/"((?:Prove|Fogli|Documenti|PDF|Disegni|Lavagne)\/[^"]+\.(?!md)\w+)"/g)].map((m) => m[1]));
    expect(opened.length).toBeGreaterThan(4);
    for (const path of opened) expect(path in NOTES || existsSync(join(repo, CORPUS, path)), path).toBe(true);
  });

  it("la scelta porta con sé i gesti che servono, nell'ordine dell'elenco", () => {
    expect(ids(chosen("base-data"))).toEqual(["rinomina", "rinomina-maiuscola", "base-data"]);
    expect(chosen(undefined)).toEqual(GESTURES);
    expect(chosen("non c'è")).toEqual([]);
  });

  it("un'attesa scaduta dice che cosa aspettava e che cosa mancava", async () => {
    await expect(until("il file", () => wants("abc", "z"), 0)).rejects.toThrow(/il file: non arriva.*manca "z" in "abc"/);
    await expect(until("il file", () => "sì", 0)).resolves.toBe("sì");
  });
});
