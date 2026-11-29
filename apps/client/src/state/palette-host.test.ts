// I suggerimenti dei campi documento della palette (#237 R06): una nota fuori
// dalla finestra dei primi documenti si trova scrivendone il nome, e il vault
// non attraversa mai il ponte per intero.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndexQuery, IndexResult } from "../host/contract";
import { api } from "../host/ipc";

// Il resto dell'host della palette (salvare, i comandi della superficie) vive
// con la shell montata: qui conta soltanto la domanda dei suggerimenti.
vi.mock("./document-controller", () => ({ focusedSurfaceCommands: () => [] }));
vi.mock("./document-session", () => ({ flushPendingSave: async () => [] }));
vi.mock("../ui/intents", () => ({ applyIntent: () => undefined }));

import { DOCUMENT_WINDOW, TEMPLATE_WINDOW, paletteHost } from "./palette-host";

/// Un vault da 5.000 note, che risponde come l'indice: le voci a finestre, i
/// documenti per nome.
const VAULT = Array.from({ length: 5000 }, (_, i) => `Archivio/nota-${String(i).padStart(4, "0")}.md`);

function answer(query: IndexQuery): IndexResult {
  if (query.kind === "entries") {
    const { offset, limit } = query.page ?? { offset: 0, limit: VAULT.length };
    return {
      kind: "entries",
      value: {
        items: VAULT.slice(offset, offset + limit)
          .map((id) => ({ id, kind: "document", size: 1, mtime: 0, content: null })),
        offset,
        total: VAULT.length,
      },
    } as never;
  }
  if (query.kind === "documents") {
    const predicate = query.matching.any[0]!.all[0]!.predicate;
    if (predicate.kind !== "text" || !predicate.fields.includes("name")) throw new Error("non è una domanda per nome");
    const found = VAULT.filter((doc) => doc.includes(predicate.text));
    const { offset, limit } = query.page ?? { offset: 0, limit: VAULT.length };
    return {
      kind: "documents",
      value: { items: found.slice(offset, offset + limit).map((doc) => ({ doc })), offset, total: found.length },
    } as never;
  }
  throw new Error(`domanda inattesa: ${query.kind}`);
}

afterEach(() => vi.restoreAllMocks());

describe("i documenti che la palette suggerisce", () => {
  it("una nota oltre la finestra si trova scrivendone il nome, senza chiedere il vault intero", async () => {
    const asked: IndexQuery[] = [];
    vi.spyOn(api, "queryIndex").mockImplementation(async (query: IndexQuery) => {
      asked.push(query);
      return answer(query);
    });

    const window = await paletteHost.listDocuments();
    expect(window).toHaveLength(DOCUMENT_WINDOW);
    expect(window).not.toContain("Archivio/nota-4999.md");

    expect(await paletteHost.listDocuments("nota-4999")).toEqual(["Archivio/nota-4999.md"]);

    // Ogni domanda ha la sua finestra, e nessuna supera quella dei suggerimenti.
    expect(asked.map((query) => query.kind)).toEqual(["entries", "documents"]);
    for (const query of asked) {
      const page = (query as { page?: { limit: number } | null }).page;
      expect(page?.limit).toBeLessThanOrEqual(DOCUMENT_WINDOW);
    }
  });

  it("del testo fatto di soli spazi è un campo vuoto: torna la finestra", async () => {
    vi.spyOn(api, "queryIndex").mockImplementation(async (query: IndexQuery) => answer(query));
    expect(await paletteHost.listDocuments("   ")).toHaveLength(DOCUMENT_WINDOW);
  });

  it("un vault che non risponde non suggerisce niente, e non rompe il campo", async () => {
    vi.spyOn(api, "queryIndex").mockRejectedValue(new Error("chiuso"));
    expect(await paletteHost.listDocuments("nota")).toEqual([]);
  });
});

/// Un vault con dei modelli, anche in una sottocartella, e una nota fuori dalla
/// cartella dei modelli che ne porta lo stesso nome. Risponde come l'indice: un
/// predicato `folder` con le sottocartelle, e i termini del nome (l'ultimo come
/// prefisso, mentre si scrive), senza maiuscole.
const TEMPLATE_VAULT = [
  "Templates/Modello riunione.md",
  "Templates/Libri/Scheda di lettura.md",
  "Templates/Daily.md",
  "Riunioni/Riunione studio.md",
  "Archivio/Scheda di lettura vecchia.md",
  "Modelli/Verbale.md",
  "Modelli/Progetti/Scheda progetto.md",
];

/// L'impostazione «Cartella dei modelli» del vault della prova: `undefined`,
/// nessun valore scritto (vale `Templates`).
let folderSetting: string | undefined;
afterEach(() => { folderSetting = undefined; });

type Leaf = { negated: boolean; predicate: Record<string, unknown> };

function matches(doc: string, leaf: Leaf): boolean {
  const predicate = leaf.predicate;
  if (predicate.kind === "folder") {
    const folder = String(predicate.path);
    expect(predicate.descendants).toBe(true);
    return doc.startsWith(`${folder}/`);
  }
  if (predicate.kind === "text") {
    expect(predicate.fields).toEqual(["name"]);
    const name = doc.slice(doc.lastIndexOf("/") + 1).replace(/\.md$/, "").toLowerCase();
    const words = name.split(/\s+/);
    const terms = String(predicate.text).toLowerCase().split(/\s+/).filter(Boolean);
    return terms.every((term, i) =>
      i === terms.length - 1 && predicate.partial_last_term ? words.some((w) => w.startsWith(term)) : words.includes(term));
  }
  throw new Error(`predicato inatteso: ${String(predicate.kind)}`);
}

function answerTemplates(query: IndexQuery): IndexResult {
  if (query.kind === "settings") {
    expect(query.plugin).toBe("fub.template");
    const value = folderSetting === undefined ? [] : [{ spec: { key: "template.folder" }, value: folderSetting }];
    return { kind: "settings", value } as never;
  }
  if (query.kind !== "documents") throw new Error(`domanda inattesa: ${query.kind}`);
  const clauses = query.matching.any as unknown as { all: Leaf[] }[];
  const found = TEMPLATE_VAULT.filter((doc) => clauses.some((clause) => clause.all.every((leaf) => matches(doc, leaf))));
  const { offset, limit } = query.page ?? { offset: 0, limit: found.length };
  return {
    kind: "documents",
    value: { items: found.slice(offset, offset + limit).map((doc) => ({ doc })), offset, total: found.length },
  } as never;
}

describe("i modelli che la palette suggerisce (UX-414)", () => {
  it("a campo vuoto propone i modelli del vault, anche nelle sottocartelle, e nient'altro", async () => {
    const asked: IndexQuery[] = [];
    vi.spyOn(api, "queryIndex").mockImplementation(async (query: IndexQuery) => {
      asked.push(query);
      return answerTemplates(query);
    });
    expect(await paletteHost.listTemplates("")).toEqual([
      "Templates/Modello riunione.md",
      "Templates/Libri/Scheda di lettura.md",
      "Templates/Daily.md",
    ]);
    expect(asked.map((query) => query.kind)).toEqual(["settings", "documents"]);
    expect((asked[1] as { page?: { limit: number } }).page?.limit).toBe(TEMPLATE_WINDOW);
  });

  it("scrivendo parte del nome filtra; un modello in una sottocartella si trova per nome", async () => {
    vi.spyOn(api, "queryIndex").mockImplementation(async (query: IndexQuery) => answerTemplates(query));
    expect(await paletteHost.listTemplates("riun")).toEqual(["Templates/Modello riunione.md"]);
    // «Scheda» trova il modello in `Templates/Libri/`, non la nota omonima
    // fuori dalla cartella dei modelli.
    expect(await paletteHost.listTemplates("Scheda")).toEqual(["Templates/Libri/Scheda di lettura.md"]);
    expect(await paletteHost.listTemplates("scheda di let")).toEqual(["Templates/Libri/Scheda di lettura.md"]);
    expect(await paletteHost.listTemplates("bilancio")).toEqual([]);
  });

  it("la cartella dei modelli è l'impostazione: con `Modelli/` propone i modelli di lì", async () => {
    vi.spyOn(api, "queryIndex").mockImplementation(async (query: IndexQuery) => answerTemplates(query));
    folderSetting = " /Modelli/ ";
    expect(await paletteHost.listTemplates("")).toEqual(["Modelli/Verbale.md", "Modelli/Progetti/Scheda progetto.md"]);
    expect(await paletteHost.listTemplates("scheda")).toEqual(["Modelli/Progetti/Scheda progetto.md"]);
    // Una cartella che non c'è non propone niente; vuota vale `Templates`.
    folderSetting = "Inesistente";
    expect(await paletteHost.listTemplates("")).toEqual([]);
    folderSetting = "";
    expect(await paletteHost.listTemplates("verbale")).toEqual([]);
    expect(await paletteHost.listTemplates("riun")).toEqual(["Templates/Modello riunione.md"]);
  });

  it("un'impostazione che non si legge vale `Templates`", async () => {
    vi.spyOn(api, "queryIndex").mockImplementation(async (query: IndexQuery) => {
      if (query.kind === "settings") throw new Error("illeggibile");
      return answerTemplates(query);
    });
    expect(await paletteHost.listTemplates("riun")).toEqual(["Templates/Modello riunione.md"]);
  });

  it("un vault che non risponde non propone modelli, e non rompe il campo", async () => {
    vi.spyOn(api, "queryIndex").mockRejectedValue(new Error("chiuso"));
    expect(await paletteHost.listTemplates("riun")).toEqual([]);
  });
});
