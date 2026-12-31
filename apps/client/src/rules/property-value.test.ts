import { describe, expect, it } from "vitest";
import { plainProperty, propertiesInFileOrder } from "./property-value";

const date = (time: unknown) => ({ kind: "date", value: { year: 2026, month: 8, day: 12, time } });

describe("il valore semplice di una proprietà", () => {
  it("ogni specie del contratto", () => {
    expect(plainProperty({ kind: "text", value: "🐙" })).toBe("🐙");
    expect(plainProperty({ kind: "number", value: 3 })).toBe(3);
    expect(plainProperty({ kind: "bool", value: false })).toBe(false);
    expect(plainProperty({ kind: "empty" })).toBeNull();
    expect(plainProperty({ kind: "list", value: [{ kind: "text", value: "a" }, date(null)] })).toEqual(["a", "2026-08-12"]);
    expect(plainProperty({ kind: "unknown", value: { a: 1 } })).toEqual({ a: 1 });
    expect(plainProperty(undefined)).toBeNull();
  });

  it("una data con l'ora tiene ora e fuso", () => {
    const time = { hour: 10, minute: 30, second: 0, offset_minutes: 120 };
    expect(plainProperty(date(time))).toBe("2026-08-12T10:30+02:00");
    expect(plainProperty(date({ ...time, second: 5, offset_minutes: -210 }))).toBe("2026-08-12T10:30:05-03:30");
    expect(plainProperty(date({ ...time, offset_minutes: 0 }))).toBe("2026-08-12T10:30Z");
    expect(plainProperty(date({ ...time, offset_minutes: null }))).toBe("2026-08-12T10:30");
  });

  it("un link torna com'è scritto", () => {
    const wiki = (heading: string | null, block: string | null) => ({ kind: "link", value: { kind: "wiki", value: { page: "Ada", heading, block } } });
    expect(plainProperty(wiki(null, null))).toBe("[[Ada]]");
    expect(plainProperty(wiki("Vita", null))).toBe("[[Ada#Vita]]");
    expect(plainProperty(wiki(null, "b1"))).toBe("[[Ada#^b1]]");
    expect(plainProperty({ kind: "link", value: { kind: "url", value: "https://fub.example" } })).toBe("https://fub.example");
  });

  it("un valore già semplice passa intatto", () => {
    for (const value of ["a", 2, true, null]) expect(plainProperty(value)).toBe(value);
    expect(plainProperty(["a"])).toEqual(["a"]);
  });
});

describe("l'ordine del file", () => {
  const keys = (source: string) => propertiesInFileOrder([{ key: "a" }, { key: "b c" }, { key: "z" }], source).map((p) => p.key);
  it("segue le chiavi del frontmatter, anche fra virgolette", () => {
    expect(keys("---\nz: 1\n\"b c\":\n  - a: 2\na: 3\n---\n")).toEqual(["z", "b c", "a"]);
    expect(keys("\uFEFF---\r\nb c: 1\r\nz: 2\r\n---\r\na: 1")).toEqual(["b c", "z", "a"]);
  });
  it("senza frontmatter resta quello dell'indice", () => {
    expect(keys("z: 1\na: 2")).toEqual(["a", "b c", "z"]);
    expect(keys("")).toEqual(["a", "b c", "z"]);
  });
});
