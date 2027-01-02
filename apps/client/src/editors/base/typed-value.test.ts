import { describe, expect, it } from "vitest";
import { NO_TYPES, parsePropertyTypes } from "../text/profiles/markdown/page/properties/kind";
import { backToDay, calendarState } from "./calendar";
import type { BaseRow } from "./data";
import { typedValue } from "./typed-value";

const row = (value: BaseRow["values"][string]): BaseRow => ({ doc: "a.md", values: { voto: value }, properties: {} });
const numbers = [row({ kind: "number", value: 7 }), row({ kind: "empty" })];
const typed = (text: string, rows = numbers, types = NO_TYPES) => typedValue(text, { kind: "absent" }, "voto", rows, types);

describe("il testo scritto in una cella", () => {
  it("in una cella vuota è un numero dove gli altri valori lo sono", () => {
    expect([typed("8"), typed("2.5"), typed("-1")]).toEqual([8, 2.5, -1]);
    expect([typed("007"), typed("otto"), typed("1e3"), typed("Infinity")]).toEqual(["007", "otto", "1e3", "Infinity"]);
    expect(typed("8", [row({ kind: "text", value: "x" }), row({ kind: "number", value: 7 })])).toBe("8");
    expect(typed("8", [])).toBe("8");
    // Chi ha dichiarato la specie l'ha già decisa.
    expect(typed("8", numbers, parsePropertyTypes(JSON.stringify({ version: 1, types: { voto: "text" } })))).toBe("8");
    // Un valore che c'è tiene la sua specie: la sa il comando.
    expect(typedValue("8", { kind: "value", value: { kind: "text", value: "x" } }, "voto", numbers, NO_TYPES)).toBe("8");
  });

  it("un giorno scritto su una data con l'ora tiene l'ora", () => {
    const date = { kind: "value" as const, value: { kind: "date", value: { year: 2026, month: 8, day: 10, time: { hour: 10, minute: 30, second: 0, offset_minutes: null } } } };
    const on = (text: string) => typedValue(text, date, "quando", [], NO_TYPES);
    expect(on("2026-08-12")).toBe("2026-08-12T10:30");
    for (const text of ["2026-08-12T09:00", "2026-08-12 09:00:30", "2026-08-12T09:00:00+02:00", "2026-08-12T09:00Z"]) expect(on(text)).toBe(text);
  });

  it("su una data un testo che non è una data si rifiuta: la cambierebbe in testo", () => {
    const date = { kind: "value" as const, value: { kind: "date", value: { year: 2026, month: 8, day: 10, time: null } } };
    for (const text of ["2026-02-30", "domani", "10/08/2026", "2026-08-10T25:00", "2026-08-10 alle 9"]) expect(() => typedValue(text, date, "quando", [], NO_TYPES), text).toThrow("Non è una data");
    // Dove non c'era una data il testo resta testo.
    expect(typedValue("domani", { kind: "absent" }, "quando", [], NO_TYPES)).toBe("domani");
  });
});

describe("il calendario dopo uno spostamento non riuscito", () => {
  it("resta sul mese che si guarda se il giorno della nota si vede già", () => {
    const state = calendarState("2026-09-15");
    // Il 31 agosto 2026 è un lunedì: apre la prima settimana di settembre.
    backToDay(state, "2026-08-31");
    expect([state.month, state.focus]).toEqual([9, "2026-09-15"]);
    backToDay(state, "2026-07-05");
    expect([state.month, state.focus]).toEqual([7, "2026-07-05"]);
  });
});
