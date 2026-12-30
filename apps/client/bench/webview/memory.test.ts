// La pendenza dei giri di R1 (`pendenza` in `memory.mjs`): la mediana delle
// pendenze fra coppie di giri, perché il dente di sega del GC della WebView
// non la sposti come spostava la retta dei minimi quadrati (#284).
import { describe, expect, it } from "vitest";

import { pendenza, pendenzaSenzaGradini, r1Rounds, roundValues } from "./memory.mjs";

/// La retta dei minimi quadrati, quella che R1 usava prima: per confronto.
function minimiQuadrati(ys: number[]): number {
  const xs = ys.map((_, i) => i + 1);
  const mx = xs.reduce((a, x) => a + x, 0) / xs.length;
  const my = ys.reduce((a, y) => a + y, 0) / ys.length;
  const num = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0);
  const den = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  return num / den;
}

describe("pendenza dei giri di R1", () => {
  it("su una retta è la sua pendenza", () => {
    expect(pendenza([10, 12, 14, 16, 18])).toBe(2);
    expect(pendenza([50, 50, 50])).toBe(0);
    expect(pendenza([30, 27, 24])).toBe(-3);
  });

  it("una lettura alta in cima e una bassa in fondo non la spostano", () => {
    // Trenta giri che crescono di 1 MiB, col GC che passa al primo e
    // all'ultimo: la retta dei minimi quadrati dice che la memoria cala.
    const ys = Array.from({ length: 30 }, (_, i) => 100 + i);
    ys[0] += 150;
    ys[29] -= 150;
    expect(minimiQuadrati(ys)).toBeLessThan(0);
    expect(pendenza(ys)).toBe(1);
  });

  it("un dente di sega piatto resta vicino a zero", () => {
    // ±150 MiB ogni tre giri, nessuna crescita: la mediana sta entro 1 MiB.
    const ys = Array.from({ length: 30 }, (_, i) => 200 + [150, 0, -150][i % 3]);
    expect(Math.abs(pendenza(ys) ?? Infinity)).toBeLessThanOrEqual(1);
  });

  it("un giro senza lettura resta fuori senza spostare gli altri", () => {
    expect(pendenza([10, null, 14, 16])).toBe(2);
    expect(pendenza([null, 5, null, 9])).toBe(2);
  });

  it("con meno di due letture non c'è pendenza", () => {
    expect(pendenza([])).toBeNull();
    expect(pendenza([42])).toBeNull();
    expect(pendenza([null, 42, null])).toBeNull();
  });

  it("con un numero pari di coppie è la media delle due di mezzo", () => {
    // Coppie: (1,2) 1, (1,3) 2, (1,4) 2, (2,3) 3, (2,4) 2.5, (3,4) 2 → 2, 2.
    expect(pendenza([0, 1, 4, 6])).toBe(2);
  });
});

describe("pendenza dei giri di R1 senza i gradini", () => {
  it("toglie due salite isolate e lascia la crescita di ogni giro", () => {
    // Quindici giri da 2 MiB, con due salite di 72 al quarto e all'undicesimo.
    const ys = Array.from({ length: 15 }, (_, i) => 2 * i + (i >= 3 ? 70 : 0) + (i >= 10 ? 70 : 0));
    expect(pendenza(ys)).toBeGreaterThan(8);
    // Il giro del gradino resta piatto: la crescita vera, appena sotto.
    const steady = pendenzaSenzaGradini(ys) ?? Infinity;
    expect(steady).toBeGreaterThan(1.5);
    expect(steady).toBeLessThanOrEqual(2);
  });

  it("dal terzo gradino la salita conta", () => {
    expect(pendenzaSenzaGradini([0, 60, 120, 180, 240])).toBeGreaterThan(0);
    expect(pendenzaSenzaGradini([0, 60, 120])).toBe(0);
  });

  it("una discesa non è un gradino, e un giro senza lettura resta fuori", () => {
    expect(pendenzaSenzaGradini([300, 200, 100])).toBe(-100);
    expect(pendenzaSenzaGradini([0, null, 74, 76])).toBe(pendenza([0, null, 0, 2]));
    expect(pendenzaSenzaGradini([null, 42])).toBeNull();
  });
});

describe("i giri di R1, la pagina", () => {
  const giri = (elements: (number | null)[]) =>
    elements.map((n, i) => ({ closed: 100 + i, page: n === null ? null : { elements: n, animations: 0 } }));
  const residue = (mem: unknown, _group: string | null, field = "pss") =>
    typeof mem === "number" ? (field === "pss" ? mem : field === "anon" ? mem / 2 : 0) : null;

  it("gli elementi fermi danno pendenza zero, anche se la memoria sale", () => {
    const values: Record<string, number | null> = {};
    roundValues(giri(Array(15).fill(2193)), [], residue, values);
    expect(values["R1.giri.pendenza.MiB"]).toBe(1);
    expect(values["R1.giri.elementi.pendenza"]).toBe(0);
    expect(values["R1.giri.elementi.ultimo"]).toBe(2193);
    expect(values["R1.giri.animazioni.ultimo"]).toBe(0);
  });

  it("per ogni gruppo si separa la pendenza della memoria anonima da quella condivisa", () => {
    const values: Record<string, number | null> = {};
    const trend = roundValues(giri(Array(15).fill(2193)), ["app"], residue, values);
    expect(values["R1.giri.app.pendenza.MiB"]).toBe(1);
    expect(values["R1.giri.app.anon.pendenza.MiB"]).toBe(0.5);
    expect(values["R1.giri.app.shmem.pendenza.MiB"]).toBe(0);
    expect(trend["R1.giri.app.anon"]).toHaveLength(15);
    // L'insieme non ha la sua divisione: basta quella per gruppo.
    expect(values["R1.giri.anon.pendenza.MiB"]).toBeUndefined();
  });

  it("una scheda che lascia i suoi elementi a ogni giro si vede", () => {
    const values: Record<string, number | null> = {};
    const trend = roundValues(giri(Array.from({ length: 15 }, (_, i) => 2193 + 340 * i)), [], residue, values);
    expect(values["R1.giri.elementi.pendenza"]).toBe(340);
    expect(trend["R1.giri.elementi"]).toHaveLength(15);
  });

  it("un giro in cui la pagina non ha risposto resta fuori", () => {
    const values: Record<string, number | null> = {};
    // Il giro mancante non vale zero e non sposta gli altri: con 100 a giro
    // la pendenza resta 100, ed è nella serie come `null` al suo posto.
    const trend = roundValues(giri([2000, null, 2200, 2300]), [], residue, values);
    expect(values["R1.giri.elementi.pendenza"]).toBe(100);
    expect(trend["R1.giri.elementi"]).toEqual([2000, null, 2200, 2300]);
  });
});

describe("i giri di R1", () => {
  it("sono quindici di serie e quelli di --rounds quando si chiedono", () => {
    expect(r1Rounds(undefined)).toBe(15);
    expect(r1Rounds("120")).toBe(120);
  });

  it("un numero di giri che non si può misurare ferma il banco invece di cambiare la misura", () => {
    // Un giro solo non ha pendenza; `--rounds` senza valore arriva come "true".
    for (const sbagliato of ["1", "0", "-3", "2.5", "true", "", "501"]) {
      expect(() => r1Rounds(sbagliato)).toThrow(/--rounds/);
    }
  });
});
