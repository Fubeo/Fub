// La memoria di ciò che si è cercato e aperto (§21.5, §21.7), provata senza DOM.
//
// Due cose si provano qui, e sono di due nature diverse. La prima è una regola
// pura — cosa succede a una cosa che si rivede — e si prova chiamandola. La
// seconda è **l'interruttore**, e non si prova leggendo il codice: si prova
// guardando le chiamate al canale, cioè chiedendo al doppio dell'IPC quante
// volte gli è stato detto di scrivere. È la differenza fra «nel modulo c'è un
// `if`» e «a interruttore spento sul disco non finisce niente», e per un dato
// di privacy la seconda è la sola frase che valga qualcosa.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadHistory,
  HISTORY_KEY,
  withOnTop,
  forgetAll,
  recentSearches,
  rememberSearch,
  forgetRecent,
  rememberOpens,
  recentNotes,
} from "./recent";
import { emit, settleStateWrites, state } from "./store";

const viewState = vi.fn();
const setViewState = vi.fn();
const settings = vi.fn();

vi.mock("../host/ipc", () => ({
  api: {
    viewState: (...args: unknown[]) => viewState(...args),
    setViewState: (...args: unknown[]) => setViewState(...args),
  },
}));

const notify = vi.hoisted(() => vi.fn());
vi.mock("../ui/notify", () => ({ notify }));

vi.mock("../host/query", () => ({
  settings: () => settings(),
  existingDocuments: (docs: string[]) => Promise.resolve(new Set(docs)),
}));

const settingHandlers = vi.hoisted(() => [] as ((event: { key?: string }) => void)[]);
vi.mock("./kernel", () => ({
  onEvent: (type: string, handler: (event: { key?: string }) => void) => {
    if (type === "setting_changed") settingHandlers.push(handler);
    return () => settingHandlers.splice(settingHandlers.indexOf(handler), 1);
  },
}));

/// L'interruttore come lo vede la shell: una voce nell'elenco che il canale
/// dati risponde, trovata per chiave.
function toggle(enabled: boolean) {
  return [{ spec: { key: HISTORY_KEY }, value: enabled }];
}

beforeEach(async () => {
  viewState.mockReset();
  setViewState.mockReset();
  settings.mockReset();
  viewState.mockResolvedValue(null);
  setViewState.mockResolvedValue(undefined);
  settings.mockResolvedValue(toggle(true));
  forgetRecent();
  // E si riparte da acceso: l'interruttore è stato di modulo, quindi un test
  // che lo spegne lo lascerebbe spento per il prossimo — che passerebbe per la
  // ragione sbagliata, ed è la forma d'errore peggiore in una suite.
  await loadHistory();
  forgetRecent();
  setViewState.mockReset();
  setViewState.mockResolvedValue(undefined);
});

describe("withOnTop", () => {
  it("la cosa appena vista va in cima", () => {
    expect(withOnTop(["a.md", "b.md"], "c.md")).toEqual(["c.md", "a.md", "b.md"]);
  });

  it("una cosa già vista si SPOSTA, non si duplica", () => {
    // È la differenza fra una memoria corta e un registro di accessi: chi
    // rimbalza fra due note non deve vedere quelle due note dieci volte. Per una
    // ricerca ripetuta vale identico, ed è il motivo per cui la regola è una.
    expect(withOnTop(["a.md", "b.md", "c.md"], "c.md")).toEqual(["c.md", "a.md", "b.md"]);
  });

  it("rivedere la prima non cambia niente", () => {
    expect(withOnTop(["a.md", "b.md"], "a.md")).toEqual(["a.md", "b.md"]);
  });

  it("oltre il tetto la più vecchia cade", () => {
    expect(withOnTop(["a.md", "b.md", "c.md"], "d.md", 3)).toEqual(["d.md", "a.md", "b.md"]);
  });

  it("da vuota", () => {
    expect(withOnTop([], "a.md")).toEqual(["a.md"]);
  });
});

describe("le ricerche recenti", () => {
  it("una ricerca conclusa si ricorda, e si scrive", async () => {
    await loadHistory();
    setViewState.mockClear();
    rememberSearch("riunione");
    expect(recentSearches()).toEqual(["riunione"]);
    // La scrittura passa dalla coda di `scriviStato`, e il canale si guarda a
    // lavoro partito, non nel momento in cui è stato chiesto. Quattro giri di
    // microtask: la catena della coda si riarma solo a lavoro risolto.
    for (let i = 0; i < 4; i += 1) await Promise.resolve();
    expect(setViewState).toHaveBeenCalledWith("history", { note: [], searches: ["riunione"] });
  });

  it("il testo si ricorda com'è stato scritto, meno gli spazi ai bordi", () => {
    rememberSearch("  Riunione con Anna  ");
    expect(recentSearches()).toEqual(["Riunione con Anna"]);
  });

  it("una ricerca vuota non è una ricerca", () => {
    rememberSearch("   ");
    expect(recentSearches()).toEqual([]);
    expect(setViewState).not.toHaveBeenCalled();
  });

  it("la stessa ricerca risale invece di comparire due volte", () => {
    rememberSearch("a");
    rememberSearch("b");
    rememberSearch("a");
    expect(recentSearches()).toEqual(["a", "b"]);
  });

  it("si rileggono da dove erano state messe via", async () => {
    viewState.mockResolvedValue({ note: ["nota.md"], searches: ["ieri"] });
    await loadHistory();
    expect(recentSearches()).toEqual(["ieri"]);
  });

  it("un file di stato che dice una cosa che non è una lista vale come vuoto", async () => {
    // Severa come `parseLayout`, e per la stessa ragione: il file lo si apre con
    // un editor di testo. Una voce non-stringa arriverebbe fino al confine come
    // se fosse un path.
    viewState.mockResolvedValue({ note: "nota.md", searches: [1, "ieri", null] });
    await loadHistory();
    expect(recentSearches()).toEqual(["ieri"]);
  });
});

describe("l'interruttore", () => {
  it("a memoria spenta non si scrive NIENTE", async () => {
    settings.mockResolvedValue(toggle(false));
    await loadHistory();
    setViewState.mockClear();

    rememberSearch("una cosa privata");

    // La domanda non è «c'è un `if` nel modulo»: è se al canale sia arrivato
    // qualcosa. Non è arrivato niente — nemmeno un elenco vuoto, che sarebbe
    // comunque una riga sul disco che parla di ricerche.
    expect(setViewState).not.toHaveBeenCalled();
  });

  it("spegnerlo cancella ciò che c'era", async () => {
    // Un interruttore di privacy che lascia sul disco la traccia di prima è una
    // casella che non ha fatto quello che diceva.
    viewState.mockResolvedValue({ note: ["nota.md"], searches: ["ieri"] });
    settings.mockResolvedValue(toggle(false));

    await loadHistory();

    expect(recentSearches()).toEqual([]);
    expect(setViewState).toHaveBeenCalledWith("history", null);
  });

  it("spenta da prima e col disco pulito, non si scrive nemmeno per cancellare", async () => {
    // A regime, non alla transizione: chi la spegne una cancellazione la
    // merita (il test qui sopra), ma chi riapre l'app con la memoria già spenta
    // e niente da cancellare non deve far toccare il disco a questo modulo.
    settings.mockResolvedValue(toggle(false));
    await loadHistory();
    setViewState.mockClear();

    await loadHistory();

    expect(setViewState).not.toHaveBeenCalled();
  });

  it("se il canale non risponde, l'ultimo valore letto resta quello che vale", async () => {
    // Il verso pericoloso sarebbe l'altro: dare per acceso un interruttore che
    // qualcuno ha spento, perché una domanda è fallita.
    settings.mockResolvedValue(toggle(false));
    await loadHistory();
    settings.mockRejectedValue(new Error("nessun vault"));
    await loadHistory();
    setViewState.mockClear();

    rememberSearch("ancora privata");
    expect(setViewState).not.toHaveBeenCalled();
  });
});

describe("cancellare", () => {
  it("dimentica in RAM e sul disco, e dimentica con `null`", async () => {
    await loadHistory();
    rememberSearch("qualcosa");
    setViewState.mockClear();

    forgetAll();

    expect(recentSearches()).toEqual([]);
    // La scrittura passa dalla coda di `scriviStato`: quattro giri di
    // microtask, come sopra.
    for (let i = 0; i < 4; i += 1) await Promise.resolve();
    // `null` e non due liste vuote: per un dato di privacy la differenza fra
    // «assente» e «vuoto» è quella che si vede aprendo il file.
    expect(setViewState).toHaveBeenCalledWith("history", null);
  });

  it("dice se dal disco è sparita davvero, e il rifiuto parla di ricerche e note", async () => {
    notify.mockClear();
    expect(await forgetAll()).toBe(true);
    expect(notify).not.toHaveBeenCalled();
    setViewState.mockRejectedValue(new Error("disco pieno"));
    expect(await forgetAll()).toBe(false);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(expect.stringMatching(/^Ricerche e note recenti non /), "guasto");
  });

  it("anche spegnendo la memoria il rifiuto si dice così", async () => {
    await loadHistory();
    rememberSearch("privata");
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    notify.mockClear();
    setViewState.mockRejectedValue(new Error("disco pieno"));
    settings.mockResolvedValue(toggle(false));
    await loadHistory();
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    expect(notify).toHaveBeenCalledWith(expect.stringMatching(/^Ricerche e note recenti non /), "guasto");
  });
});

describe("chi segue l'interruttore", () => {
  it("rilegge le impostazioni solo per la sua chiave, o per un evento senza chiave", async () => {
    const stop = rememberOpens();
    try {
      settings.mockClear();
      const fire = (key?: string) => { for (const handler of [...settingHandlers]) handler({ key }); };
      fire("chrome.sidebar.visible");
      fire("appearance.theme");
      expect(settings).not.toHaveBeenCalled();
      fire(HISTORY_KEY);
      expect(settings).toHaveBeenCalledTimes(1);
      fire(undefined);
      fire("");
      expect(settings).toHaveBeenCalledTimes(3);
    } finally {
      stop();
    }
  });
});

describe("il cambio di vault veloce", () => {
  it("la lettura del vault di prima che arriva tardi non copre quella del vault nuovo", async () => {
    let old!: (value: unknown) => void;
    let fresh!: (value: unknown) => void;
    viewState.mockClear();
    viewState
      .mockReturnValueOnce(new Promise((resolve) => { old = resolve; }))
      .mockReturnValueOnce(new Promise((resolve) => { fresh = resolve; }));
    // Vault A, poi subito vault B: lo stesso giro dell'evento `vault`.
    forgetRecent();
    const first = loadHistory();
    forgetRecent();
    const second = loadHistory();
    await vi.waitFor(() => expect(viewState).toHaveBeenCalledTimes(2));
    fresh({ note: ["b.md"], searches: ["di B"] });
    await second;
    old({ note: ["a.md"], searches: ["di A"] });
    await first;
    expect(recentSearches()).toEqual(["di B"]);
  });
});

// Aprendo un vault la nota ripristinata si annuncia (`active-doc`) prima del
// segnale `vault`: in quel tratto la memoria è ancora quella dell'altro.
it("la nota ripristinata in un altro vault non gli porta la cronologia di quello di prima", async () => {
  const disk = new Map<string, unknown>([["/B", { note: ["vecchia-b.md"], searches: ["di b"] }]]);
  viewState.mockImplementation(async (_key: string, vault = state.vaultRoot) => structuredClone(disk.get(vault) ?? null));
  setViewState.mockImplementation(async (_key: string, value: unknown, vault = state.vaultRoot) => void disk.set(vault, value));
  const stop = rememberOpens();
  try {
    state.vaultRoot = "/A";
    await loadHistory();
    rememberSearch("segreto di a");
    state.vaultRoot = "/B";
    emit("active-doc", "b.md");
    emit("vault", "/B");
    await vi.waitFor(() => expect(recentNotes()).toEqual(["b.md", "vecchia-b.md"]));
    expect(recentSearches()).toEqual(["di b"]);
    await settleStateWrites("/B");
    expect(disk.get("/B")).toEqual({ note: ["b.md", "vecchia-b.md"], searches: ["di b"] });
  } finally {
    stop();
    state.vaultRoot = "";
  }
});

describe("una cronologia che non si è letta, o riaccesa", () => {
  const disk = new Map<string, unknown>();
  let fails = false;
  let stop = () => {};
  const fire = () => { for (const handler of [...settingHandlers]) handler({ key: HISTORY_KEY }); };
  const turn = () => new Promise((done) => setTimeout(done, 0));

  beforeEach(() => {
    disk.clear();
    fails = false;
    viewState.mockImplementation(async (_key: string, vault: string) => {
      if (fails) throw new Error("illeggibile");
      return structuredClone(disk.get(vault) ?? null);
    });
    setViewState.mockImplementation(async (_key: string, value: unknown, vault: string) => void disk.set(vault, value));
    state.vaultRoot = "/R";
    stop = rememberOpens();
  });
  afterEach(() => {
    stop();
    state.vaultRoot = "";
  });

  it("riaccesa ricomincia a scrivere, senza riaprire il vault", async () => {
    settings.mockResolvedValue(toggle(false));
    await loadHistory();
    settings.mockResolvedValue(toggle(true));
    fire();
    await turn();
    emit("active-doc", "nuova.md");
    await turn();
    expect(disk.get("/R")).toEqual({ note: ["nuova.md"], searches: [] });
  });

  it("cambiata, ma il valore nuovo non si legge: non si scrive più finché non si sa", async () => {
    settings.mockResolvedValue(toggle(true));
    await loadHistory();
    emit("active-doc", "prima.md");
    await turn();
    const before = structuredClone(disk.get("/R"));
    settings.mockRejectedValue(new Error("canale"));
    fire();
    await turn();
    emit("active-doc", "privata.md");
    await turn();
    expect(disk.get("/R")).toEqual(before);
    // Torna a leggersi, ed è spenta: la nota dopo cancella ciò che c'era.
    settings.mockResolvedValue(toggle(false));
    emit("active-doc", "altra.md");
    await turn();
    await turn();
    expect(disk.get("/R")).toBeNull();
  });

  it("una lettura fallita non si copre, e la nota dopo riprova", async () => {
    disk.set("/R", { note: ["vecchia.md"], searches: ["ieri"] });
    fails = true;
    await loadHistory();
    emit("active-doc", "a.md");
    await turn();
    expect(disk.get("/R")).toEqual({ note: ["vecchia.md"], searches: ["ieri"] });
    fails = false;
    emit("active-doc", "b.md");
    await turn();
    expect(disk.get("/R")).toEqual({ note: ["b.md", "a.md", "vecchia.md"], searches: ["ieri"] });
  });

  it("spenta cancella anche ciò che non si è potuto leggere", async () => {
    disk.set("/R", { note: ["vecchia.md"], searches: ["ieri"] });
    settings.mockResolvedValue(toggle(false));
    await loadHistory();
    await turn();
    disk.set("/R", { note: ["vecchia.md"], searches: ["ieri"] });
    fails = true;
    await loadHistory();
    await turn();
    expect(disk.get("/R")).toBeNull();
  });
});

describe("un vault di cui non si sa l'interruttore", () => {
  const disk = new Map<string, unknown>();
  let stop = () => {};
  const calm = async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); };
  const enter = async (vault: string) => {
    state.vaultRoot = vault;
    emit("vault", vault);
    await calm();
  };
  beforeEach(async () => {
    disk.clear();
    notify.mockClear();
    viewState.mockImplementation(async (_key: string, vault: string) => structuredClone(disk.get(vault) ?? null));
    setViewState.mockImplementation(async (_key: string, value: unknown, vault: string) => void disk.set(vault, value));
    stop = rememberOpens();
    settings.mockResolvedValue(toggle(false));
    await enter("/spento");
    disk.set("/B", { note: ["b.md"], searches: [] });
    settings.mockRejectedValue(new Error("illeggibili"));
    await enter("/B");
  });
  afterEach(() => {
    stop();
    state.vaultRoot = "";
  });

  it("lo spento dell'altro non cancella le sue cose, e finché non si sa non si scrive", async () => {
    expect(disk.get("/B")).toEqual({ note: ["b.md"], searches: [] });
    rememberSearch("una");
    await calm();
    rememberSearch("due");
    await calm();
    expect(disk.get("/B")).toEqual({ note: ["b.md"], searches: [] });
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("letto dopo, acceso, unisce ciò che si è ricordato intanto", async () => {
    rememberSearch("una");
    await calm();
    settings.mockResolvedValue(toggle(true));
    rememberSearch("due");
    await calm();
    expect(disk.get("/B")).toEqual({ note: ["b.md"], searches: ["due", "una"] });
  });

  it("letto dopo, spento, cancella", async () => {
    settings.mockResolvedValue(toggle(false));
    for (const handler of [...settingHandlers]) handler({ key: HISTORY_KEY });
    await calm();
    expect(disk.get("/B")).toBeNull();
  });

  it("cancellata a mano, ciò che c'era non torna e il seguito aspetta l'interruttore", async () => {
    forgetAll();
    rememberSearch("dopo");
    await calm();
    expect(disk.get("/B")).toBeNull();
    settings.mockResolvedValue(toggle(true));
    rememberSearch("poi");
    await calm();
    expect(disk.get("/B")).toEqual({ note: [], searches: ["poi", "dopo"] });
  });

  it("una cronologia che non si legge si dice una volta sola per permanenza", async () => {
    settings.mockResolvedValue(toggle(true));
    viewState.mockRejectedValue(new Error("illeggibile"));
    await enter("/C");
    notify.mockClear();
    rememberSearch("una");
    await calm();
    rememberSearch("due");
    await calm();
    expect(notify).toHaveBeenCalledTimes(1);
    await enter("/D");
    rememberSearch("tre");
    await calm();
    expect(notify).toHaveBeenCalledTimes(2);
  });
});
