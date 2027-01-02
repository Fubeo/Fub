// @vitest-environment happy-dom
// Di quale domanda sono le righe che si vedono: «Invio» apre il primo risultato
// del testo scritto, «Mostra altri» continua la stessa domanda con le stesse
// opzioni, una ricerca che arriva da fuori si legge nella sintassi della barra.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { asked, opened, answers } = vi.hoisted(() => {
  document.body.innerHTML = `
    <nav id="views-ribbon"></nav>
    <div id="views-left"></div>
    <section id="files-panel"></section>
    <section id="search-panel">
      <input id="search-input">
      <div id="search-summary"></div>
      <ul id="search-results"></ul>
    </section>`;
  return {
    asked: [] as { expression: string; limit: number }[],
    opened: [] as string[],
    /// Quanto tarda la risposta, in millisecondi.
    answers: { after: 0, total: 1, indexing: "ready" },
  };
});

vi.mock("../state/document-controller", () => ({
  openDocument: async (doc: string) => (opened.push(doc), true),
  reveal: () => {},
}));
vi.mock("../ui/panel-host", () => ({ registerPanel: () => {}, unregisterPanel: () => {}, refreshOn: () => [] }));
vi.mock("../ui/palette", () => ({ planLines: () => [], deliverOutcome: async () => {} }));
vi.mock("../state/palette-host", () => ({ paletteHost: { flushPendingSave: async () => [] } }));
vi.mock("../host/query", async (original) => ({
  ...(await original<typeof import("../host/query")>()),
  // Ogni domanda trova una nota che porta il suo nome.
  matchingDocuments: async (expression: unknown, window: { limit: number }) => {
    const text = JSON.stringify(expression);
    asked.push({ expression: text, limit: window.limit });
    if (answers.after > 0) await new Promise((done) => setTimeout(done, answers.after));
    const doc = `${/prima|seconda|tag|foto/.exec(text)?.[0] ?? "nota"}.md`;
    return { items: [{ doc, occurrences: [] }], offset: 0, total: answers.total };
  },
  vaultStatus: async () => ({ indexing: answers.indexing }),
  entryTimes: async () => ({}),
}));

import { emit } from "../state/store";
import { openLifetime, type Lifetime } from "../ui/lifetime";
import { mountSearch, searchFor } from "./search";
import { showPanel } from "./sidebar";

const input = () => document.getElementById("search-input") as HTMLInputElement;
const last = () => asked[asked.length - 1]!;

function write(text: string): void {
  input().value = text;
  input().dispatchEvent(new Event("input"));
}

function enter(): void {
  input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
}

function option(glyph: string): HTMLButtonElement {
  return [...document.querySelectorAll<HTMLButtonElement>(".search-option")].find((b) => b.textContent === glyph)!;
}

let lifetime: Lifetime;

beforeEach(async () => {
  vi.useFakeTimers();
  answers.after = 0;
  answers.total = 1;
  answers.indexing = "ready";
  lifetime = openLifetime();
  mountSearch(lifetime);
  emit("vault", "/risposte");
  write("prima");
  await vi.advanceTimersByTimeAsync(400);
  asked.length = 0;
  opened.length = 0;
});

afterEach(() => {
  lifetime.close();
  vi.useRealTimers();
});

describe("Invio nella casella", () => {
  it("con la risposta pronta apre il suo primo risultato", async () => {
    enter();
    await vi.advanceTimersByTimeAsync(0);
    expect(opened).toEqual(["prima.md"]);
  });

  it("aspetta la ricerca in volo, invece di aprire una riga di quella di prima", async () => {
    answers.after = 1000;
    write("seconda");
    await vi.advanceTimersByTimeAsync(300);
    enter();
    await vi.advanceTimersByTimeAsync(0);
    expect(opened).toEqual([]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(opened).toEqual(["seconda.md"]);
  });

  it("superato da una ricerca più nuova non apre una riga vecchia", async () => {
    answers.after = 1000;
    write("seconda");
    enter();
    write("foto");
    await vi.advanceTimersByTimeAsync(5000);
    expect(opened).toEqual([]);
  });

  it("con la sintassi a metà non apre i risultati di prima", async () => {
    write('"seconda');
    enter();
    await vi.advanceTimersByTimeAsync(400);
    expect(opened).toEqual([]);
  });
});

it("«Mostra altri» continua la stessa domanda, con le opzioni accese", async () => {
  answers.total = 120;
  option("Aa").click();
  await vi.advanceTimersByTimeAsync(0);
  const first = last();
  expect(first.expression).toContain('"case_sensitive":true');
  const rows = [...document.querySelectorAll<HTMLButtonElement>("#search-results > li > button.search-result")];
  rows[rows.length - 1]!.click();
  await vi.advanceTimersByTimeAsync(0);
  expect(asked).toHaveLength(2);
  expect(last().limit).toBeGreaterThan(first.limit);
  expect(last().expression).toBe(first.expression);
});

it("mentre il vault indicizza i risultati trovati dicono di essere quelli di finora", async () => {
  const summary = () => document.getElementById("search-summary")!.textContent;
  expect(summary()).toBe("Risultati: 1");
  answers.indexing = "running";
  answers.total = 120;
  write("seconda");
  await vi.advanceTimersByTimeAsync(1000);
  expect(summary()).toBe("Risultati: 1 di 120 · Indicizzazione in corso…");
  const rows = [...document.querySelectorAll<HTMLButtonElement>("#search-results > li > button.search-result")];
  rows[rows.length - 1]!.click();
  await vi.advanceTimersByTimeAsync(0);
  expect(summary()).toContain("Indicizzazione in corso…");
});

it("un tag premuto con l'espressione regolare accesa si cerca come tag", async () => {
  option(".*").click();
  await vi.advanceTimersByTimeAsync(0);
  expect(last().expression).toContain("regex");
  searchFor("tag:casa");
  await vi.advanceTimersByTimeAsync(0);
  expect(last().expression).not.toContain("regex");
  expect(last().expression).toContain("casa");
  expect(option(".*").getAttribute("aria-pressed")).toBe("false");
});

describe("il pannello mostrato", () => {
  const files = () => !document.getElementById("files-panel")!.hidden;

  it("chi passa ai file mentre la ricerca risponde resta sui file", async () => {
    answers.after = 1000;
    write("seconda");
    expect(files()).toBe(false);
    await vi.advanceTimersByTimeAsync(300);
    showPanel("files");
    await vi.advanceTimersByTimeAsync(5000);
    expect(document.getElementById("search-results")!.textContent).toContain("seconda");
    expect(files()).toBe(true);
  });

  it("rientrare in un vault rifà la sua ricerca senza prendersi la barra", async () => {
    emit("vault", "/altro");
    showPanel("files");
    emit("vault", "/risposte");
    await vi.advanceTimersByTimeAsync(400);
    expect(last().expression).toContain("prima");
    expect(files()).toBe(true);
  });

  it("una ricerca chiesta da fuori lo porta avanti subito", async () => {
    answers.after = 1000;
    showPanel("files");
    searchFor("foto");
    expect(files()).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
  });
});
