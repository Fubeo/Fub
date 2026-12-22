import { afterEach, describe, expect, it, vi } from "vitest";
import { gergoIn } from "../../i18n/gergo";
import { filterFunctions, type FunctionInfo } from "./dialogs/function";
import { functionTexts } from "./funzioni";
import { ARGUMENTS, ARGUMENTS_OF, DESCRIPTIONS } from "./funzioni-italiano";
import funzioni from "./funzioni.generated.json";

/// I sorgenti del motore che dichiarano le funzioni e le loro firme.
const SOURCES: Record<string, string> = {
  ...import.meta.glob("../../../../../vendor/gridcraft/crates/functions/src/*.rs", { query: "?raw", import: "default", eager: true }),
  ...import.meta.glob("../../../../../vendor/gridcraft/crates/engine/src/cmd/formulas.rs", { query: "?raw", import: "default", eager: true }),
};

/// Le firme (`SUM(number1, [number2], ...)`) scritte nel motore, per nome. Di
/// un nome che ne ha due vale la prima: `formulas.rs` aggiunge soltanto le
/// funzioni che le altre sorgenti non hanno.
function engineSignatures(): Map<string, string> {
  const found = new Map<string, string>();
  for (const text of Object.values(SOURCES)) {
    for (const [, signature, name] of text.matchAll(/"(([A-Z][A-Z0-9.]*)\([^"]*\))"/g)) {
      if (!found.has(name!)) found.set(name!, signature!);
    }
  }
  return found;
}

const argumentsOf = (signature: string): string[] => signature.slice(signature.indexOf("(")).match(/[A-Za-z_]+/g) ?? [];
const names = funzioni.funzioni;
const signatures = engineSignatures();

describe("le spiegazioni delle funzioni in italiano", () => {
  it("ce n'è una per ogni funzione del motore, e nessuna in più", () => {
    expect(names.filter((name) => !(name in DESCRIPTIONS))).toEqual([]);
    expect(Object.keys(DESCRIPTIONS).filter((name) => !names.includes(name))).toEqual([]);
  });

  it("ogni argomento delle firme del motore ha il suo nome, e nessuno in più", () => {
    // Se il motore scrivesse le firme in un altro modo, qui non se ne
    // troverebbero e la prova non direbbe più niente: ci devono essere tutte.
    expect(names.filter((name) => !signatures.has(name))).toEqual([]);
    // Una parola comune serve se almeno una funzione non ne ha una sua.
    const used = new Set(names.flatMap((name) => argumentsOf(signatures.get(name)!).filter((word) => !(word in (ARGUMENTS_OF[name] ?? {})))));
    expect([...used].filter((word) => !(word in ARGUMENTS))).toEqual([]);
    expect(Object.keys(ARGUMENTS).filter((word) => !used.has(word))).toEqual([]);
  });

  it("i nomi propri di una funzione sono di funzioni e argomenti che il motore ha, e diversi da quelli comuni", () => {
    const stray = Object.entries(ARGUMENTS_OF).flatMap(([name, own]) => {
      const words = names.includes(name) ? argumentsOf(signatures.get(name)!) : [];
      return Object.keys(own).filter((word) => !words.includes(word) || own[word] === ARGUMENTS[word]).map((word) => `${name}: ${word}`);
    });
    expect(stray).toEqual([]);
    expect(Object.keys(ARGUMENTS_OF).filter((name) => !names.includes(name))).toEqual([]);
  });

  it("due argomenti diversi di una funzione non prendono lo stesso nome", () => {
    const clashes = names.filter((name) => {
      const words = new Set(argumentsOf(signatures.get(name)!));
      return new Set([...words].map((word) => ARGUMENTS_OF[name]?.[word] ?? ARGUMENTS[word])).size < words.size;
    });
    expect(clashes).toEqual([]);
  });

  it("sono frasi di una riga, senza il gergo del codice, e i nomi una parola", () => {
    for (const [name, text] of Object.entries(DESCRIPTIONS)) {
      expect(text, name).toMatch(/^\p{Lu}[^\n]{5,118}[.]$/u);
      expect(gergoIn(text), name).toEqual([]);
    }
    for (const [word, text] of [ARGUMENTS, ...Object.values(ARGUMENTS_OF)].flatMap((each) => Object.entries(each))) expect(text, word).toMatch(/^[\p{L}_]+$/u);
  });
});

describe("i testi di una funzione nella lingua dell'interfaccia", () => {
  afterEach(() => vi.unstubAllGlobals());

  const spec = (name: string, signature: string, description: string): FunctionInfo => ({ name, category: "All", signature, description });
  const SUM = spec("SUM", "SUM(number1, [number2], ...)", "Adds all the numbers in the arguments.");
  const PMT = spec("PMT", "PMT(rate, nper, pv, [fv], [type])", "Periodic payment for a loan or annuity with constant payments and rate.");
  const COUNTIF = spec("COUNTIF", "COUNTIF(range, criteria)", "Counts the cells that meet a condition.");
  const PROB = spec("PROB", "PROB(x_range, prob_range, lower_limit, [upper_limit])", "Probability that values fall between two limits.");
  const NEW = spec("NEWFN", "NEWFN(thing)", "Does a new thing.");
  const ALL = [SUM, PMT, COUNTIF, PROB, NEW];

  it("in italiano la spiegazione e gli argomenti sono tradotti; ciò che manca resta del motore", async () => {
    vi.stubGlobal("navigator", { language: "it-IT" });
    const texts = await functionTexts();
    expect(texts.description(SUM)).toBe("Somma i numeri indicati.");
    expect(texts.signature(SUM)).toBe("SOMMA(numero1; [numero2]; ...)");
    expect(texts.signature(SUM, "SUM")).toBe("SUM(numero1; [numero2]; ...)");
    expect(texts.signature(PMT)).toBe("RATA(tasso; num_periodi; val_attuale; [val_futuro]; [tipo])");
    // Il nome proprio della funzione vince su quello comune.
    expect(texts.signature(spec("GESTEP", "GESTEP(number, [step])", ""))).toBe("GESTEP(numero; [soglia])");
    expect(texts.signature(spec("SEQUENCE", "SEQUENCE(rows, [columns], [start], [step])", ""), "SEQUENCE")).toBe("SEQUENCE(righe; [colonne]; [inizio]; [passo])");
    expect(texts.description(NEW)).toBe("Does a new thing.");
    expect(texts.signature(NEW)).toBe("NEWFN(thing)");
  });

  it("in inglese sono quelli del motore", async () => {
    vi.stubGlobal("navigator", { language: "en-US" });
    const texts = await functionTexts();
    for (const each of ALL) {
      expect(texts.description(each)).toBe(each.description);
      expect(texts.signature(each)).toBe(each.signature);
    }
  });

  it("la ricerca in italiano trova le parole italiane, quelle inglesi e i nomi", async () => {
    vi.stubGlobal("navigator", { language: "it-IT" });
    const texts = await functionTexts();
    const found = (typed: string): string[] => filterFunctions(ALL, [], "recent", typed, texts).map((each) => each.name);
    expect(found("prestito")).toEqual(["PMT"]);
    expect(found("conta celle")).toEqual(["COUNTIF"]);
    expect(found("Probabilita")).toEqual(["PROB"]);
    expect(found("loan or annuity")).toEqual(["PMT"]);
    expect(found("rata")).toEqual(["PMT"]);
    expect(found("pmt")).toEqual(["PMT"]);
    expect(found("zebra")).toEqual([]);
  });

  it("la ricerca in inglese non guarda le frasi italiane", async () => {
    vi.stubGlobal("navigator", { language: "en-US" });
    const texts = await functionTexts();
    const found = (typed: string): string[] => filterFunctions(ALL, [], "all", typed, texts).map((each) => each.name);
    expect(found("prestito")).toEqual([]);
    expect(found("loan")).toEqual(["PMT"]);
    expect(found("counts cells")).toEqual([]);
  });
});
