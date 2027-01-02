// La proprietà proposta per le corsie di una Bacheca e per la data di un
// Calendario che il file non dice ancora (IMP-3809, IMP-3810).
import { describe, expect, it } from "vitest";
import type { BaseRow } from "./data";
import { byDatedRows, defaultDateKey, defaultLaneKey, isDay } from "./view-keys";

const day = (d: number) => ({ kind: "date", value: { year: 2026, month: 11, day: d, time: null } });
const row = (doc: string, properties: Record<string, unknown>): BaseRow => ({ doc, values: {}, properties });

describe("le corsie proposte", () => {
  const rows = [
    row("a.md", { scadenza: day(10), cliente: "Rossi", stato: "da fare", ore: 2, fatta: false, tag: ["fisco"] }),
    row("b.md", { scadenza: day(14), cliente: "Bianchi", stato: "in corso", ore: 3, fatta: true, tag: ["fisco"] }),
    row("c.md", { scadenza: day(17), cliente: "Verdi", stato: "da fare", ore: 2, fatta: false, tag: ["lavoro"] }),
  ];

  it("mai una data, un numero o una casella; la prima di testo con pochi valori", () => {
    expect(defaultLaneKey(["scadenza", "ore", "fatta", "cliente", "stato"], rows)).toBe("stato");
  });

  it("una lista con pochi valori fa corsie", () => {
    expect(defaultLaneKey(["scadenza", "tag", "cliente"], rows)).toBe("tag");
  });

  it("se nessuna ha pochi valori, quella che ne ha meno", () => {
    const unique = [row("a.md", { cliente: "Rossi", titolo: "x" }), row("b.md", { cliente: "Bianchi", titolo: "y" })];
    expect(defaultLaneKey(["cliente", "titolo"], unique)).toBe("cliente");
  });

  // UX-1808: la Base «Progetti» con «approvato» (sì/no) prima di «stato».
  const progetti = [
    row("a.md", { approvato: false, stato: "In corso", responsabile: "Anna", fase: "1" }),
    row("b.md", { approvato: true, stato: "Da fare", responsabile: "Anna", fase: "1" }),
    row("c.md", { approvato: false, stato: "In corso", responsabile: "Bruno", fase: "2" }),
    row("d.md", { approvato: true, stato: "Fatto", responsabile: "Bruno", fase: "2" }),
  ];

  it("una proprietà che si chiama stato o status vince sulla casella e sulle altre con pochi valori", () => {
    expect(defaultLaneKey(["approvato", "responsabile", "stato"], progetti)).toBe("stato");
    const status = progetti.map((each) => row(each.doc, { approvato: each.properties.approvato, fase: each.properties.fase, Status: each.properties.stato }));
    expect(defaultLaneKey(["approvato", "fase", "Status"], status)).toBe("Status");
    expect(defaultLaneKey(["approvato", "fase", "prop.stato"], progetti.map((each) => row(each.doc, { ...each.properties, "prop.stato": each.properties.stato })))).toBe("prop.stato");
  });

  it("senza stato, una con pochi valori distinti prima della casella sì/no", () => {
    expect(defaultLaneKey(["approvato", "responsabile"], progetti)).toBe("responsabile");
  });

  it("la casella sì/no solo se non c'è di meglio; mescolata al testo non conta", () => {
    expect(defaultLaneKey(["approvato", "scadenza"], [...progetti, row("e.md", { scadenza: day(1) })])).toBe("approvato");
    const mixed = [row("a.md", { approvato: true }), row("b.md", { approvato: "forse" }), row("c.md", { approvato: "forse" })];
    expect(defaultLaneKey(["approvato"], mixed)).toBeNull();
  });

  it("una proprietà con anche una sola data non conta, e senza testo non c'è proposta", () => {
    const mixed = [row("a.md", { quando: "presto" }), row("b.md", { quando: day(3) }), row("c.md", { quando: "presto" })];
    expect(defaultLaneKey(["quando"], mixed)).toBeNull();
    expect(defaultLaneKey(["scadenza", "ore"], rows)).toBeNull();
    expect(defaultLaneKey([], rows)).toBeNull();
  });
});

describe("la data proposta", () => {
  const rows = [
    row("a.md", { "chiusa il": day(1), scadenza: day(10) }),
    row("b.md", { scadenza: day(14) }),
    row("c.md", { scadenza: day(17), inizio: "domani" }),
  ];

  it("la proprietà data che più note della vista hanno, non la prima", () => {
    expect(defaultDateKey(["chiusa il", "scadenza"], rows)).toBe("scadenza");
    expect(byDatedRows(["chiusa il", "inizio", "scadenza"], rows)).toEqual(["scadenza", "chiusa il", "inizio"]);
  });

  it("un elenco di date non sta in un giorno: non conta", () => {
    const dates = { kind: "list", value: [day(1), day(2)] };
    const listed = [row("a.md", { tappe: dates, inizio: day(3) }), row("b.md", { tappe: dates })];
    expect(byDatedRows(["tappe", "inizio"], listed)).toEqual(["inizio", "tappe"]);
    expect([isDay(dates), isDay(day(1)), isDay(undefined)]).toEqual([false, true, false]);
  });

  it("a pari numero vale l'ordine; senza proprietà data non c'è proposta", () => {
    expect(defaultDateKey(["b", "a"], [row("x.md", { a: day(1), b: day(2) })])).toBe("b");
    expect(defaultDateKey([], rows)).toBeNull();
  });
});
