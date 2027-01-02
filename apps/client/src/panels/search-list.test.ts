// @vitest-environment happy-dom
// La lista dei risultati sotto le mani di chi la usa: cosa apre Invio quando
// non c'è niente, dove resta il fuoco quando la lista si ridisegna, e il piano
// di «Sostituisci» che vale solo per le note che la ricerca mostra.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { opened, created, replaced, vault, panel } = vi.hoisted(() => {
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
    opened: [] as string[],
    created: [] as string[],
    replaced: [] as { docs: string[]; mode: string }[],
    vault: { docs: [] as string[], after: 0 },
    panel: { render: () => {} },
  };
});

vi.mock("../state/document-controller", () => ({
  openDocument: async (doc: string) => (opened.push(doc), true),
  reveal: () => {},
}));
vi.mock("../state/vault", () => ({ createNote: async (name: string) => (created.push(name), `${name}.md`) }));
vi.mock("../ui/panel-host", () => ({
  registerPanel: (spec: { id: string; render: () => void }) => {
    if (spec.id === "shell:search") panel.render = spec.render;
  },
  unregisterPanel: () => {},
  refreshOn: () => [],
}));
vi.mock("../ui/palette", () => ({
  planLines: (plan: { docs: string[] }) => plan.docs,
  deliverOutcome: async () => {},
}));
vi.mock("../state/palette-host", () => ({ paletteHost: { flushPendingSave: async () => [] } }));
vi.mock("../host/ipc", () => ({
  api: {
    invokeCommand: async (_id: string, args: { docs: string[] }, mode: string) => {
      replaced.push({ docs: args.docs, mode });
      return { effect: { kind: "plan", summary: "piano", docs: args.docs, edits: [] } };
    },
  },
}));
vi.mock("../host/query", async (original) => ({
  ...(await original<typeof import("../host/query")>()),
  matchingDocuments: async (expression: unknown, window: { offset: number; limit: number }) => {
    const text = JSON.stringify(expression);
    const items = vault.docs.filter((doc) => !text.includes(doc));
    if (vault.after > 0) await new Promise((done) => setTimeout(done, vault.after));
    return {
      items: items.slice(window.offset, window.offset + window.limit).map((doc) => ({ doc, occurrences: [] })),
      offset: window.offset,
      total: items.length,
    };
  },
  vaultStatus: async () => ({ indexing: "ready" }),
  entryTimes: async () => ({}),
}));

import { emit } from "../state/store";
import { openLifetime, type Lifetime } from "../ui/lifetime";
import { t } from "../i18n/strings";
import { searchExpression } from "../host/query";
import { mountSearch } from "./search";

const input = () => document.getElementById("search-input") as HTMLInputElement;
const list = () => document.getElementById("search-results")!;
const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")]
    .find((b) => b.textContent === name || b.getAttribute("aria-label") === name);
const rows = () => [...list().querySelectorAll<HTMLButtonElement>(".search-result")];
const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

async function write(text: string): Promise<void> {
  input().value = text;
  input().dispatchEvent(new Event("input"));
  await settle(400 + vault.after);
}

async function press(key: string): Promise<void> {
  input().dispatchEvent(new KeyboardEvent("keydown", { key, cancelable: true }));
  await settle();
}

/// Un clic dalla tastiera: il fuoco è sul pulsante che si preme.
async function pressOn(target: HTMLButtonElement): Promise<void> {
  target.focus();
  target.click();
  await settle();
}

/// Apre «Sostituisci» e ne legge l'anteprima.
async function preview(): Promise<void> {
  const toggle = button(t("search.replace.toggle"))!;
  if (toggle.getAttribute("aria-expanded") !== "true") toggle.click();
  button(t("palette.preview"))!.click();
  await settle(10);
}

let lifetime: Lifetime;

beforeEach(async () => {
  vi.useFakeTimers();
  vault.docs = ["a.md", "b.md", "c.md"];
  vault.after = 0;
  opened.length = created.length = replaced.length = 0;
  lifetime = openLifetime();
  mountSearch(lifetime);
  emit("vault", "/lista");
  await write("prova");
});

afterEach(async () => {
  await press("Escape");
  lifetime.close();
  vi.useRealTimers();
});

it("Invio senza risultati non crea la nota: la riga «Crea» vuole il suo gesto", async () => {
  vault.docs = [];
  await write("niente");
  await press("Enter");
  expect(created).toEqual([]);
  rows()[0]!.click();
  await settle();
  expect(created).toEqual(["niente"]);
});

it("un'esclusione messa o tolta scarta il piano di «Sostituisci»", async () => {
  await preview();
  expect(replaced).toEqual([{ docs: ["a.md", "b.md", "c.md"], mode: "dry_run" }]);
  button(t("search.exclude_doc", { doc: "b.md" }))!.click();
  await settle();
  expect(button(t("palette.apply"))).toBeUndefined();
  await preview();
  expect(replaced[1]!.docs).toEqual(["a.md", "c.md"]);
  button(t("search.exclusion_remove", { name: "b" }))!.click();
  await settle();
  expect(button(t("palette.apply"))).toBeUndefined();
});

it("Esc nella casella scarta il piano di «Sostituisci»", async () => {
  await preview();
  await press("Escape");
  expect(button(t("palette.apply"))).toBeUndefined();
});

it("annullare una ricerca lenta toglie anche la sua attesa", async () => {
  const wait = async () => {
    vault.after = 5000;
    input().value = "lenta";
    input().dispatchEvent(new Event("input"));
    await settle(1000);
    expect(list().getAttribute("aria-busy")).toBe("true");
  };
  await wait();
  await press("Escape");
  expect(list().hasAttribute("aria-busy")).toBe(false);
  await wait();
  emit("vault", "/altro");
  expect(list().hasAttribute("aria-busy")).toBe(false);
});

it("cambiando vault non restano le esclusioni di quello di prima", async () => {
  button(t("search.exclude_doc", { doc: "b.md" }))!.click();
  await settle();
  expect(document.querySelectorAll(".search-chip")).toHaveLength(1);
  emit("vault", "/mai-visto");
  expect(document.querySelectorAll(".search-chip")).toHaveLength(0);
});

it("escludere una nota dalla tastiera lascia il fuoco sulla riga che prende il suo posto", async () => {
  await pressOn(button(t("search.exclude_doc", { doc: "b.md" }))!);
  expect(rows()[1]!.textContent).toContain("c.md");
  expect(document.activeElement).toBe(rows()[1]);
});

it("togliere l'ultima esclusione dalla tastiera riporta il fuoco nella casella", async () => {
  button(t("search.exclude_doc", { doc: "b.md" }))!.click();
  await settle();
  await pressOn(document.querySelector<HTMLButtonElement>(".search-chip")!);
  expect(document.activeElement).toBe(input());
});

it("l'ordine scelto dalla tastiera tiene il fuoco sul suo menu", async () => {
  const choose = async (value: string) => {
    const order = list().querySelector("select")!;
    order.focus();
    order.value = value;
    order.dispatchEvent(new Event("change"));
    await settle();
  };
  await choose("name-desc");
  const focused = document.activeElement;
  await choose("relevance");
  expect(focused?.tagName).toBe("SELECT");
});

it("il vault che cambia rifà la lista allungata senza accorciarla né perdere la riga", async () => {
  vault.docs = Array.from({ length: 120 }, (_, n) => `n${String(n).padStart(3, "0")}.md`);
  await write("tante");
  expect(rows()).toHaveLength(51);
  await pressOn(rows()[50]!);
  expect(rows()).toHaveLength(101);
  expect(document.activeElement).toBe(rows()[50]);
  rows()[60]!.focus();
  // Una nota sparisce: il fuoco resta sulla stessa nota, una riga più su.
  vault.docs = vault.docs.slice(1);
  panel.render();
  await settle(400);
  expect(rows()).toHaveLength(101);
  expect(document.activeElement).toBe(rows()[59]);
  expect(rows()[59]!.textContent).toContain("n060.md");
});

it("«Mostra altri» sparisce se le note che mancavano non ci sono più", async () => {
  vault.docs = Array.from({ length: 60 }, (_, n) => `n${n}.md`);
  await write("poche");
  vault.docs = vault.docs.slice(0, 55);
  rows()[50]!.click();
  await settle();
  expect(rows()).toHaveLength(55);
});

/// Il motivo detto per la virgoletta lasciata aperta.
function syntaxReason(): string {
  try {
    searchExpression('poche "aperta', [], []);
  } catch (error) {
    return (error as Error).message;
  }
  return "";
}

/// Sceglie una voce dal menu «⋯» dei risultati.
async function choose(label: string): Promise<void> {
  button(t("search.more_actions"))!.click();
  [...document.querySelectorAll<HTMLButtonElement>("#context-menu button")]
    .find((each) => each.querySelector(".menu-label")?.textContent === label)!.click();
  await settle();
}

it("la sintassi aperta resta aperta quando la lista si rifà, e si chiude dal suo menu", async () => {
  await choose(t("search.syntax_help"));
  expect(list().querySelectorAll(".search-syntax")).toHaveLength(1);
  await write("prova nuova");
  expect(list().querySelectorAll(".search-syntax")).toHaveLength(1);
  await choose(t("search.syntax_help"));
  expect(list().querySelector(".search-syntax")).toBeNull();
  await write("prova");
  expect(list().querySelector(".search-syntax")).toBeNull();
});

it("«Mostra altri» con una sintassi a metà lascia i risultati dove sono e lo dice", async () => {
  vault.docs = Array.from({ length: 60 }, (_, n) => `n${n}.md`);
  await write("poche");
  // Ancora nel debounce: la domanda a metà non è stata fatta.
  input().value = 'poche "aperta';
  input().dispatchEvent(new Event("input"));
  rows()[50]!.click();
  await settle();
  expect(rows()).toHaveLength(51);
  expect(document.getElementById("search-summary")!.textContent).not.toBe(t("search.unavailable"));
  await settle(400);
  expect(rows()).toHaveLength(51);
  expect(document.getElementById("search-summary")!.textContent).toBe(t("search.syntax_incomplete", { reason: syntaxReason() }));
});
