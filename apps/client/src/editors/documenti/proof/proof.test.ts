import { describe, expect, it } from "vitest";
import type { ProofIssue } from "../../core/proof";
import { followIssues, utf8Offset } from "./proof";

const issue = (start: number, end: number): ProofIssue => ({ start, end, kind: "spelling", message: "Parola sconosciuta", suggestions: [] });
const at = (text: string, word: string): ProofIssue => issue(text.indexOf(word), text.indexOf(word) + word.length);

describe("gli scarti verso il motore (T31)", () => {
  it("da unità UTF-16 a byte UTF-8: accenti, emoji, testo semplice", () => {
    expect(utf8Offset("casa", 3)).toBe(3);
    expect(utf8Offset("è bela", 2)).toBe(3);
    expect(utf8Offset("🙂 bela", 3)).toBe(5);
    expect(utf8Offset("", 0)).toBe(0);
  });
});

describe("i rilievi seguono il testo cambiato (T31)", () => {
  const text = "La casa bela e il cane brutto";
  const was = { text, issues: [at(text, "bela"), at(text, "brutto")] };
  const words = (now: string): string[] => followIssues(was, now).map((each) => now.slice(each.start, each.end));

  it("una modifica prima, in mezzo o dopo li sposta senza perderli", () => {
    expect(words(text)).toEqual(["bela", "brutto"]);
    expect(words(`Oggi ${text}`)).toEqual(["bela", "brutto"]);
    expect(words(text.replace("e il", "e anche il"))).toEqual(["bela", "brutto"]);
    expect(words(`${text} davvero`)).toEqual(["bela", "brutto"]);
  });

  it("la parola toccata perde il suo rilievo, l'altra lo tiene", () => {
    expect(words(text.replace("bela", "bella"))).toEqual(["brutto"]);
    expect(words(text.replace("bela", "belato"))).toEqual(["brutto"]);
    expect(words(text.replace("bela ", ""))).toEqual(["brutto"]);
  });

  it("uno spazio o un punto accanto alla parola non la tocca, una lettera sì", () => {
    expect(words(`${text}.`)).toEqual(["bela", "brutto"]);
    expect(words(`${text} `)).toEqual(["bela", "brutto"]);
    expect(words(`${text}x`)).toEqual(["bela"]);
    expect(words(text.replace("bela", "xbela"))).toEqual(["brutto"]);
  });

  it("tutto il testo sostituito non lascia rilievi", () => {
    expect(words("Niente di uguale")).toEqual([]);
    expect(words("")).toEqual([]);
  });
});
