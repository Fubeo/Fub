import { beforeEach, describe, expect, it, vi } from "vitest";

// Dove sta la giornaliera di un giorno (K6): il nome gemello di `daily_name`
// in `crates/fub-features/src/template.rs`, e le impostazioni rilette.

const world = vi.hoisted(() => ({
  template: [] as { spec: { key: string }; value: unknown }[],
  host: [] as { spec: { key: string }; value: unknown }[],
  events: new Map<string, ((event: { key: string }) => void)[]>(),
  system: "en-US",
  language: "en-US",
  /// Le cartelle che contengono già una nota.
  filled: [] as string[],
}));

vi.mock("../host/query", () => ({
  settings: async (plugin?: string) => (plugin === "fub.template" ? world.template : world.host),
  vaultEntries: async (_window: unknown, _kind: unknown, within: { path: string }) => {
    const items = world.filled.includes(within.path) ? [{ id: `${within.path}/x.md` }] : [];
    return { items, offset: 0, total: items.length };
  },
}));
vi.mock("./kernel", () => ({
  onEvent: (type: string, handler: (event: { key: string }) => void) => {
    world.events.set(type, [...(world.events.get(type) ?? []), handler]);
    return () => world.events.set(type, (world.events.get(type) ?? []).filter((each) => each !== handler));
  },
}));
vi.mock("./store", async (original) => ({
  ...(await original<typeof import("./store")>()),
  openVaultRoot: () => "/vault",
}));
vi.mock("./locale", async (original) => ({
  ...(await original<typeof import("./locale")>()),
  systemLocale: () => ({ language: world.system, first_day_of_week: "sunday" }),
}));
vi.mock("../i18n/strings", async (original) => ({
  ...(await original<typeof import("../i18n/strings")>()),
  languageCurrent: () => world.language,
  resolvedLanguage: () => world.language,
}));

import { currentDailyFolder, dailyDate, dailyDateIn, dailyDatesIn, dailyFormat, dailyName, dailyPath, firstWeekday, mountDates, writtenDailyFolder } from "./dates";
import { Lifetime } from "../ui/lifetime";
import { on } from "./store";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  world.template = [];
  world.host = [];
  world.events.clear();
  world.system = "en-US";
  world.language = "en-US";
  world.filled = [];
});

describe("dailyName", () => {
  it("segue il formato come note.daily", () => {
    expect(dailyName("YYYY-MM-DD", "2026-10-19", "it")).toBe("2026-10-19");
    expect(dailyName("YYYY/MMMM/YYYY-MMM-DD", "2026-10-19", "it")).toBe("2026/ottobre/2026-ott-19");
    expect(dailyName("YYYY/MM MMMM/dddd D", "2026-03-01", "en")).toBe("2026/03 March/Sunday 1");
    expect(dailyName("[Diario] YY.M.D ddd", "2024-02-29", "it")).toBe("Diario 24.2.29 gio");
    expect(dailyName("[YYYY", "2026-10-19", "it")).toBe("[2026");
  });
});

describe("dailyDateIn", () => {
  it("legge il giorno dal nome della giornaliera, e lo ricontrolla riscrivendolo", () => {
    expect(dailyDateIn("Daily", "YYYY-MM-DD", "Daily/2026-10-19.md", "it")).toBe("2026-10-19");
    expect(dailyDateIn("Diario", "YYYY/MMMM/YYYY-MMM-DD", "Diario/2026/ottobre/2026-ott-19.md", "it")).toBe("2026-10-19");
    expect(dailyDateIn("Daily", "YYYY/MM MMMM/dddd D", "Daily/2026/03 March/Sunday 1.md", "en")).toBe("2026-03-01");
    expect(dailyDateIn("Daily", "[Diario] YY.M.D ddd", "Daily/Diario 24.2.29 gio.md", "it")).toBe("2024-02-29");
  });

  it("dice null per una nota che non è una giornaliera", () => {
    // Altra cartella, senza estensione, con un punto nella cartella soltanto.
    expect(dailyDateIn("Daily", "YYYY-MM-DD", "Note/2026-10-19.md", "it")).toBeNull();
    expect(dailyDateIn("Daily", "YYYY-MM-DD", "Daily/2026-10-19", "it")).toBeNull();
    expect(dailyDateIn("Daily.v2", "YYYY-MM-DD", "Daily.v2/2026-10-19", "it")).toBeNull();
    // Un giorno che non esiste, un nome che il formato non scrive.
    expect(dailyDateIn("Daily", "YYYY-MM-DD", "Daily/2026-02-30.md", "it")).toBeNull();
    expect(dailyDateIn("Daily", "YYYY-MM-DD", "Daily/2026-1-9.md", "it")).toBeNull();
    // Il giorno della settimana sbagliato: il 1° marzo 2026 è domenica.
    expect(dailyDateIn("Daily", "dddd D MMMM YYYY", "Daily/lunedì 1 marzo 2026.md", "it")).toBeNull();
    expect(dailyDateIn("Daily", "dddd D MMMM YYYY", "Daily/domenica 1 marzo 2026.md", "it")).toBe("2026-03-01");
    expect(dailyDateIn("Daily", "YYYY-MM-DD", "Daily/Riunione.md", "it")).toBeNull();
  });
});

describe("writtenDailyFolder e dailyFormat", () => {
  it("puliscono lo scritto; vuoto è «di serie»", () => {
    expect(writtenDailyFolder(" /Diario/ ")).toBe("Diario");
    expect(writtenDailyFolder("")).toBe("");
    expect(writtenDailyFolder(undefined)).toBe("");
    // Gli spazi sono quelli di Rust: U+0085 sì, U+FEFF no.
    expect(writtenDailyFolder("\u0085")).toBe("");
    expect(writtenDailyFolder("\ufeffDiario")).toBe("\ufeffDiario");
    expect(dailyFormat("  ")).toBe("YYYY-MM-DD");
  });
});

describe("la cartella di serie delle giornaliere (UX-1806)", () => {
  async function mounted(): Promise<Lifetime> {
    world.template = [{ spec: { key: "daily.folder" }, value: "" }];
    const lifetime = new Lifetime();
    mountDates(lifetime);
    await settle();
    return lifetime;
  }

  it("in un vault nuovo segue la lingua dell'interfaccia", async () => {
    world.language = "it";
    const lifetime = await mounted();
    expect(dailyPath("2026-11-04")).toBe("Giornaliere/2026-11-04");
    world.language = "en-US";
    expect(currentDailyFolder()).toBe("Daily");
    lifetime.close();
  });

  it("in un vault che ha già «Daily» resta «Daily», anche in italiano", async () => {
    world.language = "it";
    world.filled = ["Daily"];
    const lifetime = await mounted();
    expect(dailyPath("2026-11-04")).toBe("Daily/2026-11-04");
    lifetime.close();
  });

  it("la prima giornaliera fissa il diario anche se poi cambia la lingua", async () => {
    world.language = "it";
    const lifetime = await mounted();
    world.filled = ["Giornaliere"];
    for (const handler of world.events.get("index_updated") ?? []) handler({ key: "" });
    await settle();
    world.language = "en-US";
    expect(currentDailyFolder()).toBe("Giornaliere");
    lifetime.close();
  });
});

describe("mountDates", () => {
  it("legge cartella, formato e primo giorno, e li rilegge quando cambiano", async () => {
    world.template = [
      { spec: { key: "daily.folder" }, value: "Diario" },
      { spec: { key: "daily.format" }, value: "YYYY/YYYY-MM-DD" },
    ];
    world.host = [{ spec: { key: "locale.first-day-of-week" }, value: "" }];
    const lifetime = new Lifetime();
    const told = vi.fn();
    const forget = on("dates", told);
    mountDates(lifetime);
    await settle();
    expect(dailyPath("2026-11-04")).toBe("Diario/2026/2026-11-04");
    // Chi mostra le note del giorno lo viene a sapere, e solo quando cambia.
    expect(told).toHaveBeenCalledTimes(1);
    for (const handler of world.events.get("setting_changed") ?? []) handler({ key: "daily.format" });
    await settle();
    expect(told).toHaveBeenCalledTimes(1);
    forget();
    // Vuoto è «come il sistema».
    expect(firstWeekday()).toBe(7);
    // IMP-4801: Fub in italiano su un sistema in inglese americano. La domenica
    // è della lingua del sistema; chi legge in italiano comincia dal lunedì,
    // come conta il kernel. La stessa lingua con un'altra regione resta sua.
    world.language = "it";
    expect(firstWeekday()).toBe(1);
    world.language = "en-GB";
    expect(firstWeekday()).toBe(7);

    world.host = [{ spec: { key: "locale.first-day-of-week" }, value: "monday" }];
    for (const handler of world.events.get("setting_changed") ?? []) handler({ key: "locale.first-day-of-week" });
    await settle();
    expect(firstWeekday()).toBe(1);

    lifetime.close();
    expect(dailyPath("2026-11-04")).toBe("Daily/2026-11-04");
    expect(world.events.get("setting_changed")).toEqual([]);
  });
});

describe("dailyDatesIn", () => {
  async function mounted(folder: string, format: string): Promise<Lifetime> {
    world.language = "it";
    world.template = [
      { spec: { key: "daily.folder" }, value: folder },
      { spec: { key: "daily.format" }, value: format },
    ];
    const lifetime = new Lifetime();
    mountDates(lifetime);
    await settle();
    return lifetime;
  }

  it("risponde solo per la cartella delle giornaliere, e legge come dailyDate", async () => {
    const lifetime = await mounted("Vita/Diario", "YYYY-MM-DD");
    for (const folder of ["", "Vita", "Diario", "Vita/Diario/2026", "Vita/Diario2"]) expect(dailyDatesIn(folder), folder).toBeNull();
    const read = dailyDatesIn("Vita/Diario")!;
    expect(read("Vita/Diario/2026-10-19.md")).toBe("2026-10-19");
    expect(read("Vita/Diario/Riunione.md")).toBeNull();
    lifetime.close();
  });

  it("con le barre nel formato risponde solo alla profondità dove stanno le note", async () => {
    const lifetime = await mounted("Diario", "YYYY/MM MMMM/YYYY-MM-DD");
    for (const folder of ["", "Diario", "Diario/2026", "Diario/2026/10 ottobre/Altro"]) expect(dailyDatesIn(folder), folder).toBeNull();
    const note = "Diario/2026/10 ottobre/2026-10-19.md";
    expect(dailyDatesIn("Diario/2026/10 ottobre")!(note)).toBe("2026-10-19");
    expect(dailyDate(note)).toBe("2026-10-19");
    // La cartella del mese sbagliato: il nome non è quello che il formato scrive.
    expect(dailyDatesIn("Diario/2026/11 novembre")!("Diario/2026/11 novembre/2026-10-19.md")).toBeNull();
    lifetime.close();
  });

  it("una barra fra parentesi quadre è una cartella come le altre", async () => {
    const lifetime = await mounted("Diario", "[Anni/]YYYY/MM-DD");
    expect(dailyDatesIn("Diario/2026")).toBeNull();
    expect(dailyDatesIn("Diario/Anni/2026")!("Diario/Anni/2026/10-19.md")).toBe("2026-10-19");
    lifetime.close();
  });

  it("la cartella vuota è quella di serie, e segue la lingua", async () => {
    const lifetime = await mounted("", "D MMMM YYYY");
    expect(dailyDatesIn("")).toBeNull();
    expect(dailyDatesIn("Giornaliere")!("Giornaliere/1 marzo 2026.md")).toBe("2026-03-01");
    world.language = "en-US";
    expect(dailyDatesIn("Giornaliere")).toBeNull();
    expect(dailyDatesIn("Daily")!("Daily/1 March 2026.md")).toBe("2026-03-01");
    lifetime.close();
  });
});
