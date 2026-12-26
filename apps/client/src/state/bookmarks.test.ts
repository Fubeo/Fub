// @vitest-environment happy-dom
// I segnalibri come stanno sul disco: ogni modifica parte da ciò che il disco
// ha detto, per il vault in cui è stata chiesta, e un elenco che non si è potuto
// leggere non si copre mai. Poi l'ordine come lo si vede: dentro un gruppo vale
// l'ordine del gruppo, fuori dai gruppi quello dell'elenco.
import { beforeEach, describe, expect, it, vi } from "vitest";

/// Il disco dell'host, una casella per vault e chiave. Una chiamata che non
/// nomina il vault risponde per quello aperto nell'istante in cui **arriva**,
/// come fa l'host vero.
const disk = vi.hoisted(() => ({
  values: new Map<string, unknown>(),
  open: (): string => "",
  held: null as Promise<void> | null,
  readFails: false,
  writeFails: false,
  writes: [] as string[],
}));
vi.mock("../ui/notify", () => ({ notify: () => {} }));
vi.mock("../platform/confirm", () => ({ confirm: async () => false }));
vi.mock("./shell-commands", () => ({ openBookmarkTarget: async () => {} }));
vi.mock("./workspaces-ui", () => ({ currentWorkspaceId: () => null }));
vi.mock("../host/ipc", () => ({
  onKernelEvent: async () => () => {},
  api: {
    viewState: async (key: string, vault?: string) => {
      const at = `${vault ?? disk.open()} ${key}`;
      if (disk.held) await disk.held;
      if (disk.readFails) throw new Error("illeggibile");
      return structuredClone(disk.values.get(at) ?? null);
    },
    setViewState: async (key: string, value: unknown, vault?: string) => {
      const at = `${vault ?? disk.open()} ${key}`;
      if (disk.writeFails) throw new Error("disco pieno");
      disk.writes.push(at);
      disk.values.set(at, structuredClone(value));
    },
  },
}));

import {
  addBookmark, addGroup, bookmarkDropped, bookmarkMatches, bookmarkStatus, listBookmarks, listGroups, loadBookmarks,
  parseBookmarkTarget, removeBookmark, removeGroup, renameBookmark, renameInBookmarks, saveTabsAsBookmark,
  setBookmarkGroup, stepBookmark, stepGroup, type BookmarkStoreV1,
} from "./bookmarks";
import { mountBookmarksPanel } from "./bookmarks-ui";
import { forwardNotice } from "./kernel";
import { settleStateWrites, state } from "./store";
import { openLifetime } from "../ui/lifetime";

const doc = (id: string) => ({ id, title: id, target: { k: "doc" as const, doc: `${id}.md` }, created: 0 });
const list = (...ids: string[]) => ({ v: 1, bookmarks: ids.map(doc), groups: [] as unknown[] });
const put = (vault: string, value: unknown) => disk.values.set(`${vault} bookmarks`, value);
const titles = (vault: string): string[] =>
  ((disk.values.get(`${vault} bookmarks`) as { bookmarks: { title: string }[] } | null)?.bookmarks ?? []).map((b) => b.title);

/// Tiene ferme le letture finché non si chiama ciò che torna.
function holdReads(): () => void {
  let release = () => {};
  disk.held = new Promise<void>((done) => (release = done));
  return () => { disk.held = null; release(); };
}

beforeEach(async () => {
  disk.values.clear();
  disk.open = () => state.vaultRoot;
  disk.held = null;
  disk.readFails = disk.writeFails = false;
  state.vaultRoot = "/A";
  await loadBookmarks();
  disk.writes = [];
});

describe("nessuna scrittura prima della lettura", () => {
  it("un'aggiunta chiesta mentre l'elenco si legge si posa su ciò che si legge", async () => {
    put("/A", list("uno", "due"));
    const release = holdReads();
    const loading = loadBookmarks();
    const added = addBookmark("tre", { k: "doc", doc: "tre.md" });
    release();
    await loading;
    expect(await added).toMatchObject({ title: "tre" });
    expect(titles("/A")).toEqual(["uno", "due", "tre"]);
    expect(listBookmarks().map((b) => b.title)).toEqual(["uno", "due", "tre"]);
  });

  it("anche senza che nessuno abbia letto prima, e due di fila restano tutte e due", async () => {
    put("/A", list("uno"));
    await Promise.all([addBookmark("due", { k: "doc", doc: "due.md" }), addBookmark("tre", { k: "doc", doc: "tre.md" })]);
    expect(titles("/A")).toEqual(["uno", "due", "tre"]);
  });

  it("cancellare e rinominare prima della lettura trovano le loro voci", async () => {
    put("/A", list("uno", "due"));
    expect(await removeBookmark("uno")).toBe(true);
    expect(await renameBookmark("due", "Due")).toBe(true);
    expect(titles("/A")).toEqual(["Due"]);
  });

  it("una lettura fallita non scrive niente, lo dice, e riprovare funziona", async () => {
    put("/A", list("uno"));
    disk.readFails = true;
    expect(await loadBookmarks()).toEqual({ kind: "failed" });
    expect(bookmarkStatus()).toBe("failed");
    expect(await addBookmark("due", { k: "doc", doc: "due.md" })).toBeNull();
    expect(await addGroup("G")).toBeNull();
    expect(disk.writes).toEqual([]);
    disk.readFails = false;
    expect(await loadBookmarks()).toMatchObject({ kind: "ok" });
    expect(await addBookmark("due", { k: "doc", doc: "due.md" })).not.toBeNull();
    expect(titles("/A")).toEqual(["uno", "due"]);
  });

  it("una scrittura fallita si dice, e l'elenco mostrato resta quello del disco", async () => {
    put("/A", list("uno"));
    await loadBookmarks();
    disk.writeFails = true;
    expect(await addBookmark("due", { k: "doc", doc: "due.md" })).toBeNull();
    expect(await removeBookmark("uno")).toBe(false);
    expect(listBookmarks().map((b) => b.title)).toEqual(["uno"]);
  });

  it("un elenco di una versione futura, o rovinato, resta com'è", async () => {
    for (const raw of [{ v: 9, bookmarks: [], groups: [] }, "rotto"]) {
      put("/A", raw);
      expect(await addBookmark("due", { k: "doc", doc: "due.md" })).toBeNull();
      expect(await removeBookmark("uno")).toBe(false);
      expect(disk.values.get("/A bookmarks")).toEqual(raw);
    }
  });

  it("senza un vault aperto non si salva niente", async () => {
    state.vaultRoot = "";
    expect(await loadBookmarks()).toEqual({ kind: "empty" });
    expect(await addBookmark("due", { k: "doc", doc: "due.md" })).toBeNull();
    expect(disk.writes).toEqual([]);
  });
});

describe("ogni vault ha i suoi", () => {
  it("un'aggiunta nel vault appena aperto non porta con sé quelli dell'altro", async () => {
    put("/A", list("di-a"));
    put("/B", list("di-b"));
    await loadBookmarks();
    state.vaultRoot = "/B";
    await addBookmark("nuovo", { k: "doc", doc: "nuovo.md" });
    expect(titles("/B")).toEqual(["di-b", "nuovo"]);
    expect(titles("/A")).toEqual(["di-a"]);
  });

  it("un'aggiunta chiesta in A e finita quando è aperto B sta in A, e B non la mostra", async () => {
    put("/A", list("di-a"));
    put("/B", list("di-b"));
    const release = holdReads();
    const added = addBookmark("nuovo", { k: "doc", doc: "nuovo.md" });
    state.vaultRoot = "/B";
    const loading = loadBookmarks();
    release();
    await added;
    await loading;
    expect(titles("/A")).toEqual(["di-a", "nuovo"]);
    expect(titles("/B")).toEqual(["di-b"]);
    expect(listBookmarks().map((b) => b.title)).toEqual(["di-b"]);
  });

  it("aperto un altro vault, l'elenco di quello di prima non si vede più", async () => {
    put("/A", list("di-a"));
    await loadBookmarks();
    state.vaultRoot = "/B";
    expect(listBookmarks()).toEqual([]);
    expect(bookmarkStatus()).toBe("empty");
  });
});

it("la scheda di una vista tiene i suoi argomenti", async () => {
  const tabs = [{ k: "view" as const, view: "graph", params: { center: "a.md" } }];
  expect(parseBookmarkTarget({ k: "tabs", tabs })).toEqual({ k: "tabs", tabs });
  await saveTabsAsBookmark("Schede", tabs);
  await loadBookmarks();
  expect(listBookmarks()[0]!.target).toEqual({ k: "tabs", tabs });
});

const store = () => put("/A", {
  v: 1,
  bookmarks: ["a", "b", "c", "d", "e"].map(doc),
  groups: [
    { id: "g1", title: "Uno", bookmarkIds: ["d", "sparito", "b"] },
    { id: "g2", title: "Due", bookmarkIds: [] },
  ],
});

const loose = () => {
  const grouped = new Set(listGroups().flatMap((g) => g.bookmarkIds));
  return listBookmarks().filter((b) => !grouped.has(b.id)).map((b) => b.id);
};

describe("riordinare i segnalibri", () => {
  it("dentro un gruppo si muove nell'ordine del gruppo, saltando chi non c'è più", async () => {
    store();
    expect(await stepBookmark("b", -1)).toBe(true);
    expect(listGroups()[0]!.bookmarkIds).toEqual(["b", "sparito", "d"]);
    expect(await stepBookmark("b", -1)).toBe(false);
    // L'elenco intero non cambia: il gruppo ha il suo ordine.
    expect(listBookmarks().map((b) => b.id)).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("fuori dai gruppi scambia col vicino che si vede, non con uno di un gruppo", async () => {
    store();
    await loadBookmarks();
    expect(loose()).toEqual(["a", "c", "e"]);
    expect(await stepBookmark("c", 1)).toBe(true);
    expect(loose()).toEqual(["a", "e", "c"]);
    expect(await stepBookmark("c", 1)).toBe(false);
    expect(await stepBookmark("a", -1)).toBe(false);
  });

  it("i gruppi si spostano fra loro, e un segnalibro cambia gruppo", async () => {
    store();
    expect(await stepGroup("g2", -1)).toBe(true);
    expect(listGroups().map((g) => g.id)).toEqual(["g2", "g1"]);
    expect(await stepGroup("g2", -1)).toBe(false);
    expect(await stepGroup("manca", 1)).toBe(false);
    // Un passo che c'era ma non si è salvato è un'altra cosa.
    disk.writeFails = true;
    expect(await stepGroup("g2", 1)).toBeNull();
    disk.writeFails = false;
    expect(await setBookmarkGroup("b", "g2")).toBe(true);
    expect(listGroups().map((g) => g.bookmarkIds)).toEqual([["b"], ["d", "sparito"]]);
    expect(await removeGroup("g1")).toBe(true);
    expect(listGroups().map((g) => g.id)).toEqual(["g2"]);
  });
});

describe("filtro dei segnalibri", () => {
  it("trova nel titolo o nella destinazione, senza maiuscole", () => {
    expect(bookmarkMatches("Diario", "note/diario.md", "")).toBe(true);
    expect(bookmarkMatches("Diario", "note/diario.md", "  dia ")).toBe(true);
    expect(bookmarkMatches("Diario", "note/Viaggi.md", "VIAGGI")).toBe(true);
    expect(bookmarkMatches("Diario", "note/diario.md", "ricette")).toBe(false);
  });

  it("le parole stanno nel nome o nel percorso, e -parola toglie la cartella intera", () => {
    expect(bookmarkMatches("Diario", "note/viaggi/oslo.md", "diario oslo")).toBe(true);
    expect(bookmarkMatches("Diario", "note/viaggi/oslo.md", "diario roma")).toBe(false);
    expect(bookmarkMatches("Diario", "note/viaggi/oslo.md", "diario -viaggi")).toBe(false);
    expect(bookmarkMatches("Diario", "note/oslo.md", "-diario")).toBe(false);
    expect(bookmarkMatches("Diario", "note/oslo.md", "-viaggi")).toBe(true);
    expect(bookmarkMatches("Diario", "note/Viaggi in treno.md", '"viaggi in"')).toBe(true);
  });
});

describe("rilascio sul pannello", () => {
  it("ogni voce lasciata cadere diventa un segnalibro col suo nome, con una scrittura sola", async () => {
    expect(await bookmarkDropped(["note/Diario.md", "foto.png"])).toBe(2);
    expect(listBookmarks().map((b) => [b.title, b.target])).toEqual([
      ["Diario.md", { k: "doc", doc: "note/Diario.md" }],
      ["foto.png", { k: "doc", doc: "foto.png" }],
    ]);
    expect(disk.writes).toEqual(["/A bookmarks"]);
  });
});

const savedStore = (vault = "/A"): BookmarkStoreV1 | null =>
  (disk.values.get(`${vault} bookmarks`) as BookmarkStoreV1 | null) ?? null;

describe("nota rinominata", () => {
  it("aggiorna percorso e titolo automatico, tenendo heading, campi ignoti, id, data, gruppi e quarantena", async () => {
    const groups = [{ id: "g1", title: "Note", bookmarkIds: ["b1"] }];
    const quarantine = { bookmarks: [{ broken: true }], groups: [] };
    put("/A", {
      v: 1,
      bookmarks: [
        { id: "b1", title: "A.md", target: { k: "doc", doc: "Appunti/A.md", heading: "Titolo", extra: 1 }, created: 123 },
        { id: "b2", title: "BA.md", target: { k: "doc", doc: "Appunti/BA.md" }, created: 124 },
        { id: "b3", title: "A.md.md", target: { k: "doc", doc: "Appunti/A.md.md" }, created: 125 },
      ],
      groups,
      quarantine,
    });
    expect(await renameInBookmarks("Appunti/A.md", "Appunti/B.md")).toBe(true);
    const saved = savedStore("/A");
    expect(saved?.bookmarks).toEqual([
      { id: "b1", title: "B.md", target: { k: "doc", doc: "Appunti/B.md", heading: "Titolo", extra: 1 }, created: 123 },
      { id: "b2", title: "BA.md", target: { k: "doc", doc: "Appunti/BA.md" }, created: 124 },
      { id: "b3", title: "A.md.md", target: { k: "doc", doc: "Appunti/A.md.md" }, created: 125 },
    ]);
    expect(saved?.groups).toEqual(groups);
    expect(saved?.quarantine).toEqual(quarantine);
  });

  it("lascia fermo un titolo scritto dalla persona", async () => {
    put("/A", {
      v: 1,
      bookmarks: [
        { id: "b1", title: "La mia nota", target: { k: "doc", doc: "Appunti/A.md", heading: "Titolo" }, created: 123 },
      ],
      groups: [],
    });
    expect(await renameInBookmarks("Appunti/A.md", "Appunti/B.md")).toBe(true);
    expect(savedStore("/A")?.bookmarks[0]).toEqual({
      id: "b1",
      title: "La mia nota",
      target: { k: "doc", doc: "Appunti/B.md", heading: "Titolo" },
      created: 123,
    });
  });

  it("nelle schede salvate cambia solo la scheda della nota e tiene il pin", async () => {
    put("/A", {
      v: 1,
      bookmarks: [
        {
          id: "t1",
          title: "Lavoro",
          target: {
            k: "tabs",
            tabs: [
              { k: "doc", doc: "Prima.md" },
              { k: "doc", doc: "A.md", pinned: true },
              { k: "view", view: "graph" },
            ],
          },
          created: 50,
        },
      ],
      groups: [],
    });
    expect(await renameInBookmarks("A.md", "B.md")).toBe(true);
    expect(savedStore("/A")?.bookmarks[0]).toEqual({
      id: "t1",
      title: "Lavoro",
      target: {
        k: "tabs",
        tabs: [
          { k: "doc", doc: "Prima.md" },
          { k: "doc", doc: "B.md", pinned: true },
          { k: "view", view: "graph" },
        ],
      },
      created: 50,
    });
  });

  it("se nessuno nomina la nota non scrive nulla e rende false", async () => {
    put("/A", {
      v: 1,
      bookmarks: [
        { id: "b1", title: "BA.md", target: { k: "doc", doc: "BA.md" }, created: 1 },
        { id: "b2", title: "A.md.md", target: { k: "doc", doc: "A.md.md" }, created: 2 },
      ],
      groups: [],
    });
    expect(await renameInBookmarks("A.md", "B.md")).toBe(false);
    expect(disk.writes).toEqual([]);
    state.vaultRoot = "";
    expect(await renameInBookmarks("BA.md", "C.md")).toBe(false);
    expect(disk.writes).toEqual([]);
  });

  it("due rinomine di fila senza attesa finiscono all'ultimo nome con una scrittura sola", async () => {
    put("/A", {
      v: 1,
      bookmarks: [{ id: "b1", title: "A.md", target: { k: "doc", doc: "A.md" }, created: 1 }],
      groups: [],
    });
    await Promise.all([
      renameInBookmarks("A.md", "B.md"),
      renameInBookmarks("B.md", "C.md"),
    ]);
    expect(savedStore("/A")?.bookmarks[0]).toEqual({
      id: "b1",
      title: "C.md",
      target: { k: "doc", doc: "C.md" },
      created: 1,
    });
    expect(disk.writes).toEqual(["/A bookmarks"]);
  });

  it("se la scrittura fallisce una volta la rinomina resta in coda per la modifica dopo", async () => {
    put("/A", {
      v: 1,
      bookmarks: [{ id: "b1", title: "A.md", target: { k: "doc", doc: "A.md" }, created: 1 }],
      groups: [],
    });
    await loadBookmarks();
    disk.writeFails = true;
    expect(await renameInBookmarks("A.md", "B.md")).toBe(false);
    expect(savedStore("/A")?.bookmarks[0]?.target).toEqual({ k: "doc", doc: "A.md" });
    disk.writeFails = false;
    expect(await addBookmark("Altra", { k: "doc", doc: "Altra.md" })).not.toBeNull();
    expect(savedStore("/A")?.bookmarks.map((b) => [b.title, b.target])).toEqual([
      ["B.md", { k: "doc", doc: "B.md" }],
      ["Altra", { k: "doc", doc: "Altra.md" }],
    ]);
  });

  it("se il vault cambia subito dopo la chiamata, la rinomina va nel primo e mai nel secondo", async () => {
    put("/A", {
      v: 1,
      bookmarks: [{ id: "b1", title: "A.md", target: { k: "doc", doc: "A.md" }, created: 1 }],
      groups: [],
    });
    put("/B", {
      v: 1,
      bookmarks: [{ id: "b2", title: "A.md", target: { k: "doc", doc: "A.md" }, created: 2 }],
      groups: [],
    });
    const release = holdReads();
    const renaming = renameInBookmarks("A.md", "B.md");
    state.vaultRoot = "/B";
    release();
    expect(await renaming).toBe(true);
    expect(savedStore("/A")?.bookmarks[0]?.target).toEqual({ k: "doc", doc: "B.md" });
    expect(savedStore("/B")?.bookmarks[0]?.target).toEqual({ k: "doc", doc: "A.md" });
    expect(disk.writes).toEqual(["/A bookmarks"]);
  });

  it("un elenco futuro (v: 2) resta intatto sul disco", async () => {
    const future = {
      v: 2,
      bookmarks: [{ id: "b1", title: "A.md", target: { k: "doc", doc: "A.md" }, created: 1 }],
      groups: [],
    };
    put("/A", future);
    expect(await renameInBookmarks("A.md", "B.md")).toBe(false);
    expect(disk.writes).toEqual([]);
    expect(disk.values.get("/A bookmarks")).toEqual(future);
  });

  it("a pannello montato e nascosto document_renamed e entry_renamed riscrivono il disco, e dopo lo smontaggio no", async () => {
    document.body.innerHTML = '<div id="sidebar"></div>';
    put("/A", {
      v: 1,
      bookmarks: [
        { id: "b1", title: "A.md", target: { k: "doc", doc: "Appunti/A.md" }, created: 1 },
        { id: "b2", title: "foto.png", target: { k: "doc", doc: "Allegati/foto.png" }, created: 2 },
      ],
      groups: [],
    });
    const life = openLifetime();
    const dispose = mountBookmarksPanel(life);
    await settleStateWrites("/A");
    await Promise.resolve();
    expect(document.getElementById("bookmarks-panel")?.hidden).toBe(true);
    disk.writes = [];

    const origin = { actor: { kind: "user" as const }, batch: null };
    forwardNotice({
      event: { type: "document_renamed", from: "Appunti/A.md", to: "Appunti/B.md" },
      origin,
      vault: "/A",
    });
    await settleStateWrites("/A");
    expect(savedStore("/A")?.bookmarks[0]).toMatchObject({
      title: "B.md",
      target: { k: "doc", doc: "Appunti/B.md" },
    });

    forwardNotice({
      event: { type: "entry_renamed", from: "Allegati/foto.png", to: "Allegati/img.png", kind: "asset" },
      origin,
      vault: "/A",
    });
    await settleStateWrites("/A");
    expect(savedStore("/A")?.bookmarks[1]).toMatchObject({
      title: "img.png",
      target: { k: "doc", doc: "Allegati/img.png" },
    });

    dispose();
    disk.writes = [];
    forwardNotice({
      event: { type: "document_renamed", from: "Appunti/B.md", to: "Appunti/C.md" },
      origin,
      vault: "/A",
    });
    forwardNotice({
      event: { type: "entry_renamed", from: "Allegati/img.png", to: "Allegati/other.png", kind: "asset" },
      origin,
      vault: "/A",
    });
    await settleStateWrites("/A");
    expect(disk.writes).toEqual([]);
    expect(savedStore("/A")?.bookmarks.map((b) => b.target)).toEqual([
      { k: "doc", doc: "Appunti/B.md" },
      { k: "doc", doc: "Allegati/img.png" },
    ]);
  });
});
