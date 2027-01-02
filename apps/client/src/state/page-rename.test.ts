import { beforeEach, describe, expect, it, vi } from "vitest";

// Rinominare una pagina dal titolo (H12): un file, o la cartella di cui la
// nota è la pagina (`X/_index.md`, decisione 0229).

const world = vi.hoisted(() => ({
  pending: [] as string[],
  files: [] as [string, string][],
  folders: [] as [string, string][],
  collision: false,
  links: undefined as number | undefined,
  folderFails: null as string | null,
  subpages: [] as [string, string][],
  subpageFails: null as string | null,
  notices: [] as [string, string][],
}));

vi.mock("./document-session", () => ({
  flushPendingSave: async () => world.pending,
  renameKeepingBuffer: async (from: string, to: string) => {
    world.files.push([from, to]);
    if (world.collision) return { kind: "collision", from, to };
    return world.links === undefined ? { kind: "renamed", from, to } : { kind: "renamed", from, to, links: world.links };
  },
}));
vi.mock("../ui/notify", () => ({
  notify: (message: string, tone: string) => void world.notices.push([message, tone]),
}));
vi.mock("./vault", () => ({
  createSubpage: async (doc: string, name: string) => {
    if (world.subpageFails) throw new Error(world.subpageFails);
    world.subpages.push([doc, name]);
    return { notify: "Creata", undo: { label: "x", steps: [] } };
  },
  undoLastOperation: async () => {},
  renameFolder: async (from: string, to: string) => {
    if (world.folderFails) throw new Error(world.folderFails);
    world.folders.push([from, to]);
  },
}));
vi.mock("../i18n/strings", () => ({
  t: (key: string, args?: Record<string, string>) => (args ? `${key} ${Object.values(args).join(" | ")}` : key),
}));

import { keptExtension, newSubpage, pageRenameTarget, renamePage, renamedPageName, renamedPath } from "./page-rename";

beforeEach(() => {
  world.pending = [];
  world.files = [];
  world.folders = [];
  world.collision = false;
  world.links = undefined;
  world.folderFails = null;
  world.subpages = [];
  world.subpageFails = null;
  world.notices = [];
});

describe("l'estensione la mette la rinomina, una volta sola (UX-3804)", () => {
  it("scritta già, in minuscole o maiuscole, non si raddoppia e resta quella del file", () => {
    expect(renamedPath("Lavoro/Relazione.docx", "Bilancio.docx")).toBe("Lavoro/Bilancio.docx");
    expect(renamedPath("Lavoro/Relazione.docx", "Bilancio.DOCX")).toBe("Lavoro/Bilancio.docx");
    expect(renamedPath("Lavoro/Foto.JPG", "Mare.jpg")).toBe("Lavoro/Mare.JPG");
    expect(renamedPath("Roma.md", "Napoli.md")).toBe("Napoli.md");
    expect(renamedPath("Roma.md", " Napoli.md ")).toBe("Napoli.md");
  });

  it("non scritta, si aggiunge", () => {
    expect(renamedPath("Lavoro/Relazione.docx", "Bilancio")).toBe("Lavoro/Bilancio.docx");
  });

  it("un'altra estensione scritta è parte del nome", () => {
    expect(renamedPath("Relazione.docx", "Bilancio.txt")).toBe("Bilancio.txt.docx");
    expect(renamedPath("Relazione.docx", "Bilancio.docx.bak")).toBe("Bilancio.docx.bak.docx");
  });

  it("un file senza estensione resta senza, qualunque punto si scriva", () => {
    expect(renamedPath("Note/LEGGIMI", "LEGGIMI ora")).toBe("Note/LEGGIMI ora");
    expect(renamedPath("Note/LEGGIMI", "versione.2")).toBe("Note/versione.2");
    expect(keptExtension("Note/LEGGIMI")).toBe("");
    expect(keptExtension("Cartella.v2/LEGGIMI"), "il punto di una cartella non è un'estensione").toBe("");
    expect(keptExtension(".gitignore"), "un nome che comincia col punto non ha estensione").toBe("");
  });

  it("doppia estensione: si tiene l'ultima, e la si toglie se scritta", () => {
    expect(keptExtension("Archivio/dati.tar.gz")).toBe(".gz");
    expect(renamedPath("Archivio/dati.tar.gz", "copia.tar.gz")).toBe("Archivio/copia.tar.gz");
    expect(renamedPath("Archivio/dati.tar.gz", "copia.tar")).toBe("Archivio/copia.tar.gz");
    expect(renamedPath("Archivio/dati.tar.gz", "copia")).toBe("Archivio/copia.gz");
  });

  it("l'estensione da sola non è un nome, e una cartella col suo nome non perde niente", () => {
    expect(renamedPath("Relazione.docx", ".docx")).toBe(".docx.docx");
    expect(renamedPath("Relazione.docx", "Archivio/.docx")).toBe("Archivio/.docx.docx");
    expect(renamedPath("Relazione.docx", "Archivio/Bilancio.docx")).toBe("Archivio/Bilancio.docx");
  });

  it("riscrivere il proprio nome con l'estensione non cambia niente", async () => {
    expect(pageRenameTarget("Roma.md", "Roma.md")).toEqual({ kind: "file", from: "Roma.md", to: "Roma.md" });
    expect(await renamePage("Roma.md", "Roma.MD")).toBeNull();
    expect(world.files).toEqual([]);
  });
});

describe("che cosa cambia nome", () => {
  it("un file resta nella sua cartella e con la sua estensione", () => {
    expect(renamedPath("Viaggi/Roma.md", "Napoli")).toBe("Viaggi/Napoli.md");
    expect(pageRenameTarget("Roma.md", "Napoli")).toEqual({ kind: "file", from: "Roma.md", to: "Napoli.md" });
  });

  it("la pagina di una cartella rinomina la cartella", () => {
    expect(pageRenameTarget("Viaggi/Roma/_index.md", "Napoli")).toEqual({ kind: "folder", from: "Viaggi/Roma", to: "Viaggi/Napoli" });
    expect(pageRenameTarget("Roma/_index.md", "Napoli")).toEqual({ kind: "folder", from: "Roma", to: "Napoli" });
  });

  it("il nome che la pagina prende: l'ultimo pezzo del percorso, o la cartella", () => {
    expect(renamedPageName("Nuova.md", "Archivio/Nuova")).toBe("Nuova");
    expect(renamedPageName("Guida/Nota.md", "Appunti")).toBe("Appunti");
    expect(renamedPageName("Viaggi/Roma/_index.md", "Napoli")).toBe("Napoli");
  });

  it("un titolo con cartelle parte dalla cartella della nota, e non annida il percorso dalla radice (IMP-2800)", () => {
    const fonti = "Progetti/Tesi/Fonti/Villa, R.md";
    // Il percorso intero, come lo mostra la barra: la nota resta dov'è.
    expect(pageRenameTarget(fonti, "Progetti/Tesi/Fonti/Villa, R")).toEqual({ kind: "file", from: fonti, to: fonti });
    expect(pageRenameTarget(fonti, "Progetti/Tesi/Fonti/Rossi")).toEqual({ kind: "file", from: fonti, to: "Progetti/Tesi/Fonti/Rossi.md" });
    // Lo «/» in testa è la radice del vault.
    expect(pageRenameTarget(fonti, "/Archivio/Villa, R")).toEqual({ kind: "file", from: fonti, to: "Archivio/Villa, R.md" });
    expect(pageRenameTarget(fonti, "/Villa, R")).toEqual({ kind: "file", from: fonti, to: "Villa, R.md" });
    // Un percorso che non parte dalla cartella resta relativo a lei.
    expect(pageRenameTarget(fonti, "Lette/Villa, R")).toEqual({ kind: "file", from: fonti, to: "Progetti/Tesi/Fonti/Lette/Villa, R.md" });
    // Alla radice è lo stesso percorso.
    expect(pageRenameTarget("Ricerca.md", "Area/Esami/Ricerca")).toEqual({ kind: "file", from: "Ricerca.md", to: "Area/Esami/Ricerca.md" });
    // La pagina di una cartella: il percorso dalla radice nomina la cartella.
    expect(pageRenameTarget("Viaggi/Roma/_index.md", "Viaggi/Napoli")).toEqual({ kind: "folder", from: "Viaggi/Roma", to: "Viaggi/Napoli" });
    expect(pageRenameTarget("Viaggi/Roma/_index.md", "/Napoli")).toEqual({ kind: "folder", from: "Viaggi/Roma", to: "Napoli" });
    expect(renamedPageName(fonti, "/Archivio/Villa, R")).toBe("Villa, R");
  });

  it("dalla radice la rinomina passa davvero, e il percorso ripetuto non tocca niente", async () => {
    expect(await renamePage("Progetti/Tesi/Fonti/Villa, R.md", "/Archivio/Villa, R")).toBeNull();
    expect(await renamePage("Progetti/Tesi/Fonti/Villa, R.md", "Progetti/Tesi/Fonti/Villa, R")).toBeNull();
    expect(world.files).toEqual([["Progetti/Tesi/Fonti/Villa, R.md", "Archivio/Villa, R.md"]]);
  });

  it("un `_index` alla radice è una nota come le altre", () => {
    expect(pageRenameTarget("_index.md", "Casa")).toEqual({ kind: "file", from: "_index.md", to: "Casa.md" });
  });
});

describe("la rinomina dal titolo", () => {
  it("rinomina il file dalla sessione, che si porta dietro il testo", async () => {
    expect(await renamePage("Roma.md", " Napoli ")).toBeNull();
    expect(world.files).toEqual([["Roma.md", "Napoli.md"]]);
  });

  it("riuscita, porta quanti link ha aggiornato il vault, anche zero", async () => {
    world.links = 4;
    expect(await renamePage("Roma.md", "Napoli")).toEqual({ links: 4 });
    world.links = 0;
    expect(await renamePage("Napoli.md", "Roma")).toEqual({ links: 0 });
  });

  it("una collisione non porta un conto: è la frase del perché no", async () => {
    world.collision = true;
    world.links = 4;
    const problem = await renamePage("Roma.md", "Napoli");
    expect(typeof problem).toBe("string");
    expect(problem).toContain("explorer.rename_failed");
  });

  it("rinomina la cartella, non il file `_index`", async () => {
    expect(await renamePage("Roma/_index.md", "Napoli")).toBeNull();
    expect(world.folders).toEqual([["Roma", "Napoli"]]);
    expect(world.files).toEqual([]);
  });

  it("lo stesso nome, o nessuno, non fa niente", async () => {
    expect(await renamePage("Roma.md", "Roma")).toBeNull();
    expect(await renamePage("Roma/_index.md", "Roma")).toBeNull();
    expect(await renamePage("Roma.md", "  ")).toBeNull();
    // Gli spazi agli estremi del nome del file non sono una rinomina.
    expect(await renamePage(" Roma .md", " Roma ")).toBeNull();
    expect(await renamePage(" Roma .md", "Roma")).toBeNull();
    expect(world.files).toEqual([]);
    expect(world.folders).toEqual([]);
  });

  it("un nome che non si può usare si rifiuta prima di ogni giro", async () => {
    const problem = await renamePage("Roma.md", "a/../b");
    expect(problem).toContain("explorer.bad_name");
    expect(world.files).toEqual([]);
  });

  it("il testo non salvato ferma la rinomina e lo dice", async () => {
    world.pending = ["Altra.md"];
    expect(await renamePage("Roma.md", "Napoli")).toContain("document.unsaved_blocks");
    expect(world.files).toEqual([]);
  });

  it("un file che esiste già non si sovrascrive", async () => {
    world.collision = true;
    expect(await renamePage("Roma.md", "Napoli")).toContain("explorer.destination_open");
  });

  it("una cartella che esiste già lascia la frase del kernel", async () => {
    world.folderFails = "esiste già";
    expect(await renamePage("Roma/_index.md", "Napoli")).toContain("explorer.folder_rename_failed");
  });
});

describe("la sottopagina dalla testata", () => {
  it("mette in salvo, chiede al vault e dice com'è andata", async () => {
    expect(await newSubpage("Viaggio.md", " Tappe ")).toBeNull();
    expect(world.subpages).toEqual([["Viaggio.md", "Tappe"]]);
    expect(world.notices).toEqual([["Creata", "info"]]);
  });

  it("un nome con una cartella, o vuoto, si rifiuta prima di ogni giro", async () => {
    expect(await newSubpage("Viaggio.md", "a/b")).toBe("explorer.bad_name a/b | name_fault.slash");
    expect(await newSubpage("Viaggio.md", "")).toContain("explorer.bad_name");
    expect(world.subpages).toEqual([]);
  });

  it("il testo non salvato, o il vault che dice no, fermano e lo dicono", async () => {
    world.pending = ["Altra.md"];
    expect(await newSubpage("Viaggio.md", "Tappe")).toContain("document.unsaved_blocks");
    world.pending = [];
    world.subpageFails = "esiste già";
    // Che cosa non è riuscito, poi il perché del vault.
    expect(await newSubpage("Viaggio.md", "Tappe")).toBe("explorer.subpage_failed Tappe | esiste già");
    expect(world.notices).toEqual([]);
  });
});
