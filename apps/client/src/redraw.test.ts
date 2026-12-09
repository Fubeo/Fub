// @vitest-environment happy-dom
//
// **Il banco del ridisegno** (§2.9): quanto costa disegnare, contato in
// operazioni.
//
// # Perché non un tempo
//
// La voce chiedeva «il numero che dice se è ora», e rimandava al §17.1 per
// delle soglie su vault sintetici da 10k/100k note. Quel rimando è scaduto: la
// [0113](../../docs/decisions/0196-test-e-artefatti-generati.md) ha chiuso il
// §17.1 decidendo l'opposto — **un banco conta operazioni, non millisecondi**,
// perché su una macchina condivisa il tempo non è un segnale, e un conto esatto
// è esatto a qualunque taglia. Qui vale identico, con un'aggravante di questo
// lato: il tempo di un fotogramma in `happy-dom` non esiste proprio, perché non
// c'è né CSS né layout (0112).
//
// Ciò che si conta qui sono **elementi nel DOM** e **domande al ponte**: due
// quantità che non dipendono da chi altro gira sulla macchina, e che dicono la
// cosa che interessa davvero — se il prezzo di un ridisegno cresce col vault.
//
// # Cosa questo banco NON prova
//
// Non prova la virtualizzazione, e non può: virtualizzare vuol dire disegnare
// ciò che si **vede**, e cosa si vede è una domanda di layout, che qui non c'è
// (buco dichiarato n. 5 della 0112). Prova la metà che sta *prima* del layout,
// ed è la metà che la voce stessa nominava — «le manda tutte attraverso l'IPC
// prima ancora che qualcuno provi a disegnarle».
//
// E non prova la superficie che chiede **senza finestra**: quella non è un
// comportamento, è un elenco, e l'attore che guarda un elenco è un conto che
// legge il sorgente da fuori (`conteggi.mjs`, `finestre-aperte`). La divisione
// è quella della 0110: *il compilatore prende la variante che non vuol dire
// niente, il conto prende la variante che nessuno ha elencato, il test prende
// il comportamento*. Qui c'è il terzo.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeHost } from "./host/fake";
import type { IndexQuery } from "./host/contract";
// La finestra si legge da `rules/`, che non tocca il DOM: importare il pannello
// monterebbe mezza shell all'ora del caricamento del modulo, cioè prima che la
// scocca esista.
import { LEVEL_PAGE } from "./rules/organizer";

// Ogni `start` monta la shell vera, e il primo caso la monta due volte: da
// solo sta sui 4 s, sul runner CI ne ha messi ora 3,9 ora 7,2 con lo stesso
// codice. Il banco conta elementi, non millisecondi: il tetto c'è solo per
// fermare un blocco vero, come nelle prove `shell-*.e2e.test.ts`.
vi.setConfig({ testTimeout: 20_000 });

const box = vi.hoisted(() => ({ host: null as FakeHost | null }));

vi.mock("./host/ipc", () => {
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
    // `finestra` è il manico della titlebar custom (§Fase 1): no-op in test.
    window: {
      minimize: async () => {},
      toggleMaximize: async () => {},
      close: async () => {},
      isMaximized: async () => false,
      onResize: async () => async () => {},
    },
  };
});

vi.mock("./host/dialog", () => ({
  confirm: () => Promise.resolve(true),
  pickFolder: () => Promise.resolve("/vault"),
  pickFile: () => Promise.resolve(null),
}));

const { createFakeHost } = await import("./host/fake");
const rawHtml = (await import("../index.html?raw")).default;

/// Un vault piatto da `quante` note nella radice.
function vaultOf(count: number): Record<string, string> {
  const file: Record<string, string> = {};
  for (let i = 0; i < count; i += 1) file[`nota-${String(i).padStart(5, "0")}.md`] = "x";
  return file;
}

/// Un vault di sole **cartelle**, una nota dentro ciascuna e niente in radice.
///
/// Serve perché il vault piatto lascia scoperta metà del troncamento: con zero
/// cartelle, `altreCartelle` vale zero qualunque cosa faccia il codice che lo
/// calcola — misurato, e per questo esiste questa seconda forma.
function folderVault(count: number): Record<string, string> {
  const file: Record<string, string> = {};
  for (let i = 0; i < count; i += 1) file[`folder-${String(i).padStart(5, "0")}/una.md`] = "x";
  return file;
}

/// Lo smontaggio della shell montata per ultima: i suoi timer (la riga dei
/// suggerimenti) non devono scattare dopo che l'ambiente se n'è andato.
let stop: (() => void) | null = null;
afterAll(() => {
  stop?.();
  stop = null;
});

async function start(file: Record<string, string>): Promise<FakeHost> {
  stop?.();
  stop = null;
  vi.resetModules();
  box.host = createFakeHost({ file });
  const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(rawHtml);
  if (!body) throw new Error("index.html non ha un body");
  document.body.innerHTML = body[1].replace(/<script[\s\S]*?<\/script>/g, "");
  const main = await import("./main");
  stop = await main.startup;
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
  return box.host;
}

/// Gli elementi che l'albero dei file tiene nel DOM: il prezzo di un ridisegno.
function treeElementCount(): number {
  return document.querySelectorAll("#file-list *").length;
}

/// Le domande del canale dati arrivate al ponte, come le ha ricevute.
function queries(host: FakeHost): IndexQuery[] {
  return host.atGate("queryIndex").map((c) => c.args[0] as IndexQuery);
}

describe("il prezzo di un ridisegno (§2.9)", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("due vault che differiscono per quattromila note disegnano lo stesso albero", async () => {
    // Il conto NON è «poco»: è **lo stesso**. Una soglia («meno di mille
    // elementi») sarebbe un numero da rinegoziare a ogni riga aggiunta a una
    // voce dell'albero; questa uguaglianza dice la sola cosa che conta, cioè
    // che il prezzo è funzione della finestra e non del vault. Se qualcuno
    // toglie la finestra, la differenza è di dodicimila elementi e non di uno.
    await start(vaultOf(2000));
    const twoThousand = treeElementCount();
    await start(vaultOf(6000));
    const sixThousand = treeElementCount();
    expect(twoThousand).toBe(sixThousand);
    // E il prezzo è quello della finestra, non un tetto qualunque: tre elementi
    // per nota disegnata (`li`, la riga, il nome) più i nodi fissi dell'albero
    // (pastiglia `.sel-glide` + intestazione + contenitore e pulsante troncamento).
    expect(twoThousand).toBe(LEVEL_PAGE.limit * 3 + 6);
  });

  it("un vault più piccolo della finestra si disegna intero, e senza dire niente", async () => {
    await start(vaultOf(30));
    expect(treeElementCount()).toBe(30 * 3 + 4);
    expect(document.querySelectorAll("#file-list .tree-row.troncata")).toHaveLength(0);
  });

  it("ciò che la finestra lascia fuori l'albero lo dice, e dice quanto", async () => {
    // Metà del difetto è che nessuno lo dica: un livello troncato in silenzio è
    // una cartella che sembra averne duecento quando ne ha seimila, e chi
    // guarda smette di cercare una nota che c'è.
    await start(vaultOf(6000));
    const row = document.querySelector("#file-list .tree-row.troncata");
    expect(row).not.toBeNull();
    expect(row?.textContent).toContain(String(6000 - LEVEL_PAGE.limit));
    // È un pulsante nativo, raggiungibile con Tab e attivabile con click, Invio e
    // Spazio, ma non una voce dell'albero in cui si fermano le frecce.
    expect(row).toBeInstanceOf(HTMLButtonElement);
  });

  it("allarga una sola pagina per gesto e alla fine rimuove il residuo", async () => {
    const total = LEVEL_PAGE.limit * 2 + 1;
    const host = await start(vaultOf(total));
    const more = () => document.querySelector<HTMLButtonElement>("#file-list button.tree-row.troncata");

    expect(more()?.textContent).toContain(String(LEVEL_PAGE.limit + 1));
    more()?.click();
    await vi.waitFor(() => expect(more()?.textContent).toContain("1"));
    more()?.click();
    await vi.waitFor(() => expect(more()).toBeNull());

    const entryPages = queries(host)
      .filter(
        (q): q is Extract<IndexQuery, { kind: "entries" }> =>
          // Le domande dell'albero: ogni specie di voce. La riga dei dati della
          // nota aperta chiede le sole note della sua cartella, ed è un'altra.
          q.kind === "entries" &&
          q.of_kind == null &&
          q.within?.path === "" &&
          q.within.descendants === false,
      )
      .map((q) => q.page?.limit);
    expect(entryPages).toEqual([
      LEVEL_PAGE.limit,
      LEVEL_PAGE.limit * 2,
      LEVEL_PAGE.limit * 3,
    ]);
    expect(
      queries(host).some(
        (q) => (q.kind === "entries" || q.kind === "folders") && q.page === null,
      ),
    ).toBe(false);
  });

  it("anche le cartelle di troppo si contano, e sono un conto proprio", async () => {
    // Le due metà del troncamento sono **due**, e il vault piatto ne esercita
    // una sola: qui le note in radice sono zero e le cartelle duecentocinquanta,
    // quindi la riga che compare parla solo di `altreCartelle`. Senza questa
    // prova quel campo poteva valere zero fisso e la suite restava verde.
    await start(folderVault(250));
    const row = document.querySelector("#file-list .tree-row.troncata");
    expect(row).not.toBeNull();
    expect(row?.textContent).toContain(String(250 - LEVEL_PAGE.limit));
  });

  it("il menu «nuovo spazio» non ha una voce per cartella del vault", async () => {
    // Il secondo cliente della finestra: un menu contestuale che elenca ogni
    // cartella a ogni profondità non è un menu, è l'anagrafe travestita — ed è
    // la superficie che nessun altro presidio attraversa.
    await start(folderVault(250));
    // Il gesto vive nel tasto destro della striscia (la testa non ha il «+»).
    document.querySelector<HTMLElement>("#space-strip .space-well")?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 40 }));
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
    const entries = [...document.querySelectorAll("#context-menu button")];
    expect(entries).toHaveLength(LEVEL_PAGE.limit + 1);
    expect(entries[entries.length - 1]?.textContent).toContain(String(250 - LEVEL_PAGE.limit));
  });

  it("nessuna domanda dell'avvio chiede l'anagrafe del vault senza finestra", async () => {
    // La domanda che cresce col vault è `entries` (l'anagrafe) e `folders`: se
    // una di queste parte con `page: null`, il ponte porta tutto il vault
    // qualunque cosa poi disegni la shell. `WITHOUT_PAGE` resta possibile —
    // ma va scritto, e le due domande che lo usano di proposito non sono
    // queste.
    //
    // Zona cieca dichiarata: questo guarda l'**avvio**, e ciò che la shell
    // chiede solo aprendo un pannello (la palette è il caso vero) non passa
    // di qui. Per quelle l'attore è il conto `finestre-aperte`, che le vede
    // senza doverle eseguire.
    const host = await start(vaultOf(2000));
    const withoutPage = queries(host).filter(
      (q) => (q.kind === "entries" || q.kind === "folders") && q.page === null,
    );
    expect(withoutPage).toEqual([]);
  });
});

