// @vitest-environment happy-dom
//
// Il prestito (T17): il registro da solo, poi la shell vera sull'host finto,
// con un Word prestato a WordCraft dal menu dell'albero.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeHost } from "../host/fake";
import type { ExternalEditor } from "../host/ipc";
import { waiter } from "../test-wait";

vi.setConfig({ testTimeout: 20_000 });

const box = vi.hoisted(() => ({ host: null as FakeHost | null }));

let activeStop: (() => void) | null = null;

vi.mock("../host/ipc", () => {
  const now = () => {
    if (!box.host) throw new Error("l'host finto non è stato montato");
    return box.host.module;
  };
  return {
    api: new Proxy(
      {},
      {
        get: (_t, name: string) => (...args: unknown[]) =>
          (now().api as unknown as Record<string, (...a: unknown[]) => unknown>)[name](...args),
      },
    ),
    onKernelEvent: (handler: (n: unknown) => void) => now().onKernelEvent(handler as never),
    onClose: (first: () => Promise<boolean>, onFailure: (reason: unknown) => void) => now().onClose(first, onFailure),
    window: {
      minimize: async () => {},
      toggleMaximize: async () => {},
      close: async () => {},
      isMaximized: async () => false,
      setTitle: async () => {},
      onResize: async () => async () => {},
    },
  };
});

vi.mock("../host/dialog", () => ({
  confirm: () => Promise.resolve(true),
  pickFolder: () => Promise.resolve("/vault"),
  pickFile: () => Promise.resolve(null),
}));

// Il motore dei documenti senza il modulo WebAssembly: il documento è il suo testo.
vi.mock("../editors/documenti/engine/load", async () => {
  const { createFakeDocWorker } = await import("../editors/documenti/engine/fake-worker");
  return { createDocWorkerPort: () => createFakeDocWorker() };
});

const { createFakeHost } = await import("../host/fake");
const { typeInDocument } = await import("../shell-e2e-support");
const rawHtml = (await import("../../index.html?raw")).default;

const VAULT = {
  "Benvenuto.md": "# Benvenuto\n",
  "Lettera.docx": "ciao",
  "suono.mp3": "mp3",
};

const WORDCRAFT: ExternalEditor = { id: "wordcraft", name: "WordCraft", opens: ["docx"], installed: true, running: false };

async function settle(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

const waitFor = waiter(3000);

async function start(file: Record<string, string> = VAULT): Promise<FakeHost> {
  vi.resetModules();
  const host = createFakeHost({
    file,
    resources: { "suono.mp3": { bytes: new Uint8Array([73, 68, 51, 3, 0]), mime: "audio/mpeg" } },
    externalEditors: async (doc) => (doc === null || doc.endsWith(".docx") ? [WORDCRAFT] : []),
    openWith: async (_path, editor) => ({ editor, how: "new_process" }),
    revealInSystem: async () => "opened" as never,
  });
  box.host = host;
  const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(rawHtml);
  if (!body) throw new Error("index.html non ha un body");
  document.body.innerHTML = body[1].replace(/<script[\s\S]*?<\/script>/g, "");
  const main = await import("../main");
  activeStop = await main.startup;
  await settle();
  const external = await import("./external-editors");
  await waitFor("le app Craft sono note", () => external.craftEditorsInstalled());
  return host;
}

async function open(doc: string): Promise<void> {
  const { openDocument } = await import("../panels/document");
  await openDocument(doc);
  await settle();
}

const treeRow = (path: string) => document.querySelector<HTMLElement>(`#file-list li[data-path="${path}"] > .tree-row`);
const label = (b: Element) => b.querySelector(".menu-label")?.textContent ?? b.textContent;

/// Apre il menu contestuale su `on` e segue `path`: ogni nome prima
/// dell'ultimo apre un sottomenu, che si riempie quando può (le app Craft si
/// chiedono all'host).
async function menuPath(on: HTMLElement, ...path: string[]): Promise<void> {
  on.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  if (!document.getElementById("context-menu")) throw new Error("il menu contestuale non si è aperto");
  for (const [depth, entry] of path.entries()) {
    const level = () => (depth === 0 ? document.getElementById("context-menu") : document.querySelectorAll(".context-submenu")[depth - 1]);
    const button = () => [...(level()?.querySelectorAll("button") ?? [])].find((b) => label(b) === entry);
    try {
      await waitFor(`nel menu c'è «${entry}»`, () => !!button(), 1500);
    } catch {
      throw new Error(`nel menu non c'è «${entry}»: ${[...(level()?.querySelectorAll("button") ?? [])].map(label)}`);
    }
    button()!.click();
    await settle();
  }
}

/// Dal menu dell'albero: Organizza › Apri con un'altra app › `app`.
async function openWithFromTree(path: string, app: string): Promise<void> {
  await waitFor(`${path} è nell'albero`, () => !!treeRow(path));
  await menuPath(treeRow(path)!, "Organizza", "Apri con un'altra app", app);
}

/// Una battuta in cima al documento, dal campo che la riceve.
async function typeInLetter(text: string): Promise<void> {
  const { documentSessions } = await import("./document-session");
  fields()[0]!.focus();
  typeInDocument(text);
  await waitFor("la battuta entra", () => documentSessions.isDirty("Lettera.docx"));
}

/// Il testo del Word sul disco.
function written(host: FakeHost): string | null {
  const file = host.packages.files.get("Lettera.docx");
  return file ? new TextDecoder().decode(file.bytes) : null;
}

const lentRows = () => [...document.querySelectorAll<HTMLElement>('.sheet-notice[data-notice="lent"]')].filter((row) => !row.closest("[hidden]"));
/// I campi che ricevono la tastiera, uno per riquadro col documento aperto.
const fields = () => [...document.querySelectorAll<HTMLTextAreaElement>(".pane .dx:not([data-loading]) .dx-ime")];
const readOnly = () => fields().length > 0 && fields().every((el) => el.getAttribute("aria-readonly") === "true");
const editable = () => fields().length > 0 && fields().every((el) => el.getAttribute("aria-readonly") === "false");

beforeEach(() => {
  activeStop?.();
  activeStop = null;
  document.body.innerHTML = "";
  localStorage.clear();
});

afterEach(async () => {
  const lend = await import("./lend");
  lend.forgetLends();
});

describe("il registro dei prestiti", () => {
  it("presta, dice a chi, riprende e avvisa chi ascolta finché non smette", async () => {
    vi.resetModules();
    const lend = await import("./lend");
    const seen: string[] = [];
    const stop = lend.onLendChanged((doc) => seen.push(doc));
    lend.lend("a.docx", "WordCraft");
    lend.lend("a.docx", "WordCraft");
    expect(lend.lentTo("a.docx")).toBe("WordCraft");
    expect(lend.lentDocuments()).toEqual(["a.docx"]);
    lend.unlend("a.docx");
    lend.unlend("a.docx");
    expect(lend.lentTo("a.docx")).toBeNull();
    expect(seen).toEqual(["a.docx", "a.docx"]);
    stop();
    lend.lend("b.docx", "GridCraft");
    expect(seen).toEqual(["a.docx", "a.docx"]);
    lend.forgetLends();
    expect(lend.lentTo("b.docx")).toBeNull();
  });

  it("la rinomina porta con sé il prestito e la prenotazione", async () => {
    vi.resetModules();
    const lend = await import("./lend");
    lend.lend("a.docx", "WordCraft");
    const reservation = lend.reserveLend("c.docx", () => true);
    lend.renameLend("a.docx", "b.docx");
    lend.renameLend("c.docx", "d.docx");
    expect(lend.lentTo("a.docx")).toBeNull();
    expect(lend.lentTo("b.docx")).toBe("WordCraft");
    expect(reservation.doc).toBe("d.docx");
    expect(reservation.commit("WordCraft")).toBe(true);
    expect(lend.lentTo("d.docx")).toBe("WordCraft");
    lend.forgetLends();
  });

  it("una prenotazione lasciata, o sopravvissuta al vault, non presta", async () => {
    vi.resetModules();
    const lend = await import("./lend");
    const left = lend.reserveLend("a.docx", () => true);
    left.cancel();
    expect(left.commit("WordCraft")).toBe(false);
    const stale = lend.reserveLend("a.docx", () => true);
    lend.forgetLends();
    expect(stale.commit("WordCraft")).toBe(false);
    const closed = lend.reserveLend("a.docx", () => false);
    expect(closed.commit("WordCraft")).toBe(false);
    expect(lend.lentTo("a.docx")).toBeNull();
  });
});

describe("un Word prestato a WordCraft", () => {
  it("salva prima di aprire, resta in sola lettura con la riga, ricarica dal disco, e «Riprendi qui» lo ridà", async () => {
    const host = await start();
    await open("Lettera.docx");
    await waitFor("il Word è modificabile", editable);
    await typeInLetter("oh, ");

    await openWithFromTree("Lettera.docx", "WordCraft");
    await waitFor("WordCraft apre il file", () => host.atGate("openWith").length === 1);
    const order = host.calls.map((call) => call.gate).filter((gate) => gate === "writePackage" || gate === "openWith");
    expect(order[0]).toBe("writePackage");
    expect(order[order.length - 1]).toBe("openWith");
    expect(host.atGate("openWith")[0].args.slice(0, 2)).toEqual(["Lettera.docx", "wordcraft"]);
    expect(written(host)).toBe("oh, ciao");

    const lend = await import("./lend");
    await waitFor("la riga del prestito", () => lentRows().length === 1);
    expect(lend.lentTo("Lettera.docx")).toBe("WordCraft");
    const row = lentRows()[0];
    expect(row.dataset.tone).toBe("info");
    expect(row.querySelector(".sheet-notice-text")!.textContent).toContain("Aperto in WordCraft");
    expect(row.querySelector("button")!.textContent).toBe("Riprendi qui");
    await waitFor("il Word è in sola lettura", readOnly);

    // L'app scrive: la scheda ricarica, e non c'è niente in conflitto.
    const reads = host.atGate("readPackage").length;
    host.writeFromOutside("Lettera.docx", "scritto da WordCraft");
    await waitFor("la scheda ricarica", () => host.atGate("readPackage").length > reads && fields().length === 1);
    expect(document.querySelector('.sheet-notice[data-notice="conflict"]')).toBeNull();
    expect(readOnly()).toBe(true);

    lentRows()[0].querySelector("button")!.click();
    await settle();
    expect(lend.lentTo("Lettera.docx")).toBeNull();
    await waitFor("la riga se ne va", () => lentRows().length === 0);
    await waitFor("il Word torna modificabile", editable);
    // La battuta dopo entra nel testo scritto dall'altra app, non in quello di
    // prima, dove il cursore era rimasto (dopo «oh, »).
    await typeInLetter("!");
    await waitFor("il testo dell'altra app resta", () => written(host) === "scri!tto da WordCraft");
  });

  it("un salvataggio fallito non apre l'app e lo dice", async () => {
    const host = await start();
    await open("Lettera.docx");
    await waitFor("il Word è modificabile", editable);
    host.fault("writePackage", "disco pieno");
    await typeInLetter("oh, ");

    await openWithFromTree("Lettera.docx", "WordCraft");
    const { recentNotices } = await import("../ui/notify");
    await waitFor("l'avviso", () => recentNotices().some((n) => n.text.includes("Non ho potuto salvare")));
    const notice = recentNotices().find((n) => n.text.includes("Non ho potuto salvare"))!;
    expect(notice.text).toBe("Non ho potuto salvare: «Lettera.docx» non si apre in WordCraft.");
    expect(host.atGate("openWith")).toHaveLength(0);
    const lend = await import("./lend");
    expect(lend.lentTo("Lettera.docx")).toBeNull();
    expect(editable()).toBe(true);
    // Chiudendosi la scheda ritenta il salvataggio: si aspetta qui, o la
    // scrittura arriverebbe all'host della prova dopo.
    activeStop?.();
    activeStop = null;
    await waitFor("la scheda si è chiusa", () => host.atGate("documentClosed").length === 1);
  });

  it("mentre l'app sta per aprire il file la scheda è già in sola lettura, dal salvataggio in poi", async () => {
    const host = await start();
    await open("Lettera.docx");
    await waitFor("il Word è modificabile", editable);
    const save = host.throttle("writePackage");
    await typeInLetter("oh, ");
    const launch = host.throttle("openWith");
    await openWithFromTree("Lettera.docx", "WordCraft");
    // Il salvataggio prima del prestito è in volo: si scrive già in sola
    // lettura, così niente arriva dopo che l'app ha letto il file.
    await waitFor("il salvataggio in volo", () => host.atGate("writePackage").length === 1);
    await waitFor("il Word è in sola lettura durante il salvataggio", readOnly);
    save();
    await waitFor("WordCraft è in volo", () => host.atGate("openWith").length === 1);
    await settle();
    expect(readOnly()).toBe(true);
    const lend = await import("./lend");
    // La prenotazione non è ancora un prestito: niente riga «Aperto in».
    expect(lend.lentTo("Lettera.docx")).toBeNull();
    expect(lentRows()).toHaveLength(0);
    launch();
    await waitFor("il prestito", () => lend.lentTo("Lettera.docx") === "WordCraft");
    await settle();
    expect(readOnly()).toBe(true);
    expect(written(host)).toBe("oh, ciao");
  });

  it("i tasti dati un attimo prima del prestito entrano nel file, e da subito non se ne prendono altri", async () => {
    const host = await start();
    await open("Lettera.docx");
    await waitFor("il Word è modificabile", editable);
    const lend = await import("./lend");
    fields()[0]!.focus();
    typeInDocument("o");
    typeInDocument("h ");
    // Il motore non ha ancora risposto a nessuno dei due.
    const reservation = lend.reserveLend("Lettera.docx", () => true);
    expect(readOnly()).toBe(true);
    typeInDocument("NO");
    expect(await lend.lendGate()!.flush()).toEqual([]);
    expect(written(host)).toBe("oh ciao");
    reservation.cancel();
  });

  it("il testo che la scheda tiene ancora si registra prima della sola lettura, anche se ci mette", async () => {
    await start();
    const [{ documentSessions }, lend] = await Promise.all([import("./document-session"), import("./lend")]);
    await open("Benvenuto.md");
    await waitFor("la nota è aperta", () => document.querySelector(".pane .cm-content") !== null);
    const session = documentSessions.get("Benvenuto.md")!;
    let listener: (pending: boolean) => void = () => {};
    let write = (): void => {};
    const steps: string[] = [];
    documentSessions.attachSurface("Benvenuto.md", {
      id: "tiene",
      sync: () => {},
      commitPending: () => new Promise<void>((resolve) => {
        write = () => { steps.push("scritto"); listener(false); resolve(); };
      }),
      watchPending: (next) => { listener = next; return () => {}; },
      pendingText: () => session.text(),
    });
    listener(true);
    const content = () => document.querySelector<HTMLElement>(".pane .cm-content")!;
    const before = content().getAttribute("contenteditable");
    const reservation = lend.reserveLend("Benvenuto.md", () => true);
    await settle();
    // La registrazione non è finita: la scheda è ancora com'era.
    expect(steps).toEqual([]);
    expect(content().getAttribute("contenteditable")).toBe(before);
    write();
    await waitFor("la scheda è in sola lettura", () => content().getAttribute("contenteditable") !== before || content().getAttribute("aria-readonly") === "true");
    expect(steps).toEqual(["scritto"]);
    reservation.cancel();
  });

  it("l'app che non parte rende la scheda scrivibile", async () => {
    const host = await start();
    await open("Lettera.docx");
    await waitFor("il Word è modificabile", editable);
    let fail: (error: unknown) => void = () => {};
    let asked = 0;
    (host.module.api as unknown as Record<string, unknown>).openWith = () => {
      asked += 1;
      return new Promise((_resolve, reject) => { fail = reject; });
    };
    await openWithFromTree("Lettera.docx", "WordCraft");
    await waitFor("WordCraft è in volo", () => asked === 1);
    await waitFor("il Word è in sola lettura durante l'attesa", readOnly);
    fail(new Error("WordCraft non parte"));
    await waitFor("il Word torna modificabile", editable);
    const lend = await import("./lend");
    expect(lend.lentTo("Lettera.docx")).toBeNull();
    expect(lend.lendHeld("Lettera.docx")).toBe(false);
  });

  it("chiudere la scheda finisce il prestito, e la scheda riaperta è modificabile", async () => {
    const host = await start();
    await open("Lettera.docx");
    await openWithFromTree("Lettera.docx", "WordCraft");
    await waitFor("WordCraft apre il file", () => host.atGate("openWith").length === 1);
    const lend = await import("./lend");
    await waitFor("il prestito", () => lend.lentTo("Lettera.docx") !== null);

    const { closeCurrentTab } = await import("./document-controller");
    await closeCurrentTab();
    await settle();
    expect(lend.lentTo("Lettera.docx")).toBeNull();
    await open("Lettera.docx");
    await waitFor("il Word riaperto è modificabile", editable);
    expect(lentRows()).toHaveLength(0);
  });

  it("la cancellazione in sospeso e il prestito tengono ciascuno la sua sola lettura", async () => {
    const host = await start();
    await open("Lettera.docx");
    await openWithFromTree("Lettera.docx", "WordCraft");
    await waitFor("WordCraft apre il file", () => host.atGate("openWith").length === 1);
    await waitFor("il Word è in sola lettura", readOnly);
    const lend = await import("./lend");
    const { documentSessions } = await import("./document-session");

    // La cancellazione comincia e si annulla: il prestito resta.
    expect(documentSessions.beginDeletion("Lettera.docx")).toBe(true);
    await settle();
    expect(readOnly()).toBe(true);
    documentSessions.cancelDeletion("Lettera.docx");
    await settle();
    expect(readOnly()).toBe(true);
    expect(lend.lentTo("Lettera.docx")).toBe("WordCraft");

    // La cancellazione in sospeso, poi «Riprendi qui»: resta in sola lettura.
    expect(documentSessions.beginDeletion("Lettera.docx")).toBe(true);
    lend.unlend("Lettera.docx");
    await settle();
    expect(readOnly()).toBe(true);
    documentSessions.cancelDeletion("Lettera.docx");
    await settle();
    await waitFor("niente lo tiene più fermo", editable);
  });

  it("il prestito e la chiusura, quando cominciano e quando finiscono, avvisano chi scrive fuori da un riquadro", async () => {
    const host = await start();
    await open("Lettera.docx");
    const { freezeDocumentSurfaces, heldReadOnly, watchHeld } = await import("./document-controller-save");
    const seen: boolean[] = [];
    const stop = watchHeld(() => seen.push(heldReadOnly("Lettera.docx")));
    await openWithFromTree("Lettera.docx", "WordCraft");
    await waitFor("WordCraft apre il file", () => host.atGate("openWith").length === 1);
    await waitFor("il prestito si dice", () => seen[seen.length - 1] === true);
    (await import("./lend")).unlend("Lettera.docx");
    await waitFor("la fine del prestito si dice", () => seen[seen.length - 1] === false);

    freezeDocumentSurfaces(true);
    expect(seen[seen.length - 1]).toBe(true);
    freezeDocumentSurfaces(false);
    expect(seen[seen.length - 1]).toBe(false);
    const before = seen.length;
    stop();
    freezeDocumentSurfaces(true);
    freezeDocumentSurfaces(false);
    expect(seen).toHaveLength(before);
  });

  it("in due riquadri: tutti e due in sola lettura con la riga, e il prestito segue la rinomina", async () => {
    const host = await start();
    await open("Lettera.docx");
    const { openDocumentBeside } = await import("../panels/document");
    await openDocumentBeside("Lettera.docx", "row");
    await settle();
    await waitFor("due riquadri col Word", () => fields().length === 2);
    await openWithFromTree("Lettera.docx", "WordCraft");
    await waitFor("WordCraft apre il file", () => host.atGate("openWith").length === 1);
    await waitFor("due righe del prestito", () => lentRows().length === 2);
    await waitFor("tutti e due in sola lettura", readOnly);

    const lend = await import("./lend");
    host.renameFromOutside("Lettera.docx", "Lettera nuova.docx");
    await waitFor("il prestito segue il nome", () => lend.lentTo("Lettera nuova.docx") === "WordCraft");
    expect(lend.lentTo("Lettera.docx")).toBeNull();
    await settle();
    expect(lentRows().length).toBe(2);
    expect(readOnly()).toBe(true);
  });

  it("la chiusura del vault dimentica il prestito", async () => {
    const host = await start();
    await open("Lettera.docx");
    await openWithFromTree("Lettera.docx", "WordCraft");
    const lend = await import("./lend");
    await waitFor("il prestito", () => lend.lentTo("Lettera.docx") !== null);
    host.emit({ type: "vault_closed" } as never);
    await settle();
    expect(lend.lentTo("Lettera.docx")).toBeNull();
  });

  it("la chiusura di un vault già lasciato non tocca i prestiti di questo", async () => {
    const host = await start();
    await open("Lettera.docx");
    await openWithFromTree("Lettera.docx", "WordCraft");
    const lend = await import("./lend");
    await waitFor("il prestito", () => lend.lentTo("Lettera.docx") !== null);
    host.emit({ type: "vault_closed", root: "/altro" });
    await settle();
    expect(lend.lentTo("Lettera.docx")).toBe("WordCraft");
    expect(readOnly()).toBe(true);
    const { openVaultRoot } = await import("./store");
    host.emit({ type: "vault_closed", root: openVaultRoot()! });
    await settle();
    expect(lend.lentTo("Lettera.docx")).toBeNull();
  });

  it("l'app del sistema, o un documento senza scheda, non presta", async () => {
    const host = await start();
    await open("Lettera.docx");
    await openWithFromTree("Lettera.docx", "L'app predefinita del sistema");
    await waitFor("il sistema apre il file", () => host.atGate("revealInSystem").length === 1);
    const lend = await import("./lend");
    expect(lend.lentTo("Lettera.docx")).toBeNull();

    const { closeCurrentTab } = await import("./document-controller");
    await closeCurrentTab();
    await settle();
    await openWithFromTree("Lettera.docx", "WordCraft");
    await waitFor("WordCraft apre il file", () => host.atGate("openWith").length === 1);
    await settle();
    expect(lend.lentTo("Lettera.docx")).toBeNull();
  });

  it("una risposta di WordCraft arrivata dopo la chiusura della scheda non presta", async () => {
    const host = await start();
    await open("Lettera.docx");
    const release = host.throttle("openWith");
    await openWithFromTree("Lettera.docx", "WordCraft");
    await waitFor("WordCraft è in volo", () => host.atGate("openWith").length === 1);
    const { closeCurrentTab } = await import("./document-controller");
    await closeCurrentTab();
    await settle();
    release();
    await settle();
    const lend = await import("./lend");
    expect(lend.lentTo("Lettera.docx")).toBeNull();
  });
});

describe("il lettore dei file multimediali", () => {
  it("offre «Apri con un'altra app», che passa il file al sistema senza prestarlo", async () => {
    const host = await start();
    await open("suono.mp3");
    const content = () => document.querySelector<HTMLElement>('.pane.focus [role="tabpanel"]');
    await waitFor("il lettore è nel riquadro", () => !!content()?.querySelector(".media-surface"));
    // «Apri con un'altra app» sta fra le voci che si trovano scrivendo.
    content()!.querySelector<HTMLElement>(".media-surface")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    const menu = document.getElementById("context-menu");
    if (!menu) throw new Error("il menu contestuale non si è aperto");
    for (const key of "predefinita") menu.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    const system = () => [...menu.querySelectorAll("button")].find((b) => label(b) === "L'app predefinita del sistema");
    await waitFor("la ricerca trova l'app del sistema sotto «Apri con un'altra app»", () => !!system());
    system()!.click();
    await waitFor("il sistema apre il file", () => host.atGate("revealInSystem").length === 1);
    expect(host.atGate("revealInSystem")[0].args).toEqual(["suono.mp3", true]);
    const lend = await import("./lend");
    expect(lend.lentTo("suono.mp3")).toBeNull();
  });
});
