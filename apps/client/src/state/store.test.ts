// Lo **stato di vista** della shell (§11.2), provato senza DOM: cosa si legge
// quando il file dice una cosa strana, e cosa si scrive quando non c'è niente da
// ricordare. Sono decisioni, non cablaggio — e una decisione che si prova solo
// aprendo l'app non la prova nessuno.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  emit,
  loadActiveSpace,
  loadExpanded,
  loadExplorerSort,
  readState,
  settleStateWrites,
  writeState,
  writeStateStrict,
  saveExplorerSort,
  on,
  saveExpanded,
  saveActiveSpace,
  enterVaultVisit,
  treeDrawnFor,
  state,
} from "./store";

import { vaultOpened, vaultOpening, vaultOpens } from "./store";
import { LEAVE_WAIT_MS } from "./document-session-held";

const viewState = vi.fn();
const setViewState = vi.fn();

const notify = vi.fn();

vi.mock("../ui/notify", () => ({
  notify: (...args: unknown[]) => notify(...args),
}));

vi.mock("../host/ipc", () => ({
  api: {
    viewState: (...args: unknown[]) => viewState(...args),
    setViewState: (...args: unknown[]) => setViewState(...args),
  },
}));

beforeEach(() => {
  viewState.mockReset();
  setViewState.mockReset();
  setViewState.mockResolvedValue(undefined);
  state.expanded = new Set();
  state.activeSpace = null;
  state.vaultRoot = "";
  notify.mockReset();
});

describe("rileggere dove si era rimasti", () => {
  it("la prima volta non c'è niente, e non è un errore", async () => {
    viewState.mockResolvedValue(null);
    await loadExpanded();
    expect(state.expanded.size).toBe(0);
    await loadActiveSpace();
    expect(state.activeSpace).toBeNull();
  });

  it("ritrova ciò che aveva salvato", async () => {
    viewState.mockResolvedValue(["note", "note/2026"]);
    await loadExpanded();
    expect([...state.expanded]).toEqual(["note", "note/2026"]);
  });

  // La **modalità** non si prova più di qui: dal §1.2 è di ogni riquadro e vive
  // nel layout, e la stessa regola — un valore che non è una modalità vale come
  // nessun valore — è provata in `layout.test.ts`, dove adesso sta.

  it("cartelle aperte che non sono una lista non fanno cadere la sidebar", async () => {
    viewState.mockResolvedValue("note");
    await loadExpanded();
    expect(state.expanded.size).toBe(0);
  });

  // Perdere lo scroll è meglio di una shell che non parte: senza vault aperto —
  // o con un file di stato che non si è potuto leggere — si riparte dal default.
  it("un errore dell'IPC non impedisce di partire", async () => {
    viewState.mockRejectedValue(new Error("nessun vault aperto"));
    await loadExpanded();
    expect(state.expanded.size).toBe(0);
  });
});

describe("ricordare", () => {
  it("nessuna cartella aperta si dimentica, invece di scrivere una lista vuota", async () => {
    saveExpanded();
    // La scrittura passa dalla coda di `scriviStato`, e il canale si guarda a
    // lavoro partito, non nel momento in cui è stato chiesto. Quattro giri di
    // microtask: la catena della coda si riarma solo quando il lavoro di prima
    // è risolto, e il giro unico non basta.
    for (let i = 0; i < 4; i += 1) await Promise.resolve();
    expect(setViewState).toHaveBeenCalledWith("expanded", null);

    state.expanded = new Set(["note"]);
    saveExpanded();
    for (let i = 0; i < 4; i += 1) await Promise.resolve();
    expect(setViewState).toHaveBeenLastCalledWith("expanded", ["note"]);
  });

  // Chi apre una cartella nell'albero non deve fermarsi per una scrittura su
  // disco, e un salvataggio fallito non deve fermarlo nemmeno dopo: si scrive in
  // console, perché l'unico modo di raccontarlo sarebbe un avviso a ogni click.
  it("una scrittura fallita non propaga", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    setViewState.mockRejectedValue(new Error("file illeggibile"));
    expect(() => saveExpanded()).not.toThrow();
    warn.mockRestore();
  });
});

describe("il vault di chi scrive e di chi legge", () => {
  it("una scrittura in coda va nel vault in cui è stata chiesta, e non copre quella dell'altro", async () => {
    let release = () => {};
    setViewState.mockImplementationOnce(() => new Promise<void>((done) => (release = done)));
    state.vaultRoot = "/A";
    writeState("k", 1);
    await Promise.resolve();
    await Promise.resolve();
    writeState("k", 2);
    state.vaultRoot = "/B";
    writeState("k", 3);
    release();
    await settleStateWrites("/A");
    await settleStateWrites("/B");
    expect(setViewState.mock.calls).toEqual([["k", 1, "/A"], ["k", 3, "/B"], ["k", 2, "/A"]]);
  });

  it("un errore arriva a chi aspetta l'esito, e a chi non lo aspetta diventa un avviso", async () => {
    setViewState.mockRejectedValue(new Error("disco pieno"));
    await expect(writeStateStrict("k", 1)).rejects.toThrow("disco pieno");
    expect(notify).not.toHaveBeenCalled();
    writeState("k", 1);
    await settleStateWrites(undefined);
    await Promise.resolve();
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("una lettura nomina il vault in cui è stata chiesta", async () => {
    viewState.mockResolvedValue(null);
    state.vaultRoot = "/A";
    await readState("k");
    expect(viewState).toHaveBeenCalledWith("k", "/A");
  });

  it("una risposta arrivata a vault cambiato non si posa sull'altro", async () => {
    let answer = (_: unknown) => {};
    viewState.mockImplementation(() => new Promise((done) => (answer = done)));
    state.vaultRoot = "/A";
    const loading = loadExpanded();
    state.vaultRoot = "/B";
    state.expanded = new Set(["di-b"]);
    answer(["di-a"]);
    await loading;
    expect([...state.expanded]).toEqual(["di-b"]);
  });
});

describe("il bus sincrono non perde gli errori asincroni", () => {
  it("raccoglie una Promise rifiutata senza fermare gli altri listener", async () => {
    const later = vi.fn();
    on("layout", async () => {
      throw new Error("ridisegno fallito");
    });
    on("layout", later);

    emit("layout");
    expect(later).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(String(notify.mock.calls[0]?.[0])).toContain("ridisegno fallito");
  });
  it("un errore sincrono non impedisce al listener successivo di ricevere il segnale", () => {
    const later = vi.fn();
    on("vault", () => {
      throw new Error("listener sincrono fallito");
    });
    on("vault", later);

    emit("vault", "/tmp/vault");

    expect(later).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(String(notify.mock.calls[0]?.[0])).toContain("listener sincrono fallito");
  });


  it("riconosce anche un thenable che non è una Promise", async () => {
    on("organization", () => ({
      then(
        _resolve: (value?: unknown) => void,
        reject: (reason: unknown) => void,
      ) {
        reject(new Error("thenable fallito"));
      },
    }));

    emit("organization");
    await Promise.resolve();
    await Promise.resolve();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(String(notify.mock.calls[0]?.[0])).toContain("thenable fallito");
  });
});

describe("durata delle iscrizioni al bus", () => {
  it("chi si toglie durante l'annuncio non fa saltare quello dopo", () => {
    const [next, removed] = [vi.fn(), vi.fn()];
    const offFirst: () => void = on("dates", () => offFirst());
    const offNext = on("dates", next);
    const offRemover = on("dates", () => offRemoved());
    const offRemoved = on("dates", removed);

    emit("dates");
    expect(next).toHaveBeenCalledTimes(1);
    expect(removed, "disdetto prima del suo turno").not.toHaveBeenCalled();

    emit("dates");
    expect(next).toHaveBeenCalledTimes(2);
    offNext();
    offRemover();
  });

  it("chi si sostituisce non fa partire il nuovo nello stesso giro", () => {
    const next = vi.fn();
    let offNext = (): void => {};
    const off = on("dates", () => {
      off();
      offNext = on("dates", next);
    });
    emit("dates");
    expect(next).not.toHaveBeenCalled();
    emit("dates");
    expect(next).toHaveBeenCalledTimes(1);
    offNext();
  });

  it("il disposer impedisce le chiamate future ed è idempotente", () => {
    const listener = vi.fn();
    const dispose = on("documents", listener);

    emit("documents");
    dispose();
    dispose();
    emit("documents");

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("due iscrizioni della stessa funzione si rimuovono indipendentemente", () => {
    const listener = vi.fn();
    const disposeFirst = on("documents", listener);
    const disposeSecond = on("documents", listener);

    emit("documents");
    disposeFirst();
    disposeFirst();
    emit("documents");
    disposeSecond();
    emit("documents");

    expect(listener).toHaveBeenCalledTimes(3);
  });
});

describe("l'ordine dell'albero", () => {
  it("un valore sconosciuto vale come nessun valore", async () => {
    viewState.mockResolvedValue("a-caso");
    await loadExplorerSort();
    expect(state.explorerSort).toBe("manual");
    viewState.mockResolvedValue("modified-new");
    await loadExplorerSort();
    expect(state.explorerSort).toBe("modified-new");
    state.explorerSort = "manual";
    saveExplorerSort();
  });
});

describe("il vault che si sta ancora leggendo", () => {
  const disk = new Map<string, unknown>();
  let release = () => {};
  let fails = false;
  /// Il disco, con le letture di `/B` ferme finché non si chiama `release`.
  beforeEach(() => {
    disk.clear();
    fails = false;
    const gate = new Promise<void>((done) => (release = done));
    viewState.mockImplementation(async (key: string, vault: string) => {
      if (vault === "/B") await gate;
      if (fails) throw new Error("illeggibile");
      return structuredClone(disk.get(`${vault} ${key}`) ?? null);
    });
    setViewState.mockImplementation(async (key: string, value: unknown, vault: string) => void disk.set(`${vault} ${key}`, value));
  });

  it("una cartella aperta intanto si aggiunge alle sue, e quelle dell'altro no", async () => {
    disk.set("/A expanded", ["di-a"]);
    disk.set("/B expanded", ["di-b"]);
    state.vaultRoot = "/A";
    await loadExpanded();
    state.vaultRoot = "/B";
    const loading = loadExpanded();
    state.expanded.add("aperta-ora");
    saveExpanded();
    await new Promise((done) => setTimeout(done, 0));
    expect(disk.get("/B expanded")).toEqual(["di-b"]);
    release();
    await loading;
    await settleStateWrites("/B");
    expect(disk.get("/B expanded")).toEqual(["di-b", "aperta-ora"]);
    expect([...state.expanded]).toEqual(["di-b", "aperta-ora"]);
  });

  it("una cartella aperta e il vault subito lasciato: resta nel suo", async () => {
    disk.set("/B expanded", ["di-b"]);
    state.vaultRoot = "/B";
    const loading = loadExpanded();
    state.expanded.add("aperta-ora");
    saveExpanded();
    state.vaultRoot = "/C";
    release();
    await loading;
    await settleStateWrites("/B");
    expect(disk.get("/B expanded")).toEqual(["di-b", "aperta-ora"]);
    expect(disk.has("/C expanded")).toBe(false);
  });

  it("dopo una lettura fallita non si copre niente, e il gesto dopo riprova", async () => {
    disk.set("/B expanded", ["di-b"]);
    fails = true;
    release();
    state.vaultRoot = "/B";
    await loadExpanded();
    state.expanded.add("prima");
    saveExpanded();
    await settleStateWrites("/B");
    expect(disk.get("/B expanded")).toEqual(["di-b"]);
    fails = false;
    state.expanded.add("poi");
    saveExpanded();
    await settleStateWrites("/B");
    expect(disk.get("/B expanded")).toEqual(["di-b", "prima", "poi"]);
  });

  it("l'ordine e lo spazio dell'altro vault non finiscono in questo", async () => {
    disk.set("/A explorerSort", "name-asc");
    disk.set("/A activeSpace", "di-a");
    disk.set("/B activeSpace", "di-b");
    state.vaultRoot = "/A";
    await Promise.all([loadExplorerSort(), loadActiveSpace()]);
    state.vaultRoot = "/B";
    const loading = Promise.all([loadExplorerSort(), loadActiveSpace()]);
    saveExplorerSort();
    expect(state.activeSpace).toBeNull();
    release();
    await loading;
    await settleStateWrites("/B");
    expect(disk.get("/B explorerSort") ?? null).toBeNull();
    expect(state.activeSpace).toBe("di-b");
  });

  /// Entra in un vault come fa la finestra, e fa partire le letture.
  const enter = (vault: string) => {
    enterVaultVisit(vault);
    return Promise.all([loadExpanded(), loadExplorerSort(), loadActiveSpace()]);
  };

  it("un gesto sull'albero di prima, ancora disegnato, non conta per il nuovo", async () => {
    disk.set("/A expanded", ["a1"]);
    disk.set("/B expanded", ["b1"]);
    disk.set("/B activeSpace", "spazioB");
    await enter("/A");
    treeDrawnFor("/A");
    const loading = enter("/B");
    state.expanded.add("a2-di-A");
    saveExpanded();
    state.activeSpace = "spazio-di-A";
    saveActiveSpace();
    release();
    await loading;
    await settleStateWrites("/B");
    expect(disk.get("/B expanded")).toEqual(["b1"]);
    expect(disk.get("/B activeSpace")).toBe("spazioB");
    // Lette le sue cose, l'albero di prima può essere ancora sullo schermo.
    state.expanded.delete("b1");
    saveExpanded();
    expect([...state.expanded]).toEqual(["b1"]);
    treeDrawnFor("/A");
    state.activeSpace = null;
    saveActiveSpace();
    expect(state.activeSpace).toBe("spazioB");
    // Disegnato il suo, i gesti contano.
    treeDrawnFor("/B");
    state.expanded.add("b2");
    saveExpanded();
    await settleStateWrites("/B");
    expect(disk.get("/B expanded")).toEqual(["b1", "b2"]);
  });

  it("un gesto sull'albero di B prima della sua lettura resta", async () => {
    disk.set("/B expanded", ["b1"]);
    await enter("/A");
    const loading = enter("/B");
    treeDrawnFor("/B");
    state.expanded.add("b2");
    saveExpanded();
    release();
    await loading;
    await settleStateWrites("/B");
    expect(disk.get("/B expanded")).toEqual(["b1", "b2"]);
  });

  it("riaprire il vault con una scrittura che non risponde non resta appeso, e riparte da ciò che si era scritto", async () => {
    release();
    disk.set("/B expanded", ["b1"]);
    await enter("/B");
    treeDrawnFor("/B");
    let land = () => {};
    setViewState.mockImplementation((key: string, value: unknown, vault: string) =>
      new Promise<void>((done) => (land = () => { disk.set(`${vault} ${key}`, value); done(); })));
    state.expanded.add("b2");
    saveExpanded();
    let opened = false;
    void enter("/B").then(() => (opened = true));
    await new Promise((done) => setTimeout(done, 0));
    expect(opened).toBe(true);
    expect([...state.expanded]).toEqual(["b1", "b2"]);
    treeDrawnFor("/B");
    state.expanded.add("b3");
    saveExpanded();
    land();
    await new Promise((done) => setTimeout(done, 0));
    land();
    await settleStateWrites("/B");
    expect(disk.get("/B expanded")).toEqual(["b1", "b2", "b3"]);
  });

  it("tornare nel vault con la prima lettura in sospeso: quella non copre il più nuovo", async () => {
    const answers: Array<() => void> = [];
    viewState.mockImplementation((key: string, vault: string) => new Promise((done) => {
      const answer = () => done(structuredClone(disk.get(`${vault} ${key}`) ?? null));
      if (vault === "/A") answers.push(answer);
      else answer();
    }));
    disk.set("/A expanded", ["old"]);
    state.vaultRoot = "/A";
    const first = loadExpanded();
    state.expanded.add("g1");
    saveExpanded();
    state.vaultRoot = "/C";
    await loadExpanded();
    state.vaultRoot = "/A";
    const second = loadExpanded();
    answers[1]!();
    await second;
    expect([...state.expanded]).toEqual(["old", "g1"]);
    state.expanded.delete("g1");
    state.expanded.add("g2");
    saveExpanded();
    await new Promise((done) => setTimeout(done, 0));
    answers[0]!();
    await first;
    await settleStateWrites("/A");
    expect(disk.get("/A expanded")).toEqual(["old", "g2"]);
    expect([...state.expanded]).toEqual(["old", "g2"]);
  });
});

it("un host che non risponde non tiene chi lascia il vault: si smette di aspettare, e lo si sa", async () => {
  vi.useFakeTimers();
  try {
    setViewState.mockImplementation(() => new Promise(() => {}));
    state.vaultRoot = "/muto";
    writeState("k", 1);
    let done: unknown = "aspetta";
    void settleStateWrites("/muto").then((all) => (done = all));
    await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS + 1);
    expect(done).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it("un'apertura la finisce soltanto chi l'ha cominciata, e chi aspettava quella di prima è servito", async () => {
  const [first, second] = [{}, {}];
  vaultOpens(first);
  const over = vaultOpening();
  vaultOpens(first);
  expect(vaultOpening()).toBe(over);
  vaultOpens(second);
  await over;
  expect(vaultOpened(first)).toBe(false);
  expect(vaultOpening()).not.toBeNull();
  expect(vaultOpened(second)).toBe(true);
  expect(vaultOpening()).toBeNull();
});
