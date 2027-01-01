import { afterEach, describe, expect, it, vi } from "vitest";
import { exactTime, relativeTime, relativeTimeLasts } from "./when";

// L'orologio del banco: il 19 agosto 2026 alle 9:30, ora di Roma.
const NOW = new Date("2026-08-19T09:30:00+02:00").getTime();

const setLanguage = (language: string) => vi.stubGlobal("navigator", { language });

afterEach(() => vi.unstubAllGlobals());

describe("l'ora relativa", () => {
  it("adesso, poi i minuti, poi l'ora senza secondi, poi la data", () => {
    setLanguage("it");
    expect(relativeTime(NOW - 10_000, NOW)).toBe("adesso");
    expect(relativeTime(NOW - 2 * 60_000, NOW)).toBe("2 min fa");
    expect(relativeTime(NOW - 59 * 60_000, NOW)).toBe("59 min fa");
    const hourAgo = relativeTime(NOW - 2 * 3_600_000, NOW);
    expect(hourAgo).toMatch(/^\d{2}:\d{2}$/);
    expect(relativeTime(NOW - 3 * 86_400_000, NOW)).toMatch(/ago|\d{2}:\d{2}/);
    expect(relativeTime(NOW - 3 * 86_400_000, NOW)).not.toBe(hourAgo);
  });

  it("con un anno diverso da quello in corso, l'anno si legge", () => {
    setLanguage("it");
    const lastYear = new Date("2025-08-18T23:19:00+02:00").getTime();
    const twoYearsAgo = new Date("2024-08-18T23:28:00+02:00").getTime();
    const thisYear = new Date("2026-08-18T23:19:00+02:00").getTime();
    expect(relativeTime(lastYear, NOW)).toContain("2025");
    expect(relativeTime(twoYearsAgo, NOW)).toContain("2024");
    expect(relativeTime(thisYear, NOW)).not.toContain("2026");
    // Il 2 gennaio, il 31 dicembre di due giorni prima è dell'anno scorso.
    const newYear = new Date("2027-01-02T10:00:00+01:00").getTime();
    expect(relativeTime(new Date("2026-12-31T10:00:00+01:00").getTime(), newYear)).toContain("2026");
    setLanguage("en");
    expect(relativeTime(twoYearsAgo, NOW)).toContain("2024");
  });

  it("parla la lingua della shell, e i secondi restano nel suggerimento", () => {
    setLanguage("en");
    expect(relativeTime(NOW - 1_000, NOW)).toBe("just now");
    expect(relativeTime(NOW - 5 * 60_000, NOW)).toBe("5 min. ago");
    expect(exactTime(NOW - 5_000)).toMatch(/:\d{2}:\d{2}/);
  });
});

describe("quanto dura ciò che l'ora relativa dice", () => {
  it("fino all'istante detto la frase è la stessa, e lì cambia", () => {
    setLanguage("it");
    const noon = new Date(2026, 7, 19, 12, 0).getTime();
    for (const ago of [0, 10_000, 45_000, 89_000, 90_000, 10 * 60_000, 59.7 * 60_000, 3_600_000, 3 * 3_600_000]) {
      const when = noon - ago;
      const lasts = relativeTimeLasts(when, noon)!;
      expect(lasts).toBeGreaterThan(0);
      expect(relativeTime(when, noon + lasts - 1)).toBe(relativeTime(when, noon));
      expect(relativeTime(when, noon + lasts)).not.toBe(relativeTime(when, noon));
    }
  });

  it("una data di un altro giorno non scade", () => {
    const noon = new Date(2026, 7, 19, 12, 0).getTime();
    expect(relativeTimeLasts(noon - 3 * 86_400_000, noon)).toBeNull();
  });
});
