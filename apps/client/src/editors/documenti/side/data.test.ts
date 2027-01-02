// I dati dei pannelli laterali letti dal motore (Piano 7 T29), senza DOM.
import { describe, expect, it } from "vitest";
import type { DocPos } from "../engine/protocol";
import { asksDocName, cleanSignerName, docSignature } from "./author";
import { commentsOf, propertiesOf, readChanges, readComments, readInfo, revisionsOf, type EngineChange } from "./data";

const at = (off: number, block = 0): DocPos => ({ story: "body", path: [block], off });

const change = (kind: string, start: number, end: number, text: string, author: string | null = "Anna"): EngineChange => ({
  kind,
  start: at(start),
  end: at(end),
  text,
  author,
  date: null,
});

describe("editors/documenti/side/data (Piano 7 T29)", () => {
  it("una cancellazione seguita dall'inserzione dello stesso autore è una parola cambiata", () => {
    const items = revisionsOf([change("delete", 4, 9, "rosso"), change("insert", 9, 13, "blu"), change("format", 20, 25, "grassetto")]);
    expect(items.map((item) => item.kind)).toEqual(["rep", "fmt"]);
    expect(items[0]).toMatchObject({ text: "rosso", text2: "blu", span: { anchor: at(4), focus: at(13) } });
    expect(items[1]).toMatchObject({ id: "2", span: { anchor: at(20), focus: at(25) } });
  });

  it("autori diversi, o tratti che non si toccano, restano due voci", () => {
    expect(revisionsOf([change("delete", 4, 9, "a"), change("insert", 9, 10, "b", "Bruno")]).map((item) => item.kind)).toEqual(["del", "ins"]);
    expect(revisionsOf([change("delete", 4, 9, "a"), change("insert", 11, 12, "b")]).map((item) => item.kind)).toEqual(["del", "ins"]);
    expect(revisionsOf([change("moveFrom", 0, 1, "x"), change("moveTo", 5, 6, "x"), change("paragraph", 7, 7, "")]).map((item) => item.kind)).toEqual(["del", "ins", "other"]);
  });

  it("le risposte vanno sotto il loro commento; una risposta orfana resta un filo", () => {
    const threads = commentsOf([
      { id: 1, author: "Anna", date: null, resolved: false, parent: null, text: "Rivedere", anchor: at(3), end: at(8), quote: "parola", at: { page: 0, x: 1, top: 2, height: 3, margin: 70 } },
      { id: 2, author: "Bruno", date: null, resolved: false, parent: 1, text: "Fatto", anchor: null, end: null, quote: "", at: null },
      { id: 3, author: "Carla", date: null, resolved: true, parent: 99, text: "Sola", anchor: null, end: null, quote: "", at: null },
    ]);
    expect(threads.map((thread) => thread.id)).toEqual(["1", "3"]);
    expect(threads[0]!.replies).toEqual([{ author: "Bruno", when: "", text: "Fatto" }]);
    expect(threads[0]!.anchor).toEqual(at(3));
    expect(threads[1]!.done).toBe(true);
    expect(threads[0]).toMatchObject({ quote: "parola", end: at(8), at: { page: 0, x: 1, top: 2, height: 3, margin: 70 } });
  });

  it("una risposta a una risposta sta nello stesso filo, e un giro di genitori non nasconde niente", () => {
    const one = (id: number, parent: number | null) => ({ id, author: "Anna", date: null, resolved: false, parent, text: `n${id}`, anchor: null, end: null, quote: "", at: null });
    const threads = commentsOf([one(4, 3), one(1, null), one(2, 1), one(3, 2), one(7, 8), one(8, 7), one(9, 9)]);
    expect(threads.map((thread) => [thread.text, thread.replies.map((reply) => reply.text)])).toEqual([
      ["n1", ["n4", "n2", "n3"]],
      ["n7", ["n8"]],
      ["n9", []],
    ]);
  });

  it("le proprietà vengono dal file e dai conti dei pannelli", () => {
    const info = readInfo({
      pages: 4,
      words: 900,
      paragraphs: 31,
      comments: 2,
      trackChanges: true,
      properties: { title: "  Comunicato  ", creator: "Anna", lastModifiedBy: "Bruno", created: "", modified: "nonsense" },
    })!;
    expect(info.trackChanges).toBe(true);
    const data = propertiesOf(info, 5, 1);
    expect(data).toMatchObject({ title: "Comunicato", author: "Anna", lastModifiedBy: "Bruno", created: "", pages: 4, words: 900, paragraphs: 31, revisions: 5, comments: 1 });
    // Una data che non si legge resta com'è scritta, invece di sparire.
    expect(data.modified).toBe("nonsense");
  });

  it("i lettori non si fidano di ciò che arriva", () => {
    expect(readChanges(null)).toEqual([]);
    expect(readChanges([{ kind: "insert", start: at(0) }, { kind: "insert", start: at(0), end: at(1), text: 3 }])).toEqual([
      { kind: "insert", start: at(0), end: at(1), text: "", author: null, date: null },
    ]);
    expect(readComments([{ id: "1" }, { id: 2, date: "", anchor: { off: 1 }, end: 4, quote: 5, at: { page: 0, x: "1", top: 2, height: 3, margin: 70 } }])).toEqual([
      { id: 2, author: "", date: null, resolved: false, parent: null, text: "", anchor: null, end: null, quote: "", at: null },
    ]);
    expect(readInfo("x")).toBeNull();
    expect(readInfo({ pages: Number.NaN })).toMatchObject({ pages: 0, trackChanges: false, properties: { title: "" } });
  });

  it("la firma è il nome, le iniziali o «Anonimo»; il nome si chiede solo se il vault firma", () => {
    expect(docSignature({ name: " Anna  Maria Bianchi ", mode: "nome" }, "Anonimo")).toBe("Anna Maria Bianchi");
    expect(docSignature({ name: "anna maria bianchi", mode: "iniziali" }, "Anonimo")).toBe("AM");
    expect(docSignature({ name: "Anna", mode: "niente" }, "Anonimo")).toBe("Anonimo");
    expect(docSignature({ name: "  ", mode: "nome" }, "Anonimo")).toBe("Anonimo");
    expect(cleanSignerName("Anna\nBianchi\t")).toBe("Anna Bianchi");
    expect(asksDocName({ name: "", mode: "nome" })).toBe(true);
    expect(asksDocName({ name: "", mode: "niente" })).toBe(false);
    expect(asksDocName({ name: "Anna", mode: "iniziali" })).toBe(false);
  });
});
