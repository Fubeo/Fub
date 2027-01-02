// I suggerimenti dei campi documento della palette (#237 R06): una nota fuori
// dalla finestra dei primi documenti si trova scrivendone il nome, e il vault
// non attraversa mai il ponte per intero.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndexQuery, IndexResult } from "../host/contract";
import { api } from "../host/ipc";

// Il resto dell'host della palette (salvare, i comandi della superficie) vive
// con la shell montata: qui conta soltanto la domanda dei suggerimenti.
const showWritingMode = vi.hoisted(() => vi.fn(async (_doc: string) => undefined));
vi.mock("./document-controller", () => ({ focusedSurfaceCommands: () => [], showWritingMode }));
vi.mock("./document-session", () => ({ flushPendingSave: async () => [] }));
const drainDocumentWindows = vi.hoisted(() => vi.fn(async () => false));
vi.mock("./document-windows", () => ({ drainDocumentWindows }));
vi.mock("../ui/intents", () => ({ applyIntent: () => undefined }));

import { DOCUMENT_WINDOW, FOLDER_NOTES_WINDOW, openCreatedForWriting, paletteHost, settingFolder } from "./palette-host";
import type { CommandOutcome } from "../host/contract";
import type { SettingEntry } from "../host/contract";

/// La forma dei campi che nominano un modello, come la dichiara il kernel.
const TEMPLATE_SHAPE = { kind: "note_in_folder", component: "fub.template", setting: "template.folder" } as const;
const templates = (text: string) => paletteHost.listFolderNotes(TEMPLATE_SHAPE, text).then((answer) => answer.notes);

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

it("chiudere le finestre di documento salva il loro testo, e dice se una è rimasta", async () => {
  expect(await paletteHost.closeDocumentWindows?.()).toBe(false);
  expect(drainDocumentWindows).toHaveBeenCalledOnce();
});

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
/// nessun valore scritto (l'indice risponde col valore di serie, `Templates`).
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

function folderEntry(value: string | undefined): SettingEntry {
  return {
    spec: { key: "template.folder", kind: { kind: "text", default: "Templates" } },
    value: value ?? "Templates",
    source: value === undefined ? "default" : "vault",
  } as unknown as SettingEntry;
}

function answerTemplates(query: IndexQuery): IndexResult {
  if (query.kind === "settings") {
    expect(query.plugin).toBe("fub.template");
    return { kind: "settings", value: [folderEntry(folderSetting)] } as never;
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
    expect(await templates("")).toEqual([
      "Templates/Modello riunione.md",
      "Templates/Libri/Scheda di lettura.md",
      "Templates/Daily.md",
    ]);
    expect(asked.map((query) => query.kind)).toEqual(["settings", "documents"]);
    expect((asked[1] as { page?: { limit: number } }).page?.limit).toBe(FOLDER_NOTES_WINDOW);
  });

  it("scrivendo parte del nome filtra; un modello in una sottocartella si trova per nome", async () => {
    vi.spyOn(api, "queryIndex").mockImplementation(async (query: IndexQuery) => answerTemplates(query));
    expect(await templates("riun")).toEqual(["Templates/Modello riunione.md"]);
    // «Scheda» trova il modello in `Templates/Libri/`, non la nota omonima
    // fuori dalla cartella dei modelli.
    expect(await templates("Scheda")).toEqual(["Templates/Libri/Scheda di lettura.md"]);
    expect(await templates("scheda di let")).toEqual(["Templates/Libri/Scheda di lettura.md"]);
    expect(await templates("bilancio")).toEqual([]);
  });

  it("la cartella dei modelli è l'impostazione: con `Modelli/` propone i modelli di lì", async () => {
    vi.spyOn(api, "queryIndex").mockImplementation(async (query: IndexQuery) => answerTemplates(query));
    folderSetting = " /Modelli/ ";
    expect(await templates("")).toEqual(["Modelli/Verbale.md", "Modelli/Progetti/Scheda progetto.md"]);
    expect(await templates("scheda")).toEqual(["Modelli/Progetti/Scheda progetto.md"]);
    // Una cartella che non c'è non propone niente; vuota vale `Templates`.
    folderSetting = "Inesistente";
    expect(await templates("")).toEqual([]);
    folderSetting = "";
    expect(await templates("verbale")).toEqual([]);
    expect(await templates("riun")).toEqual(["Templates/Modello riunione.md"]);
  });

  it("un'impostazione che non si legge non propone niente: il campo resta libero", async () => {
    vi.spyOn(api, "queryIndex").mockImplementation(async (query: IndexQuery) => {
      if (query.kind === "settings") throw new Error("illeggibile");
      return answerTemplates(query);
    });
    expect(await paletteHost.listFolderNotes(TEMPLATE_SHAPE, "riun")).toEqual({ folder: "", notes: [] });
  });

  it("la risposta dice anche in che cartella ha cercato", async () => {
    vi.spyOn(api, "queryIndex").mockImplementation(async (query: IndexQuery) => answerTemplates(query));
    folderSetting = "Modelli/";
    expect((await paletteHost.listFolderNotes(TEMPLATE_SHAPE, "")).folder).toBe("Modelli");
  });

  it("un vault che non risponde non propone modelli, e non rompe il campo", async () => {
    vi.spyOn(api, "queryIndex").mockRejectedValue(new Error("chiuso"));
    expect(await templates("riun")).toEqual([]);
  });
});

describe("la cartella che un'impostazione nomina", () => {
  it("toglie spazi e slash ai capi; vuota vale quella di serie; senza impostazione non c'è", () => {
    expect(settingFolder([folderEntry(" /Modelli/ ")], "template.folder")).toBe("Modelli");
    expect(settingFolder([folderEntry("  ")], "template.folder")).toBe("Templates");
    expect(settingFolder([folderEntry("Modelli")], "altra.chiave")).toBeNull();
    expect(settingFolder([], "template.folder")).toBeNull();
  });
});

describe("chi crea dalla palette trova la Modifica", () => {
  const navigate = (doc: string, undo: boolean): CommandOutcome =>
    ({ effect: { kind: "navigate", doc }, ...(undo ? { undo: { label: "x", steps: [] } } : {}) }) as unknown as CommandOutcome;

  afterEach(() => showWritingMode.mockClear());

  it("un disegno o delle annotazioni appena creati si aprono in Modifica", async () => {
    expect(paletteHost.afterOutcome).toBe(openCreatedForWriting);
    await openCreatedForWriting(navigate("schizzo.svg", true), "drawing.create");
    await openCreatedForWriting(navigate("Bando.pdf.fubann", true), "pdf.annotate");
    expect(showWritingMode.mock.calls.map((call) => call[0])).toEqual(["schizzo.svg", "Bando.pdf.fubann"]);
  });

  it("le annotazioni che c'erano già, un ripristino o un altro comando restano come sono", async () => {
    await openCreatedForWriting(navigate("Bando.pdf.fubann", false), "pdf.annotate");
    await openCreatedForWriting(navigate("nota.md", true), "note.restore");
    await openCreatedForWriting(navigate("nota.md", true), undefined);
    expect(showWritingMode).not.toHaveBeenCalled();
  });
});
