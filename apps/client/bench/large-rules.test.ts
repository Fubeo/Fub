// **Il presidio dei passi ripetuti del banco delle scene grandi**: la mediana
// lascia passare un campione storto e non una lentezza vera.
//
// Il banco vero (`large.mjs`) apre un browser e non gira qui; qui gira il suo
// giudizio, `large-rules.mjs`. I numeri imitano la CI: il tasto V a 49 900
// elementi costa meno di 60 ms, e un giro con tre compiti lunghi del runner
// nella finestra lo ha portato a 184.
import { describe, expect, it } from "vitest";
import { CONFIRM_REPEATS, OPEN_BASE, REPEATS, judgeConfirmed, judgeSamples, median, needsConfirm, openLimit, worst } from "./large-rules.mjs";

describe("i passi ripetuti del banco delle scene grandi", () => {
  it("si ripetono un numero dispari di volte", () => {
    expect(REPEATS).toBeGreaterThanOrEqual(3);
    expect(REPEATS % 2).toBe(1);
  });

  it("un campione storto su tre non fa rosso", () => {
    const judged = judgeSamples([60, 184, 58], 100);
    expect(judged.pass).toBe(true);
    expect(judged.medianMs).toBe(60);
    expect(judged.samplesMs).toEqual([60, 184, 58]);
  });

  it("tre campioni lenti fanno rosso", () => {
    const judged = judgeSamples([140, 150, 135], 100);
    expect(judged.pass).toBe(false);
    expect(judged.medianMs).toBe(140);
  });

  it("due lenti su tre fanno rosso", () => {
    expect(judgeSamples([60, 184, 101], 100).pass).toBe(false);
  });

  it("la soglia stessa passa, un campione solo si giudica da sé", () => {
    expect(judgeSamples([100, 100, 100], 100).pass).toBe(true);
    expect(judgeSamples([105.2], 100).pass).toBe(false);
    expect(judgeSamples([99], 100).pass).toBe(true);
  });

  it("con soglie diverse giudica lo scarto di ciascun campione", () => {
    // Il secondo giro ridisegna la vista, e ha la soglia dell'assestamento.
    expect(judgeSamples([90, 250, 95], [100, 300, 100]).pass).toBe(true);
    expect(judgeSamples([120, 250, 130], [100, 300, 100]).pass).toBe(false);
    expect(() => judgeSamples([1, 2], [100])).toThrow(RangeError);
  });

  it("un compito lungo fuori dai passi in un giro solo non fa rosso, in tutti sì", () => {
    // Il peggiore di ogni giro, 0 se non ce n'è; la soglia è quella di un
    // compito lungo, 50 ms. In CI: 74 ms al terzo giro della scelta.
    const perRound = [[], [], [74, 51]].map(worst);
    expect(perRound).toEqual([0, 0, 74]);
    expect(judgeSamples(perRound, 50).pass).toBe(true);
    // Il compito di 80 ms piantato in ogni giro, come fa la prova del banco.
    expect(judgeSamples([[80], [80, 12], [80]].map(worst), 50).pass).toBe(false);
    expect(judgeSamples([0, 54, 60], 50).pass).toBe(false);
  });

  it("la mediana", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(() => median([])).toThrow(RangeError);
    expect(() => median([Number.NaN])).toThrow(RangeError);
  });
});

describe("i giri di conferma dei compiti lunghi fuori dai passi", () => {
  // Il peggiore di ogni giro della scelta a 49 900 elementi, in CI: rossi su
  // commit che non toccavano il disegno.
  const disputed = [
    [211, 0, 60],
    [81, 58, 0],
    [75, 0, 58],
  ];

  it("due giri storti su tre non bastano: se gli altri stanno sotto non è rosso", () => {
    for (const first of disputed) {
      expect(needsConfirm(first, 50), String(first)).toBe(true);
      expect(judgeConfirmed(first, [0, 0, 0, 0], 50).pass, String(first)).toBe(true);
      // Anche con un altro storto fra quelli di conferma.
      expect(judgeConfirmed(first, [0, 58, 0, 0], 50).pass, String(first)).toBe(true);
    }
  });

  it("un compito che torna in quasi ogni giro resta rosso", () => {
    expect(judgeConfirmed([211, 0, 60], [58, 61, 0, 57], 50).pass).toBe(false);
    expect(judgeConfirmed([0, 54, 60], [55, 53, 56, 58], 50).pass).toBe(false);
    // Basta la metà dei giri di conferma: sono quattro su sette.
    expect(judgeConfirmed([211, 0, 60], [58, 0, 0, 57], 50).pass).toBe(false);
  });

  it("i giri d'accordo decidono subito, senza conferma", () => {
    expect(needsConfirm([80, 80, 51], 50)).toBe(false);
    expect(judgeConfirmed([80, 80, 51], [0, 0, 0, 0], 50).pass).toBe(false);
    expect(needsConfirm([486, 0, 0], 50)).toBe(false);
    expect(judgeConfirmed([486, 0, 0], [80, 80, 80, 80], 50).pass).toBe(true);
    expect(needsConfirm([50, 50, 50], 50)).toBe(false);
  });

  it("senza i giri di conferma il rosso resta", () => {
    expect(judgeConfirmed([211, 0, 60], [], 50).pass).toBe(false);
  });

  it("i giri in tutto sono dispari", () => {
    expect((REPEATS + CONFIRM_REPEATS) % 2).toBe(1);
  });
});

describe("l'apertura dei disegni grandi, in proporzione alla macchina", () => {
  // I numeri delle corse di CI: 5 000, 20 000 e 49 900 elementi.
  const runners = [
    { cpu: "Xeon Platinum 8370C", base: 2250.5, mid: 5403.1, large: 11638 },
    { cpu: "Xeon Platinum 8573C", base: 2031.4, mid: 4619, large: 10104.6 },
    { cpu: "EPYC 7763", base: 2136.7, mid: 5251.6, large: 11057.6 },
  ];

  it("un runner lento apre in tempo, perché apre piano anche il disegno piccolo", () => {
    for (const run of runners) {
      expect(run.large, run.cpu).toBeGreaterThan(10_000);
      expect(run.large <= openLimit(49_900, 10_000, run.base).limitMs, run.cpu).toBe(true);
      expect(run.mid <= openLimit(20_000, 6_000, run.base).limitMs, run.cpu).toBe(true);
    }
  });

  it("su una macchina veloce resta la soglia fissa", () => {
    expect(openLimit(49_900, 10_000, 1_200)).toEqual({ limitMs: 10_000, scaled: false });
  });

  it("un'apertura che cresce più del disegno fa rosso anche su un runner lento", () => {
    // Il 30 % in più sul runner più lento.
    const slow = runners[0]!;
    expect(slow.large * 1.3 <= openLimit(49_900, 10_000, slow.base).limitMs).toBe(false);
  });

  it("ha un tetto, e il disegno che fa da metro tiene la sua soglia", () => {
    expect(openLimit(49_900, 10_000, 13_774).limitMs).toBe(16_000);
    expect(openLimit(OPEN_BASE, 4_000, 2_000)).toEqual({ limitMs: 4_000, scaled: false });
    expect(openLimit(49_900, 10_000, null)).toEqual({ limitMs: 10_000, scaled: false });
  });
});
