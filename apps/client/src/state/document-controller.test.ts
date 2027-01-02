// @vitest-environment happy-dom
// Il nome libero di una nota che nasce dalla lavagna (N6 T70, T99):
// `canvasFreeName` elenca la cartella (`vaultEntries`) e propone il nome, o il
// primo «nome N» che nessun documento usa, senza guardare l'estensione né le
// maiuscole. Il nome che arriva è già pulito dalla tela (`proposedNoteName`,
// `searchedName`): qui si prova anche che un nome fatto da un testo coi
// caratteri che il file system non vuole arriva e resta pulito.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { searchedName } from "../rules/searched-name";

const listed = vi.hoisted(() => ({ ids: [] as string[] }));

vi.mock("../host/query", async (original) => {
  const real = await original<typeof import("../host/query")>();
  return {
    ...real,
    unsavedDrafts: vi.fn(async () => []),
    settings: vi.fn(async () => []),
    vaultEntries: vi.fn(async () => ({
      items: listed.ids.map((id) => ({ id })),
      total: listed.ids.length,
    })),
  };
});

// Il controller cerca i suoi elementi in `index.html` quando si carica.
const rawHtml = (await import("../../index.html?raw")).default;
document.body.innerHTML = (/<body[^>]*>([\s\S]*)<\/body>/.exec(rawHtml)?.[1] ?? "").replace(/<script[\s\S]*?<\/script>/g, "");
const { canvasFreeName, sheetCellOf } = await import("./document-controller");
const { vaultEntries, WITHOUT_PAGE } = await import("../host/query");

describe("canvasFreeName", () => {
  beforeEach(() => {
    listed.ids = [];
    vi.mocked(vaultEntries).mockClear();
  });

  it("un nome libero resta com'è; chiede i soli documenti della cartella, senza le sottocartelle", async () => {
    listed.ids = ["Lavagne/Altro.md", "Lavagne/gita.canvas"];
    await expect(canvasFreeName("Lavagne", "Idee per la gita")).resolves.toBe("Idee per la gita");
    expect(vaultEntries).toHaveBeenCalledWith(WITHOUT_PAGE, "document", { path: "Lavagne", descendants: false });
  });

  it("un nome preso diventa il primo «nome N» libero, senza badare a estensione e maiuscole", async () => {
    listed.ids = ["Lavagne/idee.md", "Lavagne/Idee 1.txt", "Lavagne/IDEE 2.canvas", "Lavagne/Idee 4.md"];
    await expect(canvasFreeName("Lavagne", "Idee")).resolves.toBe("Idee 3");
    // Alla radice del vault la cartella è "".
    listed.ids = ["Gita.md"];
    await expect(canvasFreeName("", "Gita")).resolves.toBe("Gita 1");
    expect(vaultEntries).toHaveBeenLastCalledWith(WITHOUT_PAGE, "document", { path: "", descendants: false });
  });

  it("un file senza estensione, o che comincia col punto, conta col suo nome intero", async () => {
    listed.ids = ["Note/Gita", "Note/.gita"];
    await expect(canvasFreeName("Note", "Gita")).resolves.toBe("Gita 1");
    await expect(canvasFreeName("Note", ".gita")).resolves.toBe(".gita 1");
  });

  it("i caratteri che il file system non vuole: il nome arriva pulito, e un file d'altri con quei caratteri non lo occupa", async () => {
    const proposed = searchedName("Gita: a/b?");
    expect(proposed).toBe("Gita a b");
    // Un file scritto da un altro programma col nome sporco non è lo stesso nome.
    listed.ids = ["Note/Gita: a b.md"];
    await expect(canvasFreeName("Note", proposed!)).resolves.toBe("Gita a b");
    listed.ids = ["Note/Gita: a b.md", "Note/Gita a b.md"];
    const free = await canvasFreeName("Note", proposed!);
    expect(free).toBe("Gita a b 1");
    // Il nome proposto è ancora un nome di file valido.
    expect(searchedName(free)).toBe(free);
  });
});

describe("sheetCellOf", () => {
  // Il clic su un valore di cella nel testo (T53) apre il foglio sulla cella
  // che la parte nomina col suo foglio.
  it("la prima cella di una parte col foglio; niente per un nome, un foglio o una cella senza foglio", () => {
    expect(sheetCellOf("#Budget!C7")).toEqual({ sheet: "Budget", cell: "C7" });
    expect(sheetCellOf("#'Conti 2025'!$b$2")).toEqual({ sheet: "Conti 2025", cell: "B2" });
    expect(sheetCellOf("#'L''anno'!A1:E7")).toEqual({ sheet: "L'anno", cell: "A1" });
    expect(sheetCellOf("#Totale")).toBeNull();
    expect(sheetCellOf("#Budget")).toBeNull();
    expect(sheetCellOf("#C7")).toBeNull();
    expect(sheetCellOf(null)).toBeNull();
  });
});

describe("handleSessionEvent", () => {
  it("l'ultimo testo di una sessione chiusa che non è rimasto si dice, senza un «Riprova» che salverebbe un'altra sessione", async () => {
    const { handleSessionEvent } = await import("./document-controller-save");
    const { t } = await import("../i18n/strings");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    void handleSessionEvent({ kind: "save-failed", id: "Home.md", error: new Error(t("document.held_lost")), outcome: "fallito", left: true });
    const said = [...document.querySelectorAll<HTMLElement>(".notice, .toast, [role=alert], [role=status]")].filter((each) => each.textContent?.includes(t("document.held_lost")));
    expect(said.length).toBeGreaterThan(0);
    expect(document.body.textContent).toContain(t("document.save_failed", { doc: "Home", reason: t("document.held_lost") }));
    expect(said.some((each) => [...each.querySelectorAll("button")].some((button) => button.textContent === t("app.retry")))).toBe(false);
  });
});

describe("recoverDrafts", () => {
  it("aspetta chi si sta chiudendo prima di elencare le bozze: la sua può essere ancora in viaggio", async () => {
    const { recoverDrafts } = await import("./document-controller-save");
    const { documentSessions } = await import("./document-session");
    const order: string[] = [];
    let settle = (): void => {};
    vi.spyOn(documentSessions, "leftSettled").mockImplementation(() => new Promise<void>((resolve) => { settle = () => { order.push("chiusa"); resolve(); }; }));
    vi.spyOn(documentSessions, "withoutSuperseded").mockImplementation(async () => { order.push("bozze"); return []; });
    const recovering = recoverDrafts();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(order).toEqual([]);
    settle();
    await recovering;
    expect(order).toEqual(["chiusa", "bozze"]);
  });

  it("chiede le bozze del vault mostrato, e non le rimette in quello aperto intanto", async () => {
    const { recoverDrafts } = await import("./document-controller-save");
    const { documentSessions } = await import("./document-session");
    const { unsavedDrafts } = await import("../host/query");
    const { enterVaultVisit, leaveVaultVisit, state } = await import("./store");
    vi.spyOn(documentSessions, "leftSettled").mockResolvedValue(undefined);
    vi.spyOn(documentSessions, "withoutSuperseded").mockResolvedValue([]);
    const rejoin = vi.spyOn(documentSessions, "rejoin").mockReturnValue([]);
    try {
      enterVaultVisit("/a");
      await recoverDrafts();
      expect(unsavedDrafts).toHaveBeenLastCalledWith("/a");
      expect(rejoin).toHaveBeenCalledOnce();
      const late = recoverDrafts();
      leaveVaultVisit();
      enterVaultVisit("/b");
      expect(await late).toBe(0);
      expect(unsavedDrafts).toHaveBeenLastCalledWith("/a");
      expect(rejoin).toHaveBeenCalledOnce();
    } finally {
      rejoin.mockRestore();
      state.vaultRoot = "";
    }
  });

  it("se le bozze non si leggono lo dice, e solo nel vault a cui appartengono", async () => {
    const { recoverDrafts } = await import("./document-controller-save");
    const { documentSessions } = await import("./document-session");
    const { unsavedDrafts } = await import("../host/query");
    const { t } = await import("../i18n/strings");
    const { enterVaultVisit, leaveVaultVisit, state } = await import("./store");
    vi.spyOn(documentSessions, "leftSettled").mockResolvedValue(undefined);
    const said = t("draft.unread", { reason: "disco spento" });
    try {
      // Il vault è già cambiato: l'avviso parlerebbe di quello sbagliato.
      enterVaultVisit("/a");
      vi.mocked(unsavedDrafts).mockRejectedValueOnce(new Error("disco spento"));
      const late = recoverDrafts();
      leaveVaultVisit();
      enterVaultVisit("/b");
      expect(await late).toBe(0);
      expect(document.body.textContent).not.toContain(said);

      vi.mocked(unsavedDrafts).mockRejectedValueOnce(new Error("disco spento"));
      expect(await recoverDrafts()).toBe(0);
      expect(document.body.textContent).toContain(said);
    } finally {
      state.vaultRoot = "";
    }
  });
});

describe("toggleRecorder", () => {
  it("la registrazione resta nel vault in cui è nata, e chi lo chiude aspetta il suo ultimo pezzo", async () => {
    const { api } = await import("../host/ipc");
    const { settleStateWrites, state } = await import("./store");
    const { bindController, deps, view } = await import("./document-controller-state");
    const { toggleRecorder } = await import("./document-controller-modes");
    const recorder = await import("../editors/media/recorder-part");
    vi.spyOn(api, "viewState").mockResolvedValue(null);
    const written = vi.spyOn(api, "setViewState").mockResolvedValue(undefined);
    const mounted = vi.spyOn(recorder, "mountRecorderSurface").mockReturnValue(() => {});
    const [before, root] = [view, state.vaultRoot];
    bindController(deps, { ...view, recorderHost: () => document.body });
    try {
      state.vaultRoot = "/primo";
      await toggleRecorder({ surface: {}, shown: { k: "doc", doc: "Home.md" }, disposeRecorder: null } as never, "Home.md");
      const deps = mounted.mock.calls[0]![1];
      // L'altro vault è già quello corrente, e il registratore è ancora aperto.
      state.vaultRoot = "/secondo";
      await deps.staging.append("media.recordings.a", new Uint8Array([1]));
      expect(written.mock.calls.length).toBeGreaterThan(0);
      expect(written.mock.calls.every((call) => call[2] === "/primo")).toBe(true);
      let last = (): void => {};
      deps.finishing(new Promise((resolve) => { last = resolve; }));
      let closed = false;
      const settling = settleStateWrites("/primo").then(() => { closed = true; });
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(closed).toBe(false);
      last();
      await settling;
    } finally {
      bindController(deps, before);
      state.vaultRoot = root;
      vi.restoreAllMocks();
    }
  });

  it("chi lascia il vault ferma la registrazione e ne aspetta l'ultimo pezzo", async () => {
    const { state } = await import("./store");
    const { flushViewState } = await import("./flush-view");
    const { bindController, deps, view } = await import("./document-controller-state");
    const { toggleRecorder } = await import("./document-controller-modes");
    const recorder = await import("../editors/media/recorder-part");
    let stopped = 0;
    let last = (): void => {};
    vi.spyOn(recorder, "mountRecorderSurface").mockImplementation((_host, ports) => () => {
      stopped += 1;
      ports.finishing(new Promise((resolve) => { last = resolve; }));
    });
    const [before, root] = [view, state.vaultRoot];
    bindController(deps, { ...view, recorderHost: () => document.body });
    try {
      state.vaultRoot = "/primo";
      const pane = { surface: {}, shown: { k: "doc", doc: "Home.md" }, disposeRecorder: null as (() => void) | null };
      await toggleRecorder(pane as never, "Home.md");
      let left = false;
      const leaving = flushViewState().then((whole) => { left = true; return whole; });
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(stopped).toBe(1);
      expect(left).toBe(false);
      last();
      expect(await leaving).toBe(true);
      // Il riquadro sa che il registratore è chiuso, e un'altra uscita non lo richiude.
      expect(pane.disposeRecorder).toBeNull();
      await flushViewState();
      expect(stopped).toBe(1);
      // Uno chiuso a mano non resta nel conto.
      await toggleRecorder(pane as never, "Home.md");
      await toggleRecorder(pane as never, "Home.md");
      expect(stopped).toBe(2);
      await flushViewState();
      expect(stopped).toBe(2);
    } finally {
      last();
      bindController(deps, before);
      state.vaultRoot = root;
      vi.restoreAllMocks();
    }
  });

  it("una nota che non prende il rimando lo fa dire al registratore", async () => {
    const { toggleRecorder } = await import("./document-controller-modes");
    const { bindController, deps, view } = await import("./document-controller-state");
    const recorder = await import("../editors/media/recorder-part");
    const mounted = vi.spyOn(recorder, "mountRecorderSurface").mockReturnValue(() => {});
    const before = view;
    bindController(deps, { ...view, recorderHost: () => document.body });
    try {
      // Una superficie che non sa scrivere rimandi: il link non entra.
      await toggleRecorder({ surface: {}, shown: { k: "doc", doc: "Home.md" }, disposeRecorder: null } as never, "Home.md");
      expect(() => mounted.mock.calls[0]![1].onEmbed("audio/a.webm")).toThrow();
    } finally {
      bindController(deps, before);
      vi.restoreAllMocks();
    }
  });
});

describe("i file trascinati in una nota", () => {
  /// Un riquadro finto con `Home.md`, e gli avvisi detti.
  async function pane() {
    const { api } = await import("../host/ipc");
    const { mountDocumentAttachments } = await import("./document-controller-surfaces");
    const notices = await import("../ui/notify");
    const said: string[] = [];
    vi.spyOn(notices, "notify").mockImplementation(((message: string) => void said.push(message)) as never);
    const written: string[] = [];
    vi.spyOn(api, "resourceWrite").mockImplementation((async (id: string) => {
      written.push(id);
      return { id, revision: "1" };
    }) as never);
    const editorEl = document.body.appendChild(document.createElement("div"));
    const inserted: unknown[] = [];
    const r = {
      surface: { insertReferences: (references: unknown[]) => { inserted.push(...references); return true; } },
      shown: { k: "doc", doc: "Home.md" },
      editorEl,
      disposeAttachments: null as (() => void) | null,
    };
    mountDocumentAttachments(r as never, "Home.md");
    const drop = (files: File[]): void => {
      const event = new Event("drop", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "dataTransfer", { value: { files, types: ["Files"], getData: () => "" } });
      editorEl.dispatchEvent(event);
    };
    const settle = async (): Promise<void> => { for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
    return { r, inserted, said, written, drop, settle };
  }

  it("un collegamento web che non si legge non ferma gli altri file", async () => {
    const { r, written, inserted, drop, settle } = await pane();
    try {
      const broken = new File(["x"], "sito.url");
      Object.defineProperty(broken, "text", { value: () => Promise.reject(new Error("illeggibile")) });
      drop([broken, new File(["1"], "uno.png")]);
      await settle();
      expect(written.map((id) => id.split("/").pop())).toContain("uno.png");
      expect(inserted.length).toBeGreaterThan(0);
    } finally {
      r.disposeAttachments?.();
      r.editorEl.remove();
      vi.restoreAllMocks();
    }
  });

  it.each(["it-IT", "en-US"])("una nota ferma dice perché il file non entra, in %s", async (language) => {
    const { t } = await import("../i18n/strings");
    const { lend, unlend } = await import("./lend");
    vi.spyOn(navigator, "language", "get").mockReturnValue(language);
    const { r, said, written, drop, settle } = await pane();
    try {
      lend("Home.md", "Fogli");
      drop([new File(["1"], "uno.png")]);
      await settle();
      unlend("Home.md");
      r.surface = { insertReferences: () => true };
      drop([new File(["1"], "uno.png")]);
      await settle();
      expect(written).toEqual([]);
      expect(said).toEqual([
        t("document.attachment_failed", { reason: t("lend.notice", { app: "Fogli" }) }),
        t("document.attachment_failed", { reason: t("document.attachment_note_closed") }),
      ]);
    } finally {
      unlend("Home.md");
      r.disposeAttachments?.();
      r.editorEl.remove();
      vi.restoreAllMocks();
    }
  });

  it("chiusa la nota a metà, chi resta fuori dal vault non è detto «senza collegamento»", async () => {
    const { t } = await import("../i18n/strings");
    const { r, said, written, drop, settle } = await pane();
    try {
      const first = new File(["1"], "uno.png");
      const bytes = first.arrayBuffer.bind(first);
      Object.defineProperty(first, "arrayBuffer", { value: () => { r.disposeAttachments?.(); return bytes(); } });
      drop([first, new File(["2"], "due.png")]);
      await settle();
      expect(written).toHaveLength(1);
      expect(said).toEqual([
        t("document.attachments_unlinked", { names: written[0]! }),
        t("document.attachments_skipped", { names: "due.png" }),
      ]);
    } finally {
      r.disposeAttachments?.();
      r.editorEl.remove();
      vi.restoreAllMocks();
    }
  });
});
